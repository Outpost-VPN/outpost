import type { Locale } from "@outpost/shared/i18n";
import { config } from "@outpost/core/config";
import { ServiceError } from "@outpost/core/errors";
import { actor, json, requireApiScope, type HttpRouter } from "../http-router";
import { localizePresentation } from "@outpost/core/i18n";
import type { MonitoringService } from "@outpost/core/observability/monitoring";
import type { OperationService } from "@outpost/core/maintenance/operations";
import type { SystemService } from "@outpost/core/maintenance/system";

export function registerMaintenanceRoutes(
  router: HttpRouter,
  deps: {
    system: SystemService;
    operations: OperationService;
    monitoring: MonitoringService;
  },
) {
  const { system, operations, monitoring } = deps;

  router.get("/healthz", "public", () => json({ ok: true, version: config.version }));
  router.get("/readyz", "public", () => json({ ok: true, database: true }));

  router.get("/api/v1/status", { scope: "status:read" }, () => json(system.status()));
  router.get("/api/v1/system", { scope: "system:read" }, async (ctx) => {
    await monitoring.refreshServices();
    return json(localizePresentation(await system.state(), ctx.language));
  });

  router.get("/api/v1/settings", { scope: "settings:read" }, () => json(system.settings()));
  router.patch("/api/v1/settings", { scope: "settings:write" }, async (ctx) =>
    json(system.updateSettings(await ctx.json(), actor(ctx))),
  );

  router.post("/api/v1/updates/check", "owner", async (ctx) => json(await system.updates.check(actor(ctx))));
  router.post("/api/v1/updates/prepare", "owner", async (ctx) => json(await system.updates.prepare(actor(ctx))));

  router.get("/api/v1/operations", { scope: "operations:read" }, (ctx) =>
    json({ operations: localizePresentation(operations.list(), ctx.language) }),
  );
  router.get("/api/v1/operations/events", { scope: "operations:read" }, (ctx) => operationEvents(operations, ctx.language));
  router.get("/api/v1/operations/:id", { scope: "operations:read" }, (ctx) =>
    json(localizePresentation(operations.get(ctx.params.id!, ctx.url.searchParams.get("includeSamples") === "true"), ctx.language)),
  );
  router.post("/api/v1/operations/preview", { scope: "operations:write" }, async (ctx) => {
    const body = await ctx.json<{ action: Parameters<OperationService["preview"]>[0]; payload?: Record<string, unknown> }>();
    if (body.action === "connection.rotate") requireApiScope(ctx, "connections:rotate");
    return json(localizePresentation(operations.preview(body.action, body.payload ?? {}, actor(ctx)), ctx.language), 201);
  });
  router.post("/api/v1/operations/confirm", { scope: "operations:write" }, async (ctx) => {
    const body = await ctx.json<{
      confirmationId: string;
      action: Parameters<OperationService["confirm"]>[1];
      payload?: Record<string, unknown>;
    }>();
    if (body.action === "connection.rotate") requireApiScope(ctx, "connections:rotate");
    return json(
      localizePresentation(operations.confirm(body.confirmationId, body.action, body.payload ?? {}, actor(ctx)), ctx.language),
      202,
    );
  });

  router.get("/api/v1/backups/:name", { scope: "backups:read" }, (ctx) => backupDownload(ctx.params.name!));
}

function operationEvents(operations: OperationService, language: Locale) {
  let unsubscribe = () => {};
  let timer: ReturnType<typeof setInterval>;
  const stream = new ReadableStream({
    start: (controller) => {
      const push = (event: unknown) =>
        controller.enqueue(`event: operation\ndata: ${JSON.stringify(localizePresentation(event, language))}\n\n`);
      unsubscribe = operations.subscribe(push);
      controller.enqueue(`event: ready\ndata: {}\n\n`);
      timer = setInterval(() => controller.enqueue(": keepalive\n\n"), 15_000);
    },
    cancel: () => {
      unsubscribe();
      clearInterval(timer);
    },
  });
  return new Response(stream, {
    headers: { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" },
  });
}

function backupDownload(name: string) {
  if (!/^outpost-[0-9a-f-]+\.(age|tar)$/.test(name)) {
    throw new ServiceError(404, "Резервная копия не найдена", undefined, "backup.not_found");
  }
  const path = `${config.dataDir}/backups/${name}`;
  const file = Bun.file(path);
  if (!file.size) throw new ServiceError(404, "Резервная копия не найдена", undefined, "backup.not_found");
  return new Response(file, {
    headers: {
      "content-type": "application/octet-stream",
      "content-disposition": `attachment; filename="${name}"`,
      "cache-control": "private, no-store",
    },
  });
}
