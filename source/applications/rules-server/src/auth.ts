import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransportFuture,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { z } from "zod";
import { addHours, nowIso, type RulesDatabase } from "./db";
import { RulesError } from "./rules";

export const apiScopes = ["rules:read", "rules:write", "feeds:read", "feeds:write"] as const;
export type ApiScope = (typeof apiScopes)[number];

export interface Principal {
  kind: "session" | "token";
  id: string;
  actor: string;
  scopes: ReadonlySet<ApiScope>;
}

type PasskeyRow = {
  id: string;
  owner_id: string;
  label: string;
  public_key: Uint8Array;
  counter: number;
  transports_json: string;
  created_at: string;
  last_used_at: string | null;
};

export function newToken() {
  return randomBytes(24).toString("base64url");
}

export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function tokensEqual(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function normalizeBasePath(value?: string): string {
  const trimmed = (value ?? "").trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  return `/${trimmed.replace(/^\/+/, "")}`;
}

export class RulesAuth {
  private readonly origin: string;
  private readonly basePath: string;

  constructor(
    private db: RulesDatabase,
    private opts: { rpName: string; rpID: string; origin: string; basePath?: string },
  ) {
    this.origin = new URL(opts.origin).origin;
    this.basePath = normalizeBasePath(opts.basePath);
  }

  owner() {
    return this.db.raw.query<{ id: string; created_at: string }, []>("SELECT id, created_at FROM owners LIMIT 1").get() ?? null;
  }

  state() {
    return { initialized: Boolean(this.owner()), rpID: this.opts.rpID, origin: this.origin };
  }

  issueClaim() {
    if (this.owner()) throw new RulesError(409, "Владелец уже создан");
    const token = newToken();
    this.db.setSetting("bootstrap_claim", { hash: hashToken(token), expiresAt: addHours(24) });
    return { token, url: `${this.origin}${this.basePath}/?claim=${encodeURIComponent(token)}` };
  }

  authenticate(sessionCookie?: string, authHeader?: string): Principal | null {
    const bearer = /^Bearer ([^\s]+)$/i.exec(authHeader ?? "")?.[1];
    if (bearer) return this.authenticateApiToken(bearer);
    if (!sessionCookie) return null;
    const hash = hashToken(sessionCookie);
    const row = this.db.raw.query<{ id: string; owner_id: string; expires_at: string }, string>(
      "SELECT id, owner_id, expires_at FROM sessions WHERE token_hash = ?",
    ).get(hash);
    if (!row || Date.parse(row.expires_at) <= Date.now()) return null;
    this.db.raw.query("UPDATE sessions SET last_seen_at = ? WHERE id = ?").run(nowIso(), row.id);
    return { kind: "session", id: row.id, actor: "owner", scopes: new Set(apiScopes) };
  }

  authenticateApiToken(token: string): Principal | null {
    const row = this.db.raw.query<{ id: string; name: string; scopes_json: string }, string>(
      "SELECT id, name, scopes_json FROM api_tokens WHERE token_hash = ? AND revoked_at IS NULL",
    ).get(hashToken(token));
    if (!row) return null;
    this.db.raw.query("UPDATE api_tokens SET last_used_at = ? WHERE id = ?").run(nowIso(), row.id);
    const scopes = new Set((JSON.parse(row.scopes_json) as ApiScope[]).filter((s) => apiScopes.includes(s)));
    return { kind: "token", id: row.id, actor: `token:${row.name}`, scopes };
  }

  async registrationOptions(input: { claimToken?: string; inviteToken?: string; label?: string }, principal: Principal | null) {
    const owner = this.owner();
    let ownerId = owner?.id ?? crypto.randomUUID();
    let authority: "claim" | "invite" | "session";
    let invitationId: string | undefined;
    let claimHash: string | undefined;
    let sessionId: string | undefined;

    if (!owner) {
      this.verifyClaim(input.claimToken);
      authority = "claim";
      claimHash = hashToken(input.claimToken!);
    } else if (principal?.kind === "session") {
      authority = "session";
      sessionId = principal.id;
    } else if (input.inviteToken) {
      const invite = this.verifyInvite(input.inviteToken);
      authority = "invite";
      invitationId = invite.id;
    } else {
      throw new RulesError(403, "Нужно приглашение или активная сессия владельца");
    }

    const existing = owner ? this.passkeys() : [];
    const options = await generateRegistrationOptions({
      rpName: this.opts.rpName,
      rpID: this.opts.rpID,
      userName: "owner",
      userDisplayName: "Rules Owner",
      attestationType: "none",
      excludeCredentials: existing.map((row) => ({
        id: row.id,
        transports: JSON.parse(row.transports_json) as AuthenticatorTransportFuture[],
      })),
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
    });

    const id = this.storeChallenge("register", options.challenge, {
      ownerId,
      authority,
      invitationId,
      claimHash,
      sessionId,
      label: (input.label || "Passkey").slice(0, 60),
    });
    return { challengeId: id, options };
  }

  async verifyRegistration(challengeId: string, response: RegistrationResponseJSON, userAgent?: string) {
    const row = this.readChallenge(challengeId, "register");
    const ctx = JSON.parse(row.context_json) as {
      ownerId: string;
      authority: "claim" | "invite" | "session";
      invitationId?: string;
      claimHash?: string;
      sessionId?: string;
      label: string;
    };
    if (ctx.authority === "session" && ctx.sessionId === "demo") {
      throw new RulesError(403, "Регистрация Passkey недоступна в демо-режиме");
    }
    let verified: Awaited<ReturnType<typeof verifyRegistrationResponse>>;
    try {
      verified = await verifyRegistrationResponse({
        response,
        expectedChallenge: row.challenge,
        expectedOrigin: this.origin,
        expectedRPID: this.opts.rpID,
        requireUserVerification: true,
      });
    } catch {
      throw new RulesError(400, "Passkey не подтверждён");
    }
    if (!verified.verified || !verified.registrationInfo) {
      throw new RulesError(400, "Passkey не подтверждён");
    }
    const { credential, credentialDeviceType, credentialBackedUp } = verified.registrationInfo;
    const ts = nowIso();
    const sessionToken = newToken();
    this.db.raw.transaction(() => {
      this.consumeChallenge(challengeId, "register");
      if (ctx.authority === "claim") {
        if (this.owner()) throw new RulesError(409, "Владелец уже создан");
        const storedClaim = this.db.setting<{ hash: string; expiresAt: string } | null>("bootstrap_claim", null);
        if (!ctx.claimHash || !storedClaim || Date.parse(storedClaim.expiresAt) <= Date.now() || storedClaim.hash !== ctx.claimHash) {
          throw new RulesError(401, "Ссылка первичной настройки недействительна или истекла");
        }
        this.db.raw.query("INSERT INTO owners (id, created_at, updated_at) VALUES (?, ?, ?)").run(ctx.ownerId, ts, ts);
        this.db.setSetting("bootstrap_claim", null);
      }
      if (ctx.authority === "session") {
        if (ctx.sessionId === "demo") {
          throw new RulesError(403, "Регистрация Passkey недоступна в демо-режиме");
        }
        const activeSession = ctx.sessionId
          ? this.db.raw.query<{ id: string }, [string, string, string]>(
            "SELECT id FROM sessions WHERE id = ? AND owner_id = ? AND expires_at > ?",
          ).get(ctx.sessionId, ctx.ownerId, ts)
          : null;
        if (!activeSession) throw new RulesError(401, "Сессия владельца завершена");
      }
      if (ctx.authority === "invite" && ctx.invitationId) {
        const res = this.db.raw.query("UPDATE invitations SET used_at = ? WHERE id = ? AND used_at IS NULL AND expires_at > ?").run(ts, ctx.invitationId, ts);
        if (!res.changes) throw new RulesError(403, "Приглашение уже использовано или истекло");
      }
      try {
        this.db.raw.query(`
          INSERT INTO passkeys (id, owner_id, label, public_key, counter, transports_json, device_type, backed_up, created_at, last_used_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          credential.id,
          ctx.ownerId,
          ctx.label,
          credential.publicKey,
          credential.counter,
          JSON.stringify(response.response?.transports ?? []),
          credentialDeviceType,
          credentialBackedUp ? 1 : 0,
          ts,
          ts,
        );
      } catch (error) {
        const code = (error as { code?: string })?.code;
        const msg = error instanceof Error ? error.message : String(error);
        if (
          code === "SQLITE_CONSTRAINT_PRIMARYKEY" ||
          code === "SQLITE_CONSTRAINT_UNIQUE" ||
          (code === "SQLITE_CONSTRAINT" && /passkeys\.id/i.test(msg)) ||
          /(?:UNIQUE|PRIMARY KEY) constraint failed:\s*passkeys\.id/i.test(msg)
        ) {
          throw new RulesError(409, "Этот Passkey уже зарегистрирован");
        }
        throw error;
      }
      this.db.raw.query(`
        INSERT INTO sessions (id, owner_id, passkey_id, token_hash, expires_at, created_at, last_seen_at, user_agent)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(crypto.randomUUID(), ctx.ownerId, credential.id, hashToken(sessionToken), addHours(24 * 30), ts, ts, userAgent ?? null);
    }).immediate();
    this.db.audit("owner", "passkey.register", "passkey", credential.id, { label: ctx.label, authority: ctx.authority });
    return { sessionToken, ok: true };
  }

  async loginOptions() {
    const keys = this.passkeys();
    if (!keys.length) throw new RulesError(400, "Passkey ещё не зарегистрирован");
    const options = await generateAuthenticationOptions({
      rpID: this.opts.rpID,
      userVerification: "required",
      allowCredentials: keys.map((row) => ({
        id: row.id,
        transports: JSON.parse(row.transports_json) as AuthenticatorTransportFuture[],
      })),
    });
    const id = this.storeChallenge("login", options.challenge, {});
    return { challengeId: id, options };
  }

  async verifyLogin(challengeId: string, response: AuthenticationResponseJSON, userAgent?: string) {
    if (typeof response?.id !== "string" || !response.id) {
      throw new RulesError(400, "Некорректный ответ Passkey");
    }
    const challenge = this.readChallenge(challengeId, "login");
    const key = this.db.raw.query<PasskeyRow, string>("SELECT * FROM passkeys WHERE id = ?").get(response.id);
    if (!key) throw new RulesError(401, "Passkey не найден");
    let verified: Awaited<ReturnType<typeof verifyAuthenticationResponse>>;
    try {
      verified = await verifyAuthenticationResponse({
        response,
        expectedChallenge: challenge.challenge,
        expectedOrigin: this.origin,
        expectedRPID: this.opts.rpID,
        requireUserVerification: true,
        credential: {
          id: key.id,
          publicKey: new Uint8Array(key.public_key),
          counter: key.counter,
          transports: JSON.parse(key.transports_json) as AuthenticatorTransportFuture[],
        },
      });
    } catch {
      throw new RulesError(401, "Вход не подтверждён");
    }
    if (!verified.verified) throw new RulesError(401, "Вход не подтверждён");
    const ts = nowIso();
    const sessionToken = newToken();
    this.db.raw.transaction(() => {
      this.consumeChallenge(challengeId, "login");
      const updated = this.db.raw.query("UPDATE passkeys SET counter = ?, last_used_at = ? WHERE id = ? AND counter = ?")
        .run(verified.authenticationInfo.newCounter, ts, key.id, key.counter);
      if (!updated.changes) throw new RulesError(401, "Passkey не найден");
      this.db.raw.query(`
        INSERT INTO sessions (id, owner_id, passkey_id, token_hash, expires_at, created_at, last_seen_at, user_agent)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(crypto.randomUUID(), key.owner_id, key.id, hashToken(sessionToken), addHours(24 * 30), ts, ts, userAgent ?? null);
    }).immediate();
    return { sessionToken, ok: true };
  }

  logout(sessionCookie?: string) {
    if (!sessionCookie) return;
    this.db.raw.query("DELETE FROM sessions WHERE token_hash = ?").run(hashToken(sessionCookie));
  }

  passkeys(): PasskeyRow[] {
    return this.db.raw.query<PasskeyRow, []>("SELECT * FROM passkeys ORDER BY created_at DESC").all();
  }

  listPasskeys() {
    return this.passkeys().map(({ public_key: _pk, ...row }) => row);
  }

  deletePasskey(id: string) {
    this.db.raw.transaction(() => {
      const keys = this.passkeys();
      if (keys.length <= 1) throw new RulesError(409, "Нельзя удалить последний Passkey");
      const target = keys.find((row) => row.id === id);
      if (!target) throw new RulesError(404, "Passkey не найден");
      this.db.raw.query("DELETE FROM passkeys WHERE id = ?").run(id);
      this.db.raw.query("DELETE FROM sessions WHERE owner_id = ? AND (passkey_id = ? OR passkey_id IS NULL)").run(target.owner_id, id);
    }).immediate();
    this.db.audit("owner", "passkey.delete", "passkey", id);
    return { ok: true };
  }

  createInvite(label: string) {
    const clean = z.string().trim().min(1).max(80).parse(label);
    const token = newToken();
    const id = crypto.randomUUID();
    this.db.raw.query(
      "INSERT INTO invitations (id, label, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)",
    ).run(id, clean, hashToken(token), addHours(24), nowIso());
    this.db.audit("owner", "invite.create", "invitation", id, { label: clean });
    return { id, label: clean, url: `${this.origin}${this.basePath}/?invite=${encodeURIComponent(token)}` };
  }

  listInvitations() {
    return this.db.raw.query<{ id: string; label: string; expires_at: string; created_at: string }, string>(
      "SELECT id, label, expires_at, created_at FROM invitations WHERE used_at IS NULL AND expires_at > ? ORDER BY created_at DESC",
    ).all(nowIso());
  }

  revokeInvitation(id: string) {
    const res = this.db.raw.query("DELETE FROM invitations WHERE id = ? AND used_at IS NULL").run(id);
    if (!res.changes) throw new RulesError(404, "Приглашение не найдено");
    this.db.audit("owner", "invite.revoke", "invitation", id);
    return { ok: true };
  }

  listApiTokens() {
    return this.db.raw.query<{ id: string; name: string; scopes_json: string; created_at: string; last_used_at: string | null; revoked_at: string | null }, []>(
      "SELECT id, name, scopes_json, created_at, last_used_at, revoked_at FROM api_tokens WHERE revoked_at IS NULL ORDER BY created_at DESC",
    ).all().map(({ scopes_json, ...row }) => ({ ...row, scopes: JSON.parse(scopes_json) as ApiScope[] }));
  }

  createApiToken(input: unknown) {
    const data = z.object({
      name: z.string().trim().min(1).max(80),
      scopes: z.array(z.enum(apiScopes)).min(1),
    }).parse(input);
    const token = `rm_${newToken()}`;
    const id = crypto.randomUUID();
    this.db.raw.query(
      "INSERT INTO api_tokens (id, name, token_hash, scopes_json, created_at) VALUES (?, ?, ?, ?, ?)",
    ).run(id, data.name, hashToken(token), JSON.stringify([...new Set(data.scopes)]), nowIso());
    this.db.audit("owner", "api_token.create", "api_token", id, { name: data.name, scopes: data.scopes });
    return { id, name: data.name, scopes: data.scopes, token };
  }

  revokeApiToken(id: string) {
    const res = this.db.raw.query("UPDATE api_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL").run(nowIso(), id);
    if (!res.changes) throw new RulesError(404, "API-токен не найден");
    this.db.audit("owner", "api_token.revoke", "api_token", id);
    return { ok: true };
  }

  private verifyClaim(token?: string) {
    if (!token) throw new RulesError(403, "Нужна ссылка первичной настройки");
    const saved = this.db.setting<{ hash: string; expiresAt: string } | null>("bootstrap_claim", null);
    if (!saved || Date.parse(saved.expiresAt) <= Date.now() || !tokensEqual(saved.hash, hashToken(token))) {
      throw new RulesError(403, "Ссылка первичной настройки недействительна или истекла");
    }
  }

  private verifyInvite(token: string) {
    const row = this.db.raw.query<{ id: string; expires_at: string; used_at: string | null }, string>(
      "SELECT id, expires_at, used_at FROM invitations WHERE token_hash = ?",
    ).get(hashToken(token));
    if (!row || row.used_at || Date.parse(row.expires_at) <= Date.now()) {
      throw new RulesError(403, "Приглашение недействительно или истекло");
    }
    return row;
  }

  private storeChallenge(kind: "register" | "login", challenge: string, context: unknown) {
    const id = crypto.randomUUID();
    this.db.raw.transaction(() => {
      this.db.raw.query("DELETE FROM challenges WHERE expires_at <= ?").run(nowIso());
      const count = this.db.raw.query<{ count: number }, string>(
        "SELECT COUNT(*) AS count FROM challenges WHERE kind = ?",
      ).get(kind)?.count ?? 0;
      if (count >= 100) {
        if (kind === "login") {
          this.db.raw.query(
            "DELETE FROM challenges WHERE id IN (SELECT id FROM challenges WHERE kind = 'login' ORDER BY expires_at ASC, rowid ASC LIMIT ?)",
          ).run(count - 99);
        } else {
          throw new RulesError(429, "Слишком много незавершённых запросов Passkey — попробуйте позже");
        }
      }
      this.db.raw.query(
        "INSERT INTO challenges (id, kind, challenge, context_json, expires_at) VALUES (?, ?, ?, ?, ?)",
      ).run(id, kind, challenge, JSON.stringify(context), addHours(0.25));
    }).immediate();
    return id;
  }

  private readChallenge(id: string, kind: "register" | "login") {
    this.db.raw.query("DELETE FROM challenges WHERE expires_at <= ?").run(nowIso());
    const row = this.db.raw.query<{ id: string; challenge: string; context_json: string; expires_at: string }, [string, string]>(
      "SELECT id, challenge, context_json, expires_at FROM challenges WHERE id = ? AND kind = ?",
    ).get(id, kind);
    if (!row || Date.parse(row.expires_at) <= Date.now()) {
      throw new RulesError(400, "Запрос Passkey устарел — попробуйте снова");
    }
    return row;
  }

  private consumeChallenge(id: string, kind: "register" | "login") {
    const res = this.db.raw.query("DELETE FROM challenges WHERE id = ? AND kind = ? AND expires_at > ?").run(id, kind, nowIso());
    if (res.changes !== 1) {
      throw new RulesError(400, "Запрос Passkey устарел — попробуйте снова");
    }
  }
}
