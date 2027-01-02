import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import YAML from "yaml";
import { config } from "@outpost/core/config";
import { AuthService } from "@outpost/core/auth/webauthn";
import { ConnectionService } from "@outpost/core/connections/connections";
import { ConnectionSyncService } from "@outpost/core/connections/connection-sync";
import { OutpostDatabase } from "@outpost/core/db/database";
import { amneziaNative, amneziaOptions, amneziaPeer } from "@outpost/core/engines/amneziawg";
import { ConnectionMethodService } from "@outpost/core/engines/connection-methods";
import { runtimePorts } from "@outpost/core/engines/engine-ports";
import { defaultEngineTemplates, enginePreset, mergeEnginePreset } from "@outpost/core/engines/engine-presets";
import { renderEngine, validateTemplate } from "@outpost/core/engines/engines";
import { mihomoListeners } from "@outpost/core/engines/method-listeners";
import { formatServerCode } from "@outpost/core/i18n";
import { ApplicationUpdateService } from "@outpost/core/maintenance/application-updates";
import { OperationService } from "@outpost/core/maintenance/operations";
import { SystemService } from "@outpost/core/maintenance/system";
import { JournalService } from "@outpost/core/journal/journal";
import { journalPresentation } from "@outpost/core/journal/journal-locales";
import type { ClientRouteRule, ConnectionCredential } from "@outpost/core/models";
import { ConnectionDiagnostics } from "@outpost/core/observability/connection-diagnostics";
import { DiagnosticService } from "@outpost/core/observability/diagnostics";
import { ResourceService } from "@outpost/core/observability/resources";
import { TrafficService } from "@outpost/core/observability/traffic";
import { AmneziaCollector } from "@outpost/core/observability/traffic-collectors";
import { RouteSubscriptionService } from "@outpost/core/routing/route-subscription";
import { RouteService } from "@outpost/core/routing/routes";
import { RuleSetService } from "@outpost/core/routing/rulesets";
import { SetupService } from "@outpost/core/setup/setup";
import { mihomoOutbound, singBoxOutbound } from "@outpost/core/subscriptions/method-outbounds";
import {
  mihomoRenderer,
  renderLinkRoutes,
  singBoxRenderer,
  xrayJsonRenderer,
} from "@outpost/core/subscriptions/subscriptions";
import { createMcpServer } from "@outpost/server/../mcp/mcp-tools";
import { HttpApplication } from "@outpost/server/http";
import { readJsonBody } from "@outpost/server/http-body";
import { contentResponse, json as jsonResponse } from "@outpost/server/http-router";
import { staticResponse } from "@outpost/server/http-static";
import { OutpostApiError, avatarSchema } from "@outpost/shared/api";
import { methodUsage, type ConnectionMethod } from "@outpost/shared/connection-methods";
import { isPublicHttpsUrl, publicAddress } from "@outpost/shared/diagnostics";
import { isValidSubscriptionUrl, normalizeRouteRuleValue } from "@outpost/shared/route-subscription";
import { isValidTimeZone, networkDefaults, settingsPatchSchema } from "@outpost/shared/settings";
import { RulesAuth, hashToken, normalizeBasePath } from "../../../source/applications/rules-server/src/auth";
import { RulesDatabase } from "../../../source/applications/rules-server/src/db";
import { seedRulesDemo } from "../../../source/applications/rules-server/src/demo";
import { RulesStore } from "../../../source/applications/rules-server/src/rules";
import { createRulesHandler } from "../../../source/applications/rules-server/src/server";
import { renderUi } from "../../../source/applications/rules-server/src/ui";

const root = resolve(import.meta.dir, "../../..");

function tempDb() {
  const dir = mkdtempSync(join(tmpdir(), "outpost-reg-"));
  const db = new OutpostDatabase(join(dir, "outpost.sqlite"));
  return {
    dir,
    db,
    cleanup() {
      db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

describe("Engine template security and preset merging", () => {
  test("xray driver rejects extra inbounds and file-backed logs", () => {
    const base = JSON.parse(defaultEngineTemplates.xray);
    const withExtra = { ...base, inbounds: [...base.inbounds, { tag: "socks-open", listen: "0.0.0.0", port: 1080, protocol: "socks" }] };
    expect(validateTemplate("xray", JSON.stringify(withExtra)).valid).toBe(false);

    const withFileLog = { ...base, log: { loglevel: "warning", access: "/etc/systemd/system/pwn.service" } };
    expect(validateTemplate("xray", JSON.stringify(withFileLog)).valid).toBe(false);
  });

  test("hysteria driver rejects private/http/insecure masquerade proxy URLs and misordered ACL", () => {
    const base = defaultEngineTemplates.hysteria;
    const withMasquerade = (block: string) => `${base.replace(/\nmasquerade:[\s\S]*?(?=\n[a-zA-Z]|$)/, "")}\n${block}\n`;
    expect(validateTemplate("hysteria", withMasquerade("masquerade:\n  type: proxy\n  proxy:\n    url: http://127.0.0.1:8181/")).valid).toBe(false);
    expect(validateTemplate("hysteria", withMasquerade("masquerade:\n  type: Proxy\n  proxy:\n    url: https://example.com\n    insecure: true")).valid).toBe(false);
    expect(validateTemplate("hysteria", withMasquerade("masquerade:\n  type: FILE\n  file:\n    dir: /etc")).valid).toBe(false);
    expect(validateTemplate("hysteria", withMasquerade("masquerade:\n  type: proxy\n  proxy:\n    url: https://example.com")).valid).toBe(true);
  });

  test("mihomo and sing-box reject file providers, v2ray_api, and local rule sets", () => {
    const mihomo = YAML.parse(defaultEngineTemplates.mihomo);
    mihomo["rule-providers"] = { leak: { type: "file", path: "/etc/outpost/tls/privkey.pem", behavior: "domain" } };
    expect(validateTemplate("mihomo", YAML.stringify(mihomo)).valid).toBe(false);

    const sing = JSON.parse(defaultEngineTemplates["sing-box"]);
    sing.experimental = { v2ray_api: { listen: "0.0.0.0:9090" } };
    expect(validateTemplate("sing-box", JSON.stringify(sing)).valid).toBe(false);

    const singFile = JSON.parse(defaultEngineTemplates["sing-box"]);
    singFile.log = { level: "warn", output: "/etc/outpost/pwn.log" };
    expect(validateTemplate("sing-box", JSON.stringify(singFile)).valid).toBe(false);
  });

  test("3-way preset merge inserts newly added reject rules before custom allow rules and catch-all direct(all)", () => {
    const v3Raw = enginePreset("hysteria", 3);
    expect(v3Raw).not.toBeNull();
    const userV3 = v3Raw!.replace("- reject(all, udp/443)", "- reject(all, udp/443)\n    - direct(example.com)\n    - direct(all)");
    const merged = mergeEnginePreset("hysteria", userV3, 3);
    const rules = merged.template.split("\n").map((l) => l.trim().replace(/^- /, "")).filter((l) => l.startsWith("reject(") || l.startsWith("direct("));
    expect(rules.indexOf("reject(127.0.0.0/8)")).toBeGreaterThanOrEqual(0);
    expect(rules.indexOf("reject(127.0.0.0/8)")).toBeLessThan(rules.indexOf("direct(example.com)"));
    expect(rules.indexOf("reject(10.0.0.0/8)")).toBeLessThan(rules.indexOf("direct(all)"));
    expect(validateTemplate("hysteria", merged.template).valid).toBe(true);
  });

  test("Xray v2->v3 preset merge upgrades legacy beta.4 templates and keeps already-hardened v2 templates unchanged", () => {
    const legacyV2 = enginePreset("xray", 2);
    const currentV3 = enginePreset("xray", 3);
    expect(legacyV2).not.toBeNull();
    expect(currentV3).not.toBeNull();

    const upgraded = mergeEnginePreset("xray", legacyV2!, 2);
    expect(upgraded.toVersion).toBe(3);
    expect(upgraded.changed).toBe(true);
    expect(upgraded.conflicts).toHaveLength(0);
    expect(upgraded.errors).toHaveLength(0);
    expect(validateTemplate("xray", upgraded.template).valid).toBe(true);
    const parsedUpgraded = JSON.parse(upgraded.template);
    expect(parsedUpgraded.routing.domainStrategy).toBe("IPIfNonMatch");
    expect(parsedUpgraded.log.access).toBe("none");

    const alreadyHardened = mergeEnginePreset("xray", currentV3!, 2);
    expect(alreadyHardened.toVersion).toBe(3);
    expect(alreadyHardened.changed).toBe(false);
    expect(alreadyHardened.conflicts).toHaveLength(0);
    expect(alreadyHardened.errors).toHaveLength(0);
    expect(validateTemplate("xray", alreadyHardened.template).valid).toBe(true);
  });

  test("AmneziaWG unique profile prevents S1+56==S2 and S2+28==S3 collisions", () => {
    for (let i = 0; i < 2000; i++) {
      const key = Buffer.alloc(32);
      key.writeUInt32BE(i, 0);
      key.writeUInt32BE((i * 2654435761) >>> 0, 4);
      const opt = amneziaOptions(key.toString("base64"), "unique");
      expect(opt.s1 + 56).not.toBe(opt.s2);
      expect(opt.s2 + 28).not.toBe(opt.s3);
    }
  });

  test("methodUsage excludes sing-box for wrapped AnyTLS and publicAddress lives in shared", () => {
    expect(publicAddress("127.0.0.1")).toBe(false);
    expect(publicAddress("100.64.0.1")).toBe(false);
    expect(publicAddress("1.1.1.1")).toBe(true);

    const wrapped: Pick<ConnectionMethod, "protocol" | "settings"> = {
      protocol: "anytls",
      settings: { port: 1443, tlsWrapper: "shadowtls" },
    };
    const usage = methodUsage(wrapped);
    expect(usage.profiles.some((p) => p.id === "sing-box" || p.id === "sing-box-modern")).toBe(false);
    expect(usage.profiles.some((p) => p.id === "mihomo-modern")).toBe(true);
  });
});

describe("Setup restore, auth, CSRF, scopes, and maintenance", () => {
  test("SetupService.restore accepts 6-char Cyrillic (12 UTF-8 bytes) passphrase and rejects 10-byte passphrase", async () => {
    const { db, cleanup } = tempDb();
    try {
      const auth = new AuthService(db);
      const claim = auth.issueClaim();
      const calls: Array<{ action: string; payload: Record<string, unknown> }> = [];
      const setup = new SetupService(
        auth,
        { setup: false, publicIp: "203.0.113.10", adminPath: "/admin" },
        async () => ["203.0.113.10"],
        async (req) => {
          calls.push(req);
          return { ok: true, output: "ok" };
        },
      );
      await setup.restore({
        claimToken: claim.token,
        archive: "/var/lib/outpost/incoming/restore-12345678-1234-4234-8234-123456789abc.age",
        restoreId: "12345678-1234-4234-8234-123456789abc",
        passphrase: "пароль", // 6 UTF-16 chars, 12 UTF-8 bytes
      });
      expect(calls.length).toBe(1);
      await expect(setup.restore({
        claimToken: claim.token,
        archive: "/var/lib/outpost/incoming/restore-12345678-1234-4234-8234-123456789abc.age",
        restoreId: "12345678-1234-4234-8234-123456789abc",
        passphrase: "парол", // 10 UTF-8 bytes
      })).rejects.toThrow();
    } finally {
      cleanup();
    }
  });

  test("POST /api/v1/setup/restore rejects missing X-Outpost-Claim before reading body and /auth/state hides id/timezone", async () => {
    const { db, cleanup } = tempDb();
    try {
      const app = new HttpApplication(db);
      let bodyRead = false;
      const body = new ReadableStream({
        pull(controller) {
          bodyRead = true;
          controller.enqueue(new Uint8Array(1024));
          controller.close();
        },
      }, { highWaterMark: 0 });
      const res = await app.fetch(new Request("http://localhost:8181/api/v1/setup/restore", {
        method: "POST",
        headers: { "content-type": "multipart/form-data; boundary=x" },
        body,
      }));
      expect(res.status).toBe(401);
      expect(bodyRead).toBe(false);

      const stateRes = await app.fetch(new Request("http://localhost:8181/api/v1/auth/state"));
      const stateBody = await stateRes.json() as Record<string, unknown>;
      expect(stateBody.owner).toBeNull();
    } finally {
      cleanup();
    }
  });

  test("SystemService marks disabled Xray transports disabled without failing healthy and update.check_failed is localized", () => {
    const { db, cleanup } = tempDb();
    try {
      db.setSetting("monitor_snapshot", {
        checkedAt: new Date().toISOString(),
        services: [
          { name: "outpost", status: "active" },
          { name: "nginx", status: "active" },
          { name: "xray", status: "active" },
          { name: "hysteria-server", status: "active" },
        ],
        transports: { xhttp: true, grpc: false },
        tls: { status: "valid", expiresAt: "2028-01-01T00:00:00Z" },
      });
      db.methods.replace(db.methods.list().map((m) => (m.id === "xray-grpc" ? { ...m, enabled: false } : m)));
      const system = new SystemService(db);
      const status = system.status();
      expect(status.healthy).toBe(true);
      expect(status.transports.find((t) => t.name === "VLESS gRPC")?.status).toBe("disabled");

      for (const lang of ["ru", "en", "zh-CN", "fa"] as const) {
        const msg = formatServerCode("update.check_failed", lang);
        expect(msg.length).toBeGreaterThan(0);
        expect(msg).not.toContain("update.check_failed");
      }
      expect(isValidTimeZone("Europe/Moscow")).toBe(true);
      expect(isValidTimeZone("Mars/Olympus")).toBe(false);
      expect(settingsPatchSchema.safeParse({ system: { timezone: "Europe/Moscow" } }).success).toBe(true);
      expect(settingsPatchSchema.safeParse({ system: { timezone: "Mars/Olympus" } }).success).toBe(false);
    } finally {
      cleanup();
    }
  });

  test("OperationService rejects unexpected payload keys synchronously", () => {
    const { db, cleanup } = tempDb();
    try {
      const ops = new OperationService(db);
      expect(() => ops.preview("nginx.reload", { unexpected: true }, "owner-1")).toThrow();
    } finally {
      cleanup();
    }
  });
});

describe("Routing, subscriptions, observability, and Rules Server", () => {
  test("RouteService.rollback preserves rule IDs and INCY honors DIRECT catch-all", () => {
    const { db, cleanup } = tempDb();
    try {
      const routes = new RouteService(db);
      const first = routes.publish("owner-1");
      routes.add({ action: "BLOCK", matcher: "DOMAIN", value: "ads.example", enabled: true }, "owner-1");
      routes.publish("owner-1");
      const rolled = routes.rollback(first.activeVersion, "owner-1");
      const draftIds = routes.draft().map((r) => r.id);
      expect(draftIds).toEqual((rolled.published?.rules ?? []).map((r) => r.id));

      const splitRules = routes.draft()
        .filter((r) => r.matcher !== "GEOSITE" && r.matcher !== "GEOIP")
        .map((r) => (r.matcher === "SUFFIX" && r.value === "*" ? { ...r, matcher: "SUFFIX" as const, action: "DIRECT" as const } : { ...r, matcher: r.matcher as "DOMAIN" | "SUFFIX" | "IP_CIDR" }));
      const incy = JSON.parse(renderLinkRoutes(splitRules).body);
      expect(incy.GlobalProxy).toBe("false");
    } finally {
      cleanup();
    }
  });

  test("RouteSubscriptionService prepares merged rules before committing and recovers on 304", async () => {
    const { db, cleanup } = tempDb();
    try {
      const journal = new JournalService(db);
      const routes = new RouteService(db, journal);
      let preparedCalls = 0;
      let shouldFailPrepare = true;
      const rulesets = {
        assert() {},
        prepare() {
          preparedCalls++;
          if (shouldFailPrepare) throw new Error("geosite.dat damaged");
          return () => {};
        },
      };
      let status = 200;
      const fakeFetch = (async () => {
        if (status === 304) return new Response(null, { status: 304 });
        return new Response(JSON.stringify({
          version: 1,
          publishedAt: "2027-01-01T00:00:00Z",
          rules: [{ action: "DIRECT", matcher: "DOMAIN", value: "good.example", enabled: true }],
        }), { status: 200, headers: { "content-type": "application/json", etag: "\"v1\"" } });
      }) as unknown as typeof fetch;
      const sub = new RouteSubscriptionService(
        db,
        journal,
        rulesets,
        {
          validate: (rules) => routes.normalizeExternal(rules),
          localRules: () => routes.draft(),
          fetch: fakeFetch,
        },
      );
      await sub.configure({ enabled: true, url: "http://127.0.0.1:9999/feed", intervalMinutes: 30 }, "owner-1");
      expect(preparedCalls).toBeGreaterThan(0);
      expect(sub.state().status).toBe("error");
      expect(sub.state().rulesCount).toBe(0);

      // An unsolicited 304 without a cached ETag must not flip an errored cache to ready.
      shouldFailPrepare = false;
      status = 304;
      await sub.refresh(true, "owner-1");
      expect(sub.state().status).toBe("error");

      // Once a valid 200 populates ETag, a subsequent 304 must still run assert+prepare.
      status = 200;
      await sub.refresh(true, "owner-1");
      expect(sub.state().status).toBe("ready");
      expect(sub.state().rulesCount).toBe(1);

      const callsBefore304 = preparedCalls;
      shouldFailPrepare = true;
      status = 304;
      await sub.refresh(true, "owner-1");
      expect(preparedCalls).toBeGreaterThan(callsBefore304);
      expect(sub.state().status).toBe("error");

      shouldFailPrepare = false;
      await sub.refresh(true, "owner-1");
      expect(sub.state().status).toBe("ready");
    } finally {
      cleanup();
    }
  });

  test("Journal localization uses real payload keys and keyset pagination avoids looping on missing cursor", () => {
    const { db, cleanup } = tempDb();
    try {
      const methodEv = journalPresentation("method.configured", { engine: "hysteria", count: 3 }, "en", "Methods updated", "");
      expect(methodEv.description).not.toContain("sessions");
      const diskEv = journalPresentation("system.disk_low", { percent: 91 }, "en", "Low disk space", "");
      expect(diskEv.description).toContain("91%");
      const tlsEv = journalPresentation("system.tls_expiring", { days: 7 }, "en", "TLS expiring", "");
      expect(tlsEv.description).toContain("7");

      const journal = new JournalService(db);
      journal.record("system.disk_restored", { actor: "owner", data: { percent: 40 } });
      const missing = journal.list({ before: 9999999, limit: 10 });
      expect(missing.events).toEqual([]);
      expect(missing.next).toBeNull();

      const traffic = new TrafficService(db);
      expect(() => traffic.overview("today", "Invalid/Zone")).not.toThrow();
    } finally {
      cleanup();
    }
  });

  test("Rules Server CSRF, normalizeBasePath, renameGroup('Другое'), and UI placeholder hygiene", async () => {
    expect(normalizeBasePath("rules/")).toBe("/rules");
    expect(normalizeBasePath("/")).toBe("");
    const dir = mkdtempSync(join(tmpdir(), "outpost-rules-reg-"));
    const rdb = new RulesDatabase(join(dir, "rules.sqlite"));
    try {
      const auth = new RulesAuth(rdb, { rpName: "Outpost Rules", rpID: "localhost", origin: "http://localhost:4329/", basePath: "rules" });
      const store = new RulesStore(rdb);
      rdb.raw.query("INSERT INTO owners (id, created_at, updated_at) VALUES (?, ?, ?)").run("owner-1", "2027-01-01T00:00:00Z", "2027-01-01T00:00:00Z");
      rdb.raw.query("INSERT INTO passkeys (id, owner_id, public_key, counter, label, created_at) VALUES (?, ?, ?, 0, ?, ?)").run("pk-1", "owner-1", new Uint8Array([1]), "Key 1", "2027-01-01T00:00:00Z");
      rdb.raw.query("INSERT INTO passkeys (id, owner_id, public_key, counter, label, created_at) VALUES (?, ?, ?, 0, ?, ?)").run("pk-2", "owner-1", new Uint8Array([2]), "Key 2", "2027-01-01T00:00:00Z");
      const s1 = "session-token-pk-1";
      const s2 = "session-token-pk-2";
      rdb.raw.query("INSERT INTO sessions (id, token_hash, owner_id, passkey_id, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run("sid-1", hashToken(s1), "owner-1", "pk-1", "2027-01-01T00:00:00Z", "2027-01-01T00:00:00Z", "2099-01-01T00:00:00Z");
      rdb.raw.query("INSERT INTO sessions (id, token_hash, owner_id, passkey_id, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run("sid-2", hashToken(s2), "owner-1", "pk-2", "2027-01-01T00:00:00Z", "2027-01-01T00:00:00Z", "2099-01-01T00:00:00Z");
      auth.deletePasskey("pk-2");
      expect(auth.authenticate(s1)).not.toBeNull();
      expect(auth.authenticate(s2)).toBeNull();

      rdb.raw.query("INSERT INTO draft_rules (id, position, action, matcher, value, group_name, enabled, created_at, updated_at) VALUES (?, 0, 'DIRECT', 'DOMAIN', 'ungrouped.example', '', 1, '2027-01-01T00:00:00Z', '2027-01-01T00:00:00Z')").run("r-empty");
      store.renameGroup("Другое", "Переименовано", "owner-1");
      expect(store.draft().find((r) => r.id === "r-empty")?.group).toBe("Переименовано");

      const handler = createRulesHandler(auth, store, { origin: "http://localhost:4329/", basePath: "rules", version: "2.2.0" });
      const csrfRes = await handler(new Request("http://localhost:4329/rules/api/rules/publish", {
        method: "POST",
        headers: { cookie: `outpost_rules_session=${s1}`, origin: "http://evil.localhost:4329" },
      }));
      expect(csrfRes.status).toBe(403);

      const uiSrc = readFileSync(join(root, "source/applications/rules-server/src/ui.ts"), "utf8");
      expect(uiSrc).toContain("outpost.example.com");
      const famlesProbe = readFileSync(join(root, "workspace/actions/diagnostics/famles/probe.py"), "utf8");
      expect(famlesProbe).toContain("primary.example");
      expect(famlesProbe).toContain("192.0.2.1");
    } finally {
      rdb.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("Wave 2 and 3 regressions: DB, HTTP, connections, and drivers", () => {
  test("OutpostDatabase rejects a newer schema_migrations version on open", () => {
    const dir = mkdtempSync(join(tmpdir(), "outpost-reg-schema-"));
    const dbPath = join(dir, "outpost.sqlite");
    try {
      const initial = new OutpostDatabase(dbPath);
      initial.close();

      const raw = new Database(dbPath);
      try {
        raw.query("INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)")
          .run(999, "future-migration", new Date().toISOString());
      } finally {
        raw.close();
      }

      expect(() => new OutpostDatabase(dbPath)).toThrow(/999|новее поддерживаемой/i);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("GET /api/v1/operations filters diagnostic operations without diagnostics:read", async () => {
    const { db, cleanup } = tempDb();
    try {
      const auth = new AuthService(db);
      const app = new HttpApplication(db);
      const ts = new Date().toISOString();
      const normalId = crypto.randomUUID();
      const diagId = crypto.randomUUID();
      db.raw.query(
        "INSERT INTO operations (id, kind, status, progress, message, result_json, error, created_at, updated_at) VALUES (?, ?, 'completed', 100, '', '{}', NULL, ?, ?)",
      ).run(normalId, "nginx.reload", ts, ts);
      db.raw.query(
        "INSERT INTO operations (id, kind, status, progress, message, result_json, error, created_at, updated_at) VALUES (?, ?, 'completed', 100, '', '{}', NULL, ?, ?)",
      ).run(diagId, "diagnostic", ts, ts);

      const withoutDiag = auth.createApiToken("ops-only", ["operations:read"]);
      const withDiag = auth.createApiToken("ops-and-diag", ["operations:read", "diagnostics:read"]);

      const resFiltered = await app.fetch(new Request("http://localhost:8181/api/v1/operations", {
        headers: { authorization: `Bearer ${withoutDiag.token}` },
      }));
      expect(resFiltered.status).toBe(200);
      const bodyFiltered = await resFiltered.json() as { operations: Array<{ id: string }> };
      expect(bodyFiltered.operations.some((op) => op.id === normalId)).toBe(true);
      expect(bodyFiltered.operations.some((op) => op.id === diagId)).toBe(false);

      const resFull = await app.fetch(new Request("http://localhost:8181/api/v1/operations", {
        headers: { authorization: `Bearer ${withDiag.token}` },
      }));
      expect(resFull.status).toBe(200);
      const bodyFull = await resFull.json() as { operations: Array<{ id: string }> };
      expect(bodyFull.operations.some((op) => op.id === normalId)).toBe(true);
      expect(bodyFull.operations.some((op) => op.id === diagId)).toBe(true);
    } finally {
      cleanup();
    }
  });

  test("readJsonBody and HTTP API reject spoofed Content-Type, allow empty publish body, and return 405 with Allow", async () => {
    const spoofed = new Request("http://localhost:8181/api/v1/routes", {
      method: "POST",
      headers: { "content-type": "application/json-evil" },
      body: JSON.stringify({ action: "DIRECT", matcher: "DOMAIN", value: "a.example", enabled: true }),
    });
    await expect(readJsonBody(spoofed)).rejects.toThrow();

    const { db, cleanup } = tempDb();
    try {
      const auth = new AuthService(db);
      const app = new HttpApplication(db);
      const token = auth.createApiToken("routes-writer", ["routes:write"]);

      const badTypeRes = await app.fetch(new Request("http://localhost:8181/api/v1/routes", {
        method: "POST",
        headers: {
          authorization: `Bearer ${token.token}`,
          "content-type": "application/json-evil",
        },
        body: JSON.stringify({ action: "DIRECT", matcher: "DOMAIN", value: "a.example", enabled: true }),
      }));
      expect([400, 415]).toContain(badTypeRes.status);

      const emptyPublishRes = await app.fetch(new Request("http://localhost:8181/api/v1/routes/publish", {
        method: "POST",
        headers: { authorization: `Bearer ${token.token}` },
      }));
      expect(emptyPublishRes.status).toBe(200);

      const methodRes = await app.fetch(new Request("http://localhost:8181/healthz", {
        method: "PUT",
      }));
      expect(methodRes.status).toBe(405);
      expect(methodRes.headers.get("allow")).toContain("GET");
    } finally {
      cleanup();
    }
  });

  test("ConnectionService keeps active generation while rotating and revokes both generations on archive", async () => {
    const { db, cleanup } = tempDb();
    try {
      const connections = new ConnectionService(db);
      const revokedGenerations: number[] = [];
      const sync = new ConnectionSyncService(db, connections, {
        add: async () => ({ ok: true }),
        rotate: async () => ({ ok: true }),
        revoke: async (_id, generation) => {
          revokedGenerations.push(generation);
          return { ok: true };
        },
      });
      const created = connections.create({ name: "Rotating device", avatar: "avatar-1" }, "owner");
      await sync.activate(created.id);
      const gen1 = connections.credentials(created.id, 1);

      const rotating = connections.prepareRotation(created.id, "owner");
      expect(rotating.status).toBe("rotating");
      expect(rotating.generation).toBe(2);
      const gen2 = connections.credentials(created.id, 2);

      const active = connections.activeCredentials();
      const entry = active.find((item) => item.connectionId === created.id);
      expect(entry?.generation).toBe(1);
      expect(entry?.hysteria.password).toBe(gen1.hysteria.password);
      expect(connections.authenticateHysteria(gen1.hysteria.password)).toEqual({ ok: true, id: created.id });
      expect(connections.authenticateHysteria(gen2.hysteria.password)).toEqual({ ok: false });

      await sync.archive(created.id, "owner");
      expect(revokedGenerations.sort((a, b) => a - b)).toEqual([1, 2]);
      expect(connections.activeCredentials().find((item) => item.connectionId === created.id)).toBeUndefined();
      expect(connections.authenticateHysteria(gen1.hysteria.password)).toEqual({ ok: false });
      expect(connections.authenticateHysteria(gen2.hysteria.password)).toEqual({ ok: false });
      const remaining = db.raw.query<{ count: number }, [string]>(
        "SELECT COUNT(*) AS count FROM credentials WHERE connection_id = ? AND state != 'revoked'",
      ).get(created.id)?.count ?? 0;
      expect(remaining).toBe(0);
    } finally {
      cleanup();
    }
  });

  test("ConnectionService avatar validation accepts avatar-219 and rejects avatar-220", () => {
    const { db, cleanup } = tempDb();
    try {
      const connections = new ConnectionService(db);
      const okConn = connections.create({ name: "Valid avatar", avatar: "avatar-219" }, "owner");
      expect(okConn.avatar).toBe("avatar-219");
      expect(() => connections.create({ name: "Invalid avatar", avatar: "avatar-220" }, "owner")).toThrow();
    } finally {
      cleanup();
    }
  });

  test("hysteria and mihomo reject placeholder comment/literal bypasses, typeless masquerade.file, and direct(0.0.0.0/0)", () => {
    const hyBase = defaultEngineTemplates.hysteria;
    expect(validateTemplate("hysteria", hyBase.replace(
      "secret: {{OUTPOST_STATS_SECRET}}",
      "secret: __OUTPOST_STATS_SECRET__ # {{OUTPOST_STATS_SECRET}}",
    )).valid).toBe(false);
    expect(validateTemplate("hysteria", hyBase.replace(
      "secret: {{OUTPOST_STATS_SECRET}}",
      "secret: __OUTPOST_STATS_SECRET__",
    )).valid).toBe(false);

    const hyTypelessFile = `${hyBase.replace(/\nmasquerade:[\s\S]*?(?=\n[a-zA-Z]|$)/, "")}\nmasquerade:\n  file:\n    dir: /etc\n`;
    expect(validateTemplate("hysteria", hyTypelessFile).valid).toBe(false);

    const hyBadCatchAll = hyBase.replace("- reject(all, udp/443)", "- direct(0.0.0.0/0)\n    - reject(all, udp/443)");
    expect(validateTemplate("hysteria", hyBadCatchAll).valid).toBe(false);

    const mihomoBase = defaultEngineTemplates.mihomo;
    const mihomoSecretLine = 'secret: "{{OUTPOST_CONTROLLER_SECRET}}"';
    expect(mihomoBase).toContain(mihomoSecretLine);
    expect(validateTemplate("mihomo", mihomoBase.replace(
      mihomoSecretLine,
      "secret: __OUTPOST_CONTROLLER_SECRET__ # {{OUTPOST_CONTROLLER_SECRET}}",
    )).valid).toBe(false);
    expect(validateTemplate("mihomo", mihomoBase.replace(
      mihomoSecretLine,
      "secret: __OUTPOST_STATS_SECRET__ # {{OUTPOST_STATS_SECRET}}",
    )).valid).toBe(false);
    expect(validateTemplate("mihomo", mihomoBase.replace(
      mihomoSecretLine,
      "secret: __OUTPOST_CONTROLLER_SECRET__",
    )).valid).toBe(false);
  });
});

describe("Wave 2 and 3 regressions: subscriptions, routing, Rules Server, and observability", () => {
  function sampleSubscriptionContext(routes: ClientRouteRule[], network = networkDefaults) {
    const ts = new Date().toISOString();
    const connection = {
      id: "conn-1",
      serial: 1,
      name: "Test",
      color: "blue" as const,
      avatar: "avatar-1",
      status: "active" as const,
      generation: 1,
      created_at: ts,
      updated_at: ts,
      activated_at: ts,
      first_used_at: null,
      last_fetched_at: null,
      first_seen_at: null,
      last_seen_at: null,
      absence_notified_at: null,
      suspended_at: null,
      archived_at: null,
    };
    const credentials: ConnectionCredential = {
      connectionId: connection.id,
      serial: 1,
      generation: 1,
      hysteria: { id: connection.id, password: "test-password-1234567890" },
      xray: { id: "11111111-1111-4111-8111-111111111111", email: "conn-1.1@outpost.local" },
    };
    return {
      connection,
      credentials,
      routes,
      subscriptionToken: "sub-token",
      network,
    };
  }

  function sampleRule(
    partial: Pick<ClientRouteRule, "id" | "action" | "matcher" | "value" | "source" | "enabled">,
    position: number,
  ): ClientRouteRule {
    const ts = new Date().toISOString();
    return { ...partial, position, locked: partial.source === "system", created_at: ts, updated_at: ts };
  }

  test("IPv6 and QUIC reject rules sit after system local networks and before user PROXY rules", () => {
    const routes: ClientRouteRule[] = [
      sampleRule({ id: "sys-lan", action: "DIRECT", matcher: "IP_CIDR", value: "192.168.0.0/16", source: "system", enabled: true }, 0),
      sampleRule({ id: "user-proxy", action: "PROXY", matcher: "SUFFIX", value: "example.com", source: "user", enabled: true }, 1),
      sampleRule({ id: "catch-all", action: "PROXY", matcher: "SUFFIX", value: "*", source: "system", enabled: true }, 2),
    ];
    const network = { ...networkDefaults, ipv6: false, blockQuic: true };
    const ctx = sampleSubscriptionContext(routes, network);

    const mihomo = YAML.parse(mihomoRenderer.render(ctx).body) as { rules: string[] };
    const mLan = mihomo.rules.indexOf("IP-CIDR,192.168.0.0/16,DIRECT,no-resolve");
    const mIpv6 = mihomo.rules.indexOf("IP-CIDR6,::/0,REJECT,no-resolve");
    const mQuic = mihomo.rules.indexOf("AND,((NETWORK,UDP),(DST-PORT,443)),REJECT");
    const mUser = mihomo.rules.indexOf("DOMAIN-SUFFIX,example.com,PROXY");
    expect(mLan).toBeGreaterThanOrEqual(0);
    expect(mIpv6).toBeGreaterThan(mLan);
    expect(mQuic).toBeGreaterThan(mLan);
    expect(mIpv6).toBeLessThan(mUser);
    expect(mQuic).toBeLessThan(mUser);

    const sing = JSON.parse(singBoxRenderer.render(ctx).body) as { route: { rules: Array<Record<string, unknown>> } };
    const sLan = sing.route.rules.findIndex((r) => Array.isArray(r.ip_cidr) && r.ip_cidr.includes("192.168.0.0/16"));
    const sIpv6 = sing.route.rules.findIndex((r) => r.ip_version === 6 && r.action === "reject");
    const sQuic = sing.route.rules.findIndex((r) => r.network === "udp" && r.port === 443 && r.action === "reject");
    const sUser = sing.route.rules.findIndex((r) => Array.isArray(r.domain_suffix) && r.domain_suffix.includes("example.com"));
    expect(sLan).toBeGreaterThanOrEqual(0);
    expect(sIpv6).toBeGreaterThan(sLan);
    expect(sQuic).toBeGreaterThan(sLan);
    expect(sIpv6).toBeLessThan(sUser);
    expect(sQuic).toBeLessThan(sUser);

    const xray = JSON.parse(xrayJsonRenderer.render(ctx).body) as { routing: { rules: Array<Record<string, unknown>> } };
    const xLan = xray.routing.rules.findIndex((r) => Array.isArray(r.ip) && r.ip.includes("192.168.0.0/16"));
    const xIpv6 = xray.routing.rules.findIndex((r) => Array.isArray(r.ip) && r.ip.includes("::/0") && r.outboundTag === "block");
    const xQuic = xray.routing.rules.findIndex((r) => r.network === "udp" && r.port === 443 && r.outboundTag === "block");
    const xUser = xray.routing.rules.findIndex((r) => Array.isArray(r.domain) && r.domain.includes("domain:example.com"));
    expect(xLan).toBeGreaterThanOrEqual(0);
    expect(xIpv6).toBeGreaterThan(xLan);
    expect(xQuic).toBeGreaterThan(xLan);
    expect(xIpv6).toBeLessThan(xUser);
    expect(xQuic).toBeLessThan(xUser);
  });

  test("BLOCK catch-all sets sing-box dns.final=local and INCY GlobalProxy=false with full IP blocks", () => {
    const routes: ClientRouteRule[] = [
      sampleRule({ id: "sys-lan", action: "DIRECT", matcher: "IP_CIDR", value: "10.0.0.0/8", source: "system", enabled: true }, 0),
      sampleRule({ id: "catch-all", action: "BLOCK", matcher: "SUFFIX", value: "*", source: "system", enabled: true }, 1),
    ];
    const sing = JSON.parse(singBoxRenderer.render(sampleSubscriptionContext(routes)).body) as { dns: { final: string } };
    expect(sing.dns.final).toBe("local");

    const incy = JSON.parse(renderLinkRoutes(routes).body) as { GlobalProxy: string; BlockIp: string[] };
    expect(incy.GlobalProxy).toBe("false");
    expect(incy.BlockIp).toContain("0.0.0.0/0");
    expect(incy.BlockIp).toContain("::/0");
  });

  test("normalizeRouteRuleValue canonicalizes IPv6/CIDR and isValidSubscriptionUrl enforces allowLocal on IPv6 loopback", () => {
    expect(normalizeRouteRuleValue("IP_CIDR", "2001:0db8:0000:0000::0001/64")).toBe("2001:db8::1/64");
    expect(normalizeRouteRuleValue("IP_CIDR", "2001:0DB8:0000:0000:0000:0000:0000:0001")).toBe("2001:db8::1");
    expect(isValidSubscriptionUrl("http://[::1]/feed", { allowLocal: false })).toBe(false);
    expect(isValidSubscriptionUrl("http://[::1]/feed", { allowLocal: true })).toBe(true);
  });

  test("Rules Server demo CSRF, passkey registration block, weak ETag 304, safe replace import, group move, and UI escaping", async () => {
    const dir = mkdtempSync(join(tmpdir(), "outpost-rules-w23-"));
    const rdb = new RulesDatabase(join(dir, "rules.sqlite"));
    try {
      const origin = "http://localhost:4329";
      const auth = new RulesAuth(rdb, { rpName: "Outpost Rules", rpID: "localhost", origin, basePath: "rules" });
      const store = new RulesStore(rdb);
      seedRulesDemo(rdb, auth, store);
      const handler = createRulesHandler(auth, store, { origin, basePath: "rules", demo: true, version: "2.2.0" });

      const csrfRes = await handler(new Request(`${origin}/rules/api/rules/publish`, {
        method: "POST",
        headers: { origin: "http://evil.localhost:4329" },
      }));
      expect(csrfRes.status).toBe(403);

      const optsRes = await handler(new Request(`${origin}/rules/api/auth/register/options`, {
        method: "POST",
        headers: { origin, "content-type": "application/json" },
        body: JSON.stringify({ label: "Demo key" }),
      }));
      expect(optsRes.status).toBe(200);
      const { challengeId } = await optsRes.json() as { challengeId: string };

      const verifyRes = await handler(new Request(`${origin}/rules/api/auth/register/verify`, {
        method: "POST",
        headers: { origin, "content-type": "application/json" },
        body: JSON.stringify({ challengeId, response: { id: "fake" } }),
      }));
      expect(verifyRes.status).toBe(403);

      const feedToken = store.createFeedToken("reg-feed", "owner").token;
      const firstFeed = await handler(new Request(`${origin}/rules/feed/v1/routes`, {
        headers: { authorization: `Bearer ${feedToken}` },
      }));
      expect(firstFeed.status).toBe(200);
      const etag = firstFeed.headers.get("etag")!;
      expect(etag.length).toBeGreaterThan(0);
      const weakEtag = etag.startsWith("W/") ? etag : `W/${etag}`;
      const notModified = await handler(new Request(`${origin}/rules/feed/v1/routes`, {
        headers: { authorization: `Bearer ${feedToken}`, "if-none-match": weakEtag },
      }));
      expect(notModified.status).toBe(304);

      const beforeCount = store.draft().length;
      expect(beforeCount).toBeGreaterThan(0);
      expect(() => store.importRules({ mode: "replace", rules: [] }, "owner")).toThrow();
      expect(() => store.importRules({
        mode: "replace",
        rules: [{ action: "DIRECT", matcher: "IP_CIDR", value: "10.0.0.0/8", enabled: true }],
      }, "owner")).toThrow();
      expect(store.draft().length).toBe(beforeCount);

      const gStoreDir = mkdtempSync(join(tmpdir(), "outpost-rules-grp-"));
      const gDb = new RulesDatabase(join(gStoreDir, "rules.sqlite"));
      try {
        const gStore = new RulesStore(gDb);
        gStore.add({ action: "DIRECT", matcher: "DOMAIN", value: "a.example", group: "G1", enabled: true }, "owner");
        gStore.add({ action: "DIRECT", matcher: "DOMAIN", value: "b.example", group: "G2", enabled: true }, "owner");
        gStore.add({ action: "DIRECT", matcher: "DOMAIN", value: "c.example", group: "G2", enabled: true }, "owner");
        gStore.add({ action: "DIRECT", matcher: "DOMAIN", value: "d.example", group: "G1", enabled: true }, "owner");
        const ruleA = gStore.draft().find((r) => r.value === "a.example")!;
        gStore.update(ruleA.id, { group: "G2" }, "owner");
        expect(gStore.draft().map((r) => r.value)).toEqual(["d.example", "b.example", "c.example", "a.example"]);
      } finally {
        gDb.close();
        rmSync(gStoreDir, { recursive: true, force: true });
      }

      const html = renderUi({ basePath: "/rules</script><script>alert(1)", version: "1.0<x>", demo: true });
      expect(html).not.toContain("</script><script>alert(1)");
      expect(html).toContain("\\u003c/script>");
      expect(html).toContain("1.0\\u003cx>");
      const loadAllMatch = /async function loadAll\(\)\s*\{[\s\S]*?\n\}/.exec(html);
      expect(loadAllMatch?.[0]).toContain("state.secret = null");
    } finally {
      rdb.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("JournalService.list({ q }) scans across batches and supports before pagination", () => {
    const { db, cleanup } = tempDb();
    try {
      const journal = new JournalService(db);
      const insert = db.raw.query(`
        INSERT INTO events (type, category, kind, severity, outcome, important, source, actor, data_json, occurred_at)
        VALUES ('token.created', 'security', 'change', 'info', NULL, 1, 'server', 'owner', ?, ?)
      `);
      db.raw.transaction(() => {
        for (let i = 0; i < 230; i += 1) {
          const ts = new Date(Date.UTC(2027, 0, 1, 0, 0, i)).toISOString();
          const name = i === 10 || i === 225 ? `needle-token-${i}` : `noise-${i}`;
          insert.run(JSON.stringify({ name }), ts);
        }
      }).immediate();

      const page1 = journal.list({ q: "needle-token", limit: 1, language: "en" });
      expect(page1.events.length).toBe(1);
      expect(page1.events[0]?.description).toContain("needle-token-225");
      expect(page1.next).not.toBeNull();

      const page2 = journal.list({ q: "needle-token", limit: 1, before: page1.next!, language: "en" });
      expect(page2.events.length).toBe(1);
      expect(page2.events[0]?.description).toContain("needle-token-10");
      expect(page2.next).toBeNull();
    } finally {
      cleanup();
    }
  });

  test("ConnectionDiagnostics preserves Bearer [redacted] and prioritizes collector_unavailable over no_observation", async () => {
    const { db, cleanup } = tempDb();
    try {
      const connections = new ConnectionService(db);
      const conn = connections.create({ name: "Diag target", avatar: "avatar-1" }, "owner");
      connections.completeActivation(conn.id, 1, "owner");
      const ts = new Date().toISOString();
      db.raw.query(`
        INSERT OR REPLACE INTO monitor_states (key, status, severity, failures, data_json, observed_at, changed_at)
        VALUES ('telemetry:hysteria', 'unavailable', 'warning', 3, ?, ?, ?)
      `).run(JSON.stringify({ error: "Upstream HTTP 401: Bearer [redacted]" }), ts, ts);

      const diagnostics = new ConnectionDiagnostics(db, connections);
      const report = await diagnostics.get(conn.id, false);
      const hy = report.telemetry.find((row) => row.engine === "hysteria");
      expect(hy?.collector.error).toBe("Upstream HTTP 401: Bearer [redacted]");
      expect(report.reasons.find((r) => r.engine === "hysteria")?.reason).toBe("collector_unavailable");
    } finally {
      cleanup();
    }
  });

  test("AmneziaCollector skips malformed and non-numeric transfer lines without NaN", async () => {
    const credential: ConnectionCredential = {
      connectionId: "conn-awg",
      serial: 1,
      generation: 1,
      hysteria: { id: "conn-awg", password: "awg-password-1234567890" },
      xray: { id: "22222222-2222-4222-8222-222222222222", email: "awg.1@outpost.local" },
    };
    const peerKey = amneziaPeer(credential).publicKey;
    const collector = new AmneziaCollector(
      () => [credential],
      async () => ({
        ok: true,
        output: [
          `${peerKey} NaN 10`,
          `${peerKey} abc def`,
          `${peerKey} -5 20`,
          `${peerKey} Infinity 10`,
          `${peerKey} 123 456`,
        ].join("\n"),
      }),
    );
    const snapshot = await collector.collect();
    expect(snapshot.traffic).toEqual([{ connectionId: "conn-awg", counterId: peerKey, upload: 123, download: 456 }]);
  });
});

describe("Wave 4 regressions: full audit fixes", () => {
  test("WebAuthn login challenge cap uses FIFO eviction in both Outpost Server and Rules Server", async () => {
    const { db, cleanup } = tempDb();
    const rulesDir = mkdtempSync(join(tmpdir(), "outpost-rules-fifo-"));
    const rdb = new RulesDatabase(join(rulesDir, "rules.sqlite"));
    try {
      const auth = new AuthService(db);
      db.raw.query("INSERT INTO owners (id, timezone, language, created_at, updated_at) VALUES (?, 'UTC', 'en', ?, ?)")
        .run("owner-1", "2027-01-01T00:00:00Z", "2027-01-01T00:00:00Z");
      db.raw.query("INSERT INTO passkeys (id, owner_id, public_key, counter, label, created_at) VALUES (?, 'owner-1', ?, 0, 'Key', ?)")
        .run("cred-1", new Uint8Array([1, 2, 3]), "2027-01-01T00:00:00Z");
      for (let i = 0; i < 105; i += 1) {
        const res = await auth.authenticationOptions();
        expect(res.challengeId).toBeTruthy();
      }
      const count = db.raw.query<{ count: number }, []>(
        "SELECT COUNT(*) AS count FROM webauthn_challenges WHERE kind = 'authentication'",
      ).get()?.count ?? 0;
      expect(count).toBeLessThanOrEqual(100);

      const rulesAuth = new RulesAuth(rdb, { rpName: "Outpost Rules", rpID: "localhost", origin: "http://localhost:4329", basePath: "" });
      rdb.raw.query("INSERT INTO owners (id, created_at, updated_at) VALUES ('owner-1', ?, ?)").run("2027-01-01T00:00:00Z", "2027-01-01T00:00:00Z");
      rdb.raw.query("INSERT INTO passkeys (id, owner_id, public_key, counter, label, created_at) VALUES ('pk-1', 'owner-1', ?, 0, 'Key', ?)").run(new Uint8Array([1]), "2027-01-01T00:00:00Z");
      for (let i = 0; i < 105; i += 1) {
        const res = await rulesAuth.loginOptions();
        expect(res.challengeId).toBeTruthy();
      }
      const rCount = rdb.raw.query<{ count: number }, []>(
        "SELECT COUNT(*) AS count FROM challenges WHERE kind = 'login'",
      ).get()?.count ?? 0;
      expect(rCount).toBeLessThanOrEqual(100);
    } finally {
      rdb.close();
      rmSync(rulesDir, { recursive: true, force: true });
      cleanup();
    }
  });

  test("update.apply strictly requires ready state matching version, channel, and current version", () => {
    const { db, cleanup } = tempDb();
    try {
      const ops = new OperationService(db, new JournalService(db));
      const payload = {
        version: "99.0.0",
        bundle: "/var/lib/outpost/incoming/outpost-99.0.0-linux-amd64.tar.gz",
        signature: "/var/lib/outpost/incoming/outpost-99.0.0-linux-amd64.tar.gz.minisig",
      };
      // Absent or idle state must reject.
      expect(() => ops.preview("update.apply", payload, "owner-1")).toThrow();
      db.setSetting("application_update", { status: "idle", ready: false, latest: "99.0.0", channel: "stable" });
      expect(() => ops.preview("update.apply", payload, "owner-1")).toThrow();
      // Channel mismatch must reject.
      db.setSetting("system", { updateChannel: "stable" });
      db.setSetting("application_update", { status: "ready", ready: true, latest: "99.0.0", channel: "candidate", current: config.version });
      expect(() => ops.preview("update.apply", payload, "owner-1")).toThrow();
      // Current-version mismatch must reject.
      db.setSetting("application_update", { status: "ready", ready: true, latest: "99.0.0", channel: "stable", current: "0.0.1" });
      expect(() => ops.preview("update.apply", payload, "owner-1")).toThrow();
      // Matching ready state succeeds.
      db.setSetting("application_update", { status: "ready", ready: true, latest: "99.0.0", channel: "stable", current: config.version });
      const preview = ops.preview("update.apply", payload, "owner-1");
      expect(preview.confirmationId).toBeTruthy();
    } finally {
      cleanup();
    }
  });

  test("contentResponse handles weak W/ ETag and *, Happ/Stash universal routing, non-string hysteria auth, and 404/redirect", async () => {
    const first = await contentResponse(new Request("https://example.test/sub"), '{"hello":"world"}', "application/json; charset=utf-8");
    const etag = first.headers.get("etag")!;
    expect(first.headers.get("cache-control")).toBe("private, no-cache");
    const weakHit = await contentResponse(
      new Request("https://example.test/sub", { headers: { "if-none-match": `W/${etag}` } }),
      '{"hello":"world"}',
      "application/json; charset=utf-8",
    );
    expect(weakHit.status).toBe(304);
    const starHit = await contentResponse(
      new Request("https://example.test/sub", { headers: { "if-none-match": "*" } }),
      '{"hello":"world"}',
      "application/json; charset=utf-8",
    );
    expect(starHit.status).toBe(304);

    const { db, cleanup } = tempDb();
    try {
      const app = new HttpApplication(db);
      const created = app.connections.create({ name: "Phone", avatar: "avatar-1" }, "owner");
      app.connections.completeActivation(created.id, 1, "owner");
      const token = app.connections.subscription(created.id)!.url.split("/").pop()!;

      const happRes = await app.fetch(new Request(`http://localhost:8181/s/${token}`, { headers: { "user-agent": "Happ/3.0" } }));
      expect(happRes.status).toBe(200);
      const happBody = await happRes.text();
      expect(happBody).toContain("hysteria2://");
      expect(happRes.headers.get("announce") ?? happRes.headers.get("routing") ?? happRes.headers.get("content-type")).toBeTruthy();

      const stashRes = await app.fetch(new Request(`http://localhost:8181/s/${token}`, { headers: { "user-agent": "Stash/2.6" } }));
      expect(stashRes.status).toBe(200);
      const stashBody = await stashRes.text();
      expect(stashBody.startsWith("#SUBSCRIBED ")).toBe(true);

      const badHysteria = await app.fetch(new Request("http://localhost:8181/internal/hysteria/auth", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ auth: 12345 }),
      }));
      expect(badHysteria.status).toBe(200);
      expect(await badHysteria.json()).toEqual({ ok: false });

      const unknownApi = await app.fetch(new Request("http://localhost:8181/api/v1/does-not-exist", { method: "POST" }));
      expect(unknownApi.status).toBe(404);
      expect(unknownApi.headers.get("content-type")).toContain("application/json");

      const adminRedirect = await app.fetch(new Request("http://localhost:8181/admin?lang=en"));
      expect(adminRedirect.status).toBe(302);
      expect(adminRedirect.headers.get("location")).toContain("/admin/?lang=en");
    } finally {
      cleanup();
    }
  });

  test("MCP update_* tools accept undefined arguments and preserve structured OutpostApiError", async () => {
    const mockApi = {
      async get(path: string) {
        if (path === "/api/v1/updates") return { status: "idle", available: false };
        throw new OutpostApiError(403, "Denied", "auth.scope_required", { required: "operations:read" }, "req-123");
      },
      async post(path: string) {
        if (path === "/api/v1/updates/check") return { status: "checked", available: false };
        if (path === "/api/v1/updates/prepare") {
          throw new OutpostApiError(409, "Already current", "update.not_available", { current: "2.2.1" }, "req-456");
        }
        return {};
      },
      async patch() { return {}; },
      async put() { return {}; },
      async delete() { return {}; },
    };
    const mcp = createMcpServer(mockApi as unknown as import("@outpost/shared/api").OutpostApi);
    const registered = (mcp as unknown as { _registeredTools: Record<string, { inputSchema?: unknown; handler: (args: unknown, extra: unknown) => Promise<unknown> }> })._registeredTools;
    expect(registered.update_status?.inputSchema).toBeUndefined();
    expect(registered.update_check?.inputSchema).toBeUndefined();
    expect(registered.update_prepare?.inputSchema).toBeUndefined();
    const okRes = await registered.update_status!.handler(undefined, {}) as { isError?: boolean; content: Array<{ text: string }> };
    expect(okRes.isError).toBeUndefined();
    const errRes = await registered.update_prepare!.handler(undefined, {}) as { isError?: boolean; content: Array<{ text: string }> };
    expect(errRes.isError).toBe(true);
    const parsedErr = JSON.parse(errRes.content[0]!.text);
    expect(parsedErr.code).toBe("update.not_available");
    expect(parsedErr.status).toBe(409);
    expect(parsedErr.requestId).toBe("req-456");
    expect(avatarSchema.safeParse("avatar-219").success).toBe(true);
    expect(avatarSchema.safeParse("avatar-220").success).toBe(false);
  });

  test("Disabled AmneziaWG releases port 51820, single-bound hopInterval validates, and AnyTLS shadowtls/jls use per-user secrets", async () => {
    const renderedDisabled = renderEngine("amneziawg", defaultEngineTemplates.amneziawg, [], []);
    expect(JSON.parse(renderedDisabled).listenPort).toBe(0);
    expect(runtimePorts("amneziawg", renderedDisabled)).toEqual([]);
    expect(amneziaNative(JSON.parse(renderedDisabled))).not.toContain("ListenPort =");

    const { db, cleanup } = tempDb();
    try {
      const methods = new ConnectionMethodService(db, async () => ({ ok: true }));
      const hy = methods.list().find((m) => m.engine === "hysteria" && m.protocol === "hysteria2")!;
      const savedMinOnly = await methods.save({
        engine: "hysteria", protocol: "hysteria2", name: hy.name, enabled: true,
        settings: { ...hy.settings, hopPorts: "20000-20100", minHopInterval: 120 },
      }, "owner", hy.id);
      expect(savedMinOnly.settings.minHopInterval).toBe(120);

      const savedMaxOnly = await methods.save({
        engine: "hysteria", protocol: "hysteria2", name: hy.name, enabled: true,
        settings: { ...hy.settings, hopPorts: "20000-20100", maxHopInterval: 20 },
      }, "owner", hy.id);
      expect(savedMaxOnly.settings.maxHopInterval).toBe(20);

      await expect(methods.save({
        engine: "hysteria", protocol: "hysteria2", name: hy.name, enabled: true,
        settings: { ...hy.settings, hopPorts: "20000-20100", minHopInterval: 90, maxHopInterval: 30 },
      }, "owner", hy.id)).rejects.toThrow();
    } finally {
      cleanup();
    }

    const c1: ConnectionCredential = {
      connectionId: "user-a", serial: 1, generation: 1,
      hysteria: { id: "user-a", password: "secret-user-a-password" },
      xray: { id: "11111111-1111-4111-8111-111111111111", email: "user-a.1@outpost.local" },
    };
    const c2: ConnectionCredential = {
      connectionId: "user-b", serial: 2, generation: 1,
      hysteria: { id: "user-b", password: "secret-user-b-password" },
      xray: { id: "22222222-2222-4222-8222-222222222222", email: "user-b.1@outpost.local" },
    };
    for (const wrapper of ["shadowtls", "jls"] as const) {
      const m: ConnectionMethod = {
        id: `mihomo-anytls-${wrapper}`, engine: "mihomo", protocol: "anytls", name: `AnyTLS ${wrapper}`, enabled: true, updatedAt: 0,
        settings: { port: 2443, tlsWrapper: wrapper, wrapperDest: "www.cloudflare.com" },
      };
      const [listener] = mihomoListeners([m], [c1, c2]) as Array<Record<string, any>>;
      expect(listener).toBeDefined();
      const users = wrapper === "shadowtls" ? listener!["shadow-tls"].users : listener!["jls-config"].users;
      expect(users).toHaveLength(2);
      expect(users[0].password).not.toBe(users[1].password);
      const out1 = mihomoOutbound(m, { connection: { name: "A", serial: 1 }, credentials: c1, server: "1.1.1.1", serverName: "example.com" }) as Record<string, any>;
      const out2 = mihomoOutbound(m, { connection: { name: "B", serial: 2 }, credentials: c2, server: "1.1.1.1", serverName: "example.com" }) as Record<string, any>;
      const p1 = wrapper === "shadowtls" ? out1["shadow-tls-opts"].password : out1["jls-opts"].password;
      const p2 = wrapper === "shadowtls" ? out2["shadow-tls-opts"].password : out2["jls-opts"].password;
      expect(p1).toBe(users[0].password);
      expect(p2).toBe(users[1].password);
      expect(p1).not.toBe(p2);
    }
  });

  test("Journal localization fixes null->version, routes.published, telemetry, Cyrillic tokens, and search total pagination", () => {
    const syncEn = journalPresentation("routes.subscription_synced", { version: 3, previousVersion: null, rulesCount: 12 }, "en", "Synced", "");
    expect(syncEn.description).not.toContain("null");
    expect(syncEn.description).toContain("12");
    const pubEn = journalPresentation("routes.published", { version: 4, newVersion: 4, rulesCount: 9, note: "Added AI" }, "en", "Published", "");
    expect(pubEn.description).toContain("9");
    expect(pubEn.description).toContain("Added AI");
    const telEn = journalPresentation("engine.telemetry_unavailable", { engine: "hysteria" }, "en", "Telemetry", "Сбор недоступен");
    expect(telEn.description.length).toBeGreaterThan(0);
    const tokEn = journalPresentation("token.created", { name: "Токен для дома" }, "en", "Token", "Токен для дома");
    expect(tokEn.description).toBe("Токен для дома");

    const { db, cleanup } = tempDb();
    try {
      const journal = new JournalService(db);
      for (let i = 0; i < 12; i += 1) {
        journal.record("token.created", { actor: "owner", data: { name: `match-item-${i}` } });
      }
      const p1 = journal.list({ q: "match-item", limit: 5, language: "en" });
      expect(p1.events.length).toBe(5);
      expect(p1.total).toBe(12);
      const p2 = journal.list({ q: "match-item", limit: 5, before: p1.next!, language: "en" });
      expect(p2.events.length).toBe(5);
      expect(p2.total).toBe(12);
      const p3 = journal.list({ q: "match-item", limit: 5, before: p2.next!, language: "en" });
      expect(p3.events.length).toBe(2);
      expect(p3.total).toBe(12);
      expect(p3.next).toBeNull();
    } finally {
      cleanup();
    }
  });

  test("Disabled local rule does not shadow enabled subscribed rule, and RulesServer invitations/chunked limits work", async () => {
    const { db, cleanup } = tempDb();
    const rulesDir = mkdtempSync(join(tmpdir(), "outpost-rules-w4-"));
    const rdb = new RulesDatabase(join(rulesDir, "rules.sqlite"));
    try {
      const journal = new JournalService(db);
      const routes = new RouteService(db, journal);
      const stateAfterAdd = routes.add({ action: "DIRECT", matcher: "DOMAIN", value: "shared.example", enabled: false }, "owner");
      const addedRule = stateAfterAdd.draft.find((r) => r.value === "shared.example")!;
      routes.update(addedRule.id, { enabled: false }, "owner");
      routes.publish("owner");
      const fakeFetch = (async () => new Response(JSON.stringify({
        version: 1,
        publishedAt: "2027-01-01T00:00:00Z",
        rules: [{ action: "PROXY", matcher: "DOMAIN", value: "shared.example", enabled: true }],
      }), { status: 200, headers: { "content-type": "application/json", etag: "\"v1\"" } })) as unknown as typeof fetch;
      const sub = new RouteSubscriptionService(db, journal, undefined, {
        validate: (rules) => routes.normalizeExternal(rules),
        localRules: () => routes.published(),
        fetch: fakeFetch,
      });
      await sub.configure({ enabled: true, url: "http://127.0.0.1:9999/feed", intervalMinutes: 30 }, "owner");
      const merged = sub.merge(routes.published());
      expect(merged.some((r) => r.value === "shared.example" && r.enabled && r.action === "PROXY")).toBe(true);

      // Rules Server: chunked body size cap, invitation list/revoke, mobile logout & invite URL re-read in UI.
      const rAuth = new RulesAuth(rdb, { rpName: "Outpost Rules", rpID: "localhost", origin: "http://localhost:4329", basePath: "" });
      const rStore = new RulesStore(rdb);
      rdb.raw.query("INSERT INTO owners (id, created_at, updated_at) VALUES ('owner-1', ?, ?)").run("2027-01-01T00:00:00Z", "2027-01-01T00:00:00Z");
      const sToken = "session-w4";
      rdb.raw.query("INSERT INTO sessions (id, token_hash, owner_id, created_at, last_seen_at, expires_at) VALUES ('s1', ?, 'owner-1', ?, ?, ?)")
        .run(hashToken(sToken), "2027-01-01T00:00:00Z", "2027-01-01T00:00:00Z", "2099-01-01T00:00:00Z");
      const inv = rAuth.createInvite("iPad");
      expect(rAuth.listInvitations().some((item) => item.id === inv.id)).toBe(true);
      rAuth.revokeInvitation(inv.id);
      expect(rAuth.listInvitations().some((item) => item.id === inv.id)).toBe(false);

      const handler = createRulesHandler(rAuth, rStore, { origin: "http://localhost:4329", basePath: "", version: "2.2.1" });
      const bigChunked = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("x".repeat(300_000)));
          controller.close();
        },
      });
      const bigRes = await handler(new Request("http://localhost:4329/api/auth/login/verify", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:4329" },
        body: bigChunked,
      }));
      expect(bigRes.status).toBe(413);

      const uiHtml = renderUi({ basePath: "/rules", demo: false, version: config.version });
      expect(uiHtml).toContain("data-logout");
      expect(uiHtml).toContain("new URLSearchParams(location.search)");
    } finally {
      rdb.close();
      rmSync(rulesDir, { recursive: true, force: true });
      cleanup();
    }
  });
});

describe("Wave 5 regressions: project integrity sweep", () => {
  test("Late diagnostic progress callback never reverts completed diagnostic to running", async () => {
    const { db, cleanup } = tempDb();
    try {
      const ops = new OperationService(db, new JournalService(db));
      let lateReport: ((result: unknown, progress?: number) => void) | undefined;
      const op = ops.runDiagnostic({ kind: "reachability", vantage: "server" }, "owner", async (_signal, report) => {
        lateReport = report;
        report({ stages: [{ type: "dns", ok: true }] }, 50);
        return { stages: [{ type: "dns", ok: true }], successful: true, finishedAt: Date.now() };
      });
      await Bun.sleep(40);
      expect(ops.get(op.id).status).toBe("completed");
      // Simulate an in-flight resource sampler resolving after execute() finished.
      lateReport?.({ stages: [], resources: [] }, 0);
      expect(ops.get(op.id).status).toBe("completed");
      expect(ops.get(op.id).progress).toBe(100);
      // Confirm new diagnostics are not blocked by a stuck 'running' row.
      const resources = new ResourceService();
      const journal = new JournalService(db);
      const connections = new ConnectionService(db, journal);
      const diagnostics = new DiagnosticService(
        db,
        ops,
        resources,
        connections,
        async (_req, _sig, emit) => {
          await emit({ type: "dns", sampledAt: Date.now(), elapsedMs: 1, ok: true, metrics: {} });
        },
        async () => ({ ok: true, output: "{}" }),
      );
      const second = diagnostics.run({ kind: "reachability", vantage: "server", target: "https://example.com" }, "owner");
      await Bun.sleep(50);
      expect(ops.get(second.id).status).toBe("completed");
    } finally {
      cleanup();
    }
  });

  test("RuleSetService.refresh(false) and ApplicationUpdateService.refresh() retry after transient failure", async () => {
    const { db, dir, cleanup } = tempDb();
    try {
      const journal = new JournalService(db);
      // Seed an active version with recent checkedAt AND non-null lastError: refresh(false) must NOT skip.
      const activeVersion = "20270101-abc";
      const origDir = config.rulesetDir;
      const versionDir = join(dir, "rulesets", activeVersion);
      await Bun.write(join(versionDir, "geosite.dat"), new Uint8Array([0x0a, 0x00]));
      await Bun.write(join(versionDir, "geosite", "ru.srs"), new Uint8Array([0x53, 0x52, 0x53, 0x01, 0, 0, 0, 0]));
      (config as { rulesetDir: string }).rulesetDir = join(dir, "rulesets");
      try {
        let updateCalls = 0;
        const rulesets = new RuleSetService(db, journal, {
          fetch: (async () => {
            updateCalls += 1;
            throw new Error("simulated network retry");
          }) as unknown as typeof fetch,
        });
        db.setSetting("rulesets", {
          status: "ready",
          activeVersion,
          checkedAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          lastError: "transient github outage",
          codes: { geosite: ["ru"], geoip: [] },
          sources: {},
        });
        await rulesets.refresh(false);
        expect(updateCalls).toBeGreaterThan(0);
      } finally {
        (config as { rulesetDir: string }).rulesetDir = origDir;
      }

      // ApplicationUpdateService.refresh() must retry when stored status is 'failed' with recent checkedAt.
      let updateCheckCalls = 0;
      const updates = new ApplicationUpdateService(db, {
        current: config.version,
        demo: false,
        dataDir: dir,
        fetch: (async () => {
          updateCheckCalls += 1;
          return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
        }) as unknown as typeof fetch,
      });
      db.setSetting("application_update", {
        status: "failed",
        channel: "stable",
        current: config.version,
        latest: null,
        available: false,
        ready: false,
        checkedAt: new Date().toISOString(),
        publishedAt: null,
        size: null,
        notes: [],
        error: "HTTP 503",
        release: null,
      });
      await updates.refresh("test");
      expect(updateCheckCalls).toBe(1);
      expect(updates.state().status).toBe("current");
    } finally {
      cleanup();
    }
  });

  test("Xray and Mihomo template validators reject private-egress bypasses", () => {
    const xrayBase = JSON.parse(defaultEngineTemplates.xray);
    expect(validateTemplate("xray", JSON.stringify(xrayBase)).valid).toBe(true);

    // Narrowing key (sourcePort) on Xray private-IP block rule must be rejected.
    const narrowed = structuredClone(xrayBase);
    const privRule = narrowed.routing.rules.find((r: Record<string, unknown>) => Array.isArray(r.ip) && r.outboundTag === "block");
    privRule.sourcePort = "1";
    expect(validateTemplate("xray", JSON.stringify(narrowed)).valid).toBe(false);

    // Missing or AsIs domainStrategy in Xray must be rejected.
    const asIs = structuredClone(xrayBase);
    asIs.routing.domainStrategy = "AsIs";
    expect(validateTemplate("xray", JSON.stringify(asIs)).valid).toBe(false);

    // Non-block catch-all (balancerTag) or permissive TCP rule placed before private block rules must be rejected.
    const balancerFirst = structuredClone(xrayBase);
    balancerFirst.routing.rules.unshift({ type: "field", network: "tcp,udp", balancerTag: "pool" });
    expect(validateTemplate("xray", JSON.stringify(balancerFirst)).valid).toBe(false);

    const tcpFirst = structuredClone(xrayBase);
    tcpFirst.routing.rules.unshift({ type: "field", network: "tcp", outboundTag: "direct" });
    expect(validateTemplate("xray", JSON.stringify(tcpFirst)).valid).toBe(false);

    // Xray domain rule under IPIfNonMatch (pass-1 bypass) must be rejected unless IPOnDemand.
    const domainAllow = structuredClone(xrayBase);
    domainAllow.routing.rules.push({ type: "field", domain: ["regexp:.*"], outboundTag: "direct" });
    expect(validateTemplate("xray", JSON.stringify(domainAllow)).valid).toBe(false);
    domainAllow.routing.domainStrategy = "IPOnDemand";
    expect(validateTemplate("xray", JSON.stringify(domainAllow)).valid).toBe(true);

    // Mihomo private-IP server rules with ,no-resolve or prepended permissive rule must be rejected.
    const mihomoNoResolve = defaultEngineTemplates.mihomo.replace(
      "IP-CIDR,127.0.0.0/8,REJECT",
      "IP-CIDR,127.0.0.0/8,REJECT,no-resolve",
    );
    expect(validateTemplate("mihomo", mihomoNoResolve).valid).toBe(false);
    const mihomoPrepend = defaultEngineTemplates.mihomo.replace(
      "rules:\n",
      "rules:\n  - IP-CIDR,127.0.0.0/8,DIRECT\n",
    );
    expect(validateTemplate("mihomo", mihomoPrepend).valid).toBe(false);

    // Hysteria prepended permissive rule or custom outbound catch-all must be rejected.
    const hy2Prepend = defaultEngineTemplates.hysteria.replace(
      "  inline:\n",
      "  inline:\n    - direct(127.0.0.0/8)\n",
    );
    expect(validateTemplate("hysteria", hy2Prepend).valid).toBe(false);

    // sing-box prepended permissive route rule before ip_is_private reject must be rejected.
    const singPrepend = JSON.parse(defaultEngineTemplates["sing-box"]);
    singPrepend.route.rules.unshift({ ip_cidr: ["127.0.0.0/8"], action: "route", outbound: "direct" });
    expect(validateTemplate("sing-box", JSON.stringify(singPrepend)).valid).toBe(false);
  });

  test("Trailing-dot FQDNs, raw /index.html, json no-store, legacy sing-box hop_interval_max, geosite_empty {code}, and Rules Server demo/CT guards", async () => {
    // 1. Trailing-dot localhost/.local/.internal rejection.
    expect(isPublicHttpsUrl("https://localhost./")).toBe(false);
    expect(isPublicHttpsUrl("https://a.localhost./")).toBe(false);
    expect(isPublicHttpsUrl("https://host.local./")).toBe(false);
    expect(isPublicHttpsUrl("https://metadata.google.internal./")).toBe(false);
    expect(isPublicHttpsUrl("https://example.com/")).toBe(true);
    expect(isValidSubscriptionUrl("https://localhost./", { allowLocal: false })).toBe(false);
    expect(isValidSubscriptionUrl("https://localhost./", { allowLocal: true })).toBe(true);

    // 2. Raw /index.html and /.%2findex.html must return 404, and json() defaults to Cache-Control: no-store.
    for (const rawUrl of ["https://example.test/index.html", "https://example.test/.%2findex.html", "https://example.test/%2e%2findex.html"]) {
      const u = new URL(rawUrl);
      const res = await staticResponse(new Request(u), u, "en");
      expect(res.status).toBe(404);
    }
    const jsonRes = jsonResponse({ ok: true });
    expect(jsonRes.headers.get("cache-control")).toBe("no-store");

    // 3. Legacy sing-box omits hop_interval_max, sing-box-modern keeps it.
    const hy2Method: ConnectionMethod = {
      id: "hy2-hop",
      name: "Hysteria Hop",
      engine: "hysteria",
      protocol: "hysteria2",
      enabled: true,
      updatedAt: 0,
      settings: { port: 443, hopPorts: "20000-20099", minHopInterval: 20, maxHopInterval: 60 },
    };
    const fakeCreds: ConnectionCredential = {
      connectionId: "conn-1",
      generation: 1,
      hysteria: { id: "conn-1.1", password: "secret-password-1234" },
      xray: { id: "11111111-1111-4111-8111-111111111111", email: "conn-1.1@outpost.local" },
    };
    const endpoint = { connection: { name: "Test", serial: 1 }, server: "198.51.100.1", serverName: "vpn.example", credentials: fakeCreds };
    const legacyOut = singBoxOutbound(hy2Method, endpoint, { modern: false }) as Record<string, unknown>;
    const modernOut = singBoxOutbound(hy2Method, endpoint, { modern: true }) as Record<string, unknown>;
    expect(legacyOut.hop_interval).toBe("20s");
    expect(legacyOut.hop_interval_max).toBeUndefined();
    expect(modernOut.hop_interval_max).toBe("60s");

    // 4. geosite_empty formats {code} cleanly.
    expect(formatServerCode("ruleset.geosite_empty", "en", { code: "youtube" })).toContain("youtube");
    expect(formatServerCode("ruleset.geosite_empty", "en", { code: "youtube" })).not.toContain("{code}");

    // 5. Rules Server demo mode rejects POST /api/auth/invites symmetrically and rejects non-JSON Content-Type on cookie mutations.
    const rulesDir = mkdtempSync(join(tmpdir(), "outpost-rules-w5-"));
    const rdb = new RulesDatabase(join(rulesDir, "rules.sqlite"));
    try {
      const rAuth = new RulesAuth(rdb, { rpName: "Outpost Rules", rpID: "localhost", origin: "http://localhost:4329", basePath: "" });
      const rStore = new RulesStore(rdb);
      const demoHandler = createRulesHandler(rAuth, rStore, { origin: "http://localhost:4329", basePath: "", demo: true, version: config.version });
      const createInv = await demoHandler(new Request("http://localhost:4329/api/auth/invites", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "http://localhost:4329" },
        body: JSON.stringify({ label: "Test" }),
      }));
      expect(createInv.status).toBe(403);
      const badCt = await demoHandler(new Request("http://localhost:4329/api/rules/discard", {
        method: "POST",
        headers: { "content-type": "text/plain", origin: "http://localhost:4329" },
      }));
      expect(badCt.status).toBe(415);
      const rulesUi = renderUi({ basePath: "/rules", demo: false, version: config.version });
      expect(rulesUi).toContain("state.auth.authenticated && !state.rules");
    } finally {
      rdb.close();
      rmSync(rulesDir, { recursive: true, force: true });
    }
  });
});
