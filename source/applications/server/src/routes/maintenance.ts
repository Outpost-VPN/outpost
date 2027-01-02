import { z } from "zod";
import type { Locale } from "@outpost/shared/i18n";
import { config } from "@outpost/core/config";
import type { OutpostDatabase } from "@outpost/core/db/database";
import { ServiceError } from "@outpost/core/errors";
import { actor, json, requireApiScope, type HttpRouter, type RequestContext } from "../http-router";
import type { ApplicationUpdateState } from "@outpost/core/maintenance/application-updates";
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
    const state = await system.state(ctx.language, { includeTransportSecrets: !ctx.owner?.scopes });
    const safeState = ctx.owner?.scopes ? { ...state, updates: updateResponse(state.updates) } : state;
    return json(localizePresentation(safeState, ctx.language));
  });

  router.get("/api/v1/settings", { scope: "settings:read" }, () => json(system.settings()));
  router.patch("/api/v1/settings", { scope: "settings:write" }, async (ctx) =>
    json(system.updateSettings(await ctx.json(), actor(ctx))),
  );

  router.get("/api/v1/updates", { scope: "operations:read" }, () =>
    json(updateResponse(system.updates.state()), 200, { "cache-control": "no-store" }),
  );
  const updateAccess = { scope: "operations:write", strict: true };
  router.post("/api/v1/updates/check", updateAccess, async (ctx) => {
    if (!ctx.owner?.scopes) return json(await system.updates.check(actor(ctx)));
    await validateUpdateRequest(ctx);
    const state = await system.updates.check(actor(ctx));
    if (state.status === "failed") throw new ServiceError(502, "Не удалось проверить обновления", undefined, "update.check_failed");
    return json(updateResponse(state));
  });
  router.post("/api/v1/updates/prepare", updateAccess, async (ctx) => {
    if (!ctx.owner?.scopes) return json(await system.updates.prepare(actor(ctx)));
    await validateUpdateRequest(ctx);
    try {
      const prepared = await system.updates.prepare(actor(ctx));
      return json({ ...updateResponse(prepared), payload: prepared.payload });
    } catch (error) {
      if (error instanceof ServiceError && error.status === 409) throw error;
      throw new ServiceError(502, "Не удалось подготовить обновление", undefined, "update.failed");
    }
  });

  router.get("/api/v1/operations", { scope: "operations:read" }, (ctx) =>
    json({ operations: localizePresentation(operations.list({ includeDiagnostics: canReadDiagnostics(ctx) }), ctx.language) }),
  );
  router.get("/api/v1/operations/events", { scope: "operations:read" }, (ctx) =>
    operationEvents(operations, ctx.language, canReadDiagnostics(ctx), ctx.request.signal),
  );
  router.get("/api/v1/operations/:id", { scope: "operations:read" }, (ctx) => {
    const includeSamples = ctx.url.searchParams.get("includeSamples") === "true";
    const record = operations.get(ctx.params.id!, false);
    if (record.kind === "diagnostic" || includeSamples) {
      requireApiScope(ctx, "diagnostics:read");
    }
    const full = includeSamples && record.kind === "diagnostic" ? operations.get(ctx.params.id!, true) : record;
    return json(localizePresentation(full, ctx.language));
  });
  router.post("/api/v1/operations/preview", { scope: "operations:write", strict: true }, async (ctx) => {
    const body = previewBodySchema.parse(await ctx.json());
    if (body.action === "connection.rotate") requireApiScope(ctx, "connections:rotate");
    if (body.action === "engine.update") requireApiScope(ctx, "engines:write");
    return json(localizePresentation(operations.preview(body.action, body.payload, actor(ctx)), ctx.language), 201);
  });
  router.post("/api/v1/operations/confirm", { scope: "operations:write", strict: true }, async (ctx) => {
    const body = confirmBodySchema.parse(await ctx.json());
    if (body.action === "connection.rotate") requireApiScope(ctx, "connections:rotate");
    if (body.action === "engine.update") requireApiScope(ctx, "engines:write");
    return json(
      localizePresentation(operations.confirm(body.confirmationId, body.action, body.payload, actor(ctx)), ctx.language),
      202,
    );
  });

  router.get("/api/v1/backups/:name", { scope: "backups:read", strict: true }, (ctx) => backupDownload(ctx.params.name!));
}

async function validateUpdateRequest(ctx: RequestContext) {
  const body = await ctx.json({ allowEmpty: true });
  if ([...ctx.url.searchParams.keys()].some((key) => key !== "lang") || !z.object({}).strict().safeParse(body).success) {
    throw new ServiceError(400, "Проверка и подготовка обновления не принимают параметры", undefined, "validation.invalid");
  }
}

// Never forward raw download or verifier diagnostics (e.g. signed redirect URLs).
function updateResponse(state: ApplicationUpdateState) {
  const { status, channel, current, latest, available, ready, checkedAt, publishedAt, size, notes } = state;
  return { status, channel, current, latest, available, ready, checkedAt, publishedAt, size, notes,
    error: status === "failed" ? "update.failed" : null };
}

function canReadDiagnostics(ctx: RequestContext) {
  const scopes = ctx.owner?.scopes;
  return !scopes || scopes.includes("*") || scopes.includes("diagnostics:read") || scopes.includes("read");
}

function operationEvents(
  operations: OperationService,
  language: Locale,
  includeDiagnostics: boolean,
  signal: AbortSignal,
) {
  let closed = false;
  let unsubscribe = () => {};
  let timer: ReturnType<typeof setInterval> | undefined;
  const encoder = new TextEncoder();
  const cleanup = () => {
    if (closed) return;
    closed = true;
    signal.removeEventListener("abort", onAbort);
    unsubscribe();
    unsubscribe = () => {};
    if (timer) {
      clearInterval(timer);
      timer = undefined;
    }
  };
  const onAbort = () => cleanup();
  const stream = new ReadableStream({
    start: (controller) => {
      if (signal.aborted) {
        cleanup();
        try {
          controller.close();
        } catch {}
        return;
      }
      signal.addEventListener("abort", onAbort, { once: true });
      const push = (event: unknown) => {
        if (closed) return;
        if (!includeDiagnostics && event && typeof event === "object" && (event as { kind?: unknown }).kind === "diagnostic") {
          return;
        }
        try {
          controller.enqueue(encoder.encode(`event: operation\ndata: ${JSON.stringify(localizePresentation(event, language))}\n\n`));
        } catch {
          cleanup();
        }
      };
      unsubscribe = operations.subscribe(push);
      try {
        controller.enqueue(encoder.encode(`event: ready\ndata: {}\n\n`));
      } catch {
        cleanup();
        return;
      }
      timer = setInterval(() => {
        if (closed) return;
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
