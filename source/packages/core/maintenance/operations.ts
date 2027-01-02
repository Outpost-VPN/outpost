import { enginePorts } from "@outpost/shared/protocols";
import { engines, engineServices, isEngine, serviceNames, serviceName } from "@outpost/shared/engines";
import { createHash } from "node:crypto";
import { statSync } from "node:fs";
import { z } from "zod";
import type { OutpostDatabase } from "../db/database";
import { addHours, now } from "../db/database";
import { config } from "../config";
import { callAgent } from "../agent-client";
import { compareVersions, parseVersion } from "../releases";
import { ServiceError } from "../errors";
import { formatServerCode, type LocalizedDescriptor } from "../i18n";
import { JournalService } from "../journal/journal";

export { callAgent } from "../agent-client";

export type OperationAction = "service.restart" | "service.start" | "service.stop" | "engine.update" | "nginx.reload" | "update.apply" | "backup.export" | "connection.rotate";

const payloadSchemas: Record<OperationAction, z.ZodTypeAny> = {
  "service.restart": z.object({ service: z.string() }).strict(),
  "service.start": z.object({ service: z.string() }).strict(),
  "service.stop": z.object({ service: z.string() }).strict(),
  "engine.update": z.object({ engine: z.string(), version: z.string(), checksum: z.string() }).strict(),
  "nginx.reload": z.object({}).strict(),
  "update.apply": z.object({ version: z.string(), bundle: z.string(), signature: z.string() }).strict(),
  "backup.export": z.object({ output: z.string(), passphrase: z.string().optional() }).strict(),
  "connection.rotate": z.object({ connectionId: z.string() }).strict(),
};

type PreviewContext = { connectionName?: string; engineInstalled?: boolean };
type ConnectionRotator = (connectionId: string, actor: string) => Promise<Record<string, unknown>>;
type PreviewDefinition = { title: LocalizedDescriptor; changes: LocalizedDescriptor[]; payload: Record<string, unknown> };

const previews: Record<OperationAction, (payload: Record<string, unknown>, context: PreviewContext) => PreviewDefinition> = {
  "service.restart": (payload) => ({
    title: { key: "operation.preview.service_restart.title" },
    changes: [{ key: "operation.preview.service_restart.change", params: { service: String(payload.service ?? "") } }],
    payload,
  }),
  "service.start": (payload) => ({
    title: { key: "operation.preview.service_start.title", params: { service: serviceLabel(payload.service) } },
    changes: [{ key: "operation.preview.service_start.change", params: { service: serviceLabel(payload.service) } }],
    payload,
  }),
  "service.stop": (payload) => ({
    title: { key: "operation.preview.service_stop.title", params: { service: serviceLabel(payload.service) } },
    changes: [{ key: "operation.preview.service_stop.change", params: { service: serviceLabel(payload.service) } }],
    payload,
  }),
  "engine.update": (payload, context) => {
    const name = isEngine(payload.engine) ? engines[payload.engine].name : String(payload.engine);
    const version = String(payload.version ?? "");
    return {
      title: {
        key: context.engineInstalled ? "operation.preview.engine_update.title" : "operation.preview.engine_install.title",
        params: { name, version },
      },
      changes: [
        { key: "operation.preview.engine_sha256" },
        { key: context.engineInstalled ? "operation.preview.engine_restart_note" : "operation.preview.engine_install_note" },
        ...(!context.engineInstalled && isEngine(payload.engine)
          ? [{ key: "operation.preview.engine_ports", params: { ports: enginePorts(payload.engine).join(", ") } }]
          : []),
        ...(!context.engineInstalled && payload.engine === "amneziawg"
          ? [{ key: "operation.preview.engine_awg_nat" }]
          : []),
      ],
      payload,
    };
  },
  "nginx.reload": (payload) => ({
    title: { key: "operation.preview.nginx_reload.title" },
    changes: [{ key: "operation.preview.nginx_reload.change" }],
    payload,
  }),
  "update.apply": (payload) => ({
    title: { key: "operation.preview.update_apply.title", params: { version: String(payload.version ?? "") } },
    changes: [{ key: "operation.preview.update_apply.change" }],
    payload,
  }),
  "backup.export": (payload) => ({
    title: { key: "operation.preview.backup_export.title" },
    changes: [{ key: payload.passphrase ? "operation.preview.backup_encrypted" : "operation.preview.backup_plain" }],
    payload,
  }),
  "connection.rotate": (payload, context) => ({
    title: { key: "operation.preview.connection_rotate.title", params: { name: context.connectionName ?? "Outpost" } },
    changes: [
      { key: "operation.preview.connection_rotate.revoke" },
      { key: "operation.preview.connection_rotate.reconnect" },
    ],
    payload,
  }),
};

const hostSerializedActions: ReadonlySet<OperationAction> = new Set([
  "update.apply", "service.restart", "service.start", "service.stop", "engine.update", "backup.export",
]);

export class OperationService {
  private listeners = new Set<(event: unknown) => void>();
  private tasks = new Map<string, AbortController>();
  private hostQueue: Promise<unknown> = Promise.resolve();
  private journal: JournalService;

  constructor(
    private db: OutpostDatabase,
    journal?: JournalService,
    private runner: typeof callAgent = callAgent,
    private rotateConnection?: ConnectionRotator,
    private prepareEngine?: (engine: string) => Promise<unknown>,
    private serializeEngine?: (task: () => Promise<Record<string, unknown>>) => Promise<Record<string, unknown>>,
  ) {
    this.journal = journal ?? new JournalService(db);
    this.reconcileUpdates();
    this.reconcileRestarts();
    this.db.raw.query("UPDATE operations SET status = 'failed', error = 'Diagnostic interrupted by application restart', updated_at = ? WHERE kind = 'diagnostic' AND status IN ('queued', 'running')").run(now());
  }

  get(id: string, includeSamples = false) {
    const operation = this.rows(id, includeSamples)[0];
    if (!operation) throw new ServiceError(404, "Operation not found", undefined, "operation.not_found");
    return operation;
  }

  private rows(id?: string, includeSamples = false, includeDiagnostics = true) {
    const result = includeSamples ? "result_json" : "CASE WHEN kind='diagnostic' THEN json_remove(result_json,'$.resources') ELSE result_json END AS result_json";
    const clause = id
      ? "WHERE id = ?"
      : includeDiagnostics
        ? "ORDER BY created_at DESC LIMIT 50"
        : "WHERE kind != 'diagnostic' ORDER BY created_at DESC LIMIT 50";
    return this.db.raw.query<{
      id: string; kind: string; status: string; progress: number; message: string; result_json: string | null;
      error: string | null; created_at: string; updated_at: string;
    }, string[]>(`SELECT id,kind,status,progress,message,error,created_at,updated_at,${result} FROM operations
      ${clause}`).all(...(id ? [id] : [])).map(row => {
      const {result_json, ...operation} = row;
      return {...operation, result: result_json ? JSON.parse(result_json) : null};
    });
  }

  runDiagnostic(input: unknown, actor: string, run: (signal: AbortSignal, report: (result: unknown, progress?: number) => void) => Promise<unknown>) {
    const operation = this.db.raw.transaction(() => {
      const operation = this.enqueue("diagnostic", {request: input});
      this.db.audit({actor, action: "diagnostic.run", resource: "operation", resourceId: operation.id, after: input});
      return operation;
    }).immediate();
    const controller = new AbortController();
    this.tasks.set(operation.id, controller);
    void Promise.resolve().then(async () => {
      if (controller.signal.aborted) {this.tasks.delete(operation.id); return;}
      let finished = false;
      this.update(operation.id, "diagnostic", "running", 0, "Diagnostic running", {request: input});
      try {
        const result = await run(controller.signal, (result, progress = 0) => {
          if (!controller.signal.aborted && !finished) this.update(operation.id, "diagnostic", "running", progress, "Diagnostic running", result);
        });
        finished = true;
        if (!controller.signal.aborted) this.update(operation.id, "diagnostic", "completed", 100, "Diagnostic completed", result);
      } catch {
        finished = true;
        if (!controller.signal.aborted) {
          const updated = this.db.raw.query("UPDATE operations SET status = 'failed', error = 'Diagnostic failed; inspect recorded stages', updated_at = ? WHERE id = ? AND status IN ('queued', 'running')").run(now(), operation.id);
          if (updated.changes > 0) this.emit(this.get(operation.id));
        }
      } finally {this.tasks.delete(operation.id);}
    });
    return this.get(operation.id);
  }

  cancelDiagnostic(id: string, actor: string) {
    const operation = this.get(id);
    if (operation.kind !== "diagnostic") throw new ServiceError(400, "Only diagnostics can be cancelled", undefined, "operation.cancel_diagnostic_only");
    if (!["queued", "running"].includes(operation.status)) return operation;
    this.db.raw.transaction(() => {
      this.db.raw.query("UPDATE operations SET status = 'cancelled', message = 'Diagnostic cancelled', updated_at = ? WHERE id = ?").run(now(), id);
      this.db.audit({actor, action: "diagnostic.cancel", resource: "operation", resourceId: id});
    }).immediate();
    this.tasks.get(id)?.abort();
    this.emit(this.get(id));
    return this.get(id);
  }

  private enqueue(kind: string, result: unknown = null) {
    const operation = {id: crypto.randomUUID(), kind, status: "queued", progress: 0, message: "operation.queued"};
    this.db.raw.query("INSERT INTO operations (id,kind,status,progress,message,result_json,created_at,updated_at) VALUES (?,?,'queued',0,?,?,?,?)")
      .run(operation.id, kind, operation.message, result === null ? null : JSON.stringify(result), now(), now());
    return operation;
  }

  list(options: { includeDiagnostics?: boolean } = {}) {
    return this.rows(undefined, false, options.includeDiagnostics !== false);
  }

  preview(action: OperationAction, payload: Record<string, unknown>, actor = "owner") {
    if (!Object.hasOwn(previews, action)) throw new ServiceError(400, "Операция не разрешена", undefined, "operation.not_allowed");
    const render = previews[action];
    const context = this.validate(action, payload);
    const safePayload = redactPayload(action, payload);
    const defined = render(safePayload, context);
    const storedPreview = {
      title: formatServerCode(defined.title.key, "ru", defined.title.params),
      changes: defined.changes.map((item) => formatServerCode(item.key, "ru", item.params)),
      payload: defined.payload,
    };
    const preview = {
      ...storedPreview,
      descriptors: { title: defined.title, changes: defined.changes },
    };
    const id = crypto.randomUUID();
    const hash = confirmationHash(action, payload, actor);
    const createdAt = now();
    const expiresAt = addHours(0.17);
    this.pruneConfirmations(createdAt);
    this.db.raw.query(`
      INSERT INTO confirmations (id, action, payload_hash, preview_json, expires_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, action, hash, JSON.stringify(storedPreview), expiresAt, createdAt);
    this.db.audit({ actor, action: `${action}.preview`, resource: "confirmation", resourceId: id, after: storedPreview });
    return { confirmationId: id, action, preview, expiresAt };
  }

  confirm(confirmationId: string, action: OperationAction, payload: Record<string, unknown>, actor = "owner") {
    const hash = confirmationHash(action, payload, actor);
    const row = this.db.raw.query<{ id: string; action: string; payload_hash: string; expires_at: string; used_at: string | null }, string>(
      "SELECT id, action, payload_hash, expires_at, used_at FROM confirmations WHERE id = ?",
    ).get(confirmationId);
    if (!row || row.used_at || row.expires_at <= now() || row.action !== action || row.payload_hash !== hash) {
      throw new ServiceError(409, "Подтверждение недействительно, истекло или не соответствует операции", undefined, "operation.confirmation_invalid");
    }
    const context = this.validate(action, payload);
    const operation = this.db.raw.transaction(() => {
      const timestamp = now();
      const consumed = this.db.raw.query(`
        UPDATE confirmations SET used_at = ?
        WHERE id = ? AND used_at IS NULL AND expires_at > ? AND action = ? AND payload_hash = ?
      `).run(timestamp, confirmationId, timestamp, action, hash);
      if (consumed.changes !== 1) {
        throw new ServiceError(409, "Подтверждение недействительно, истекло или не соответствует операции", undefined, "operation.confirmation_invalid");
      }
      const operation = this.enqueue(action);
      const auditId = this.db.audit({ actor, action: `${action}.confirm`, resource: "operation", resourceId: operation.id, after: redactPayload(action, payload) });
      const startedType = operationEvent(action, "started");
      if (startedType) {
        this.journal.record(startedType, {
          actor,
          auditId,
          operationId: operation.id,
          subjectType: operationSubject(action),
          subjectId: operationSubjectId(action, payload),
          data: operationData(action, payload, context),
        });
      }
      return operation;
    }).immediate();
    void this.execute(operation.id, action, payload, actor, context);
    return operation;
  }

  subscribe(listener: (event: unknown) => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private enqueueHost<T>(task: () => Promise<T>): Promise<T> {
    const run = this.hostQueue.then(task, task);
    this.hostQueue = run.then(() => undefined, () => undefined);
    return run;
  }

  private async execute(id: string, action: OperationAction, payload: Record<string, unknown>, actor: string, context: PreviewContext = {}) {
    try {
      const executeTask = async () => {
        const message = action === "connection.rotate" ? "operation.credentials_rotating"
          : action === "update.apply" ? "operation.update_verifying"
            : "operation.delegating";
        this.update(id, action, "running", 15, message);
        const run = async () => {
          if (action === "engine.update" && this.prepareEngine) await this.prepareEngine(String(payload.engine));
          const delegated = action === "update.apply" ? { ...payload, operationId: id } : payload;
          const result = action === "connection.rotate"
            ? await this.rotate(payload, actor)
            : config.demo
              ? await new Promise<Record<string, unknown>>((resolve) => setTimeout(() => resolve({ ok: true, demo: true }), 350))
              : await this.runner({ action, payload: delegated });
          if (action === "engine.update" && isEngine(payload.engine)) this.db.engines.recordInstallation(payload.engine, String(payload.version));
          return result;
        };
        const result = action === "engine.update" && this.serializeEngine ? await this.serializeEngine(run) : await run();
        if (config.demo && (action === "service.start" || action === "service.stop")) {
          this.demoService(String(payload.service), action === "service.start");
        }
        return result;
      };
      const result = hostSerializedActions.has(action)
        ? await this.enqueueHost(executeTask)
        : await executeTask();
      this.update(id, action, "completed", 100, "operation.completed", result);
      const completedType = operationEvent(action, "completed");
      if (completedType) {
        this.journal.record(completedType, {
          actor,
          operationId: id,
          subjectType: operationSubject(action),
          subjectId: operationSubjectId(action, payload),
          data: { ...operationData(action, payload, context), ...operationResultData(action, result, payload) },
        });
      }
    } catch (error) {
      const reason = action === "update.apply" ? safeError(error) : String(error);
      this.db.raw.query("UPDATE operations SET status = 'failed', error = ?, updated_at = ? WHERE id = ?")
        .run(reason, now(), id);
      this.emit({ id, kind: action, status: "failed", error: reason });
      const failedType = operationEvent(action, "failed");
      if (failedType) {
        this.journal.record(failedType, {
          actor,
          operationId: id,
          subjectType: operationSubject(action),
          subjectId: operationSubjectId(action, payload),
          data: { ...operationData(action, payload, context), error: safeError(error) },
        });
      }
    }
  }

  private update(id: string, kind: string, status: string, progress: number, message: string, result?: unknown) {
    const updated = this.db.raw.query(`
      UPDATE operations SET status = ?, progress = ?, message = ?, result_json = ?, updated_at = ? WHERE id = ? AND status IN ('queued', 'running')
    `).run(status, progress, message, result === undefined ? null : JSON.stringify(result), now(), id);
    if (updated.changes > 0) this.emit({ id, kind, status, progress, message, result });
  }

  private emit(event: unknown) {
    for (const listener of [...this.listeners]) {
      try {
        listener(event);
      } catch {
        this.listeners.delete(listener);
      }
    }
  }

  private validate(action: OperationAction, payload: Record<string, unknown>): PreviewContext {
    payloadSchemas[action].parse(payload);
    const context: PreviewContext = {};
    if (action === "connection.rotate") {
      const connectionId = String(payload.connectionId ?? "");
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(connectionId)) {
        throw new ServiceError(400, "Некорректный ID подключения", undefined, "connection.invalid_id");
      }
      const connection = this.db.raw.query<{ name: string; status: string; suspended_at: string | null }, string>(
        "SELECT name, status, suspended_at FROM connections WHERE id = ? AND archived_at IS NULL",
      ).get(connectionId);
      if (!connection) throw new ServiceError(404, "Подключение не найдено", undefined, "connection.not_found");
      if (connection.status !== "active" || connection.suspended_at) throw new ServiceError(409, "Подключение пока нельзя перевыпустить", undefined, "connection.cannot_rotate");
      context.connectionName = connection.name;
    }
    if (action === "service.restart") {
      const services = serviceNames;
      if (!services.includes(String(payload.service))) throw new ServiceError(400, "Эту службу нельзя перезапустить", undefined, "operation.service_restart_forbidden");
    }
    if (action === "service.start" || action === "service.stop") {
      const services = engineServices;
      if (!services.includes(String(payload.service))) throw new ServiceError(400, "Эту службу нельзя запускать или останавливать", undefined, "operation.service_toggle_forbidden");
      if (action === "service.start" && this.db.engines.missingService(String(payload.service))) throw new ServiceError(409, "Сначала установите движок", undefined, "engine.install_first");
    }
    if (action === "engine.update") {
      const engine = String(payload.engine ?? "");
      const version = String(payload.version ?? "");
      const checksum = String(payload.checksum ?? "");
      if (!isEngine(engine)) throw new ServiceError(400, "Неизвестный движок", undefined, "engine.unknown");
      if (!/^[0-9][0-9A-Za-z.-]{0,39}$/.test(version)) throw new ServiceError(400, "Некорректная версия движка", undefined, "engine.version_invalid");
      if (!/^[0-9a-f]{64}$/.test(checksum)) throw new ServiceError(400, "Некорректная контрольная сумма", undefined, "engine.checksum_invalid");
      const pinned = this.db.engines.version(engine);
      if (!pinned || pinned.desired_version !== version || pinned.checksum !== checksum) {
        throw new ServiceError(409, "Версия не совпадает с доступным обновлением", undefined, "engine.candidate_changed");
      }
      if (pinned.installed_version === version) throw new ServiceError(409, "Эта версия уже установлена", undefined, "engine.already_installed");
      if (pinned.installed_version && compareVersions(version, pinned.installed_version) < 0) throw new ServiceError(409, "Можно установить только более новую версию движка", undefined, "engine.downgrade");
      context.engineInstalled = Boolean(pinned.installed_version);
    }
    if (action === "update.apply") {
      const version = String(payload.version ?? "");
      const bundle = String(payload.bundle ?? "");
      const signature = String(payload.signature ?? "");
      if (!parseVersion(version)) throw new ServiceError(400, "Некорректная версия Outpost", undefined, "update.version_invalid");
      if (compareVersions(version, config.version) <= 0) throw new ServiceError(409, "Можно установить только более новую версию Outpost", undefined, "update.downgrade");
      const expected = `/var/lib/outpost/incoming/outpost-${version}-linux-amd64.tar.gz`;
      if (bundle !== expected) {
        throw new ServiceError(400, "Некорректный путь release archive", undefined, "update.archive_path_invalid");
      }
      if (signature !== `${bundle}.minisig`) throw new ServiceError(400, "Подпись должна соответствовать release archive", undefined, "update.signature_mismatch");
      if (!config.demo) {
        const system = this.db.setting<{ updateChannel?: unknown }>("system", {});
        const currentChannel = system.updateChannel === "candidate" ? "candidate" : "stable";
        const update = this.db.setting<{
          status?: unknown;
          ready?: unknown;
          latest?: unknown;
          channel?: unknown;
          current?: unknown;
        }>("application_update", {});
        if (
          update.status !== "ready"
          || update.ready !== true
          || update.latest !== version
          || update.channel !== currentChannel
          || update.current !== config.version
        ) {
          throw new ServiceError(409, "Сначала подготовьте и проверьте обновление Outpost", undefined, "update.not_ready");
        }
      }
    }
    if (action === "backup.export") {
      const passphrase = payload.passphrase;
      if (passphrase !== undefined) {
        const bytes = typeof passphrase === "string" ? Buffer.byteLength(passphrase, "utf8") : -1;
        if (bytes < 12 || bytes > 200) {
          throw new ServiceError(400, "Пароль должен содержать от 12 до 200 символов", undefined, "operation.backup_password_length");
        }
      }
      const output = String(payload.output ?? "");
      const expectedExt = passphrase !== undefined ? ".age" : ".tar";
      if (!/^\/var\/lib\/outpost\/backups\/outpost-[0-9a-f-]+\.(age|tar)$/.test(output) || !output.endsWith(expectedExt)) {
        throw new ServiceError(400, "Некорректный путь резервной копии", undefined, "operation.backup_path_invalid");
      }
    }
    return context;
  }

  private reconcileRestarts() {
    const rows = this.db.raw.query<{
      id: string;
      status: string;
      actor: string | null;
      after_json: string | null;
    }, []>(`
      SELECT operations.id, operations.status, audit_log.actor, audit_log.after_json
      FROM operations
      LEFT JOIN audit_log ON audit_log.id = (
        SELECT id FROM audit_log
        WHERE resource_id = operations.id AND action = 'service.restart.confirm'
        ORDER BY id DESC LIMIT 1
      )
      WHERE operations.kind = 'service.restart' AND operations.status IN ('queued', 'running')
    `).all();
    const timestamp = now();
    for (const row of rows) {
      const payload = safeJson(row.after_json);
      if (payload.service !== "outpost") continue;
      this.db.raw.query(
        "UPDATE operations SET status = 'completed', progress = 100, message = 'operation.completed', result_json = ?, updated_at = ? WHERE id = ? AND status IN ('queued', 'running')",
      ).run(JSON.stringify({ ok: true, reconciled: true }), timestamp, row.id);
      const exists = this.db.raw.query<{ id: number }, [string, string]>(
        "SELECT id FROM events WHERE operation_id = ? AND type = ? LIMIT 1",
      ).get(row.id, "service.restarted");
      if (!exists) {
        this.journal.record("service.restarted", {
          actor: row.actor ?? "system",
          operationId: row.id,
          subjectType: "service",
          subjectId: "outpost",
          data: { service: "outpost" },
        });
      }
    }
    this.db.raw.query(`
      UPDATE operations
      SET status = 'failed', error = 'Operation interrupted by application restart', updated_at = ?
      WHERE kind NOT IN ('update.apply', 'diagnostic') AND status IN ('queued', 'running')
    `).run(timestamp);
  }

  private pruneConfirmations(timestamp = now()) {
    this.db.raw.query("DELETE FROM confirmations WHERE expires_at <= ? OR used_at IS NOT NULL").run(timestamp);
  }

  reconcileUpdates() {
    const cutoff = new Date(Date.now() - 30 * 60 * 1000).toISOString();
    this.db.raw.query(`
      UPDATE operations
      SET status = 'failed', error = 'Обновление было прервано', updated_at = ?
      WHERE kind = 'update.apply' AND status IN ('queued', 'running') AND updated_at < ?
    `).run(now(), cutoff);
    const rows = this.db.raw.query<{
      id: string;
      status: string;
      error: string | null;
      actor: string | null;
      after_json: string | null;
    }, []>(`
      SELECT operations.id, operations.status, operations.error, audit_log.actor, audit_log.after_json
      FROM operations
      LEFT JOIN audit_log ON audit_log.id = (
        SELECT id FROM audit_log
        WHERE resource_id = operations.id AND action = 'update.apply.confirm'
        ORDER BY id DESC LIMIT 1
      )
      WHERE operations.kind = 'update.apply' AND operations.status IN ('completed', 'failed')
    `).all();
    for (const row of rows) {
      const payload = safeJson(row.after_json);
      const version = String(payload.version ?? "");
      const type = row.status === "completed" ? "app.updated" : "app.update_failed";
      const exists = this.db.raw.query<{ id: number }, [string, string]>(
        "SELECT id FROM events WHERE operation_id = ? AND type = ? LIMIT 1",
      ).get(row.id, type);
      if (!exists) {
        this.journal.record(type, {
          actor: row.actor ?? "system",
          operationId: row.id,
          subjectType: "operation",
          data: { version: version || undefined, error: row.error ?? undefined },
        });
      }
    }
  }

  private async rotate(payload: Record<string, unknown>, actor: string) {
    if (!this.rotateConnection) throw new Error("Перевыпуск подключения не настроен");
    return this.rotateConnection(String(payload.connectionId), actor);
  }

  private demoService(service: string, active: boolean) {
    const overrides = this.db.setting<Record<string, boolean>>("demo_service_states", {});
    this.db.setSetting("demo_service_states", { ...overrides, [service]: active });
    const snapshot = this.db.setting<{ services?: Array<{ name: string; status: string }>; [key: string]: unknown }>("monitor_snapshot", {});
    const services = this.db.engines.services(snapshot.services);
    this.db.setSetting("monitor_snapshot", {
      ...snapshot,
      services: services.map((item) => item.name === service ? { ...item, status: active ? "active" : "inactive" } : item),
    });
  }
}

function redactPayload(action: OperationAction, payload: Record<string, unknown>) {
  if (action !== "backup.export") return payload;
  const { passphrase, ...safe } = payload;
  return passphrase === undefined ? safe : { ...safe, passphrase: "[REDACTED]" };
}

function operationEvent(action: OperationAction, phase: "started" | "completed" | "failed") {
  const types: Record<OperationAction, Partial<Record<typeof phase, string>>> = {
    "backup.export": { started: "backup.started", completed: "backup.created", failed: "backup.failed" },
    "service.restart": { started: "service.restart_started", completed: "service.restarted", failed: "service.restart_failed" },
    "service.start": { started: "service.start_started", completed: "service.started", failed: "service.start_failed" },
    "service.stop": { started: "service.stop_started", completed: "service.stopped", failed: "service.stop_failed" },
    "nginx.reload": { started: "nginx.reload_started", completed: "nginx.reloaded", failed: "nginx.reload_failed" },
    "engine.update": { started: "engine.update_started", completed: "engine.updated", failed: "engine.update_failed" },
    "update.apply": { started: "app.update_started", completed: "app.updated", failed: "app.update_failed" },
    "connection.rotate": { started: "connection.rotation_started", failed: "connection.rotation_failed" },
  };
  return types[action][phase] ?? null;
}

function operationData(action: OperationAction, payload: Record<string, unknown>, context: PreviewContext = {}) {
  if (action.startsWith("service.")) return { service: String(payload.service ?? "") };
  if (action === "connection.rotate") {
    return {
      connectionId: String(payload.connectionId ?? ""),
      ...(context.connectionName ? { connectionName: context.connectionName } : {}),
    };
  }
  if (action === "engine.update") return { engine: String(payload.engine ?? ""), version: String(payload.version ?? "") };
  if (action === "update.apply") return { version: String(payload.version ?? "") || undefined };
  return {};
}

function operationResultData(action: OperationAction, result: Record<string, unknown>, payload: Record<string, unknown>) {
  if (action !== "backup.export") return {};
  let size = typeof result.size === "number" ? result.size : undefined;
  if (size === undefined && typeof payload.output === "string") {
    try { size = statSync(payload.output).size; } catch { /* demo or unavailable */ }
  }
  return {
    size,
    encrypted: typeof payload.passphrase === "string",
  };
}

function operationSubject(action: OperationAction) {
  if (action.startsWith("service.")) return "service";
  if (action === "connection.rotate") return "connection";
  if (action === "engine.update") return "engine";
  return "operation";
}

function operationSubjectId(action: OperationAction, payload: Record<string, unknown>) {
  if (action.startsWith("service.")) return String(payload.service ?? "") || null;
  if (action === "connection.rotate") return String(payload.connectionId ?? "") || null;
  if (action === "engine.update") return String(payload.engine ?? "") || null;
  return null;
}

function safeError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return message.slice(0, 500);
}

function serviceLabel(value: unknown) { return serviceName(value); }

function confirmationHash(action: string, payload: unknown, actor: string) {
  return createHash("sha256").update(stableJson({ action, payload, actor })).digest("hex");
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, entry]) => `${JSON.stringify(key)}:${stableJson(entry)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function safeJson(value: string | null): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value ?? "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}
