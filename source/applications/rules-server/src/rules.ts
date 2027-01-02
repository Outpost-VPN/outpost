import { createHash } from "node:crypto";
import { z } from "zod";
import {
  feedRouteRuleSchema,
  isSystemRouteRule,
  routeRuleIdentity,
  RouteRuleValidationError,
  validateRouteRuleValue,
  type RouteFeed,
} from "@outpost/shared/route-subscription";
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
  group: string;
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

const maxRulesCount = 10_000;

const ruleInputSchema = feedRouteRuleSchema.extend({
  group: z.string().trim().max(80).optional(),
});
const ruleUpdateSchema = ruleInputSchema.partial();

type RawRuleRow = {
  id: string;
  position: number;
  action: StoredRule["action"];
  matcher: StoredRule["matcher"];
  value: string;
  group_name: string;
  enabled: number;
  created_at: string;
  updated_at: string;
};

export const defaultGroupOrder = [
  "Реклама",
  "Российские домены и IP",
  "Банки (Сбер, Т-Банк)",
  "Яндекс",
  "VK и соцсети",
  "Маркетплейсы и сервисы",
  "Кинопаб",
  "Китайские сервисы и AI",
  "Служебные сети и IP",
  "Шрифты и утилиты",
  "Другое",
] as const;

export function suggestGroup(rule: Pick<StoredRule, "action" | "matcher" | "value">): string {
  const v = rule.value.toLowerCase();
  if (rule.action === "BLOCK" || v.includes("ads")) return "Реклама";
  if (rule.matcher === "GEOSITE" && (v === "tld-ru" || v === "category-ru")) return "Российские домены и IP";
  if (rule.matcher === "GEOIP" && v === "ru") return "Российские домены и IP";
  if (v === "ru" || v === "xn--p1ai" || v === "mos-gorsud.co") return "Российские домены и IP";
  if (rule.matcher === "IP_CIDR") return v === "203.107.1.1/32" ? "Китайские сервисы и AI" : "Служебные сети и IP";
  if (v.includes("yandex") || v.includes("ya.ru") || v.includes("yastatic") || v.includes("yadi.sk") || v.includes("kinopoisk")) return "Яндекс";
  if (v.includes("sber") || v.includes("t-bank") || v.includes("tbank") || v.includes("tinkoff")) return "Банки (Сбер, Т-Банк)";
  if (v === "vk.com" || v === "vk.me" || v.startsWith("vk-") || v.startsWith("vkuser") || v === "userapi.com" || v === "mycdn.me") return "VK и соцсети";
  if (v.startsWith("wb") || v.includes("ozon") || v.includes("avito") || v.includes("2gis") || v.includes("edna.io")) return "Маркетплейсы и сервисы";
  if (
    v.startsWith("kino.") || v.startsWith("kinopub") || v === "kpdl.link" || v === "alador.space" ||
    v === "support-kp.com" || v.includes("cdn-service") || v.includes("cdn2cdn") || v.includes("cdn2site") ||
    v === "pushbr.com" || v.includes("smarttvcdn") || v === "cdntogo.net" || v === "m.staticpop.net" ||
    v === "vjs.zencdn.net" || v === "cdn.jsdelivr.net"
  ) return "Кинопаб";
  if (
    v.includes("qwen") || v.includes("tongyi") || v.includes("ali") || v.includes("taobao") ||
    v.includes("tmall") || v.includes("1688") || v.includes("antgroup") || v.includes("deepseek") ||
    v.includes("kimi") || v.includes("moonshot") || v.includes("bigmodel") || v.includes("zhipuai") ||
    v.includes("chatglm") || v.includes("glm.ai") || v === "z.ai"
  ) return "Китайские сервисы и AI";
  if (v.includes("fonts.g") || v.includes("ipify") || v.includes("ifconfig") || v.includes("checkip") || v === "ovh") return "Шрифты и утилиты";
  return "Другое";
}

function mapRow(row: RawRuleRow): StoredRule {
  return {
    id: row.id,
    position: row.position,
    action: row.action,
    matcher: row.matcher,
    value: row.value,
    group: row.group_name || "",
    enabled: Boolean(row.enabled),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export class RulesStore {
  constructor(private db: RulesDatabase) {}

  state() {
    const draft = this.draft();
    const version = this.db.setting("active_version", 0);
    const published = version > 0 ? this.revision(version) : null;
    const dirty = published
      ? JSON.stringify(normalizeForDiff(draft)) !== JSON.stringify(normalizeForDiff(published.rules))
      : draft.length > 0;
    const groups = [...new Set(draft.map((rule) => rule.group || "Другое"))];
    return { activeVersion: version, dirty, draft, published, groups };
  }

  draft(): StoredRule[] {
    return this.db.raw
      .query<RawRuleRow, []>("SELECT * FROM draft_rules ORDER BY position")
      .all()
      .map(mapRow);
  }

  revisions() {
    return this.db.raw
      .query<{ id: string; version: number; note: string; actor: string; created_at: string; rulesCount: number }, []>(
        "SELECT id, version, note, actor, created_at, json_array_length(rules_json) AS rulesCount FROM revisions ORDER BY version DESC LIMIT 50",
      )
      .all();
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
    const data = ruleInputSchema.parse(input);
    const value = validateRuleValue(data.matcher, data.value);
    assertAllowedSharedRule(data.matcher, value);
    const current = this.draft();
    if (current.length >= maxRulesCount) {
      throw new RulesError(400, `Превышен лимит правил (${maxRulesCount})`);
    }
    const key = identity({ matcher: data.matcher, value });
    if (current.some((rule) => identity(rule) === key)) {
      throw new RulesError(409, "Правило с таким условием уже существует");
    }
    const id = crypto.randomUUID();
    const timestamp = nowIso();
    const group = data.group || suggestGroup({ action: data.action, matcher: data.matcher, value });
    const displayGroup = group || "Другое";
    let insertAt = current.length;
    for (let i = current.length - 1; i >= 0; i--) {
      if ((current[i]!.group || "Другое") === displayGroup) {
        insertAt = i + 1;
        break;
      }
    }
    this.db.raw.transaction(() => {
      if (insertAt < current.length) {
        const update = this.db.raw.query("UPDATE draft_rules SET position = ? WHERE id = ?");
        for (let i = current.length - 1; i >= insertAt; i--) {
          update.run(i + 1, current[i]!.id);
        }
      }
      this.db.raw.query(`
        INSERT INTO draft_rules (id, position, action, matcher, value, group_name, enabled, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(id, insertAt, data.action, data.matcher, value, group, data.enabled ? 1 : 0, timestamp, timestamp);
    }).immediate();
    this.db.audit(actor, "rules.add", "rule", id, { action: data.action, matcher: data.matcher, value, group, enabled: data.enabled });
    return this.state();
  }

  update(id: string, input: unknown, actor: string) {
    const current = this.draft();
    const existing = current.find((rule) => rule.id === id);
    if (!existing) throw new RulesError(404, "Правило не найдено");
    const data = ruleUpdateSchema.parse(input);
    const matcher = data.matcher ?? existing.matcher;
    const value = validateRuleValue(matcher, data.value ?? existing.value);
    assertAllowedSharedRule(matcher, value);
    const key = identity({ matcher, value });
    if (current.some((rule) => rule.id !== id && identity(rule) === key)) {
      throw new RulesError(409, "Правило с таким условием уже существует");
    }
    const next = {
      action: data.action ?? existing.action,
      matcher,
      value,
      group: data.group !== undefined ? data.group : existing.group,
      enabled: data.enabled ?? existing.enabled,
      updated_at: nowIso(),
    };
    const prevDisplayGroup = existing.group || "Другое";
    const nextDisplayGroup = next.group || "Другое";
    this.db.raw.transaction(() => {
      this.db.raw.query(`
        UPDATE draft_rules SET action = ?, matcher = ?, value = ?, group_name = ?, enabled = ?, updated_at = ? WHERE id = ?
      `).run(next.action, next.matcher, next.value, next.group, next.enabled ? 1 : 0, next.updated_at, id);
      if (nextDisplayGroup !== prevDisplayGroup) {
        const others = current.filter((rule) => rule.id !== id);
        let insertAt = others.length;
        for (let i = others.length - 1; i >= 0; i--) {
          if ((others[i]!.group || "Другое") === nextDisplayGroup) {
            insertAt = i + 1;
            break;
          }
        }
        const orderedIds = [...others.slice(0, insertAt).map((r) => r.id), id, ...others.slice(insertAt).map((r) => r.id)];
        this.db.raw.exec("UPDATE draft_rules SET position = position + 10000");
        const move = this.db.raw.query("UPDATE draft_rules SET position = ? WHERE id = ?");
        orderedIds.forEach((ruleId, position) => move.run(position, ruleId));
      }
    }).immediate();
    this.db.audit(actor, "rules.update", "rule", id, next);
    return this.state();
  }

  remove(id: string, actor: string) {
    const existing = this.draft().find((rule) => rule.id === id);
    if (!existing) throw new RulesError(404, "Правило не найдено");
    this.db.raw.transaction(() => {
      this.db.raw.query("DELETE FROM draft_rules WHERE id = ?").run(id);
      this.reindex();
    }).immediate();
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
    }).immediate();
    this.db.audit(actor, "rules.reorder", "rules", undefined, { count: ids.length });
    return this.state();
  }

  renameGroup(from: string, to: string, actor: string) {
    const src = z.string().trim().min(1).max(80).parse(from);
    const dst = z.string().trim().min(1).max(80).parse(to);
    const ts = nowIso();
    const prev = this.state();
    const wasClean = prev.activeVersion > 0 && !prev.dirty;
    const changes = this.db.raw.transaction(() => {
      const res = this.db.raw
        .query("UPDATE draft_rules SET group_name = ?, updated_at = ? WHERE group_name = ? OR (? = 'Другое' AND group_name = '')")
        .run(dst, ts, src, src);
      if (res.changes > 0) {
        const reordered = this.regroupInTx(ts);
        if (!reordered && wasClean) {
          this.syncRevisionGroups(prev.activeVersion);
        }
      }
      return res.changes;
    }).immediate();
    this.db.audit(actor, "rules.group_rename", "group", src, { to: dst, count: changes });
    return this.state();
  }

  autoGroup(actor: string) {
    const ts = nowIso();
    const prev = this.state();
    const wasClean = prev.activeVersion > 0 && !prev.dirty;
    const rows = prev.draft;
    let changed = 0;
    this.db.raw.transaction(() => {
      const update = this.db.raw.query("UPDATE draft_rules SET group_name = ?, updated_at = ? WHERE id = ?");
      for (const rule of rows) {
        const next = suggestGroup(rule);
        if (next !== rule.group) {
          update.run(next, ts, rule.id);
          changed++;
        }
      }
      if (changed > 0) {
        const reordered = this.regroupInTx(ts);
        if (!reordered && wasClean) {
          this.syncRevisionGroups(prev.activeVersion);
        }
      }
    }).immediate();
    this.db.audit(actor, "rules.auto_group", "rules", undefined, { changed });
    return this.state();
  }

  importRules(input: unknown, actor: string) {
    const parsed = z.object({
      mode: z.enum(["replace", "append"]).default("replace"),
      rules: z.array(ruleInputSchema).max(10_000),
    }).parse(input);

    const validated: Array<Required<Pick<StoredRule, "action" | "matcher" | "value" | "group" | "enabled">>> = [];
    const seen = new Set<string>(parsed.mode === "append" ? this.draft().map(identity) : []);
    for (const rule of parsed.rules) {
      const value = validateRuleValue(rule.matcher, rule.value);
      if (isSystemRule(rule.matcher, value)) continue;
      const key = identity({ matcher: rule.matcher, value });
      if (seen.has(key)) continue;
      seen.add(key);
      const group = rule.group || suggestGroup({ action: rule.action, matcher: rule.matcher, value });
      validated.push({ action: rule.action, matcher: rule.matcher, value, group, enabled: Boolean(rule.enabled) });
    }

    if (parsed.mode === "replace" && validated.length === 0) {
      throw new RulesError(400, "Импортируемый список не содержит допустимых правил");
    }
    const existingCount = parsed.mode === "append" ? this.draft().length : 0;
    if (existingCount + validated.length > maxRulesCount) {
      throw new RulesError(400, `Превышен лимит правил (${maxRulesCount})`);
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
        INSERT INTO draft_rules (id, position, action, matcher, value, group_name, enabled, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      validated.forEach((rule, index) => {
        insert.run(crypto.randomUUID(), start + index, rule.action, rule.matcher, rule.value, rule.group, rule.enabled ? 1 : 0, ts, ts);
      });
      if (parsed.mode === "append" && validated.length > 0) {
        this.regroupInTx();
      }
    }).immediate();
    this.db.audit(actor, "rules.import", "rules", undefined, { mode: parsed.mode, imported: validated.length });
    return this.state();
  }

  publish(note = "", actor: string, replacement?: StoredRule[]) {
    const rules = replacement ?? this.draft();
    if (!rules.length) throw new RulesError(409, "Нельзя опубликовать пустой список правил");
    if (rules.length > maxRulesCount) throw new RulesError(400, `Превышен лимит правил (${maxRulesCount})`);
    const seen = new Set<string>();
    for (const rule of rules) {
      const value = validateRuleValue(rule.matcher, rule.value);
      assertAllowedSharedRule(rule.matcher, value);
      const key = identity({ matcher: rule.matcher, value });
      if (seen.has(key)) throw new RulesError(409, `Дублирующееся правило: ${rule.matcher} ${value}`);
      seen.add(key);
    }
    const id = crypto.randomUUID();
    const ts = nowIso();
    const version = this.db.raw.transaction(() => {
      if (replacement) this.writeDraftRows(replacement, ts);
      const maxVersion = this.db.raw.query<{ version: number | null }, []>("SELECT MAX(version) AS version FROM revisions").get()?.version ?? 0;
      const nextVersion = maxVersion + 1;
      this.db.raw.query(`
        INSERT INTO revisions (id, version, rules_json, note, actor, created_at) VALUES (?, ?, ?, ?, ?, ?)
      `).run(id, nextVersion, JSON.stringify(rules), note.trim(), actor, ts);
      this.db.setSetting("active_version", nextVersion);
      return nextVersion;
    }).immediate();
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
    return this.publish(`Откат к ревизии №${version}`, actor, target.rules);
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
    const parsed = JSON.parse(row.rules_json) as Array<Partial<StoredRule> & Pick<StoredRule, "id" | "position" | "action" | "matcher" | "value" | "enabled" | "created_at" | "updated_at">>;
    return {
      ...row,
      rules: parsed.map((rule) => ({ ...rule, group: rule.group || "" })),
    };
  }

  private writeDraft(rules: StoredRule[]) {
    const ts = nowIso();
    this.db.raw.transaction(() => {
      this.writeDraftRows(rules, ts);
    }).immediate();
  }

  private writeDraftRows(rules: StoredRule[], ts: string) {
    this.db.raw.exec("DELETE FROM draft_rules");
    const insert = this.db.raw.query(`
      INSERT INTO draft_rules (id, position, action, matcher, value, group_name, enabled, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    rules.forEach((rule, position) => {
      insert.run(rule.id || crypto.randomUUID(), position, rule.action, rule.matcher, rule.value, rule.group || suggestGroup(rule), rule.enabled ? 1 : 0, ts, ts);
    });
  }

  private regroupInTx(ts?: string): boolean {
    const rows = this.draft();
    const byGroup = new Map<string, StoredRule[]>();
    for (const row of rows) {
      const g = row.group || "Другое";
      let list = byGroup.get(g);
      if (!list) {
        list = [];
        byGroup.set(g, list);
      }
      list.push(row);
    }
    const ordered: StoredRule[] = [];
    for (const list of byGroup.values()) {
      for (const row of list) ordered.push(row);
    }
    let changed = false;
    for (let i = 0; i < ordered.length; i++) {
      if (ordered[i]!.id !== rows[i]!.id || ordered[i]!.position !== i) {
        changed = true;
        break;
      }
    }
    if (!changed) return false;
    this.db.raw.exec("UPDATE draft_rules SET position = position + 10000");
    if (ts) {
      const move = this.db.raw.query("UPDATE draft_rules SET position = ?, updated_at = ? WHERE id = ?");
      ordered.forEach((rule, position) => move.run(position, ts, rule.id));
    } else {
      const move = this.db.raw.query("UPDATE draft_rules SET position = ? WHERE id = ?");
      ordered.forEach((rule, position) => move.run(position, rule.id));
    }
    return true;
  }

  private syncRevisionGroups(version: number) {
    const row = this.db.raw.query<RevisionRow, number>("SELECT * FROM revisions WHERE version = ?").get(version);
    if (!row) return;
    const draft = this.draft();
    const byId = new Map(draft.map((rule) => [rule.id, rule.group]));
    const byKey = new Map(draft.map((rule) => [identity(rule), rule.group]));
    const parsed = JSON.parse(row.rules_json) as Array<StoredRule & { group?: string }>;
    const updated = parsed.map((rule) => ({
      ...rule,
      group: byId.get(rule.id) ?? byKey.get(identity(rule)) ?? rule.group ?? "",
    }));
    this.db.raw.query("UPDATE revisions SET rules_json = ? WHERE version = ?").run(JSON.stringify(updated), version);
  }

  private reindex() {
    const rules = this.draft();
    this.db.raw.exec("UPDATE draft_rules SET position = position + 10000");
    const update = this.db.raw.query("UPDATE draft_rules SET position = ? WHERE id = ?");
    rules.forEach((rule, position) => update.run(position, rule.id));
  }
}

export function validateRuleValue(matcher: StoredRule["matcher"], raw: string): string {
  try {
    return validateRouteRuleValue(matcher, raw);
  } catch (error) {
    if (error instanceof RouteRuleValidationError) {
      throw new RulesError(400, error.message);
    }
    throw error;
  }
}

function isSystemRule(matcher: StoredRule["matcher"], value: string) {
  return isSystemRouteRule(matcher, value);
}

function assertAllowedSharedRule(matcher: StoredRule["matcher"], value: string) {
  if (isSystemRule(matcher, value)) {
    throw new RulesError(409, "Системные локальные сети и завершающее правило задаются на каждом сервере Outpost автоматически");
  }
}

function identity(rule: Pick<StoredRule, "matcher" | "value">) {
  return routeRuleIdentity(rule);
}

// Note: group is purely visual metadata on the Rules Server; Outpost feed order/content depends only on action/matcher/value/enabled/position.
function normalizeForDiff(rules: StoredRule[]) {
  return rules.map(({ action, matcher, value, enabled, position }) => ({ action, matcher, value, enabled: Boolean(enabled), position }));
}
