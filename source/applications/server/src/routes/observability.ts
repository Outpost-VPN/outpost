import { eventQuerySchema, trafficQuerySchema } from "@outpost/shared/diagnostics";
import type { AuthService } from "@outpost/core/auth/webauthn";
import type { ConnectionService } from "@outpost/core/connections/connections";
import { publicConnections } from "./connections";
import type { ConnectionMethodService } from "@outpost/core/engines/connection-methods";
import type { EngineConfigService } from "@outpost/core/engines/engines";
import { ServiceError } from "@outpost/core/errors";
import { actor, cookie, json, queryOptions, requireApiScope, requireObjectBody, type HttpRouter } from "../http-router";
import { localizePresentation } from "@outpost/core/i18n";
import type { OperationService } from "@outpost/core/maintenance/operations";
import type { SystemService } from "@outpost/core/maintenance/system";
import type { JournalCategory } from "@outpost/core/models";
import type { RouteService } from "@outpost/core/routing/routes";
import type { DashboardEvents } from "@outpost/core/observability/dashboard-events";
import type { DiagnosticService } from "@outpost/core/observability/diagnostics";
import type { JournalService } from "@outpost/core/journal/journal";
import type { MonitoringService } from "@outpost/core/observability/monitoring";
import type { TrafficPeriod, TrafficService } from "@outpost/core/observability/traffic";

export function registerObservabilityRoutes(
  router: HttpRouter,
  deps: {
    auth: AuthService;
    connections: ConnectionService;
    routes: RouteService;
    traffic: TrafficService;
    system: SystemService;
    engineConfigs: EngineConfigService;
    methods: ConnectionMethodService;
    operations: OperationService;
    monitoring: MonitoringService;
    journal: JournalService;
    diagnostics: DiagnosticService;
    dashboardEvents: DashboardEvents;
  },
) {
  const {
    auth,
    connections,
    routes,
    traffic,
    system,
    engineConfigs,
    methods,
    operations,
    monitoring,
    journal,
    diagnostics,
    dashboardEvents,
  } = deps;

  router.get("/api/v1/dashboard", "owner", async (ctx) => {
    const recentOperations = localizePresentation(operations.list().slice(0, 5), ctx.language);
    const systemState = localizePresentation(await system.state(ctx.language, { includeTransportSecrets: true }), ctx.language);
    return json({
      revision: dashboardEvents.revision,
      auth: auth.state(),
      connections: publicConnections(connections.list()),
      routes: routes.state(),
      traffic: traffic.overview(parsePeriod(ctx.url.searchParams.get("period")), ctx.owner?.timezone),
      system: systemState,
      settings: system.settings(),
      engineConfigs: engineConfigs.state(),
      methods: methods.state(),
      tokens: auth.apiTokens(),
      operations: recentOperations,
      security: auth.security(cookie(ctx.request, "outpost_session")),
    });
  });

  router.get("/api/v1/dashboard/events", "owner", (ctx) => dashboardEventStream(dashboardEvents, ctx.request.signal));

  router.get("/api/v1/traffic", { scope: "traffic:read" }, (ctx) => {
    const options = trafficQuerySchema.parse(
      queryOptions(ctx.url, ["connectionId", "from", "to", "includeSeries", "resolution", "maxPoints"]),
    );
    if (options.connectionId) connections.get(options.connectionId, true);
    return json(traffic.overview(parsePeriod(ctx.url.searchParams.get("period")), ctx.owner?.timezone, options));
  });

  router.get("/api/v1/system/metrics", { scope: "system:read" }, async () => {
    const resources = monitoring.resources;
    if (!resources.current().sampledAt || resources.current().ageMs! >= 5_000) await resources.sample();
    return json(resources.current());
  });

  router.get("/api/v1/system/events", { scope: "system:read" }, (ctx) => {
    const category = parseJournalCategories(ctx.url.searchParams.get("category"));
    const options = eventQuerySchema.parse(
      queryOptions(ctx.url, ["scope", "engine", "connectionId", "from", "to", "q", "before", "limit"]),
    );
    return json(journal.list({ ...options, category, language: ctx.language }));
  });

  router.post("/api/v1/diagnostics", { scope: "diagnostics:run" }, async (ctx) =>
    json(diagnostics.run(await ctx.json(), actor(ctx)), 202),
  );
  router.get("/api/v1/diagnostics/:id", { scope: "diagnostics:read" }, (ctx) =>
    json(diagnostics.get(ctx.params.id!, ctx.url.searchParams.get("includeSamples") === "true")),
  );
  router.post("/api/v1/diagnostics/:id/cancel", { scope: "diagnostics:run" }, (ctx) =>
    json(diagnostics.cancel(ctx.params.id!, actor(ctx))),
  );
  router.post("/api/v1/diagnostics/:id/claim", { scope: "diagnostics:run" }, (ctx) => {
    requireApiScope(ctx, "connections:secret");
    return json(diagnostics.claim(ctx.params.id!, actor(ctx)));
  });
  router.post("/api/v1/diagnostics/:id/report", { scope: "diagnostics:run" }, async (ctx) => {
    const body = requireObjectBody<{ reportToken?: unknown; report?: unknown; complete?: unknown }>(await ctx.json());
    if (typeof body.reportToken !== "string" || body.reportToken.length > 200) {
      throw new ServiceError(400, "Invalid report token", undefined, "diagnostic.invalid_report_token");
    }
    if (body.complete !== undefined && typeof body.complete !== "boolean") {
      throw new ServiceError(400, "Invalid completion flag", undefined, "diagnostic.invalid_completion_flag");
    }
    return json(diagnostics.report(ctx.params.id!, actor(ctx), body.reportToken, body.report, body.complete));
  });
}

function dashboardEventStream(dashboardEvents: DashboardEvents, signal: AbortSignal) {
  let unsubscribe = () => {};
  let timer: ReturnType<typeof setInterval> | undefined;
  let cleaned = false;
  const encoder = new TextEncoder();
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    signal.removeEventListener("abort", cleanup);
    unsubscribe();
    unsubscribe = () => {};
    if (timer) {
      clearInterval(timer);
      timer = undefined;
    }
  };
  const stream = new ReadableStream({
    start: (controller) => {
      if (signal.aborted) {
        cleanup();
        try {
          controller.close();
        } catch {}
        return;
      }
      signal.addEventListener("abort", cleanup, { once: true });
      const push = (event: ReturnType<DashboardEvents["publish"]>) => {
        try {
          controller.enqueue(encoder.encode(`id: ${event.revision}\nevent: snapshot\ndata: ${JSON.stringify(event)}\n\n`));
        } catch {
          cleanup();
        }
      };
      unsubscribe = dashboardEvents.subscribe(push);
      try {
        controller.enqueue(
          encoder.encode(
            `retry: 3000\nevent: ready\ndata: ${JSON.stringify({ revision: dashboardEvents.revision, at: new Date().toISOString() })}\n\n`,
          ),
        );
      } catch {
        cleanup();
        return;
      }
      timer = setInterval(() => {
        try {
          controller.enqueue(
            encoder.encode(
              `event: heartbeat\ndata: ${JSON.stringify({ revision: dashboardEvents.revision, at: new Date().toISOString() })}\n\n`,
            ),
          );
        } catch {
          cleanup();
        }
      }, 15_000);
    },
    cancel: cleanup,
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    },
  });
}

function parsePeriod(value: string | null): TrafficPeriod {
  const periods: TrafficPeriod[] = ["today", "24h", "week", "7d", "month", "30d", "year", "365d", "all"];
  return periods.includes(value as TrafficPeriod) ? (value as TrafficPeriod) : "30d";
}

function parseJournalCategories(value: string | null): JournalCategory[] | undefined {
  const categories: JournalCategory[] = ["connections", "routes", "engines", "maintenance", "security", "system"];
  const selected = (value ?? "").split(",").filter((item) => categories.includes(item as JournalCategory)) as JournalCategory[];
  return selected.length ? [...new Set(selected)] : undefined;
}
