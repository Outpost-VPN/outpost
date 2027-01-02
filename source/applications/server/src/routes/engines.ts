import { engineMetadata, isEngine, type EngineId } from "@outpost/shared/engines";
import type { ConnectionSyncService } from "@outpost/core/connections/connection-sync";
import type { OutpostDatabase } from "@outpost/core/db/database";
import { ServiceError } from "@outpost/core/errors";
import { actor, empty, json, requireObjectBody, type HttpRouter } from "../http-router";
import type { ConnectionCredential } from "@outpost/core/models";
import type { ConnectionMethodService } from "@outpost/core/engines/connection-methods";
import type { EngineConfigService } from "@outpost/core/engines/engines";

export function registerEngineRoutes(
  router: HttpRouter,
  deps: {
    db: OutpostDatabase;
    methods: ConnectionMethodService;
    engineConfigs: EngineConfigService;
    connectionSync: ConnectionSyncService;
    activeCredentials: () => ConnectionCredential[];
  },
) {
  const { db, methods, engineConfigs, connectionSync, activeCredentials } = deps;

  router.get("/api/v1/engines", { scope: "engines:read" }, () =>
    json({
      versions: db.engines.versions(),
      releases: db.engines.releaseChecks(),
      definitions: engineMetadata,
      capabilities: methods.state().capabilities,
    }),
  );
  router.post("/api/v1/engines/check", { scope: "engines:write" }, async (ctx) =>
    json(await db.engines.checkReleases(actor(ctx))),
  );
  router.post("/api/v1/engines/:engine/check", { scope: "engines:write" }, async (ctx) => {
    if (!isEngine(ctx.params.engine)) {
      throw new ServiceError(404, "Неизвестный движок", undefined, "engine.not_found");
    }
    return json(await db.engines.checkReleases(actor(ctx), undefined, ctx.params.engine));
  });

  router.get("/api/v1/methods", { scope: "engines:read" }, () => json(methods.state()));
  router.post("/api/v1/methods", { scope: "engines:write" }, async (ctx) => {
    const body = await ctx.json();
    return json(await connectionSync.reconcile(() => methods.save(body, actor(ctx))), 201);
  });
  router.post("/api/v1/methods/reorder", { scope: "engines:write" }, async (ctx) => {
    const body = requireObjectBody<{ ids?: unknown }>(await ctx.json());
    return json(await connectionSync.reconcile(() => methods.reorder(body.ids, actor(ctx))));
  });
  router.patch("/api/v1/methods/:id", { scope: "engines:write" }, async (ctx) => {
    const body = await ctx.json();
    return json(await connectionSync.reconcile(() => methods.save(body, actor(ctx), ctx.params.id!)));
  });
  router.delete("/api/v1/methods/:id", { scope: "engines:write" }, async (ctx) => {
    await connectionSync.reconcile(() => methods.remove(ctx.params.id!, actor(ctx)));
    return empty();
  });

  router.get("/api/v1/engines/configurations", { scope: "engines:read" }, () => json(engineConfigs.state()));
  router.post("/api/v1/engines/configurations/preview", { scope: "engines:write" }, async (ctx) => {
    const body = requireObjectBody<{ engine?: EngineId; template?: string }>(await ctx.json());
    return json(engineConfigs.preview(engineName(body.engine ?? ""), engineTemplate(body.template), activeCredentials()));
  });
  router.post("/api/v1/engines/configurations/apply", { scope: "engines:write" }, async (ctx) => {
    const body = requireObjectBody<{ engine?: EngineId; template?: string }>(await ctx.json());
    return json(
      await connectionSync.reconcile(() =>
        engineConfigs.apply(engineName(body.engine ?? ""), engineTemplate(body.template), activeCredentials(), actor(ctx)),
      ),
    );
  });
  router.post("/api/v1/engines/configurations/:engine/rollback/:version", { scope: "engines:write" }, async (ctx) =>
    json(
      await connectionSync.reconcile(() =>
        engineConfigs.rollback(
          engineName(ctx.params.engine!),
          Number(ctx.params.version),
          activeCredentials(),
          actor(ctx),
        ),
      ),
    ),
  );
}

function engineName(value: string) {
  if (!isEngine(value)) throw new ServiceError(404, "Движок не найден", undefined, "engine.not_found");
  return value;
}

function engineTemplate(value: unknown) {
  if (typeof value !== "string" || !value.trim() || value.length > 256_000) {
    throw new ServiceError(400, "Шаблон конфигурации пуст или слишком велик", undefined, "engine.template_invalid");
  }
  return value;
}
