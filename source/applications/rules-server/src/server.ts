import { isIP } from "node:net";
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

async function readBoundedText(
  request: Request,
  maxBytes: number,
  options?: { allowEmpty?: boolean; requireJsonContentType?: boolean },
): Promise<string> {
  const rawLen = request.headers.get("content-length");
  const length = rawLen !== null && rawLen.trim() !== "" ? Number(rawLen) : NaN;
  if (Number.isFinite(length) && length > maxBytes) {
    throw new RulesError(413, "Запрос слишком большой");
  }
  const rawContentType = request.headers.get("content-type")?.trim().toLowerCase() ?? "";
  const mediaType = rawContentType.split(";", 1)[0]?.trim() ?? "";
  if (options?.requireJsonContentType) {
    if (!options.allowEmpty && mediaType !== "application/json") {
      throw new RulesError(415, "Ожидался Content-Type: application/json");
    }
    if (options.allowEmpty && rawContentType && mediaType !== "application/json") {
      throw new RulesError(415, "Ожидался Content-Type: application/json");
    }
    if (options.allowEmpty && !rawContentType && Number.isFinite(length) && length > 0) {
      throw new RulesError(415, "Ожидался Content-Type: application/json");
    }
  }
  const reader = request.body?.getReader();
  if (!reader) {
    if (options?.allowEmpty) return "";
    throw new RulesError(400, "Ожидался корректный JSON");
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new RulesError(413, "Запрос слишком большой");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (size === 0) {
    if (options?.allowEmpty) return "";
    throw new RulesError(400, "Ожидался корректный JSON");
  }
  if (options?.requireJsonContentType && !rawContentType) {
    throw new RulesError(415, "Ожидался Content-Type: application/json");
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function readJson(request: Request, maxBytes = 256 * 1024, allowEmpty = false): Promise<unknown> {
  const text = await readBoundedText(request, maxBytes, { allowEmpty, requireJsonContentType: true });
  if (!text.trim()) {
    if (allowEmpty) return {};
    throw new RulesError(400, "Ожидался корректный JSON");
  }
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

function extractClientIp(request: Request): string | null {
  const realIp = request.headers.get("x-real-ip")?.trim();
  const forwardedParts = request.headers.get("x-forwarded-for")?.split(",").map((part) => part.trim()).filter(Boolean) ?? [];
  const candidates = [
    realIp,
    forwardedParts.at(-1),
  ];
  for (const candidate of candidates) {
    if (!candidate || candidate.length > 45) continue;
    if (isIP(candidate)) return candidate;
  }
  return null;
}

function etagMatches(header: string | null, etag: string): boolean {
  if (!header) return false;
  const normalize = (value: string) => value.trim().replace(/^W\//, "");
  const target = normalize(etag);
  return header.split(",").some((part) => {
    const trimmed = part.trim();
    return trimmed === "*" || normalize(trimmed) === target;
  });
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
        const ip = extractClientIp(request);
        const { payload, etag } = rules.feed(ip, request.headers.get("authorization") ?? undefined);
        if (etagMatches(request.headers.get("if-none-match"), etag)) {
          return new Response(null, { status: 304, headers: { etag, "cache-control": "private, no-cache" } });
        }
        return json(payload, 200, { etag, "cache-control": "private, no-cache" });
      }

      const rawPrincipal = auth.authenticate(getCookie(request, cookieName), request.headers.get("authorization") ?? undefined);
      const principal: Principal | null = opts.demo && !rawPrincipal
        ? { kind: "session", id: "demo", actor: "owner", scopes: new Set(apiScopes) }
        : rawPrincipal;
      if (method !== "GET" && method !== "HEAD" && principal?.kind === "session") {
        verifySameOrigin(request, origin);
        const rawCt = request.headers.get("content-type")?.trim() ?? "";
        if (rawCt && rawCt.split(";")[0]!.trim().toLowerCase() !== "application/json") {
          throw new RulesError(415, "Ожидался Content-Type: application/json");
        }
      }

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
        verifySameOrigin(request, origin);
        return json(await auth.loginOptions());
      }
      if (path === "/api/auth/login/verify" && method === "POST") {
        verifySameOrigin(request, origin);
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
        const p = requirePrincipal(principal, undefined, true);
        if (p.id === "demo") throw new RulesError(403, "Управление приглашениями недоступно в демо-режиме");
        const body = z.object({ label: z.string() }).parse(await readJson(request));
        return json(auth.createInvite(body.label), 201);
      }
      if (path === "/api/auth/invitations" && method === "GET") {
        requirePrincipal(principal, undefined, true);
        return json({ invitations: auth.listInvitations() });
      }
      if (path.startsWith("/api/auth/invitations/") && method === "DELETE") {
        const p = requirePrincipal(principal, undefined, true);
        if (p.id === "demo") throw new RulesError(403, "Управление приглашениями недоступно в демо-режиме");
        return json(auth.revokeInvitation(decodeParam(path.slice("/api/auth/invitations/".length))));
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
        const parsed = await readJson(request, 256 * 1024, true);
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
