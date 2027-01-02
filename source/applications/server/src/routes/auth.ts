import { chmod, mkdir, open, unlink } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { config } from "@outpost/core/config";
import { ServiceError } from "@outpost/core/errors";
import { actor, cookie, empty, json, requireObjectBody, type HttpRouter } from "../http-router";
import { expiredSessionCookie, sessionResponse } from "../http-static";
import type { SetupService } from "@outpost/core/setup/setup";
import type { AuthService } from "@outpost/core/auth/webauthn";

export function registerAuthRoutes(router: HttpRouter, deps: { auth: AuthService; setup: SetupService }) {
  const { auth, setup } = deps;

  router.get("/api/v1/auth/state", "public", () => {
    const state = auth.state();
    return json({
      initialized: state.initialized,
      demo: state.demo,
      owner: state.owner ? { language: state.owner.language } : null,
    });
  });
  router.get("/api/v1/setup", "public", () => json(setup.state()));
  router.post("/api/v1/setup/domain", "public", async (ctx) => json(await setup.finalize(await ctx.json())));
  router.post("/api/v1/setup/restore", "public", async (ctx) => restoreBackup(ctx.request, auth, setup));

  router.post("/api/v1/auth/register/options", "public", async (ctx) => {
    const body = await ctx.json();
    return json(await auth.registrationOptions(body, ctx.owner?.id, cookie(ctx.request, "outpost_session")));
  });
  router.post("/api/v1/auth/register/verify", "public", async (ctx) => {
    const body = z.object({
      challengeId: z.string().uuid(),
      response: z.record(z.string(), z.unknown()),
    }).parse(await ctx.json());
    const session = await auth.finishRegistration(
      body.challengeId,
      body.response as unknown as Parameters<AuthService["finishRegistration"]>[1],
      ctx.request.headers.get("user-agent") ?? undefined,
    );
    return session ? sessionResponse(session) : json({ ok: true });
  });
  router.post("/api/v1/auth/login/options", "public", async () => json(await auth.authenticationOptions()));
  router.post("/api/v1/auth/login/verify", "public", async (ctx) => {
    const body = z.object({
      challengeId: z.string().uuid(),
      response: z.record(z.string(), z.unknown()),
    }).parse(await ctx.json());
    const session = await auth.finishAuthentication(
      body.challengeId,
      body.response as unknown as Parameters<AuthService["finishAuthentication"]>[1],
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
    const body = requireObjectBody<{ name?: unknown }>(await ctx.json());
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

  router.post("/api/v1/tokens", "owner", async (ctx) => {
    const body = z.object({
      name: z.string(),
      scopes: z.array(z.string()),
    }).parse(await ctx.json());
    return json(auth.createApiToken(body.name, body.scopes, actor(ctx), ctx.owner?.scopes), 201);
  });
  router.get("/api/v1/tokens", "owner", () => json({ tokens: auth.apiTokens() }));
  router.delete("/api/v1/tokens/:id", "owner", (ctx) => {
    auth.revokeApiToken(ctx.params.id!, actor(ctx));
    return empty();
  });
}

async function restoreBackup(request: Request, auth: AuthService, setup: SetupService) {
  if (config.setup) {
    throw new ServiceError(409, "Сначала подключите постоянный домен", undefined, "setup.domain_required");
  }
  if (auth.state().initialized) {
    throw new ServiceError(409, "Владелец уже создан — восстановление доступно только на чистой установке", undefined, "restore.owner_exists");
  }
  const headerClaim = request.headers.get("x-outpost-claim") ?? undefined;
  if (!headerClaim) {
    throw new ServiceError(401, "Продолжение первоначальной настройки недействительно или истекло", undefined, "auth.claim_invalid");
  }
  auth.authorizeClaim(headerClaim);
  return setup.withRestoreLock(async () => {
    const limit = 256 * 1024 * 1024;
    const length = Number(request.headers.get("content-length") ?? "0");
    if (length > limit) throw new ServiceError(413, "Резервная копия слишком большая", undefined, "restore.too_large");
    let form: FormData;
    let exceeded = false;
    try {
      let targetRequest = request;
      if (request.body) {
        let seen = 0;
        const limited = request.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            seen += chunk.byteLength;
            if (seen > limit) {
              exceeded = true;
              controller.error(new ServiceError(413, "Резервная копия слишком большая", undefined, "restore.too_large"));
              return;
            }
            controller.enqueue(chunk);
          },
        }));
        targetRequest = new Request(request.url, { method: request.method, headers: request.headers, body: limited });
      }
      form = await targetRequest.formData();
    } catch (error) {
      if (exceeded || (error instanceof ServiceError && error.status === 413)) {
        throw new ServiceError(413, "Резервная копия слишком большая", undefined, "restore.too_large");
      }
      throw new ServiceError(400, "Не удалось прочитать резервную копию", undefined, "restore.unreadable");
    }
    const archive = form.get("archive");
    const formClaim = form.get("claimToken");
    const passphrase = form.get("passphrase");
    if (typeof formClaim === "string" && formClaim && formClaim !== headerClaim) {
      throw new ServiceError(401, "Продолжение первоначальной настройки недействительно или истекло", undefined, "auth.claim_invalid");
    }
    const claimToken = headerClaim;
    auth.authorizeClaim(claimToken);
    if (!(archive instanceof File) || !archive.size) {
      throw new ServiceError(400, "Выберите резервную копию Outpost", undefined, "restore.file_required");
    }
    if (archive.size > limit) {
      throw new ServiceError(413, "Резервная копия слишком большая", undefined, "restore.too_large");
    }
    const extension = archive.name.toLowerCase().endsWith(".age")
      ? "age"
      : archive.name.toLowerCase().endsWith(".tar")
        ? "tar"
        : null;
    if (!extension) {
      throw new ServiceError(400, "Выберите файл Outpost в формате .age или .tar", undefined, "restore.format_invalid");
    }
    const password = extension === "age" && typeof passphrase === "string" && passphrase ? passphrase : undefined;
    if (extension === "age" && !password) {
      throw new ServiceError(400, "Введите пароль резервной копии", undefined, "restore.password_required");
    }
    const passwordBytes = password ? Buffer.byteLength(password, "utf8") : 0;
    if (extension === "age" && (passwordBytes < 12 || passwordBytes > 200)) {
      throw new ServiceError(400, "Пароль должен содержать от 12 до 200 символов", undefined, "operation.backup_password_length");
    }
    const restoreId = crypto.randomUUID();
    const directory = join(config.dataDir, "incoming");
    const path = join(directory, `restore-${restoreId}.${extension}`);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    await chmod(directory, 0o700);
    const handle = await open(path, "wx", 0o600);
    let saved = false;
    try {
      const reader = archive.stream().getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          let offset = 0;
          while (offset < value.byteLength) {
            const { bytesWritten } = await handle.write(value, offset, value.byteLength - offset);
            if (bytesWritten <= 0) throw new Error("Short write while saving backup");
            offset += bytesWritten;
          }
        }
      } finally {
        reader.releaseLock();
      }
      saved = true;
    } finally {
      await handle.close().catch(() => undefined);
      if (!saved) await unlink(path).catch(() => undefined);
    }
    try {
      const result = await setup.restore(
        { claimToken, archive: path, restoreId, passphrase: extension === "tar" ? undefined : password },
        { lockHeld: true },
      );
      return json(result, 202);
    } catch (error) {
      await unlink(path).catch(() => undefined);
      throw error;
    }
  });
}
