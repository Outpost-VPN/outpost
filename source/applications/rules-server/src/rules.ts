import { createHash } from "node:crypto";
import { isIP } from "node:net";
import { z } from "zod";
import { feedRouteRuleSchema, type FeedRouteRule, type RouteFeed } from "@outpost/shared/route-subscription";
import { nowIso, type RulesDatabase } from "./db";
import { hashToken, newToken } from "./auth";

export class RulesError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export interface StoredRule {
  id: string;
  position: number;
  action: "DIRECT" | "PROXY" | "BLOCK";
  matcher: "DOMAIN" | "SUFFIX" | "IP_CIDR" | "GEOSITE" | "GEOIP";
  value: string;
  enabled: boolean;
  created_at: string;
  updated_at: string;
}

export interface RevisionRow {
  id: string;
  version: number;
  rules_json: string;
  note: string;
  actor: string;
  created_at: string;
}

export interface FeedTokenInfo {
  id: string;
  name: string;
  last_version: number | null;
  last_fetched_at: string | null;
  last_ip: string | null;
  created_at: string;
  revoked_at: string | null;
}

const localNetworks = ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"];
const dnsLabel = String.raw`[\p{L}0-9](?:[\p{L}0-9-]{0,61}[\p{L}0-9])?`;
const domainPattern = new RegExp(`^${dnsLabel}(?:\\.${dnsLabel})+$`, "u");
const suffixPattern = new RegExp(`^${dnsLabel}(?:\\.${dnsLabel})*$`, "u");

const ruleUpdateSchema = feedRouteRuleSchema.partial();

export class RulesStore {
  constructor(private db: RulesDatabase) {}

  state() {
    const draft = this.draft();
    const version = this.db.setting("active_version", 0);
    const published = version > 0 ? this.revision(version) : null;
    const dirty = published
      ? JSON.stringify(normalizeForDiff(draft)) !== JSON.stringify(normalizeForDiff(published.rules))
      : draft.length > 0;
    return { activeVersion: version, dirty, draft, published };
  }

  draft(): StoredRule[] {
    return this.db.raw
      .query<Omit<StoredRule, "enabled"> & { enabled: number }, []>("SELECT * FROM draft_rules ORDER BY position")
      .all()
      .map((row) => ({ ...row, enabled: Boolean(row.enabled) }));
  }

  revisions() {
    return this.db.raw
      .query<{ id: string; version: number; note: string; actor: string; created_at: string; rules_json: string }, []>(
        "SELECT id, version, note, actor, created_at, rules_json FROM revisions ORDER BY version DESC LIMIT 50",
      )
      .all()
      .map(({ rules_json, ...meta }) => ({ ...meta, rulesCount: (JSON.parse(rules_json) as unknown[]).length }));
  }

  diff() {
    const { activeVersion, dirty, draft, published } = this.state();
    const base = new Map((published?.rules ?? []).map((rule) => [identity(rule), rule]));
    const next = new Map(draft.map((rule) => [identity(rule), rule]));
    const added = draft.filter((rule) => !base.has(identity(rule)));
    const removed = (published?.rules ?? []).filter((rule) => !next.has(identity(rule)));
    const changed = draft.filter((rule) => {
      const prev = base.get(identity(rule));
      return prev && (prev.action !== rule.action || prev.enabled !== rule.enabled || prev.position !== rule.position);
    });
    return { activeVersion, dirty, added, removed, changed };
  }

  add(input: unknown, actor: string) {
    const data = feedRouteRuleSchema.parse(input);
    const value = validateRuleValue(data.matcher, data.value);
    assertAllowedSharedRule(data.matcher, value);
    const key = identity({ matcher: data.matcher, value });
    if (this.draft().some((rule) => identity(rule) === key)) {
      throw new RulesError(409, "Правило с таким условием уже существует");
    }
    const id = crypto.randomUUID();
    const timestamp = nowIso();
    const position = this.draft().length;
    this.db.raw.query(`
      INSERT INTO draft_rules (id, position, action, matcher, value, enabled, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, position, data.action, data.matcher, value, data.enabled ? 1 : 0, timestamp, timestamp);
    this.db.audit(actor, "rules.add", "rule", id, { action: data.action, matcher: data.matcher, value, enabled: data.enabled });
    return this.state();
  }

  update(id: string, input: unknown, actor: string) {
    const existing = this.draft().find((rule) => rule.id === id);
    if (!existing) throw new RulesError(404, "Правило не найдено");
    const data = ruleUpdateSchema.parse(input);
    const matcher = data.matcher ?? existing.matcher;
    const value = validateRuleValue(matcher, data.value ?? existing.value);
    assertAllowedSharedRule(matcher, value);
    const key = identity({ matcher, value });
    if (this.draft().some((rule) => rule.id !== id && identity(rule) === key)) {
      throw new RulesError(409, "Правило с таким условием уже существует");
    }
    const next = {
      action: data.action ?? existing.action,
      matcher,
      value,
      enabled: data.enabled ?? existing.enabled,
      updated_at: nowIso(),
    };
    this.db.raw.query(`
      UPDATE draft_rules SET action = ?, matcher = ?, value = ?, enabled = ?, updated_at = ? WHERE id = ?
    `).run(next.action, next.matcher, next.value, next.enabled ? 1 : 0, next.updated_at, id);
    this.db.audit(actor, "rules.update", "rule", id, next);
    return this.state();
  }

  remove(id: string, actor: string) {
    const existing = this.draft().find((rule) => rule.id === id);
    if (!existing) throw new RulesError(404, "Правило не найдено");
    this.db.raw.transaction(() => {
      this.db.raw.query("DELETE FROM draft_rules WHERE id = ?").run(id);
      this.reindex();
    })();
    this.db.audit(actor, "rules.delete", "rule", id, existing);
    return this.state();
  }

  reorder(ids: string[], actor: string) {
    const current = this.draft();
    const expected = new Set(current.map((rule) => rule.id));
    if (ids.length !== current.length || new Set(ids).size !== current.length || ids.some((id) => !expected.has(id))) {
      throw new RulesError(400, "Список идентификаторов правил неполон");
    }
    this.db.raw.transaction(() => {
      this.db.raw.exec("UPDATE draft_rules SET position = position + 10000");
      const update = this.db.raw.query("UPDATE draft_rules SET position = ?, updated_at = ? WHERE id = ?");
      const ts = nowIso();
      ids.forEach((id, position) => update.run(position, ts, id));
    })();
    this.db.audit(actor, "rules.reorder", "rules", undefined, { count: ids.length });
    return this.state();
  }

  importRules(input: unknown, actor: string) {
    const parsed = z.object({
      mode: z.enum(["replace", "append"]).default("replace"),
      rules: z.array(feedRouteRuleSchema).max(10_000),
    }).parse(input);

    const validated: FeedRouteRule[] = [];
    const seen = new Set<string>(parsed.mode === "append" ? this.draft().map(identity) : []);
    for (const rule of parsed.rules) {
      const value = validateRuleValue(rule.matcher, rule.value);
      if (isSystemRule(rule.matcher, value)) continue;
      const key = identity({ matcher: rule.matcher, value });
      if (seen.has(key)) continue;
      seen.add(key);
      validated.push({ action: rule.action, matcher: rule.matcher, value, enabled: rule.enabled });
    }

    const ts = nowIso();
    this.db.raw.transaction(() => {
      let start = 0;
      if (parsed.mode === "replace") {
        this.db.raw.exec("DELETE FROM draft_rules");
      } else {
        start = this.draft().length;
      }
      const insert = this.db.raw.query(`
        INSERT INTO draft_rules (id, position, action, matcher, value, enabled, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      validated.forEach((rule, index) => {
        insert.run(crypto.randomUUID(), start + index, rule.action, rule.matcher, rule.value, rule.enabled ? 1 : 0, ts, ts);
      });
    })();
    this.db.audit(actor, "rules.import", "rules", undefined, { mode: parsed.mode, imported: validated.length });
    return this.state();
  }

  publish(note = "", actor: string) {
    const rules = this.draft();
    if (!rules.length) throw new RulesError(409, "Нельзя опубликовать пустой список правил");
    const seen = new Set<string>();
    for (const rule of rules) {
      const value = validateRuleValue(rule.matcher, rule.value);
      assertAllowedSharedRule(rule.matcher, value);
      const key = identity({ matcher: rule.matcher, value });
      if (seen.has(key)) throw new RulesError(409, `Дублирующееся правило: ${rule.matcher} ${value}`);
      seen.add(key);
    }
    const maxVersion = this.db.raw.query<{ version: number | null }, []>("SELECT MAX(version) AS version FROM revisions").get()?.version ?? 0;
    const version = maxVersion + 1;
    const id = crypto.randomUUID();
    const ts = nowIso();
    this.db.raw.transaction(() => {
      this.db.raw.query(`
        INSERT INTO revisions (id, version, rules_json, note, actor, created_at) VALUES (?, ?, ?, ?, ?, ?)
      `).run(id, version, JSON.stringify(rules), note.trim(), actor, ts);
      this.db.setSetting("active_version", version);
    })();
    this.db.audit(actor, "rules.publish", "revision", id, { version, count: rules.length, note: note.trim() });
    return this.state();
  }

  discard(actor: string) {
    const version = this.db.setting("active_version", 0);
    if (version <= 0) throw new RulesError(409, "Пока нет опубликованной ревизии");
    const target = this.revision(version);
    this.writeDraft(target.rules);
    this.db.audit(actor, "rules.discard", "rules", undefined, { version });
    return this.state();
  }

  rollback(version: number, actor: string) {
    const target = this.revision(version);
    this.writeDraft(target.rules);
    return this.publish(`Откат к ревизии №${version}`, actor);
  }

  feed(clientIp: string | null, tokenHeader?: string): { payload: RouteFeed; etag: string } {
    const bearer = /^Bearer ([^\s]+)$/i.exec(tokenHeader ?? "")?.[1];
    if (!bearer) throw new RulesError(401, "Требуется Bearer-токен чтения");
    const hash = hashToken(bearer);
    const token = this.db.raw.query<FeedTokenInfo, string>(
      "SELECT id, name, last_version, last_fetched_at, last_ip, created_at, revoked_at FROM feed_tokens WHERE token_hash = ? AND revoked_at IS NULL",
    ).get(hash);
    if (!token) throw new RulesError(401, "Недействительный или отозванный токен подписки");

    const version = this.db.setting("active_version", 0);
    if (version <= 0) throw new RulesError(404, "Правила ещё не опубликованы");
    const rev = this.revision(version);
    const payload: RouteFeed = {
      version: rev.version,
      publishedAt: rev.created_at,
      rules: rev.rules
        .filter((rule) => rule.enabled && !isSystemRule(rule.matcher, rule.value))
        .map(({ action, matcher, value, enabled }) => ({ action, matcher, value, enabled })),
    };
    const etag = `"${createHash("sha256").update(JSON.stringify(payload)).digest("hex")}"`;
    this.db.raw.query("UPDATE feed_tokens SET last_version = ?, last_fetched_at = ?, last_ip = ? WHERE id = ?")
      .run(rev.version, nowIso(), clientIp, token.id);
    return { payload, etag };
  }

  listFeedTokens(): FeedTokenInfo[] {
    return this.db.raw.query<FeedTokenInfo, []>(
      "SELECT id, name, last_version, last_fetched_at, last_ip, created_at, revoked_at FROM feed_tokens WHERE revoked_at IS NULL ORDER BY created_at DESC",
    ).all();
  }

  createFeedToken(name: string, actor: string) {
    const clean = z.string().trim().min(1).max(80).parse(name);
    const token = `rf_${newToken()}`;
    const id = crypto.randomUUID();
    this.db.raw.query(
      "INSERT INTO feed_tokens (id, name, token_hash, created_at) VALUES (?, ?, ?, ?)",
    ).run(id, clean, hashToken(token), nowIso());
    this.db.audit(actor, "feed_token.create", "feed_token", id, { name: clean });
    return { id, name: clean, token };
  }

  revokeFeedToken(id: string, actor: string) {
    const res = this.db.raw.query("UPDATE feed_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL").run(nowIso(), id);
    if (!res.changes) throw new RulesError(404, "Токен не найден");
    this.db.audit(actor, "feed_token.revoke", "feed_token", id);
    return { ok: true };
  }

  private revision(version: number) {
    const row = this.db.raw.query<RevisionRow, number>("SELECT * FROM revisions WHERE version = ?").get(version);
    if (!row) throw new RulesError(404, `Ревизия №${version} не найдена`);
    return { ...row, rules: JSON.parse(row.rules_json) as StoredRule[] };
  }

  private writeDraft(rules: StoredRule[]) {
    const ts = nowIso();
    this.db.raw.transaction(() => {
      this.db.raw.exec("DELETE FROM draft_rules");
      const insert = this.db.raw.query(`
        INSERT INTO draft_rules (id, position, action, matcher, value, enabled, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      rules.forEach((rule, position) => {
        insert.run(rule.id || crypto.randomUUID(), position, rule.action, rule.matcher, rule.value, rule.enabled ? 1 : 0, ts, ts);
      });
    })();
  }

  private reindex() {
    const rules = this.draft();
    this.db.raw.exec("UPDATE draft_rules SET position = position + 10000");
    const update = this.db.raw.query("UPDATE draft_rules SET position = ? WHERE id = ?");
    rules.forEach((rule, position) => update.run(position, rule.id));
  }
}

export function validateRuleValue(matcher: StoredRule["matcher"], raw: string): string {
  let value = raw.trim().toLowerCase();
  if (matcher === "SUFFIX" && value !== "*") value = value.replace(/^\./, "");
  if (matcher === "IP_CIDR") {
    const fam = isIP(value);
    if (fam) return `${value}/${fam === 4 ? 32 : 128}`;
    const [addr, rawPrefix, extra] = value.split("/");
    const family = isIP(addr ?? "");
    const prefix = Number(rawPrefix);
    if (extra !== undefined || !family || !rawPrefix || !/^\d{1,3}$/.test(rawPrefix) || prefix < 0 || prefix > (family === 4 ? 32 : 128)) {
      throw new RulesError(400, "Укажите IP-адрес или CIDR, например 192.0.2.1 или 2001:db8::/32");
    }
  }
  if (matcher === "DOMAIN" && !domainPattern.test(value)) {
    throw new RulesError(400, "Укажите полный домен, например example.com");
  }
  if (matcher === "SUFFIX" && value !== "*" && !suffixPattern.test(value)) {
    throw new RulesError(400, "Укажите доменный суффикс, например example.com или ru");
  }
  if ((matcher === "GEOSITE" || matcher === "GEOIP") && !/^[a-z0-9_@.!+-]{1,80}$/.test(value)) {
    throw new RulesError(400, "Укажите код GeoSite/GeoIP без префикса");
  }
  return value;
}

function isSystemRule(matcher: StoredRule["matcher"], value: string) {
  return (matcher === "SUFFIX" && value === "*") || (matcher === "IP_CIDR" && localNetworks.includes(value));
}

function assertAllowedSharedRule(matcher: StoredRule["matcher"], value: string) {
  if (isSystemRule(matcher, value)) {
    throw new RulesError(409, "Системные локальные сети и завершающее правило задаются на каждом сервере Outpost автоматически");
  }
}

function identity(rule: Pick<StoredRule, "matcher" | "value">) {
  let value = rule.value.trim().toLowerCase();
  if (rule.matcher === "SUFFIX" && value !== "*") value = value.replace(/^\./, "");
  return `${rule.matcher}\u0000${value}`;
}

function normalizeForDiff(rules: StoredRule[]) {
  return rules.map(({ action, matcher, value, enabled, position }) => ({ action, matcher, value, enabled: Boolean(enabled), position }));
}
