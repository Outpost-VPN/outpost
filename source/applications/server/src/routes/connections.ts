import type { ConnectionMethod } from "@outpost/shared/connection-methods";
import type { EngineId } from "@outpost/shared/engines";
import type { Locale } from "@outpost/shared/i18n";
import { actor, json, requireObjectBody, type HttpRouter, type RequestContext } from "../http-router";
import type { ConnectionDiagnostics } from "@outpost/core/observability/connection-diagnostics";
import { advanced, catalog, catalogVersion } from "@outpost/core/subscriptions/catalog";
import type { ConnectionSyncService } from "@outpost/core/connections/connection-sync";
import type { ConnectionService } from "@outpost/core/connections/connections";

export function publicConnection<T extends { presence?: { status?: unknown } }>(connection: T) {
  const { presence, ...visible } = connection;
  return { ...visible, presence: presence?.status ?? "unknown" };
}

export function publicConnections<T extends { presence?: { status?: unknown } }>(connections: T[]) {
  return connections.map(publicConnection);
}

export function registerConnectionRoutes(
  router: HttpRouter,
  deps: {
    connections: ConnectionService;
    connectionSync: ConnectionSyncService;
    connectionDiagnostics: ConnectionDiagnostics;
    methodAvailability: () => { methods: ConnectionMethod[]; installed: EngineId[] };
  },
) {
  const { connections, connectionSync, connectionDiagnostics, methodAvailability } = deps;

  const canReadSecret = (ctx: RequestContext) =>
    !ctx.owner?.scopes || ctx.owner.scopes.includes("*") || ctx.owner.scopes.includes("connections:secret");

  const formatResult = (
    result: ReturnType<ConnectionSyncService["connection"]>,
    language: Locale,
    includeSecret: boolean,
  ) => {
    if (!includeSecret || !result.subscription) {
      return {
        ...result,
        subscription: null,
        connection: publicConnection(result.connection),
        catalogVersion,
        applications: [],
        advanced: [],
      };
    }
    const availability = methodAvailability();
    return {
      ...result,
      connection: publicConnection(result.connection),
      subscription: { ...result.subscription, qrUrl: `${result.subscription.url}/qr/landing.svg` },
      catalogVersion,
      applications: catalog(result.subscription.url, undefined, language, availability),
      advanced: advanced(result.subscription.url, language, availability),
    };
  };

  router.get("/api/v1/connections", { scope: "connections:read" }, () =>
    json({ connections: publicConnections(connections.list()) }),
  );
  router.get("/api/v1/connections/:id/diagnostics", { scope: "connections:read" }, async (ctx) =>
    json(await connectionDiagnostics.get(ctx.params.id!, ctx.url.searchParams.get("includeEvents") === "true")),
  );
  router.post("/api/v1/connections", { scope: "connections:write" }, async (ctx) => {
    const created = connections.create(await ctx.json(), actor(ctx));
    const state = await connectionSync.activate(created.id);
    return json(formatResult(state, ctx.language, canReadSecret(ctx)), state.state === "ready" ? 201 : 202);
  });
  router.get("/api/v1/connections/:id", { scope: "connections:read" }, (ctx) =>
    json(publicConnection(connections.get(ctx.params.id!))),
  );
  router.patch("/api/v1/connections/:id", { scope: "connections:write" }, async (ctx) =>
    json(publicConnection(connections.update(ctx.params.id!, await ctx.json(), actor(ctx)))),
  );
  router.delete("/api/v1/connections/:id", "owner", async (ctx) =>
    json(formatResult(await connectionSync.archive(ctx.params.id!, actor(ctx)), ctx.language, true), 202),
  );
  router.get("/api/v1/connections/:id/subscription", { scope: "connections:secret", strict: true }, (ctx) =>
    json(formatResult(connectionSync.connection(ctx.params.id!), ctx.language, true)),
  );
  router.post("/api/v1/connections/:id/retry", { scope: "connections:write" }, async (ctx) => {
    const state = await connectionSync.retry(ctx.params.id!);
    return json(
      formatResult(state, ctx.language, canReadSecret(ctx)),
      ["ready", "suspended", "archived"].includes(state.state) ? 200 : 202,
    );
  });
  router.post("/api/v1/connections/:id/rotate", "owner", async (ctx) => {
    const state = await connectionSync.rotate(ctx.params.id!, actor(ctx));
    return json(formatResult(state, ctx.language, true), state.state === "ready" ? 200 : 202);
  });
  router.post("/api/v1/connections/:id/suspend", "owner", async (ctx) => {
    const state = await connectionSync.suspend(ctx.params.id!, actor(ctx));
    return json(formatResult(state, ctx.language, true), state.state === "suspended" ? 200 : 202);
  });
  router.post("/api/v1/connections/:id/resume", "owner", async (ctx) => {
    const state = await connectionSync.resume(ctx.params.id!, actor(ctx));
    return json(formatResult(state, ctx.language, true), state.state === "ready" ? 200 : 202);
  });

  router.post("/internal/hysteria/auth", "public", async (ctx) => {
    const body = requireObjectBody<{ auth?: unknown }>(await ctx.json());
    return json(typeof body.auth === "string" ? connections.authenticateHysteria(body.auth) : { ok: false });
  });
}
