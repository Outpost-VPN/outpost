import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { z } from "zod";
import { publicAddress } from "@outpost/diagnostics/probes";
import {
  isValidSubscriptionUrl,
  routeFeedSchema,
  routeSubscriptionConfigSchema,
  type FeedRouteRule,
  type RouteSubscriptionStatus,
  type RouteSubscriptionSummary,
} from "@outpost/shared/route-subscription";
import { config } from "../config";
import type { OutpostDatabase } from "../db/database";
import { now } from "../db/database";
import { ServiceError } from "../errors";
import type { RouteRule } from "../models";
import { JournalService } from "../observability/journal";
import { decryptSecret, encryptSecret, type SecretBox } from "../security";

type StoredConfig = {
  enabled: boolean;
  url: string;
  token: string;
  tokenEncrypted?: SecretBox;
  intervalMinutes: number;
};

type StoredCache = {
  status: RouteSubscriptionStatus;
  remoteVersion: number | null;
  remotePublishedAt: string | null;
  etag: string | null;
  checkedAt: string | null;
  updatedAt: string | null;
  lastError: string | null;
  rules: RouteRule[];
};

type RuleSetValidator = {
  assert(rules: Array<Pick<RouteRule, "matcher" | "value" | "enabled">>): void;
};

type Dependencies = {
  fetch?: typeof globalThis.fetch;
  validate: (rules: FeedRouteRule[]) => RouteRule[];
  localRules: () => RouteRule[];
};

const configKey = "route_subscription_config";
const cacheKey = "route_subscription_cache";
const localNetworks = ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"];

const emptyConfig: StoredConfig = {
  enabled: false,
  url: "",
  token: "",
  intervalMinutes: 30,
};

const emptyCache: StoredCache = {
  status: "idle",
  remoteVersion: null,
  remotePublishedAt: null,
  etag: null,
  checkedAt: null,
  updatedAt: null,
  lastError: null,
  rules: [],
};

export interface RouteSubscriptionState extends RouteSubscriptionSummary {
  rules: Array<RouteRule & { overridden: boolean }>;
}

export class RouteSubscriptionService {
  private readonly fetcher: typeof globalThis.fetch;
  private readonly customFetch: boolean;
  private refreshing: Promise<RouteSubscriptionState> | null = null;
  private generation = 0;
  private controller: AbortController | null = null;

  constructor(
    private db: OutpostDatabase,
    private journal: JournalService,
    private rulesets: RuleSetValidator | undefined,
    private deps: Dependencies,
  ) {
    this.customFetch = Boolean(deps.fetch);
    this.fetcher = deps.fetch ?? globalThis.fetch;
  }

  config(): StoredConfig {
    const raw = { ...emptyConfig, ...this.db.setting<Partial<StoredConfig>>(configKey, {}) };
    let token = raw.token;
    if (raw.tokenEncrypted) {
      try {
        token = decryptSecret(raw.tokenEncrypted);
      } catch {
        token = "";
      }
    }
    return { enabled: raw.enabled, url: raw.url, token, intervalMinutes: raw.intervalMinutes };
  }

  cache(): StoredCache {
    return { ...emptyCache, ...this.db.setting<Partial<StoredCache>>(cacheKey, {}) };
  }

  summary(localRules?: RouteRule[]): RouteSubscriptionSummary {
    const cfg = this.config();
    const cached = this.cache();
    const base = localRules ?? this.deps.localRules();
    const stats = this.stats(base, cached.rules, cfg.enabled);
    return {
      enabled: cfg.enabled,
      url: cfg.url,
      hasToken: Boolean(cfg.token),
      intervalMinutes: cfg.intervalMinutes,
      status: cached.status,
      remoteVersion: cached.remoteVersion,
      remotePublishedAt: cached.remotePublishedAt,
      checkedAt: cached.checkedAt,
      updatedAt: cached.updatedAt,
      lastError: cached.lastError,
      rulesCount: cached.rules.length,
      appliedCount: stats.applied,
      overriddenCount: stats.overridden,
    };
  }

  state(localRules?: RouteRule[]): RouteSubscriptionState {
    const cfg = this.config();
    const cached = this.cache();
    const base = localRules ?? this.deps.localRules();
    const localIds = new Set(base.map((rule) => identity(rule)));
    return {
      ...this.summary(base),
      rules: cached.rules.map((rule) => ({
        ...rule,
        overridden: cfg.enabled && localIds.has(identity(rule)),
      })),
    };
  }

  async configure(input: unknown, actor = "owner"): Promise<RouteSubscriptionState> {
    const parsed = routeSubscriptionConfigSchema.parse(input);
    const prev = this.config();
    const urlChanged = parsed.url !== prev.url;
    const token = parsed.token !== undefined ? parsed.token : urlChanged ? "" : prev.token;
    const next: StoredConfig = {
      enabled: parsed.enabled,
      url: parsed.url,
      token,
      intervalMinutes: parsed.intervalMinutes,
    };
    this.generation += 1;
    this.controller?.abort();
    this.controller = null;
    this.refreshing = null;
    this.db.raw.transaction(() => {
      this.db.setSetting(configKey, {
        enabled: next.enabled,
        url: next.url,
        token: "",
        ...(next.token ? { tokenEncrypted: encryptSecret(next.token) } : {}),
        intervalMinutes: next.intervalMinutes,
      });
      if (urlChanged) {
        this.db.setSetting(cacheKey, emptyCache);
      }
      this.db.audit({
        actor,
        action: "routes.subscription_update",
        resource: "route_subscription",
        before: { enabled: prev.enabled, url: prev.url, hasToken: Boolean(prev.token), intervalMinutes: prev.intervalMinutes },
        after: { enabled: next.enabled, url: next.url, hasToken: Boolean(next.token), intervalMinutes: next.intervalMinutes },
      });
    })();
    if (next.enabled && next.url && (urlChanged || !prev.enabled || parsed.token !== undefined)) {
      return this.refresh(true, actor);
    }
    return this.state();
  }

  async refresh(force = false, actor = "system:route-subscription"): Promise<RouteSubscriptionState> {
    const cfg = this.config();
    if (!cfg.enabled || !cfg.url) return this.state();
    if (!isValidSubscriptionUrl(cfg.url)) {
      throw new ServiceError(400, "Укажите HTTPS-адрес подписки на правила", undefined, "route.subscription_url_invalid");
    }
    const cached = this.cache();
    if (!force && cached.checkedAt) {
      const elapsed = Date.now() - Date.parse(cached.checkedAt);
      if (Number.isFinite(elapsed) && elapsed < cfg.intervalMinutes * 60 * 1_000) {
        return this.state();
      }
    }
    if (this.refreshing) return this.refreshing;
    const gen = this.generation;
    const controller = new AbortController();
    this.controller = controller;
    const task = this.pull(cfg, cached, actor, gen, controller.signal).finally(() => {
      if (this.refreshing === task) this.refreshing = null;
      if (this.controller === controller) this.controller = null;
    });
    this.refreshing = task;
    return task;
  }

  merge(localRules: RouteRule[]): RouteRule[] {
    const cfg = this.config();
    const cached = this.cache();
    if (!cfg.enabled || cached.rules.length === 0) return localRules;
    const locals = localRules.filter((rule) => isLocalNetwork(rule));
    const catchAll = localRules.filter((rule) => isTerminal(rule));
    const localUser = localRules.filter((rule) => !isLocalNetwork(rule) && !isTerminal(rule));
    const seen = new Set([...locals, ...localUser].map((rule) => identity(rule)));
    const subscribed: RouteRule[] = [];
    for (const rule of cached.rules) {
      if (!rule.enabled || isLocalNetwork(rule) || isTerminal(rule)) continue;
      const key = identity(rule);
      if (seen.has(key)) continue;
      seen.add(key);
      subscribed.push({ ...rule, source: "subscription", locked: true });
    }
    return [...locals, ...localUser, ...subscribed, ...catchAll].map((rule, position) => ({
      ...rule,
      position,
    }));
  }

  private async pull(
    cfg: StoredConfig,
    cached: StoredCache,
    actor: string,
    generation: number,
    abortSignal: AbortSignal,
  ): Promise<RouteSubscriptionState> {
    const checkedAt = now();
    const headers: Record<string, string> = { accept: "application/json" };
    if (cfg.token) headers.authorization = `Bearer ${cfg.token}`;
    if (cached.etag) headers["if-none-match"] = cached.etag;

    try {
      await assertSafeFeedUrl(cfg.url, this.customFetch);
      const response = await this.fetcher(cfg.url, {
        headers,
        redirect: "error",
        signal: AbortSignal.any([abortSignal, AbortSignal.timeout(15_000)]),
      });
      if (generation !== this.generation) return this.state();
      if (response.status === 304) {
        this.db.setSetting(cacheKey, { ...cached, status: cached.rules.length ? "ready" : cached.status, checkedAt, lastError: null });
        return this.state();
      }
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const rawJson = await readBoundedJson(response, 4 * 1024 * 1024);
      if (generation !== this.generation) return this.state();
      const payload = routeFeedSchema.parse(rawJson);
      const normalized = this.deps.validate(payload.rules);
      this.rulesets?.assert(normalized);
      if (generation !== this.generation) return this.state();
      const etag = response.headers.get("etag");
      const nextCache: StoredCache = {
        status: "ready",
        remoteVersion: payload.version,
        remotePublishedAt: payload.publishedAt,
        etag: etag || null,
        checkedAt,
        updatedAt: checkedAt,
        lastError: null,
        rules: normalized,
      };
      this.db.setSetting(cacheKey, nextCache);
      this.db.audit({
        actor,
        action: "routes.subscription_synced",
        resource: "route_subscription",
        after: { remoteVersion: payload.version, rulesCount: normalized.length, publishedAt: payload.publishedAt },
      });
      if (cached.remoteVersion !== payload.version) {
        this.journal.record("routes.subscription_synced", {
          source: "route_subscription",
          actor,
          data: { version: payload.version, previousVersion: cached.remoteVersion, rulesCount: normalized.length },
        });
      }
      return this.state();
    } catch (error) {
      if (generation !== this.generation) return this.state();
      const message = error instanceof z.ZodError
        ? "Некорректный формат ответа сервера правил"
        : error instanceof Error
          ? error.message.slice(0, 240)
          : String(error).slice(0, 240);
      this.db.setSetting(cacheKey, {
        ...cached,
        status: "error",
        checkedAt,
        lastError: message,
      });
      this.db.audit({
        actor,
        action: "routes.subscription_failed",
        resource: "route_subscription",
        after: { error: message },
      });
      return this.state();
    }
  }

  private stats(localRules: RouteRule[], remoteRules: RouteRule[], enabled: boolean) {
    if (!enabled || !remoteRules.length) return { applied: 0, overridden: 0 };
    const seen = new Set(localRules.map((rule) => identity(rule)));
    let applied = 0;
    let overridden = 0;
    for (const rule of remoteRules) {
      if (!rule.enabled || isLocalNetwork(rule) || isTerminal(rule)) continue;
      if (seen.has(identity(rule))) overridden++;
      else applied++;
    }
    return { applied, overridden };
  }
}

function isLocalNetwork(rule: Pick<RouteRule, "source" | "matcher" | "value">) {
  return rule.matcher === "IP_CIDR" && localNetworks.includes(rule.value);
}

function isTerminal(rule: Pick<RouteRule, "matcher" | "value">) {
  return rule.matcher === "SUFFIX" && rule.value === "*";
}

function identity(rule: Pick<RouteRule, "matcher" | "value">) {
  let value = rule.value.trim().toLowerCase();
  if (rule.matcher === "SUFFIX" && value !== "*") value = value.replace(/^\./, "");
  return `${rule.matcher}\u0000${value}`;
}

async function assertSafeFeedUrl(rawUrl: string, customFetch: boolean) {
  const parsed = new URL(rawUrl);
  const host = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  const allowLocal = !config.production || config.demo;
  const isLoopbackName = host === "localhost" || host === "127.0.0.1" || host === "::1";
  if (parsed.protocol === "http:") {
    if (!allowLocal || !isLoopbackName) throw new Error("Адрес сервера правил должен использовать HTTPS");
    return;
  }
  if (parsed.protocol !== "https:") throw new Error("Адрес сервера правил должен использовать HTTPS");
  if (isLoopbackName) {
    if (!allowLocal) throw new Error("Внутренние адреса не допускаются для подписки на правила");
    return;
  }
  if (host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("Внутренние адреса не допускаются для подписки на правила");
  }
  if (isIP(host)) {
    if (!publicAddress(host)) throw new Error("Внутренние адреса не допускаются для подписки на правила");
    return;
  }
  if (customFetch) return;
  const resolved = await lookup(host, { all: true });
  if (!resolved.length || resolved.some((entry) => !publicAddress(entry.address))) {
    throw new Error("Адрес сервера правил указывает на недопустимый IP");
  }
}

async function readBoundedJson(response: Response, maxBytes: number): Promise<unknown> {
  const contentLength = Number(response.headers.get("content-length") ?? "");
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new Error("Размер ответа сервера правил превышает 4 МБ");
  }
  if (!response.body) {
    const text = await response.text();
    if (Buffer.byteLength(text, "utf8") > maxBytes) throw new Error("Размер ответа сервера правил превышает 4 МБ");
    return JSON.parse(text);
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error("Размер ответа сервера правил превышает 4 МБ");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
