import { lookup } from "node:dns/promises";
import type { IncomingHttpHeaders } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { z } from "zod";
import { publicAddress } from "@outpost/shared/diagnostics";
import {
  isSystemRouteRule,
  isValidSubscriptionUrl,
  localNetworks,
  routeFeedSchema,
  routeRuleIdentity,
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
import { JournalService } from "../journal/journal";
import { decryptSecret, encryptSecret, type SecretBox } from "../security";

type StoredConfig = {
  enabled: boolean;
  url: string;
  token: string;
  tokenEncrypted?: SecretBox;
  tokenError?: string;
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
  prepare(rules: RouteRule[]): () => void;
};

type Dependencies = {
  fetch?: typeof globalThis.fetch;
  validate: (rules: FeedRouteRule[]) => RouteRule[];
  localRules: () => RouteRule[];
};

const configKey = "route_subscription_config";
const cacheKey = "route_subscription_cache";
const maxFeedBytes = 4 * 1024 * 1024;
const errorRetryMinutes = 5;
const dnsTimeoutMs = 5_000;
const fetchTimeoutMs = 15_000;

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
    let tokenError: string | undefined;
    if (raw.tokenEncrypted) {
      try {
        token = decryptSecret(raw.tokenEncrypted);
      } catch {
        token = "";
        tokenError = "Не удалось расшифровать сохранённый токен подписки — укажите токен заново";
      }
    }
    return {
      enabled: raw.enabled,
      url: raw.url,
      token,
      intervalMinutes: raw.intervalMinutes,
      ...(tokenError ? { tokenError } : {}),
    };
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
      status: cfg.tokenError ? "error" : cached.status,
      remoteVersion: cached.remoteVersion,
      remotePublishedAt: cached.remotePublishedAt,
      checkedAt: cached.checkedAt,
      updatedAt: cached.updatedAt,
      lastError: cfg.tokenError ?? cached.lastError,
      rulesCount: cached.rules.length,
      appliedCount: stats.applied,
      overriddenCount: stats.overridden,
    };
  }

  state(localRules?: RouteRule[]): RouteSubscriptionState {
    const cfg = this.config();
    const cached = this.cache();
    const base = localRules ?? this.deps.localRules();
    const localIds = new Set(base.filter((rule) => Boolean(rule.enabled)).map((rule) => identity(rule)));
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
    const allowLocal = !config.production || config.demo;
    if (!isValidSubscriptionUrl(parsed.url, { allowLocal })) {
      throw new ServiceError(400, "Укажите HTTPS-адрес подписки на правила", undefined, "route.subscription_url_invalid");
    }
    const prevRaw = { ...emptyConfig, ...this.db.setting<Partial<StoredConfig>>(configKey, {}) };
    const prev = this.config();
    const urlChanged = parsed.url !== prev.url;
    const preserveUnreadableToken = parsed.token === undefined && !urlChanged && Boolean(prev.tokenError) && Boolean(prevRaw.tokenEncrypted);
    const token = parsed.token !== undefined ? parsed.token : urlChanged ? "" : prev.token;
    const tokenChanged = !preserveUnreadableToken && (parsed.token !== undefined ? parsed.token !== prev.token : token !== prev.token);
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
        ...(preserveUnreadableToken
          ? { tokenEncrypted: prevRaw.tokenEncrypted }
          : next.token
            ? { tokenEncrypted: encryptSecret(next.token) }
            : {}),
        intervalMinutes: next.intervalMinutes,
      });
      if (urlChanged) {
        this.db.setSetting(cacheKey, emptyCache);
      } else if (tokenChanged) {
        this.db.setSetting(cacheKey, { ...this.cache(), etag: null });
      }
      this.db.audit({
        actor,
        action: "routes.subscription_update",
        resource: "route_subscription",
        before: { enabled: prev.enabled, url: prev.url, hasToken: Boolean(prev.token), intervalMinutes: prev.intervalMinutes },
        after: { enabled: next.enabled, url: next.url, hasToken: Boolean(next.token), intervalMinutes: next.intervalMinutes },
      });
    }).immediate();
    if (next.enabled && next.url && (urlChanged || !prev.enabled || parsed.token !== undefined)) {
      return this.refresh(true, actor);
    }
    return this.state();
  }

  async refresh(force = false, actor = "system:route-subscription"): Promise<RouteSubscriptionState> {
    const cfg = this.config();
    if (!cfg.enabled || !cfg.url) return this.state();
    const allowLocal = !config.production || config.demo;
    if (!isValidSubscriptionUrl(cfg.url, { allowLocal })) {
      throw new ServiceError(400, "Укажите HTTPS-адрес подписки на правила", undefined, "route.subscription_url_invalid");
    }
    const cached = this.cache();
    if (cfg.tokenError) {
      const checkedAt = now();
      this.db.setSetting(cacheKey, { ...cached, status: "error", checkedAt, lastError: cfg.tokenError });
      this.db.audit({
        actor,
        action: "routes.subscription_failed",
        resource: "route_subscription",
        after: { error: cfg.tokenError },
      });
      return this.state();
    }
    if (!force && cached.checkedAt) {
      const elapsed = Date.now() - Date.parse(cached.checkedAt);
      const waitMinutes = cached.status === "error" ? Math.min(cfg.intervalMinutes, errorRetryMinutes) : cfg.intervalMinutes;
      if (Number.isFinite(elapsed) && elapsed < waitMinutes * 60 * 1_000) {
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
    return this.mergeWith(localRules, this.cache().rules, this.config().enabled);
  }

  private mergeWith(localRules: RouteRule[], remoteRules: RouteRule[], enabled: boolean): RouteRule[] {
    if (!enabled || remoteRules.length === 0) return localRules;
    const locals = localRules.filter((rule) => isLocalNetwork(rule));
    const catchAll = localRules.filter((rule) => isTerminal(rule));
    const localUser = localRules.filter((rule) => !isLocalNetwork(rule) && !isTerminal(rule));
    const seen = new Set([...locals, ...localUser].filter((rule) => Boolean(rule.enabled)).map((rule) => identity(rule)));
    const subscribed: RouteRule[] = [];
    for (const rule of remoteRules) {
      if (!rule.enabled || isSystemRouteRule(rule.matcher, rule.value)) continue;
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
      const signal = AbortSignal.any([abortSignal, AbortSignal.timeout(fetchTimeoutMs)]);
      const pinned = await assertSafeFeedUrl(cfg.url, this.customFetch, signal);
      const response = !this.customFetch && pinned
        ? await fetchPinnedHttps(cfg.url, pinned, headers, signal, maxFeedBytes)
        : await this.fetcher(cfg.url, {
          headers,
          redirect: "error",
          signal,
        });
      if (generation !== this.generation) return this.state();
      if (response.status === 304) {
        if (!cached.etag) {
          throw new Error("Неожиданный ответ HTTP 304 без сохранённого ETag");
        }
        const merged = this.mergeWith(this.deps.localRules(), cached.rules, true);
        this.rulesets?.assert(merged);
        const activateRulesetCache = this.rulesets?.prepare(merged);
        if (generation !== this.generation) return this.state();
        activateRulesetCache?.();
        this.db.setSetting(cacheKey, { ...cached, status: "ready", checkedAt, lastError: null });
        return this.state();
      }
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const rawJson = await readBoundedJson(response, maxFeedBytes);
      if (generation !== this.generation) return this.state();
      const payload = routeFeedSchema.parse(rawJson);
      const normalized = this.deps.validate(payload.rules);
      const merged = this.mergeWith(this.deps.localRules(), normalized, true);
      this.rulesets?.assert(merged);
      const activateRulesetCache = this.rulesets?.prepare(merged);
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
      activateRulesetCache?.();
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
    const seen = new Set(localRules.filter((rule) => Boolean(rule.enabled)).map((rule) => identity(rule)));
    let applied = 0;
    let overridden = 0;
    for (const rule of remoteRules) {
      if (!rule.enabled || isSystemRouteRule(rule.matcher, rule.value)) continue;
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
  return routeRuleIdentity(rule);
}

type PinnedAddress = { address: string; family: 4 | 6 };

function lookupWithTimeout(host: string, signal: AbortSignal): Promise<Array<{ address: string; family: number }>> {
  const timeoutSignal = AbortSignal.any([signal, AbortSignal.timeout(dnsTimeoutMs)]);
  if (timeoutSignal.aborted) {
    return Promise.reject(timeoutSignal.reason instanceof Error ? timeoutSignal.reason : new Error("DNS-запрос отменён"));
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      reject(timeoutSignal.reason instanceof Error ? timeoutSignal.reason : new Error("DNS-запрос превысил таймаут"));
    };
    timeoutSignal.addEventListener("abort", onAbort, { once: true });
    lookup(host, { all: true }).then(
      (result) => {
        timeoutSignal.removeEventListener("abort", onAbort);
        if (settled) return;
        settled = true;
        resolve(result);
      },
      (error) => {
        timeoutSignal.removeEventListener("abort", onAbort);
        if (settled) return;
        settled = true;
        reject(error);
      },
    );
  });
}

async function assertSafeFeedUrl(rawUrl: string, customFetch: boolean, signal: AbortSignal): Promise<PinnedAddress[] | null> {
  const parsed = new URL(rawUrl);
  const host = parsed.hostname.replace(/^\[|\]$/g, "").replace(/\.+$/, "").toLowerCase();
  const allowLocal = !config.production || config.demo;
  const isLoopbackName = host === "localhost" || host === "127.0.0.1" || host === "::1";
  if (parsed.protocol === "http:") {
    if (!allowLocal || !isLoopbackName) throw new Error("Адрес сервера правил должен использовать HTTPS");
    return null;
  }
  if (parsed.protocol !== "https:") throw new Error("Адрес сервера правил должен использовать HTTPS");
  if (isLoopbackName) {
    if (!allowLocal) throw new Error("Внутренние адреса не допускаются для подписки на правила");
    return null;
  }
  if (host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("Внутренние адреса не допускаются для подписки на правила");
  }
  if (isIP(host)) {
    if (!publicAddress(host)) throw new Error("Внутренние адреса не допускаются для подписки на правила");
    return null;
  }
  if (customFetch) return null;
  const resolved = await lookupWithTimeout(host, signal);
  if (!resolved.length || resolved.some((entry) => !publicAddress(entry.address))) {
    throw new Error("Адрес сервера правил указывает на недопустимый IP");
  }
  const seen = new Set<string>();
  const pinned: PinnedAddress[] = [];
  for (const entry of resolved) {
    const family: 4 | 6 = entry.family === 6 ? 6 : 4;
    const key = `${family}:${entry.address}`;
    if (seen.has(key)) continue;
    seen.add(key);
    pinned.push({ address: entry.address, family });
  }
  return pinned;
}

function toHeaders(raw: IncomingHttpHeaders): Headers {
  const headers = new Headers();
  for (const [key, value] of Object.entries(raw)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) headers.append(key, item);
    } else {
      headers.set(key, value);
    }
  }
  return headers;
}

async function fetchPinnedHttps(
  rawUrl: string,
  pinned: PinnedAddress[],
  headers: Record<string, string>,
  signal: AbortSignal,
  maxBytes: number,
): Promise<Response> {
  let lastError: unknown = new Error("Не удалось подключиться к серверу правил");
  for (let i = 0; i < pinned.length; i++) {
    if (signal.aborted) {
      throw signal.reason instanceof Error ? signal.reason : new Error("Запрос отменён");
    }
    const attemptSignal = i < pinned.length - 1
      ? AbortSignal.any([signal, AbortSignal.timeout(5_000)])
      : signal;
    try {
      return await fetchSinglePinnedHttps(rawUrl, pinned[i]!, headers, attemptSignal, maxBytes);
    } catch (error) {
      lastError = error;
      if (signal.aborted || (error instanceof NonRetryableFeedError)) throw error;
    }
  }
  throw lastError;
}

class NonRetryableFeedError extends Error {}

function fetchSinglePinnedHttps(
  rawUrl: string,
  pinned: PinnedAddress,
  headers: Record<string, string>,
  signal: AbortSignal,
  maxBytes: number,
): Promise<Response> {
  if (signal.aborted) {
    return Promise.reject(signal.reason instanceof Error ? signal.reason : new Error("Запрос отменён"));
  }
  const parsed = new URL(rawUrl);
  const hostname = parsed.hostname.replace(/^\[|\]$/g, "");
  return new Promise<Response>((resolve, reject) => {
    let settled = false;
    let headersReceived = false;
    const finishResolve = (response: Response) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", onAbort);
      resolve(response);
    };
    const finishReject = (error: unknown) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", onAbort);
      if (headersReceived && !(error instanceof NonRetryableFeedError)) {
        const message = error instanceof Error ? error.message : String(error);
        reject(new NonRetryableFeedError(message));
        return;
      }
      reject(error);
    };
    const lookupPinned = (_hostname: string, optionsOrCallback: unknown, maybeCallback?: unknown) => {
      const callback = (typeof optionsOrCallback === "function" ? optionsOrCallback : maybeCallback) as (
        err: NodeJS.ErrnoException | null,
        address: string | Array<{ address: string; family: number }>,
        family?: number,
      ) => void;
      const all = typeof optionsOrCallback === "object" && optionsOrCallback !== null && "all" in optionsOrCallback
        && Boolean((optionsOrCallback as { all?: boolean }).all);
      if (all) callback(null, [{ address: pinned.address, family: pinned.family }]);
      else callback(null, pinned.address, pinned.family);
    };
    const req = httpsRequest({
      protocol: parsed.protocol,
      hostname,
      port: parsed.port ? Number(parsed.port) : 443,
      path: `${parsed.pathname}${parsed.search}`,
      method: "GET",
      headers,
      servername: isIP(hostname) ? undefined : hostname,
      agent: false,
      lookup: lookupPinned,
    }, (res) => {
      try {
        headersReceived = true;
        const status = res.statusCode ?? 0;
        if (status < 200 || status > 599) {
          res.resume();
          finishReject(new NonRetryableFeedError(`Сервер правил вернул некорректный статус HTTP ${status}`));
          return;
        }
        const responseHeaders = toHeaders(res.headers);
        if (status === 304 || status === 204 || status === 205 || status >= 300) {
          res.resume();
          finishResolve(new Response(null, { status, headers: responseHeaders }));
          return;
        }
        const contentLength = Number(responseHeaders.get("content-length") ?? "");
        if (Number.isFinite(contentLength) && contentLength > maxBytes) {
          req.destroy();
          res.destroy();
          finishReject(new NonRetryableFeedError("Размер ответа сервера правил превышает 4 МБ"));
          return;
        }
        const chunks: Buffer[] = [];
        let total = 0;
        res.on("data", (chunk: Buffer | Uint8Array) => {
          total += chunk.byteLength;
          if (total > maxBytes) {
            req.destroy();
            res.destroy();
            finishReject(new NonRetryableFeedError("Размер ответа сервера правил превышает 4 МБ"));
            return;
          }
          chunks.push(Buffer.from(chunk));
        });
        res.on("end", () => {
          finishResolve(new Response(Buffer.concat(chunks), { status, headers: responseHeaders }));
        });
        res.on("error", finishReject);
      } catch (error) {
        res.resume();
        finishReject(error);
      }
    });
    const onAbort = () => {
      const reason = signal.reason instanceof Error ? signal.reason : new Error("Запрос отменён");
      req.destroy(reason);
      finishReject(reason);
    };
    signal.addEventListener("abort", onAbort, { once: true });
    req.on("error", finishReject);
    req.end();
  });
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
