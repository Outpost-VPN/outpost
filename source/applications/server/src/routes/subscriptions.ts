import QRCode from "qrcode";
import type { ClientProfile, ConnectionMethod } from "@outpost/shared/connection-methods";
import type { EngineId } from "@outpost/shared/engines";
import type { ProtocolId } from "@outpost/shared/protocols";
import { config } from "@outpost/core/config";
import type { ConnectionService } from "@outpost/core/connections/connections";
import type { OutpostDatabase } from "@outpost/core/db/database";
import type { ConnectionMethodService } from "@outpost/core/engines/connection-methods";
import { ServiceError } from "@outpost/core/errors";
import { contentResponse, type HttpRouter, type RequestContext } from "../http-router";
import type { SystemService } from "@outpost/core/maintenance/system";
import type { RouteService } from "@outpost/core/routing/routes";
import type { RouteSubscriptionService } from "@outpost/core/routing/route-subscription";
import type { RuleSetService } from "@outpost/core/routing/rulesets";
import {
  advancedDefinition,
  application,
  ApplicationProfile,
  detectPlatform,
  renderCatalogPage,
} from "@outpost/core/subscriptions/catalog";
import { renderLinkRoutes, renderers, type SubscriptionWireFormat } from "@outpost/core/subscriptions/subscriptions";

export function registerSubscriptionRoutes(
  router: HttpRouter,
  deps: {
    db: OutpostDatabase;
    connections: ConnectionService;
    routes: RouteService;
    routeSubscription: RouteSubscriptionService;
    rulesets: RuleSetService;
    methods: ConnectionMethodService;
    system: SystemService;
    methodAvailability: () => { methods: ConnectionMethod[]; installed: EngineId[] };
  },
) {
  const { db, connections, routes, routeSubscription, rulesets, methods, system, methodAvailability } = deps;

  const renderProfile = async (
    ctx: RequestContext,
    client: {
      format: SubscriptionWireFormat;
      appId?: string;
      clientProfile?: ClientProfile;
      protocols?: readonly ProtocolId[];
    },
    head: boolean,
  ) => {
    const token = ctx.params.token!;
    const connection = connections.bySubscriptionToken(token);
    const credentials = connections.credentials(connection.id);
    const activeRoutes = rulesets.materialize(routes.published());
    const enabledEngines = db.engines.installed();
    const rendered = renderers[client.format].render({
      connection,
      credentials,
      routes: activeRoutes,
      subscriptionToken: token,
      methods: methods.list(),
      clientProfile: client.clientProfile,
      protocols: client.protocols,
      enabledEngines,
      clientPlatform: detectPlatform(ctx.request.headers.get("user-agent") ?? ""),
      linkClient: client.appId === "happ" ? "happ" : "incy",
      network: system.networkSettings(),
    });
    const stashQuery = client.clientProfile === "mihomo-modern" ? "?profile=modern" : "";
    const body =
      client.appId === "stash"
        ? `#SUBSCRIBED ${config.origin}/s/${token}/apps/stash${stashQuery}\n${rendered.body}`
        : rendered.body;
    const response = await contentResponse(ctx.request, body, rendered.contentType, head, rendered.headers);
    if (!head && (response.status === 200 || response.status === 304)) connections.markFetched(connection.id);
    return response;
  };

  const handleSubscription = async (ctx: RequestContext, head = false) => {
    const token = ctx.params.token!;
    const connection = connections.bySubscriptionToken(token);
    if (ctx.url.searchParams.has("format")) {
      return new Response(head ? null : "Legacy format URLs are gone", {
        status: 410,
        headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "private, no-store" },
      });
    }
    const requestedPlatform = ctx.url.searchParams.get("platform");
    if (!requestedPlatform) {
      const profile = universalSubscription(ctx.request);
      if (profile) return renderProfile(ctx, profile, head);
    }
    const baseUrl = `${config.origin}/s/${token}`;
    const platform = requestedPlatform ?? detectPlatform(ctx.request.headers.get("user-agent") ?? "");
    const html = renderCatalogPage(connection, baseUrl, platform, ctx.language, methodAvailability());
    return contentResponse(ctx.request, html, "text/html; charset=utf-8", head);
  };

  const handleApplicationProfile = async (ctx: RequestContext, head = false) => {
    const item = application(ctx.params.appId!);
    if (!item) throw new ServiceError(404, "Приложение не найдено", undefined, "subscription.app_not_found");
    return renderProfile(ctx, new ApplicationProfile(item, ctx.url.searchParams.get("profile")), head);
  };

  const handleAdvancedProfile = async (ctx: RequestContext, head = false) => {
    const item = advancedDefinition(ctx.params.target!);
    if (!item) throw new ServiceError(404, "Профиль не найден", undefined, "subscription.profile_not_found");
    return renderProfile(ctx, { format: item.format, clientProfile: item.clientProfile }, head);
  };

  const handleQr = async (ctx: RequestContext, head = false) => {
    const token = ctx.params.token!;
    connections.bySubscriptionToken(token);
    const target = ctx.params.target!;
    if (!target.endsWith(".svg")) throw new ServiceError(404, "QR-код не найден", undefined, "subscription.qr_not_found");
    const id = target.slice(0, -4);
    const baseUrl = `${config.origin}/s/${token}`;
    let value = baseUrl;
    if (id !== "landing") {
      const item = application(id);
      if (!item) throw new ServiceError(404, "QR-код не найден", undefined, "subscription.qr_not_found");
      const profileUrl = new ApplicationProfile(item, ctx.url.searchParams.get("profile")).url(baseUrl);
      value = item.deepLink?.(profileUrl) ?? profileUrl;
    }
    const svg = await QRCode.toString(value, { type: "svg", margin: 1, width: 320, errorCorrectionLevel: "M" });
    return contentResponse(ctx.request, svg, "image/svg+xml; charset=utf-8", head);
  };

  const handleLinkRoutes = async (ctx: RequestContext, head = false) => {
    const token = ctx.params.token!;
    connections.bySubscriptionToken(token);
    const rendered = renderLinkRoutes(rulesets.materialize(routes.published()), system.networkSettings());
    const version = db.setting("active_route_version", 0);
    const sub = routeSubscription.summary();
    const headerVersion = sub.enabled && sub.remoteVersion ? `${version}+sub${sub.remoteVersion}` : String(version);
    return contentResponse(ctx.request, rendered.body, rendered.contentType, head, {
      "x-routes-version": headerVersion,
    });
  };

  router.get("/s/:token/routes", "public", (ctx) => handleLinkRoutes(ctx));
  router.head("/s/:token/routes", "public", (ctx) => handleLinkRoutes(ctx, true));
  router.get("/s/:token/apps/:appId", "public", (ctx) => handleApplicationProfile(ctx));
  router.head("/s/:token/apps/:appId", "public", (ctx) => handleApplicationProfile(ctx, true));
  router.get("/s/:token/advanced/:target", "public", (ctx) => handleAdvancedProfile(ctx));
  router.head("/s/:token/advanced/:target", "public", (ctx) => handleAdvancedProfile(ctx, true));
  router.get("/s/:token/qr/:target", "public", (ctx) => handleQr(ctx));
  router.head("/s/:token/qr/:target", "public", (ctx) => handleQr(ctx, true));
  router.get("/s/:token", "public", (ctx) => handleSubscription(ctx));
  router.head("/s/:token", "public", (ctx) => handleSubscription(ctx, true));
}

function universalSubscription(request: Request): { format: SubscriptionWireFormat; appId?: string } | null {
  const agent = (request.headers.get("user-agent") ?? "").toLowerCase();
  if (/stash/.test(agent)) return { format: "mihomo", appId: "stash" };
  if (/mihomo|clash|everywhere|flclash/.test(agent)) return { format: "mihomo" };
  if (/sing-box|singbox|sfa|sfi|sfm/.test(agent)) return { format: "sing-box" };
  if (/incy/.test(agent)) return { format: "links" };
  if (/happ/.test(agent)) return { format: "links", appId: "happ" };
  if (/xray|v2ray|foxray|streisand/.test(agent)) return { format: "xray" };
  if ((request.headers.get("accept") ?? "").includes("text/html")) return null;
  return { format: "xray" };
}
