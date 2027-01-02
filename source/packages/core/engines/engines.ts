import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { engineIds, engines, engineFile, type EngineId } from "@outpost/shared/engines";
import type { OutpostDatabase } from "../db/database";
import { now } from "../db/database";
import type { ConnectionCredential } from "../models";
import { config } from "../config";
import { callAgent } from "../agent-client";
import { ServiceError } from "../errors";
import { JournalService } from "../journal/journal";
import {
  currentEnginePresetVersions,
  defaultEngineTemplates,
  mergeEnginePreset,
  type EngineName,
} from "./engine-presets";
import {
  engineDrivers,
  renderEngineConfig,
  renderHysteriaTemplate,
  renderXrayTemplate,
  validateEngineTemplate,
  type EngineDriver,
} from "./engine-drivers";

export { defaultHysteriaTemplate, defaultXrayTemplate } from "./engine-presets";
export {
  engineDrivers,
  renderEngineConfig as renderEngine,
  renderHysteriaTemplate as renderHysteria,
  renderXrayTemplate as renderXray,
  validateEngineTemplate as validateTemplate,
  type EngineDriver,
};

export function renderedHash(rendered: string) {
  return createHash("sha256").update(rendered).digest("hex");
}

export class EngineConfigService {
  private journal: JournalService;
  private presetCache = new Map<string, ReturnType<EngineConfigService["computePresetState"]>>();

  constructor(private db: OutpostDatabase, journal?: JournalService) {
    this.journal = journal ?? new JournalService(db);
  }

  state(engine?: EngineId) {
    const names = engine ? [engine] : engineIds;
    return Object.fromEntries(names.map((name) => [name, this.engineState(name)]));
  }

  preview(
    engine: EngineId,
    template: string,
    credentials: ConnectionCredential[] = [],
    options: { includeRendered?: boolean } = {},
  ) {
    const check = validateEngineTemplate(engine, template);
    if (!check.valid) return { ...check, rendered: null, hash: null, changed: false };
    try {
      const active = this.active(engine);
      const baseline = active?.template ?? defaultEngineTemplates[engine];
      if (options.includeRendered) {
        const rendered = renderEngineConfig(engine, template, credentials, this.db.methods.list());
        const previous = this.renderStored(engine, baseline, credentials);
        const diff = lineDiff(previous, rendered);
        return { valid: true, errors: [], rendered, hash: renderedHash(rendered), diff, changed: previous !== rendered };
      }
      // Public/HTTP preview validates rendering without exposing live server secrets or user credentials.
      const rendered = renderEngineConfig(engine, template, credentials, this.db.methods.list());
      const previous = this.renderStored(engine, baseline, credentials);
      const changed = previous !== rendered;
      const diff = lineDiff(baseline, template);
      return { valid: true, errors: [], rendered: null, hash: renderedHash(rendered), diff, changed };
    } catch (error) {
      return { valid: false, errors: [String(error)], rendered: null, hash: null, changed: false };
    }
  }

  async apply(
    engine: EngineName,
    template: string,
    credentials: ConnectionCredential[],
    actor = "owner",
    eventType: "engine.config_applied" | "engine.config_rolled_back" = "engine.config_applied",
    targetVersion?: number,
    presetVersion = currentEnginePresetVersions[engine],
    restart = true,
  ) {
    const preview = this.preview(engine, template, credentials, { includeRendered: true });
    if (!preview.valid || !preview.rendered || !preview.hash) {
      throw new ServiceError(400, "Конфигурация не прошла проверку", preview.errors, "engine.config_validation_failed");
    }
    const previousActive = this.active(engine);
    const id = crypto.randomUUID();
    const timestamp = now();
    const runtimeDir = join(config.dataDir, "runtime");
    const source = join(runtimeDir, `${id}-${engineFile(engine)}`);
    mkdirSync(runtimeDir, { recursive: true, mode: 0o750 });
    writeFileSync(source, preview.rendered, { mode: 0o640 });
    const target = join(config.configDir, "engines", engineFile(engine));
    let previousFileContent: string | null = null;
    if (!config.demo && existsSync(target)) {
      try { previousFileContent = readFileSync(target, "utf8"); } catch {}
    }
    let result: unknown;
    try {
      result = config.demo
        ? { ok: true, demo: true }
        : await callAgent({ action: "config.apply", payload: { source, target, engine, restart: restart && this.db.engines.has(engine) } });
    } finally {
      try { rmSync(source, { force: true }); } catch {}
    }
    let version = 1;
    try {
      version = this.db.raw.transaction(() => {
        const nextVersion = (this.db.raw.query<{ version: number }, string>(
          "SELECT COALESCE(MAX(version), 0) AS version FROM engine_configs WHERE engine = ?",
        ).get(engine)?.version ?? 0) + 1;
        this.db.raw.query("UPDATE engine_configs SET active = 0 WHERE engine = ?").run(engine);
        this.db.raw.query(`
          INSERT INTO engine_configs (id, engine, version, preset_version, template, rendered_hash, active, created_at)
          VALUES (?, ?, ?, ?, ?, ?, 1, ?)
        `).run(id, engine, nextVersion, presetVersion, template, preview.hash, timestamp);
        return nextVersion;
      }).immediate();
    } catch (error) {
      if (!config.demo) {
        const rollbackRendered = (previousActive
          ? this.renderStored(engine, previousActive.template, credentials)
          : null) ?? previousFileContent;
        if (rollbackRendered !== null) {
          const rollbackSource = join(runtimeDir, `rollback-${id}-${engineFile(engine)}`);
          try {
            writeFileSync(rollbackSource, rollbackRendered, { mode: 0o640 });
            await callAgent({ action: "config.apply", payload: { source: rollbackSource, target, engine, restart: restart && this.db.engines.has(engine) } });
          } catch (rollbackError) {
            console.error(`[ENGINE_CONFIG] Failed to roll back ${engine} config after DB error:`, rollbackError);
          } finally {
            try { rmSync(rollbackSource, { force: true }); } catch {}
          }
        } else if (!previousActive) {
          console.error(`[ENGINE_CONFIG] First apply for ${engine} wrote ${target} before DB failure; no previous revision exists to restore`);
        }
      }
      throw error;
    }
    const auditId = this.db.audit({
      actor,
      action: eventType === "engine.config_rolled_back" ? "engines.config.rollback" : "engines.config.apply",
      resource: "engine_config",
      resourceId: id,
      after: { engine, version, presetVersion, targetVersion, hash: preview.hash },
    });
    this.journal.record(eventType, {
      actor,
      auditId,
      source: engine,
      subjectType: "engine_config",
      subjectId: id,
      data: { engine, version, presetVersion, targetVersion },
    });
    return { ...this.engineState(engine), result };
  }

  async rollback(engine: EngineId, version: number, credentials: ConnectionCredential[], actor = "owner") {
    const row = this.db.raw.query<{ template: string; preset_version: number }, [string, number]>(
      "SELECT template, preset_version FROM engine_configs WHERE engine = ? AND version = ?",
    ).get(engine, version);
    if (!row) throw new ServiceError(404, "Ревизия конфигурации не найдена", undefined, "engine.revision_not_found");
    const upgrade = mergeEnginePreset(engine, row.template, row.preset_version);
    if (upgrade.errors.length || upgrade.conflicts.length) {
      throw new ServiceError(409, "Ревизию нельзя безопасно совместить с текущим системным пресетом", {
        errors: upgrade.errors,
        conflicts: upgrade.conflicts,
      }, "engine.preset_conflict");
    }
    return this.apply(
      engine,
      upgrade.template,
      credentials,
      actor,
      "engine.config_rolled_back",
      version,
      upgrade.toVersion,
    );
  }

  async reconcilePresets(
    credentials: ConnectionCredential[],
    actor = "system:update",
    restart: Partial<Record<EngineName, boolean>> = {},
  ) {
    const results: Record<EngineName, unknown> = {} as Record<EngineName, unknown>;
    for (const engine of engineIds) {
      if (engines[engine].optional && !this.db.engines.has(engine)) {
        results[engine] = { status: "not-installed" };
        continue;
      }
      const active = this.active(engine);
      const currentVersion = currentEnginePresetVersions[engine];
      if (active && active.preset_version >= currentVersion) {
        if (needsLegacyTlsPathMigration(engine)) {
          const applied = await this.apply(
            engine,
            active.template,
            credentials,
            actor,
            "engine.config_applied",
            undefined,
            active.preset_version,
            restart[engine] ?? true,
          );
          results[engine] = {
            status: "migrated",
            presetVersion: active.preset_version,
            currentVersion,
            activeVersion: applied.activeVersion,
          };
          continue;
        }
        results[engine] = { status: "current", presetVersion: active.preset_version, currentVersion };
        continue;
      }
      const upgrade = active
        ? mergeEnginePreset(engine, active.template, active.preset_version)
        : {
            template: defaultEngineTemplates[engine],
            fromVersion: 0,
            toVersion: currentVersion,
            changed: true,
            conflicts: [],
            errors: [],
          };
      const check = validateEngineTemplate(engine, upgrade.template);
      if (upgrade.errors.length || upgrade.conflicts.length || !check.valid) {
        results[engine] = {
          status: upgrade.conflicts.length ? "conflict" : "invalid",
          fromVersion: upgrade.fromVersion,
          currentVersion,
          conflicts: upgrade.conflicts,
          errors: [...upgrade.errors, ...check.errors],
        };
        continue;
      }
      const shouldRestart = (restart[engine] ?? true) && (!active || upgrade.changed || needsLegacyTlsPathMigration(engine));
      const applied = await this.apply(
        engine,
        upgrade.template,
        credentials,
        actor,
        "engine.config_applied",
        undefined,
        currentVersion,
        shouldRestart,
      );
      results[engine] = {
        status: "applied",
        fromVersion: upgrade.fromVersion,
        currentVersion,
        activeVersion: applied.activeVersion,
      };
    }
    return { ok: true, engines: results };
  }

  private engineState(engine: EngineId) {
    const active = this.active(engine);
    const revisions = this.db.raw.query<{
      id: string; version: number; preset_version: number; rendered_hash: string; active: number; created_at: string;
    }, string>(`
      SELECT id, version, preset_version, rendered_hash, active, created_at
      FROM engine_configs WHERE engine = ? ORDER BY version DESC LIMIT 20
    `).all(engine);
    return {
      engine,
      activeVersion: active?.version ?? 0,
      template: active?.template ?? defaultEngineTemplates[engine],
      presetVersion: active?.preset_version ?? currentEnginePresetVersions[engine],
      preset: this.presetState(engine, active),
      revisions,
    };
  }

  private presetState(engine: EngineName, active: ReturnType<EngineConfigService["active"]>) {
    const currentVersion = currentEnginePresetVersions[engine];
    if (!active || active.preset_version === currentVersion) return { status: "current" as const, currentVersion };
    const cacheKey = `${engine}:${active.id}:${active.version}:${active.preset_version}:${currentVersion}`;
    const cached = this.presetCache.get(cacheKey);
    if (cached) return cached;
    const computed = this.computePresetState(engine, active, currentVersion);
    if (this.presetCache.size > 64) this.presetCache.clear();
    this.presetCache.set(cacheKey, computed);
    return computed;
  }

  private computePresetState(
    engine: EngineName,
    active: NonNullable<ReturnType<EngineConfigService["active"]>>,
    currentVersion: number,
  ) {
    if (active.preset_version > currentVersion) {
      return { status: "newer" as const, currentVersion, errors: ["Конфигурация создана более новой версией Outpost"] };
    }
    const upgrade = mergeEnginePreset(engine, active.template, active.preset_version);
    const check = validateEngineTemplate(engine, upgrade.template);
    return {
      status: (upgrade.conflicts.length ? "conflict" : upgrade.errors.length || !check.valid ? "invalid" : "available") as "conflict" | "invalid" | "available",
      currentVersion,
      fromVersion: active.preset_version,
      template: upgrade.template,
      conflicts: upgrade.conflicts,
      errors: [...upgrade.errors, ...check.errors],
    };
  }

  private active(engine: EngineId) {
    return this.db.raw.query<{
      id: string; version: number; preset_version: number; template: string; rendered_hash: string; created_at: string;
    }, string>("SELECT id, version, preset_version, template, rendered_hash, created_at FROM engine_configs WHERE engine = ? AND active = 1").get(engine);
  }

  private renderStored(engine: EngineId, template: string, credentials: ConnectionCredential[]) {
    try { return renderEngineConfig(engine, template, credentials, this.db.methods.list()); }
    catch { return null; }
  }
}

function needsLegacyTlsPathMigration(engine: EngineId): boolean {
  if (config.demo || (engine !== "hysteria" && engine !== "mihomo" && engine !== "sing-box")) return false;
  const path = join(config.configDir, "engines", engineFile(engine));
  if (!existsSync(path)) return false;
  const content = readFileSync(path, "utf8");
  return (content.includes("/etc/letsencrypt/live/") || content.includes("/etc/outpost-tls/") || content.includes("/etc/outpost/tls/")) && !content.includes("/run/credentials/");
}

function lineDiff(before: string | null, after: string) {
  if (before === after) return "Без изменений";
  if (before === null) return after.split("\n").map((line) => `+ ${line}`).join("\n");
  const left = before.split("\n");
  const right = after.split("\n");
  let prefix = 0;
  while (prefix < left.length && prefix < right.length && left[prefix] === right[prefix]) prefix += 1;
  let suffix = 0;
  while (suffix < left.length - prefix && suffix < right.length - prefix && left[left.length - 1 - suffix] === right[right.length - 1 - suffix]) suffix += 1;
  return [
    ...left.slice(prefix, left.length - suffix).map((line) => `- ${line}`),
    ...right.slice(prefix, right.length - suffix).map((line) => `+ ${line}`),
  ].join("\n") || "Без изменений";
}
