import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import { z } from "zod";
import pkg from "../package.json";
import { apiScopes, normalizeBasePath, type ApiScope, type Principal, type RulesAuth } from "./auth";
import { handleRulesMcp } from "./mcp";
import { RulesError, type RulesStore } from "./rules";
import { renderUi } from "./ui";

export interface RulesHandlerOptions {
  origin: string;
  basePath?: string;
  demo?: boolean;
  version?: string;
}

const cookieName = "outpost_rules_session";

function getCookie(request: Request, name: string) {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) {
      try {
        return decodeURIComponent(v.join("="));
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

function decodeParam(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    throw new RulesError(400, "Некорректный параметр пути");
  }
}

async function readJson(request: Request, maxBytes = 256 * 1024): Promise<unknown> {
  const contentType = (request.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase();
  if (contentType !== "application/json") {
    throw new RulesError(415, "Ожидался Content-Type: application/json");
  }
  const length = Number(request.headers.get("content-length") ?? "");
  if (Number.isFinite(length) && length > maxBytes) throw new RulesError(413, "Запрос слишком большой");
  const text = await request.text();
  if (Buffer.byteLength(text, "utf8") > maxBytes) throw new RulesError(413, "Запрос слишком большой");
  if (!text.trim()) throw new RulesError(400, "Ожидался корректный JSON");
  try {
    return JSON.parse(text);
  } catch {
    throw new RulesError(400, "Ожидался корректный JSON");
  }
}

function verifySameOrigin(request: Request, expectedOrigin: string) {
  const reqOrigin = request.headers.get("origin");
  if (reqOrigin !== null) {
    if (reqOrigin.toLowerCase() !== expectedOrigin.toLowerCase()) {
      throw new RulesError(403, "Запрос с другого источника запрещён");
    }
    return;
  }
  if (request.headers.get("sec-fetch-site") !== "same-origin") {
    throw new RulesError(403, "Запрос с другого источника запрещён");
  }
}

function json(data: unknown, status = 200, headers?: HeadersInit) {
  return Response.json(data, {
    status,
    headers: {
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      ...headers,
    },
  });
}

function requirePrincipal(principal: Principal | null, scope?: ApiScope, sessionOnly = false): Principal {
  if (!principal) throw new RulesError(401, "Требуется вход");
  if (sessionOnly && principal.kind !== "session") throw new RulesError(403, "Доступно только из веб-интерфейса владельца");
  if (scope && !principal.scopes.has(scope)) throw new RulesError(403, `Недостаточно прав: требуется ${scope}`);
  return principal;
}

export function createRulesHandler(auth: RulesAuth, rules: RulesStore, opts: RulesHandlerOptions) {
  const origin = new URL(opts.origin).origin;
  const basePath = normalizeBasePath(opts.basePath);
  const secureCookie = origin.startsWith("https://");
  const version = opts.version ?? pkg.version;

  const cookiePath = basePath || "/";
  const sessionCookieHeader = (token: string) =>
    `${cookieName}=${encodeURIComponent(token)}; Path=${cookiePath}; HttpOnly; SameSite=Strict; Max-Age=${30 * 86400}${secureCookie ? "; Secure" : ""}`;
  const clearCookieHeader = () =>
    `${cookieName}=; Path=${cookiePath}; HttpOnly; SameSite=Strict; Max-Age=0${secureCookie ? "; Secure" : ""}`;

  return async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    let path = url.pathname;
    if (basePath) {
      if (path === basePath) {
        return new Response(null, { status: 302, headers: { location: `${basePath}/${url.search}` } });
      }
      if (!path.startsWith(`${basePath}/`)) return json({ error: "Not found" }, 404);
      path = path.slice(basePath.length);
    }
    const method = request.method;

    try {
      if (path === "/healthz" && method === "GET") return json({ ok: true, version });
      if (path === "/mcp") return await handleRulesMcp(request, auth, rules, origin);

      if (path === "/feed/v1/routes" && method === "GET") {
        const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || null;
        const { payload, etag } = rules.feed(ip, request.headers.get("authorization") ?? undefined);
        if (request.headers.get("if-none-match") === etag) {
          return new Response(null, { status: 304, headers: { etag, "cache-control": "private, no-cache" } });
        }
        return json(payload, 200, { etag, "cache-control": "private, no-cache" });
      }

      const rawPrincipal = auth.authenticate(getCookie(request, cookieName), request.headers.get("authorization") ?? undefined);
      if (method !== "GET" && method !== "HEAD" && rawPrincipal?.kind === "session") {
        verifySameOrigin(request, origin);
      }
      const principal: Principal | null = opts.demo && !rawPrincipal
        ? { kind: "session", id: "demo", actor: "owner", scopes: new Set(apiScopes) }
        : rawPrincipal;

      if (path === "/api/auth/state" && method === "GET") {
        return json({ ...auth.state(), demo: Boolean(opts.demo), version, authenticated: Boolean(principal?.kind === "session") });
      }
      if (path === "/api/auth/register/options" && method === "POST") {
        const body = z.object({ claimToken: z.string().optional(), inviteToken: z.string().optional(), label: z.string().optional() }).parse(await readJson(request));
        return json(await auth.registrationOptions(body, principal));
      }
      if (path === "/api/auth/register/verify" && method === "POST") {
        const body = z.object({
          challengeId: z.string().uuid(),
          response: z.record(z.string(), z.unknown()),
        }).parse(await readJson(request));
        const res = await auth.verifyRegistration(
          body.challengeId,
          body.response as unknown as RegistrationResponseJSON,
          request.headers.get("user-agent") ?? undefined,
        );
        return json({ ok: true }, 200, { "set-cookie": sessionCookieHeader(res.sessionToken) });
      }
      if (path === "/api/auth/login/options" && method === "POST") {
        return json(await auth.loginOptions());
      }
      if (path === "/api/auth/login/verify" && method === "POST") {
        const body = z.object({
          challengeId: z.string().uuid(),
          response: z.record(z.string(), z.unknown()).refine(
            (r) => typeof r.id === "string" && r.id.length > 0,
            "Некорректный ответ Passkey",
          ),
        }).parse(await readJson(request));
        const res = await auth.verifyLogin(
          body.challengeId,
          body.response as unknown as AuthenticationResponseJSON,
          request.headers.get("user-agent") ?? undefined,
        );
        return json({ ok: true }, 200, { "set-cookie": sessionCookieHeader(res.sessionToken) });
      }
      if (path === "/api/auth/logout" && method === "POST") {
        auth.logout(getCookie(request, cookieName));
        return json({ ok: true }, 200, { "set-cookie": clearCookieHeader() });
      }

      if (path === "/api/auth/passkeys" && method === "GET") {
        requirePrincipal(principal, undefined, true);
        return json({ passkeys: auth.listPasskeys() });
      }
      if (path.startsWith("/api/auth/passkeys/") && method === "DELETE") {
        requirePrincipal(principal, undefined, true);
        return json(auth.deletePasskey(decodeParam(path.slice("/api/auth/passkeys/".length))));
      }
      if (path === "/api/auth/invites" && method === "POST") {
        requirePrincipal(principal, undefined, true);
        const body = z.object({ label: z.string() }).parse(await readJson(request));
        return json(auth.createInvite(body.label), 201);
      }
      if (path === "/api/auth/tokens" && method === "GET") {
        requirePrincipal(principal, undefined, true);
        return json({ tokens: auth.listApiTokens() });
      }
      if (path === "/api/auth/tokens" && method === "POST") {
        requirePrincipal(principal, undefined, true);
        return json(auth.createApiToken(await readJson(request)), 201);
      }
      if (path.startsWith("/api/auth/tokens/") && method === "DELETE") {
        requirePrincipal(principal, undefined, true);
        return json(auth.revokeApiToken(decodeParam(path.slice("/api/auth/tokens/".length))));
      }

      if (path === "/api/rules" && method === "GET") {
        requirePrincipal(principal, "rules:read");
        return json(rules.state());
      }
      if (path === "/api/rules/diff" && method === "GET") {
        requirePrincipal(principal, "rules:read");
        return json(rules.diff());
      }
      if (path === "/api/revisions" && method === "GET") {
        requirePrincipal(principal, "rules:read");
        return json({ revisions: rules.revisions() });
      }
      if (path === "/api/rules" && method === "POST") {
        const p = requirePrincipal(principal, "rules:write");
        return json(rules.add(await readJson(request), p.actor), 201);
      }
      if (path === "/api/rules/reorder" && method === "POST") {
        const p = requirePrincipal(principal, "rules:write");
        const body = z.object({ ids: z.array(z.string().uuid()) }).parse(await readJson(request, 2 * 1024 * 1024));
        return json(rules.reorder(body.ids, p.actor));
      }
      if (path === "/api/rules/groups/rename" && method === "POST") {
        const p = requirePrincipal(principal, "rules:write");
        const body = z.object({ from: z.string(), to: z.string() }).parse(await readJson(request));
        return json(rules.renameGroup(body.from, body.to, p.actor));
      }
      if (path === "/api/rules/groups/auto" && method === "POST") {
        const p = requirePrincipal(principal, "rules:write");
        return json(rules.autoGroup(p.actor));
      }
      if (path === "/api/rules/import" && method === "POST") {
        const p = requirePrincipal(principal, "rules:write");
        return json(rules.importRules(await readJson(request, 4 * 1024 * 1024), p.actor));
      }
      if (path === "/api/rules/publish" && method === "POST") {
        const p = requirePrincipal(principal, "rules:write");
        const maxPublishBytes = 256 * 1024;
        const len = Number(request.headers.get("content-length") ?? "");
        if (Number.isFinite(len) && len > maxPublishBytes) throw new RulesError(413, "Запрос слишком большой");
        const raw = await request.text();
        if (Buffer.byteLength(raw, "utf8") > maxPublishBytes) throw new RulesError(413, "Запрос слишком большой");
        const parsed = raw.trim() ? (() => { try { return JSON.parse(raw); } catch { throw new RulesError(400, "Ожидался корректный JSON"); } })() : {};
        const body = z.object({ note: z.string().max(500).default("") }).parse(parsed);
        return json(rules.publish(body.note, p.actor));
      }
      if (path === "/api/rules/discard" && method === "POST") {
        const p = requirePrincipal(principal, "rules:write");
        return json(rules.discard(p.actor));
      }
      const rollbackMatch = /^\/api\/rules\/rollback\/(\d+)$/.exec(path);
      if (rollbackMatch && method === "POST") {
        const p = requirePrincipal(principal, "rules:write");
        return json(rules.rollback(Number(rollbackMatch[1]), p.actor));
      }
      if (path.startsWith("/api/rules/") && method === "PATCH") {
        const p = requirePrincipal(principal, "rules:write");
        return json(rules.update(decodeParam(path.slice("/api/rules/".length)), await readJson(request), p.actor));
      }
      if (path.startsWith("/api/rules/") && method === "DELETE") {
        const p = requirePrincipal(principal, "rules:write");
        return json(rules.remove(decodeParam(path.slice("/api/rules/".length)), p.actor));
      }

      if (path === "/api/feeds" && method === "GET") {
        requirePrincipal(principal, "feeds:read");
        return json({ feeds: rules.listFeedTokens() });
      }
      if (path === "/api/feeds" && method === "POST") {
        const p = requirePrincipal(principal, "feeds:write");
        const body = z.object({ name: z.string() }).parse(await readJson(request));
        return json(rules.createFeedToken(body.name, p.actor), 201);
      }
      if (path.startsWith("/api/feeds/") && method === "DELETE") {
        const p = requirePrincipal(principal, "feeds:write");
        return json(rules.revokeFeedToken(decodeParam(path.slice("/api/feeds/".length)), p.actor));
      }

      if (method === "GET" && (path === "/" || path === "/index.html")) {
        return new Response(renderUi({ basePath, version, demo: Boolean(opts.demo) }), {
          headers: {
            "content-type": "text/html; charset=utf-8",
            "cache-control": "no-store",
            "x-frame-options": "DENY",
            "x-content-type-options": "nosniff",
            "referrer-policy": "no-referrer",
            "content-security-policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'",
          },
        });
      }

      return json({ error: "Not found" }, 404);
    } catch (error) {
      if (error instanceof RulesError) return json({ error: error.message }, error.status);
      if (error instanceof z.ZodError) return json({ error: error.issues[0]?.message ?? "Некорректные данные" }, 400);
      return json({ error: "Внутренняя ошибка сервера" }, 500);
    }
  };
}
