import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import YAML from "yaml";
import { AuthService } from "@outpost/core/auth/webauthn";
import { OutpostDatabase } from "@outpost/core/db/database";
import { amneziaOptions } from "@outpost/core/engines/amneziawg";
import { defaultEngineTemplates, enginePreset, mergeEnginePreset } from "@outpost/core/engines/engine-presets";
import { validateTemplate } from "@outpost/core/engines/engines";
import { formatServerCode } from "@outpost/core/i18n";
import { OperationService } from "@outpost/core/maintenance/operations";
import { SystemService } from "@outpost/core/maintenance/system";
import { JournalService } from "@outpost/core/observability/journal";
import { journalPresentation } from "@outpost/core/observability/journal-locales";
import { TrafficService } from "@outpost/core/observability/traffic";
import { RouteSubscriptionService } from "@outpost/core/routing/route-subscription";
import { RouteService } from "@outpost/core/routing/routes";
import { SetupService } from "@outpost/core/setup/setup";
import { renderLinkRoutes } from "@outpost/core/subscriptions/subscriptions";
import { HttpApplication } from "@outpost/server/http";
import { methodUsage, type ConnectionMethod } from "@outpost/shared/connection-methods";
import { publicAddress } from "@outpost/shared/diagnostics";
import { isValidTimeZone, settingsPatchSchema } from "@outpost/shared/settings";
import { RulesAuth, hashToken, normalizeBasePath } from "../../../source/applications/rules-server/src/auth";
import { RulesDatabase } from "../../../source/applications/rules-server/src/db";
import { RulesStore } from "../../../source/applications/rules-server/src/rules";
import { createRulesHandler } from "../../../source/applications/rules-server/src/server";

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

  test("3-way preset merge inserts newly added reject rules before catch-all direct(all)", () => {
    const v3Raw = enginePreset("hysteria", 3);
    expect(v3Raw).not.toBeNull();
    const userV3 = v3Raw!.replace("- reject(all, udp/443)", "- reject(all, udp/443)\n    - direct(all)");
    const merged = mergeEnginePreset("hysteria", userV3, 3);
    const rules = merged.template.split("\n").map((l) => l.trim().replace(/^- /, "")).filter((l) => l.startsWith("reject(") || l.startsWith("direct("));
    expect(rules.indexOf("reject(127.0.0.0/8)")).toBeGreaterThanOrEqual(0);
    expect(rules.indexOf("reject(127.0.0.0/8)")).toBeLessThan(rules.indexOf("direct(all)"));
    expect(rules.indexOf("reject(10.0.0.0/8)")).toBeLessThan(rules.indexOf("direct(all)"));
    expect(validateTemplate("hysteria", merged.template).valid).toBe(true);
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

      shouldFailPrepare = false;
      status = 304;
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
