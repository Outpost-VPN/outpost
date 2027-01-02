import { ZodError } from "zod";
import { engines, isEngine } from "@outpost/shared/engines";
import type { Locale } from "@outpost/shared/i18n";
import { registerAuthRoutes } from "./routes/auth";
import { AuthService } from "@outpost/core/auth/webauthn";
import { config } from "@outpost/core/config";
import { ConnectionSyncService } from "@outpost/core/connections/connection-sync";
import { ConnectionService } from "@outpost/core/connections/connections";
import { registerConnectionRoutes } from "./routes/connections";
import type { OutpostDatabase } from "@outpost/core/db/database";
import { ConnectionMethodService } from "@outpost/core/engines/connection-methods";
import { EngineRuntimeService } from "@outpost/core/engines/engine-runtime";
import { EngineConfigService } from "@outpost/core/engines/engines";
import { registerEngineRoutes } from "./routes/engines";
import { ServiceError } from "@outpost/core/errors";
import { cookie, createRequestContext, enforceRouteAccess, HttpRouter, json, type Owner } from "./http-router";
import { canonicalDemoUrl, secureResponse, staticResponse } from "./http-static";
import { errorCode, localize, publicErrorCode, requestLanguage } from "@outpost/core/i18n";
import { registerMaintenanceRoutes } from "./routes/maintenance";
import { OperationService } from "@outpost/core/maintenance/operations";
import { SystemService } from "@outpost/core/maintenance/system";
import { handleMcp } from "../mcp/mcp";
import { ConnectionDiagnostics } from "@outpost/core/observability/connection-diagnostics";
import { DashboardEvents, type DashboardReason } from "@outpost/core/observability/dashboard-events";
import { DiagnosticService } from "@outpost/core/observability/diagnostics";
import { registerObservabilityRoutes } from "./routes/observability";
import { JournalService } from "@outpost/core/journal/journal";
import { MonitoringService, prepareSetupMonitoring } from "@outpost/core/observability/monitoring";
import { configuredCollectors, TrafficService } from "@outpost/core/observability/traffic";
import { registerRoutingRoutes } from "./routes/routing";
import { RouteService } from "@outpost/core/routing/routes";
import { RouteSubscriptionService } from "@outpost/core/routing/route-subscription";
import { RuleSetService } from "@outpost/core/routing/rulesets";
import { SetupService } from "@outpost/core/setup/setup";
import { registerSubscriptionRoutes } from "./routes/subscriptions";

export class HttpApplication {
  readonly auth: AuthService;
  readonly connections: ConnectionService;
  readonly routes: RouteService;
  readonly routeSubscription: RouteSubscriptionService;
  readonly traffic: TrafficService;
  readonly operations: OperationService;
  readonly system: SystemService;
  readonly engines: EngineRuntimeService;
  readonly engineConfigs: EngineConfigService;
  readonly methods: ConnectionMethodService;
  readonly journal: JournalService;
  readonly monitoring: MonitoringService;
  readonly connectionSync: ConnectionSyncService;
  readonly setup: SetupService;
  readonly rulesets: RuleSetService;
  readonly dashboardEvents: DashboardEvents;
  readonly diagnostics: DiagnosticService;
  readonly connectionDiagnostics: ConnectionDiagnostics;
  private readonly router = new HttpRouter();
  private lastMonitorDigest = "";

  constructor(
    readonly db: OutpostDatabase,
    connectionEngine?: Pick<EngineRuntimeService, "add" | "rotate" | "revoke"> &
      Partial<Pick<EngineRuntimeService, "reconfigure">>,
  ) {
    if (config.setup) prepareSetupMonitoring(db);
    this.dashboardEvents = new DashboardEvents();
    this.journal = new JournalService(db);
    this.auth = new AuthService(db, this.journal);
    this.setup = new SetupService(this.auth);
    this.connections = new ConnectionService(db, this.journal);
    this.rulesets = new RuleSetService(db, this.journal, { activeRoutes: () => this.routes.published() });
    this.routeSubscription = new RouteSubscriptionService(db, this.journal, this.rulesets, {
      validate: (rules) => this.routes.normalizeExternal(rules),
      localRules: () => this.routes.publishedLocal(),
    });
    this.routes = new RouteService(db, this.journal, this.rulesets, this.routeSubscription);
    this.traffic = new TrafficService(db, configuredCollectors(this.connections), this.journal, !config.setup);
    this.engines = new EngineRuntimeService(db, undefined, this.connections);
    this.connectionSync = new ConnectionSyncService(db, this.connections, connectionEngine ?? this.engines);
    this.methods = new ConnectionMethodService(db, (engine, methods) =>
      connectionEngine?.reconfigure ? connectionEngine.reconfigure(engine, methods) : this.engines.reconfigure(engine, methods),
    );
    this.engineConfigs = new EngineConfigService(db, this.journal);
    this.operations = new OperationService(
      db,
      this.journal,
      undefined,
      async (connectionId, operationActor) => {
        const result = await this.connectionSync.rotate(connectionId, operationActor);
        if (result.state !== "ready") throw new Error(result.error ?? "Не удалось перевыпустить подключение");
        return { ok: true, connectionId, generation: result.connection.generation };
      },
      async (engine) => {
        if (!isEngine(engine) || !engines[engine].optional) return;
        const installed = this.db.engines.has(engine);
        if (installed) return this.engines.reconcile(engine);
        const stored = this.engineConfigs.state(engine)[engine]!;
        return this.engineConfigs.apply(
          engine,
          stored.template,
          this.connections.activeCredentials(),
          "system:install",
          "engine.config_applied",
          undefined,
          undefined,
          false,
        );
      },
      (task) => this.connectionSync.reconcile(task),
    );
    this.monitoring = new MonitoringService(db, this.journal, undefined, undefined, { setup: config.setup });
    this.system = new SystemService(db, this.journal, undefined, this.monitoring.resources);
    this.diagnostics = new DiagnosticService(db, this.operations, this.monitoring.resources, this.connections);
    this.connectionDiagnostics = new ConnectionDiagnostics(db, this.connections);
    this.operations.subscribe(() => this.dashboardEvents.publish("operations"));
    this.registerRoutes();
  }

  async collectTraffic() {
    const result = await this.traffic.collect();
    if (result.changed) return this.dashboardEvents.publish("traffic");
    return null;
  }

  async collectMonitoring() {
    await this.monitoring.collect();
    const snapshot = this.db.setting<Record<string, unknown>>("monitor_snapshot", {});
    const { checkedAt: _checkedAt, metrics: _metrics, ...stable } = snapshot;
    const digest = JSON.stringify(stable);
    if (digest !== this.lastMonitorDigest) {
      this.lastMonitorDigest = digest;
      return this.dashboardEvents.publish("monitoring");
    }
    return null;
  }

  async syncConnections() {
    const result = await this.connectionSync.drain();
    if (result.processed) this.dashboardEvents.publish("connections");
    return result;
  }

  async refreshRulesets() {
    const before = JSON.stringify(this.rulesets.state());
    const after = await this.rulesets.refresh();
    if (JSON.stringify(after) !== before) this.dashboardEvents.publish("rulesets");
    return after;
  }

  async refreshRouteSubscription() {
    const stable = (summary: ReturnType<RouteSubscriptionService["summary"]>) => {
      const { checkedAt: _checkedAt, ...rest } = summary;
      return JSON.stringify(rest);
    };
    const before = stable(this.routeSubscription.summary());
    const after = await this.routeSubscription.refresh();
    if (stable(this.routeSubscription.summary()) !== before) this.dashboardEvents.publish("routes");
    return after;
  }

  async checkUpdates() {
    const before = JSON.stringify(this.system.updates.state());
    const after = await this.system.updates.refresh();
    if (JSON.stringify(after) !== before) this.dashboardEvents.publish("updates");
    return after;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const requestId = crypto.randomUUID();
    let language = requestLanguage(request, url);
    const explicitLang = url.searchParams.has("lang");
    const previewUrl = canonicalDemoUrl(request, url);
    if (previewUrl) return secureResponse(Response.redirect(previewUrl, 302), requestId, language, explicitLang);

    try {
      if (url.pathname === "/api/v1/mcp") {
        return secureResponse(await handleMcp(request, this.auth, (internal) => this.fetch(internal)), requestId, language);
      }
      const matched = this.router.match(request.method, url);
      if (matched) {
        const { route, params } = matched;
        const authorization = request.headers.get("authorization") ?? undefined;
        const sessionCookie = cookie(request, "outpost_session");
        const isBearer = Boolean(authorization && /^Bearer(?:\s|$)/i.test(authorization));
        const owner: Owner | null = this.auth.authenticate(sessionCookie, authorization);
        language = requestLanguage(request, url, owner);
        enforceRouteAccess(request.method, route.access, owner);
        if (
          request.method !== "GET" &&
          request.method !== "HEAD" &&
          !isBearer &&
          owner &&
          !owner.scopes
        ) {
          verifySameOrigin(request);
        }
        const response = await route.handler(createRequestContext(request, url, params, owner, language));
        const reason = dashboardMutation(request.method, url.pathname, route.access === "public", response.status);
        if (reason) this.dashboardEvents.publish(reason);
        const persist =
          explicitLang ||
          (Boolean(response.headers.get("content-type")?.includes("text/html")) &&
            cookie(request, "outpost_language") !== language);
        return secureResponse(response, requestId, language, persist);
      }
      const allowed = this.router.allowedMethods(url);
      if (allowed.length) {
        return secureResponse(
          json({ code: "request.method_not_allowed", message: "Method not allowed", requestId }, 405, {
            allow: allowed.join(", "),
          }),
          requestId,
          language,
        );
      }
      if (url.pathname.startsWith("/api/") && request.method !== "GET" && request.method !== "HEAD") {
        return secureResponse(
          json({ code: "request.not_found", message: "Not found", requestId }, 404),
          requestId,
          language,
        );
      }
      const staticRes = await staticResponse(request, url, language);
      const persist =
        explicitLang ||
        (Boolean(staticRes.headers.get("content-type")?.includes("text/html")) &&
          cookie(request, "outpost_language") !== language);
      return secureResponse(staticRes, requestId, language, persist);
    } catch (error) {
      const response = errorResponse(error, requestId, language);
      return secureResponse(response, requestId, language);
    }
  }

  private registerRoutes() {
    const methodAvailability = () => ({ methods: this.methods.list(), installed: this.db.engines.installed() });
    registerAuthRoutes(this.router, { auth: this.auth, setup: this.setup });
    registerConnectionRoutes(this.router, {
      connections: this.connections,
      connectionSync: this.connectionSync,
      connectionDiagnostics: this.connectionDiagnostics,
      methodAvailability,
    });
    registerRoutingRoutes(this.router, { routes: this.routes, routeSubscription: this.routeSubscription, rulesets: this.rulesets });
    registerEngineRoutes(this.router, {
      db: this.db,
      methods: this.methods,
      engineConfigs: this.engineConfigs,
      connectionSync: this.connectionSync,
      activeCredentials: () => this.connections.activeCredentials(),
    });
    registerMaintenanceRoutes(this.router, {
      db: this.db,
      system: this.system,
      operations: this.operations,
      monitoring: this.monitoring,
    });
    registerObservabilityRoutes(this.router, {
      auth: this.auth,
      connections: this.connections,
      routes: this.routes,
      traffic: this.traffic,
      system: this.system,
      engineConfigs: this.engineConfigs,
      methods: this.methods,
      operations: this.operations,
      monitoring: this.monitoring,
      journal: this.journal,
      diagnostics: this.diagnostics,
      dashboardEvents: this.dashboardEvents,
    });
    registerSubscriptionRoutes(this.router, {
      db: this.db,
      connections: this.connections,
      routes: this.routes,
      routeSubscription: this.routeSubscription,
      rulesets: this.rulesets,
      methods: this.methods,
      system: this.system,
      methodAvailability,
    });
  }
}

function verifySameOrigin(request: Request) {
  const expectedOrigin = new URL(config.origin).origin;
  const origin = request.headers.get("origin");
  if (origin !== null) {
    if (origin === expectedOrigin) return;
    throw new ServiceError(403, "Запрос с другого источника отклонён", undefined, "request.cross_origin");
  }
  if (request.headers.get("sec-fetch-site") === "same-origin") return;
  throw new ServiceError(403, "Запрос с другого источника отклонён", undefined, "request.cross_origin");
}

function errorResponse(error: unknown, requestId: string, language: Locale) {
  if (error instanceof ServiceError) {
    return json(
      {
        code: error.code ? publicErrorCode(error.code) : errorCode(error.message, error.status),
        message: localize(error.message, language, error.code, error.params),
        details: error.details,
        requestId,
      },
      error.status,
    );
  }
  if (error instanceof ZodError) {
    return json(
      {
        code: "validation.invalid",
        message: localize("Проверьте введённые данные", language, "validation.invalid"),
        details: error.issues,
        requestId,
      },
      400,
    );
  }
  console.error(`[${requestId}]`, error);
  return json(
    {
      code: "internal.error",
      message: localize("Внутренняя ошибка", language, "internal.error"),
      requestId,
    },
    500,
  );
}

function dashboardMutation(method: string, path: string, isPublic: boolean, status: number): DashboardReason | null {
  if (isPublic || method === "GET" || status >= 400 || path === "/api/v1/operations/preview") return null;
  if (path.startsWith("/api/v1/rulesets")) return "rulesets";
  if (path.startsWith("/api/v1/connections")) return "connections";
  if (path.startsWith("/api/v1/operations")) return "operations";
  if (path.startsWith("/api/v1/updates")) return "updates";
  return "mutation";
}
