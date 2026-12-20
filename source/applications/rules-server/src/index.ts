import { z } from "zod";
import { RulesAuth, type ApiScope, type Principal } from "./auth";
import { RulesDatabase } from "./db";
import { handleRulesMcp } from "./mcp";
import { RulesError, RulesStore } from "./rules";
import { renderUi } from "./ui";

const listen = process.env.RULES_LISTEN ?? "127.0.0.1:8282";
const [hostname, rawPort] = listen.split(":");
const port = Number(rawPort || "8282");
const dataDir = process.env.RULES_DATA_DIR ?? "/var/lib/outpost-rules";
const dbPath = `${dataDir.replace(/\/$/, "")}/rules.sqlite`;
const origin = process.env.RULES_ORIGIN ?? `http://localhost:${port}`;
const rpID = process.env.RULES_RP_ID ?? new URL(origin).hostname;
const rpName = process.env.RULES_RP_NAME ?? "Outpost Rules";
const secureCookie = origin.startsWith("https://");
const cookieName = "outpost_rules_session";

const db = new RulesDatabase(dbPath);
const auth = new RulesAuth(db, { rpName, rpID, origin });
const rules = new RulesStore(db);

const args = Bun.argv.slice(2);
if (args[0] === "init-link") {
  console.log(auth.issueClaim().url);
  db.close();
  process.exit(0);
}
if (args[0] === "import-rules" && args[1]) {
  const raw = JSON.parse(await Bun.file(args[1]).text());
  const list = Array.isArray(raw) ? raw : raw.rules;
  const imported = rules.importRules({ mode: "replace", rules: list }, "cli");
  const published = rules.publish("Initial import", "cli");
  console.log(JSON.stringify({ imported: imported.draft.length, activeVersion: published.activeVersion }));
  db.close();
  process.exit(0);
}
if (args[0] === "create-feed-token" && args[1]) {
  console.log(JSON.stringify(rules.createFeedToken(args[1], "cli")));
  db.close();
  process.exit(0);
}

function getCookie(request: Request, name: string) {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return undefined;
}

function sessionCookieHeader(token: string) {
  return `${cookieName}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * 86400}${secureCookie ? "; Secure" : ""}`;
}

function clearCookieHeader() {
  return `${cookieName}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secureCookie ? "; Secure" : ""}`;
}

function json(data: unknown, status = 200, headers?: HeadersInit) {
  return Response.json(data, { status, headers: { "cache-control": "no-store", ...headers } });
}

function requirePrincipal(principal: Principal | null, scope?: ApiScope, sessionOnly = false): Principal {
  if (!principal) throw new RulesError(401, "Требуется вход");
  if (sessionOnly && principal.kind !== "session") throw new RulesError(403, "Доступно только из веб-интерфейса владельца");
  if (scope && !principal.scopes.has(scope)) throw new RulesError(403, `Недостаточно прав: требуется ${scope}`);
  return principal;
}

async function handle(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  try {
    if (path === "/healthz" && method === "GET") return json({ ok: true, version: "2.1.0" });
    if (path === "/mcp") return await handleRulesMcp(request, auth, rules, origin);

    if (path === "/feed/v1/routes" && method === "GET") {
      const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || null;
      const { payload, etag } = rules.feed(ip, request.headers.get("authorization") ?? undefined);
      if (request.headers.get("if-none-match") === etag) {
        return new Response(null, { status: 304, headers: { etag, "cache-control": "private, no-cache" } });
      }
      return json(payload, 200, { etag, "cache-control": "private, no-cache" });
    }

    const principal = auth.authenticate(getCookie(request, cookieName), request.headers.get("authorization") ?? undefined);

    if (path === "/api/auth/state" && method === "GET") {
      return json({ ...auth.state(), authenticated: Boolean(principal?.kind === "session") });
    }
    if (path === "/api/auth/register/options" && method === "POST") {
      const body = z.object({ claimToken: z.string().optional(), inviteToken: z.string().optional(), label: z.string().optional() }).parse(await request.json());
      return json(await auth.registrationOptions(body, principal));
    }
    if (path === "/api/auth/register/verify" && method === "POST") {
      const body = z.object({ challengeId: z.string().uuid(), response: z.any() }).parse(await request.json());
      const res = await auth.verifyRegistration(body.challengeId, body.response, request.headers.get("user-agent") ?? undefined);
      return json({ ok: true }, 200, { "set-cookie": sessionCookieHeader(res.sessionToken) });
    }
    if (path === "/api/auth/login/options" && method === "POST") {
      return json(await auth.loginOptions());
    }
    if (path === "/api/auth/login/verify" && method === "POST") {
      const body = z.object({ challengeId: z.string().uuid(), response: z.any() }).parse(await request.json());
      const res = await auth.verifyLogin(body.challengeId, body.response, request.headers.get("user-agent") ?? undefined);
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
      return json(auth.deletePasskey(decodeURIComponent(path.slice("/api/auth/passkeys/".length))));
    }
    if (path === "/api/auth/invites" && method === "POST") {
      requirePrincipal(principal, undefined, true);
      const body = z.object({ label: z.string() }).parse(await request.json());
      return json(auth.createInvite(body.label), 201);
    }
    if (path === "/api/auth/tokens" && method === "GET") {
      requirePrincipal(principal, undefined, true);
      return json({ tokens: auth.listApiTokens() });
    }
    if (path === "/api/auth/tokens" && method === "POST") {
      requirePrincipal(principal, undefined, true);
      return json(auth.createApiToken(await request.json()), 201);
    }
    if (path.startsWith("/api/auth/tokens/") && method === "DELETE") {
      requirePrincipal(principal, undefined, true);
      return json(auth.revokeApiToken(path.slice("/api/auth/tokens/".length)));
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
      return json(rules.add(await request.json(), p.actor), 201);
    }
    if (path === "/api/rules/reorder" && method === "POST") {
      const p = requirePrincipal(principal, "rules:write");
      const body = z.object({ ids: z.array(z.string().uuid()) }).parse(await request.json());
      return json(rules.reorder(body.ids, p.actor));
    }
    if (path === "/api/rules/import" && method === "POST") {
      const p = requirePrincipal(principal, "rules:write");
      return json(rules.importRules(await request.json(), p.actor));
    }
    if (path === "/api/rules/publish" && method === "POST") {
      const p = requirePrincipal(principal, "rules:write");
      const body = z.object({ note: z.string().max(500).default("") }).parse(await request.json().catch(() => ({})));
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
      return json(rules.update(path.slice("/api/rules/".length), await request.json(), p.actor));
    }
    if (path.startsWith("/api/rules/") && method === "DELETE") {
      const p = requirePrincipal(principal, "rules:write");
      return json(rules.remove(path.slice("/api/rules/".length), p.actor));
    }

    if (path === "/api/feeds" && method === "GET") {
      requirePrincipal(principal, "feeds:read");
      return json({ feeds: rules.listFeedTokens() });
    }
    if (path === "/api/feeds" && method === "POST") {
      const p = requirePrincipal(principal, "feeds:write");
      const body = z.object({ name: z.string() }).parse(await request.json());
      return json(rules.createFeedToken(body.name, p.actor), 201);
    }
    if (path.startsWith("/api/feeds/") && method === "DELETE") {
      const p = requirePrincipal(principal, "feeds:write");
      return json(rules.revokeFeedToken(path.slice("/api/feeds/".length), p.actor));
    }

    if (method === "GET" && (path === "/" || path === "/index.html")) {
      return new Response(renderUi(), {
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store",
          "x-frame-options": "DENY",
          "x-content-type-options": "nosniff",
        },
      });
    }

    return json({ error: "Not found" }, 404);
  } catch (error) {
    if (error instanceof RulesError) return json({ error: error.message }, error.status);
    if (error instanceof z.ZodError) return json({ error: error.issues[0]?.message ?? "Некорректные данные" }, 400);
    return json({ error: error instanceof Error ? error.message : String(error) }, 500);
  }
}

const server = Bun.serve({ hostname: hostname || "127.0.0.1", port, fetch: handle });
console.info(`Outpost Rules Server listening on ${server.url.origin} (public origin: ${origin})`);
if (!auth.owner()) {
  console.info(`First-run Passkey setup link: ${auth.issueClaim().url}`);
}

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => {
    db.close();
    server.stop(true);
    process.exit(0);
  });
}
