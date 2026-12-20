import { z } from "zod";
import {
  isValidSubscriptionUrl,
  routeFeedSchema,
  routeSubscriptionConfigSchema,
  type FeedRouteRule,
  type RouteSubscriptionStatus,
  type RouteSubscriptionSummary,
} from "@outpost/shared/route-subscription";
import type { OutpostDatabase } from "../db/database";
import { now } from "../db/database";
import { ServiceError } from "../errors";
import type { RouteRule } from "../models";
import { JournalService } from "../observability/journal";

type StoredConfig = {
  enabled: boolean;
  url: string;
  token: string;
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
  private refreshing: Promise<RouteSubscriptionState> | null = null;

  constructor(
    private db: OutpostDatabase,
    private journal: JournalService,
    private rulesets: RuleSetValidator | undefined,
    private deps: Dependencies,
  ) {
    this.fetcher = deps.fetch ?? globalThis.fetch;
  }

  config(): StoredConfig {
    return { ...emptyConfig, ...this.db.setting<Partial<StoredConfig>>(configKey, {}) };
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
    const token = parsed.token === undefined ? prev.token : parsed.token;
    const next: StoredConfig = {
      enabled: parsed.enabled,
      url: parsed.url,
      token,
      intervalMinutes: parsed.intervalMinutes,
    };
    this.db.setSetting(configKey, next);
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
    this.refreshing = this.pull(cfg, cached, actor).finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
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

  private async pull(cfg: StoredConfig, cached: StoredCache, actor: string): Promise<RouteSubscriptionState> {
    const checkedAt = now();
    const headers: Record<string, string> = { accept: "application/json" };
    if (cfg.token) headers.authorization = `Bearer ${cfg.token}`;
    if (cached.etag) headers["if-none-match"] = cached.etag;

    try {
      const response = await this.fetcher(cfg.url, {
        headers,
        signal: AbortSignal.timeout(15_000),
      });
      if (response.status === 304) {
        this.db.setSetting(cacheKey, { ...cached, status: cached.rules.length ? "ready" : cached.status, checkedAt, lastError: null });
        return this.state();
      }
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const payload = routeFeedSchema.parse(await response.json());
      const normalized = this.deps.validate(payload.rules);
      this.rulesets?.assert(normalized);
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
