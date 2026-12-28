import { z } from "zod";
import type { Locale } from "@outpost/shared/i18n";
import { config } from "@outpost/core/config";
import type { OutpostDatabase } from "@outpost/core/db/database";
import { ServiceError } from "@outpost/core/errors";
import { actor, json, requireApiScope, type HttpRouter } from "../http-router";
import { localizePresentation } from "@outpost/core/i18n";
import type { MonitoringService } from "@outpost/core/observability/monitoring";
import type { OperationAction, OperationService } from "@outpost/core/maintenance/operations";
import type { SystemService } from "@outpost/core/maintenance/system";

const operationActions = [
  "service.restart", "service.start", "service.stop", "engine.update",
  "nginx.reload", "update.apply", "backup.export", "connection.rotate",
] as const satisfies readonly OperationAction[];

const previewBodySchema = z.object({
  action: z.enum(operationActions),
  payload: z.record(z.string(), z.unknown()).default({}),
});

const confirmBodySchema = z.object({
  confirmationId: z.string().uuid(),
  action: z.enum(operationActions),
  payload: z.record(z.string(), z.unknown()).default({}),
});

export function registerMaintenanceRoutes(
  router: HttpRouter,
  deps: {
    db: OutpostDatabase;
    system: SystemService;
    operations: OperationService;
    monitoring: MonitoringService;
  },
) {
  const { db, system, operations, monitoring } = deps;

  router.get("/healthz", "public", () => json({ ok: true, version: config.version }));
  router.get("/readyz", "public", () => {
    try {
      const probe = db.raw.query<{ ok: number }, []>("SELECT 1 AS ok").get();
      if (probe?.ok === 1) return json({ ok: true, database: true });
    } catch {
      // Fall through to 503 below.
    }
    return json({ ok: false, database: false }, 503);
  });

  router.get("/api/v1/status", { scope: "status:read" }, () => json(system.status()));
  router.get("/api/v1/system", { scope: "system:read" }, async (ctx) => {
    await monitoring.refreshServices();
    return json(localizePresentation(await system.state(ctx.language, { includeTransportSecrets: !ctx.owner?.scopes }), ctx.language));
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
    const body = previewBodySchema.parse(await ctx.json());
    if (body.action === "connection.rotate") requireApiScope(ctx, "connections:rotate");
    return json(localizePresentation(operations.preview(body.action, body.payload, actor(ctx)), ctx.language), 201);
  });
  router.post("/api/v1/operations/confirm", { scope: "operations:write" }, async (ctx) => {
    const body = confirmBodySchema.parse(await ctx.json());
    if (body.action === "connection.rotate") requireApiScope(ctx, "connections:rotate");
    return json(
      localizePresentation(operations.confirm(body.confirmationId, body.action, body.payload, actor(ctx)), ctx.language),
      202,
    );
  });

  router.get("/api/v1/backups/:name", { scope: "backups:read", strict: true }, (ctx) => backupDownload(ctx.params.name!));
}

function operationEvents(operations: OperationService, language: Locale) {
  let unsubscribe = () => {};
  let timer: ReturnType<typeof setInterval> | undefined;
  const encoder = new TextEncoder();
  const cleanup = () => {
    unsubscribe();
    unsubscribe = () => {};
    if (timer) {
      clearInterval(timer);
      timer = undefined;
    }
  };
  const stream = new ReadableStream({
    start: (controller) => {
      const push = (event: unknown) => {
        try {
          controller.enqueue(encoder.encode(`event: operation\ndata: ${JSON.stringify(localizePresentation(event, language))}\n\n`));
        } catch {
          cleanup();
        }
      };
      unsubscribe = operations.subscribe(push);
      controller.enqueue(encoder.encode(`event: ready\ndata: {}\n\n`));
      timer = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": keepalive\n\n"));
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
