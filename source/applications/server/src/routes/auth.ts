import { chmod, mkdir, unlink } from "node:fs/promises";
import { join } from "node:path";
import { config } from "@outpost/core/config";
import { ServiceError } from "@outpost/core/errors";
import { actor, cookie, empty, json, type HttpRouter } from "../http-router";
import { expiredSessionCookie, sessionResponse } from "../http-static";
import type { SetupService } from "@outpost/core/setup/setup";
import type { AuthService } from "@outpost/core/auth/webauthn";

export function registerAuthRoutes(router: HttpRouter, deps: { auth: AuthService; setup: SetupService }) {
  const { auth, setup } = deps;

  router.get("/api/v1/auth/state", "public", () => json(auth.state()));
  router.get("/api/v1/setup", "public", () => json(setup.state()));
  router.post("/api/v1/setup/domain", "public", async (ctx) => json(await setup.finalize(await ctx.json())));
  router.post("/api/v1/setup/restore", "public", async (ctx) => restoreBackup(ctx.request, setup));

  router.post("/api/v1/auth/register/options", "public", async (ctx) => {
    const body = await ctx.json();
    return json(await auth.registrationOptions(body, ctx.owner?.id, cookie(ctx.request, "outpost_session")));
  });
  router.post("/api/v1/auth/register/verify", "public", async (ctx) => {
    const body = await ctx.json<{ challengeId: string; response: Parameters<AuthService["finishRegistration"]>[1] }>();
    const session = await auth.finishRegistration(
      body.challengeId,
      body.response,
      ctx.request.headers.get("user-agent") ?? undefined,
    );
    return sessionResponse(session);
  });
  router.post("/api/v1/auth/login/options", "public", async () => json(await auth.authenticationOptions()));
  router.post("/api/v1/auth/login/verify", "public", async (ctx) => {
    const body = await ctx.json<{ challengeId: string; response: Parameters<AuthService["finishAuthentication"]>[1] }>();
    const session = await auth.finishAuthentication(
      body.challengeId,
      body.response,
      ctx.request.headers.get("user-agent") ?? undefined,
    );
    return sessionResponse(session);
  });
  router.post("/api/v1/auth/logout", "public", (ctx) => {
    auth.logout(cookie(ctx.request, "outpost_session"));
    return json({ ok: true }, 200, { "set-cookie": expiredSessionCookie() });
  });

  router.get("/api/v1/security", "owner", (ctx) => json(auth.security(cookie(ctx.request, "outpost_session"))));
  router.post("/api/v1/invitations", "owner", async (ctx) => {
    const body = await ctx.json<{ name?: unknown }>();
    return json(auth.createInvitation(body.name, actor(ctx)), 201, { "cache-control": "private, no-store" });
  });
  router.delete("/api/v1/invitations/:id", "owner", (ctx) => {
    auth.revokeInvitation(ctx.params.id!, actor(ctx));
    return empty();
  });
  router.delete("/api/v1/passkeys/:id", "owner", (ctx) => {
    auth.revokePasskey(ctx.params.id!, actor(ctx));
    return empty();
  });
  router.delete("/api/v1/sessions", "owner", (ctx) => {
    return json(auth.endOtherSessions(cookie(ctx.request, "outpost_session"), actor(ctx)));
  });
  router.delete("/api/v1/sessions/:id", "owner", (ctx) => {
    auth.revokeSession(ctx.params.id!, cookie(ctx.request, "outpost_session"), actor(ctx));
    return empty();
  });

  router.get("/api/v1/me", { scope: "settings:read" }, (ctx) => json({ owner: ctx.owner }));
  router.patch("/api/v1/me", { scope: "settings:write" }, async (ctx) =>
    json({ owner: auth.updateOwner(await ctx.json(), actor(ctx)) }),
  );

  router.post("/api/v1/tokens", { scope: "tokens:write", strict: true }, async (ctx) => {
    const body = await ctx.json<{ name: string; scopes: string[] }>();
    return json(auth.createApiToken(body.name, body.scopes, actor(ctx), ctx.owner?.scopes), 201);
  });
  router.get("/api/v1/tokens", { scope: "tokens:write", strict: true }, () => json({ tokens: auth.apiTokens() }));
  router.delete("/api/v1/tokens/:id", { scope: "tokens:write", strict: true }, (ctx) => {
    auth.revokeApiToken(ctx.params.id!, actor(ctx));
    return empty();
  });
}

async function restoreBackup(request: Request, setup: SetupService) {
  const limit = 256 * 1024 * 1024;
  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > limit) throw new ServiceError(413, "Резервная копия слишком большая", undefined, "restore.too_large");
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw new ServiceError(400, "Не удалось прочитать резервную копию", undefined, "restore.unreadable");
  }
  const archive = form.get("archive");
  const claimToken = form.get("claimToken");
  const passphrase = form.get("passphrase");
  if (!(archive instanceof File) || !archive.size) {
    throw new ServiceError(400, "Выберите резервную копию Outpost", undefined, "restore.file_required");
  }
  if (archive.size > limit) {
    throw new ServiceError(413, "Резервная копия слишком большая", undefined, "restore.too_large");
  }
  if (typeof claimToken !== "string" || !claimToken) {
    throw new ServiceError(401, "Продолжение первоначальной настройки недействительно или истекло", undefined, "auth.claim_invalid");
  }
  const extension = archive.name.toLowerCase().endsWith(".age")
    ? "age"
    : archive.name.toLowerCase().endsWith(".tar")
      ? "tar"
      : null;
  if (!extension) {
    throw new ServiceError(400, "Выберите файл Outpost в формате .age или .tar", undefined, "restore.format_invalid");
  }
  const password = typeof passphrase === "string" && passphrase ? passphrase : undefined;
  if (extension === "age" && (!password || password.length < 12 || password.length > 200)) {
    throw new ServiceError(400, "Введите пароль резервной копии", undefined, "restore.password_required");
  }
  const restoreId = crypto.randomUUID();
  const directory = join(config.dataDir, "incoming");
  const path = join(directory, `restore-${restoreId}.${extension}`);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  await Bun.write(path, archive);
  await chmod(path, 0o600);
  try {
    const result = await setup.restore({ claimToken, archive: path, restoreId, passphrase: password });
    return json(result, 202);
  } catch (error) {
    await unlink(path).catch(() => undefined);
    throw error;
  }
}
