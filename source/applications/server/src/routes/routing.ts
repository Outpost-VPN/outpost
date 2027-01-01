import { z } from "zod";
import { ServiceError } from "@outpost/core/errors";
import { actor, json, type HttpRouter } from "../http-router";
import type { RouteService } from "@outpost/core/routing/routes";
import type { RouteSubscriptionService } from "@outpost/core/routing/route-subscription";
import type { RuleSetService } from "@outpost/core/routing/rulesets";

export function registerRoutingRoutes(
  router: HttpRouter,
  deps: { routes: RouteService; routeSubscription: RouteSubscriptionService; rulesets: RuleSetService },
) {
  const { routes, routeSubscription, rulesets } = deps;

  router.get("/api/v1/routes", { scope: "routes:read" }, () => json(routes.state()));
  router.get("/api/v1/routes/revisions", { scope: "routes:read" }, () => json({ revisions: routes.revisions() }));
  router.get("/api/v1/routes/preview", { scope: "routes:read" }, () => json(routes.preview()));
  router.post("/api/v1/routes", { scope: "routes:write" }, async (ctx) =>
    json(routes.add(await ctx.json(), actor(ctx)), 201),
  );
  router.patch("/api/v1/routes/:id", { scope: "routes:write" }, async (ctx) =>
    json(routes.update(ctx.params.id!, await ctx.json(), actor(ctx))),
  );
  router.delete("/api/v1/routes/:id", { scope: "routes:write" }, (ctx) =>
    json(routes.remove(ctx.params.id!, actor(ctx))),
  );
  router.post("/api/v1/routes/reorder", { scope: "routes:write" }, async (ctx) => {
    const body = z.object({ ids: z.array(z.string().min(1)) }).parse(await ctx.json());
    return json(routes.reorder(body.ids, actor(ctx)));
  });
  router.post("/api/v1/routes/publish", { scope: "routes:write" }, async (ctx) => {
    const body = z.object({ note: z.string().max(500).optional() }).parse(await ctx.json());
    return json(routes.publish(body.note ?? "", actor(ctx)));
  });
  router.post("/api/v1/routes/discard", { scope: "routes:write" }, (ctx) => json(routes.discard(actor(ctx))));
  router.post("/api/v1/routes/rollback/:version", { scope: "routes:write" }, (ctx) => {
    const version = Number(ctx.params.version);
    if (!Number.isSafeInteger(version) || version < 1) {
      throw new ServiceError(400, "Ревизия маршрутов не найдена", undefined, "route.revision_not_found");
    }
    return json(routes.rollback(version, actor(ctx)));
  });
  router.get("/api/v1/routes/subscription", { scope: "routes:read" }, () => json(routeSubscription.state()));
  router.put("/api/v1/routes/subscription", { scope: "routes:write" }, async (ctx) =>
    json(await routeSubscription.configure(await ctx.json(), actor(ctx))),
  );
  router.post("/api/v1/routes/subscription/refresh", { scope: "routes:write" }, async (ctx) =>
    json(await routeSubscription.refresh(true, actor(ctx))),
  );

  router.get("/api/v1/rulesets", "owner", () => json(rulesets.state()));
  router.post("/api/v1/rulesets/refresh", "owner", async () => json(await rulesets.refresh(true)));

  router.get("/rulesets/:family/:code", "public", (ctx) => {
    let family: string;
    let code: string;
    try {
      family = decodeURIComponent(ctx.params.family!);
      code = decodeURIComponent(ctx.params.code!);
    } catch {
      throw new ServiceError(400, "Некорректный путь", undefined, "request.invalid_path");
    }
    const result = rulesets.file(family, code);
    if (ctx.request.headers.get("if-none-match") === result.etag) {
      return new Response(null, {
        status: 304,
        headers: { etag: result.etag, "cache-control": "public, max-age=86400, stale-if-error=604800" },
      });
    }
    return new Response(result.file, {
      headers: {
        "content-type": "application/octet-stream",
        "cache-control": "public, max-age=86400, stale-if-error=604800",
        etag: result.etag,
        "x-ruleset-version": result.version,
      },
    });
  });
}
