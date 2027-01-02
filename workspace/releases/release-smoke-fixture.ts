import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import YAML from "yaml";

// This fixture is only used by integration-release.sh on a disposable runner.
const localLab = process.env.OUTPOST_RELEASE_LAB === "1" && existsSync("/etc/outpost-release-lab");
if (!localLab && (process.env.GITHUB_ACTIONS !== "true" || process.env.RUNNER_ENVIRONMENT !== "github-hosted")) {
  throw new Error("Release smoke fixtures require a disposable runner");
}
const [mode, source] = Bun.argv.slice(2);
if (!source || !["seed", "baseline", "expanded", "verify", "restored", "diagnostics"].includes(mode!)) throw new Error("Expected fixture mode and source directory");
const root = resolve(source);
const resolveModule = (...candidates: string[]) => {
  const found = candidates.map((candidate) => join(root, candidate)).find((candidate) => existsSync(candidate));
  if (!found) throw new Error(`Cannot find any of [${candidates.join(", ")}] in ${root}`);
  return found;
};
const { OutpostDatabase } = await import(
  resolveModule(
    "source/packages/core/db/database.ts",
    "source/applications/server/src/db/database.ts",
    "source/applications/server/src/server/db/database.ts",
    "src/server/db/database.ts",
    "src/server/database.ts",
  )
);
const { HttpApplication } = await import(
  resolveModule(
    "source/applications/server/src/http.ts",
    "source/applications/server/src/server/http.ts",
    "src/server/http.ts",
  )
);
const db = new OutpostDatabase();
const app = new HttpApplication(db);
const record = "/var/tmp/outpost-release-smoke.json";
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
type Profile = {path: string; agent: string; fingerprint?: string};

async function profileFingerprint(profile: Profile, normalizeLegacy = false) {
  const {config} = await import(
    resolveModule(
      "source/packages/core/config.ts",
      "source/applications/server/src/config.ts",
      "source/applications/server/src/server/config.ts",
      "src/server/config.ts",
    )
  );
  const response = await fetch(`http://127.0.0.1:8181${profile.path}`, {
    headers: {host: config.domain, "user-agent": profile.agent},
  });
  if (!response.ok) throw new Error(`Existing subscription failed: HTTP ${response.status}`);
  const contentType = response.headers.get("content-type")?.split(";")[0];
  let body = await response.text();
  const decoded = Buffer.from(body, "base64").toString("utf8");
  if (decoded.startsWith("vless://")) body = decoded;
  body = body.replaceAll(config.publicIp, "SERVER_IP");
  const stripHappLegacyHysteria = normalizeLegacy && /happ/i.test(profile.agent);
  // Happ's documented routing command (and Hysteria2 link on universal URL) may precede the same existing URI list.
  const value = contentType === "text/yaml" ? YAML.parse(body)
    : contentType === "application/json" ? JSON.parse(body)
    : body.split("\n").filter((line) => !line.startsWith("happ://routing/") && !(stripHappLegacyHysteria && line.startsWith("hysteria2://"))).join("\n");
  if (normalizeLegacy) {
    if (contentType === "application/json" && value && typeof value === "object") {
      if (value.dns && typeof value.dns === "object" && !Array.isArray(value.dns)) {
        delete value.dns.rules;
        delete value.dns.final;
      }
      if (Array.isArray(value.route?.rules)) {
        let start = 0;
        while (start < value.route.rules.length) {
          const rule = value.route.rules[start];
          const isSniff = rule && typeof rule === "object" && !Array.isArray(rule)
            && Object.keys(rule).length === 1 && rule.action === "sniff";
          const isHijack = rule && typeof rule === "object" && !Array.isArray(rule)
            && Object.keys(rule).length === 2 && rule.protocol === "dns" && rule.action === "hijack-dns";
          if (!isSniff && !isHijack) break;
          start += 1;
        }
        if (start > 0) value.route.rules = value.route.rules.slice(start);
      }
    } else if (contentType === "text/yaml" && value && typeof value === "object") {
      if (Array.isArray(value.rules)) {
        value.rules = value.rules.map((rule: unknown) =>
          typeof rule === "string" && (rule.startsWith("IP-CIDR,") || rule.startsWith("IP-CIDR6,")) && rule.endsWith(",no-resolve")
            ? rule.slice(0, -",no-resolve".length)
            : rule,
        );
      }
      if (Array.isArray(value["proxy-groups"])) {
        value["proxy-groups"] = value["proxy-groups"].map((group: any) =>
          group && typeof group === "object" && group.name === "PROXY" && group.type === "fallback" && group.url === "http://1.1.1.1"
            ? { ...group, url: "https://www.gstatic.com/generate_204" }
            : group,
        );
      }
    }
  }
  function canonical(item: any): any {
    if (Array.isArray(item)) return item.map(canonical);
    return item && typeof item === "object"
      ? Object.fromEntries(Object.keys(item).sort().map((key) => [key, canonical(item[key])])) : item;
  }
  return hash({contentType, value: canonical(value)});
}

function identity() {  return {
    owner: db.raw.query("SELECT id FROM owners ORDER BY id").all(),
    passkeys: db.raw.query("SELECT id, owner_id, hex(public_key) AS key, counter FROM passkeys ORDER BY id").all(),
    credentials: app.connections.activeCredentials().map((entry: any) => ({
      connectionId: entry.connectionId, generation: entry.generation, hysteria: entry.hysteria, xray: entry.xray,
    })).sort((a: any, b: any) => a.connectionId.localeCompare(b.connectionId)),
    master: createHash("sha256").update(readFileSync("/var/lib/outpost/master.key")).digest("hex"),
  };
}

try {
  if (mode === "seed") {
    const { seedDemo } = await import(
      resolveModule(
        "source/packages/core/demo.ts",
        "source/applications/server/src/demo.ts",
        "source/applications/server/src/server/demo.ts",
        "src/server/demo.ts",
      )
    );
    const { EngineConfigService, defaultHysteriaTemplate, defaultXrayTemplate, renderHysteria, renderXray } =
      await import(
        resolveModule(
          "source/packages/core/engines/engines.ts",
          "source/applications/server/src/engines/engines.ts",
          "source/applications/server/src/server/engines/engines.ts",
          "src/server/engines/engines.ts",
          "src/server/adapters/engines.ts",
        )
      );
    await seedDemo(app);
    const owner = app.auth.authenticate();
    if (!owner) throw new Error("Demo fixture did not create an owner");
    db.raw.query("INSERT INTO passkeys (id, owner_id, public_key, created_at) VALUES (?, ?, ?, ?)")
      .run("release-smoke-passkey", owner.id, new Uint8Array([1, 2, 3]), new Date().toISOString());
    const credentials = app.connections.activeCredentials();
    await new EngineConfigService(db).reconcilePresets(credentials, "release-smoke", { hysteria: false, xray: false });
    writeFileSync("/etc/outpost/engines/hysteria.yaml", renderHysteria(defaultHysteriaTemplate), { mode: 0o640 });
    writeFileSync("/etc/outpost/engines/xray.json", renderXray(defaultXrayTemplate, credentials), { mode: 0o640 });
    const link = app.connections.subscription(credentials[0].connectionId);
    const apiToken = app.auth.createApiToken("release-smoke", ["system:read"]).token;
    const journalConnectionId = credentials[0].connectionId;
    writeFileSync(record, JSON.stringify({ identity: hash(identity()), path: new URL(link.url).pathname, apiToken, journalConnectionId }), { mode: 0o600 });
    // A lab-only startup hook writes through the real service journal. ANSI
    // makes journalctl emit a numeric MESSAGE array, as on the production VPS.
    mkdirSync("/etc/systemd/system/hysteria-server.service.d", {recursive: true, mode: 0o755});
    writeFileSync("/etc/systemd/system/hysteria-server.service.d/release-smoke-journal.conf",
      "[Service]\nExecStartPost=+/etc/systemd/system/hysteria-server.service.d/release-smoke-journal.sh\n", {mode: 0o644});
    const journalRows = [
      {level: "INFO", msg: "client connected"},
      {level: "WARN", msg: "TCP error", error: "stream 4 canceled by remote with error code 0"},
      {level: "WARN", msg: "TCP error", error: "dial tcp 203.0.113.123:443: i/o timeout"},
      {level: "WARN", msg: "TCP error", error: "timeout: no recent network activity"},
      {level: "INFO", msg: "client disconnected", error: "timeout: no recent network activity"},
      {level: "ERROR", msg: "TCP error", error: "timeout: no recent network activity"},
    ];
    writeFileSync("/etc/systemd/system/hysteria-server.service.d/release-smoke-journal.sh", "#!/bin/sh\n" + journalRows.map(({level, msg, error}) => {
      const fields = {id: journalConnectionId, addr: "release-smoke-private-session-%s", password: "release-smoke-private-credential", ...(error ? {error} : {})};
      return `printf '\\033[36m${level}\\033[0m\\t${msg} ${JSON.stringify(fields)}\\n' "$$"\n`;
    }).join(""), {mode: 0o700});
    console.log("Legacy fixture created with owner, passkey, active connections and engine presets");
  } else if (mode === "baseline" || mode === "expanded") {
    const saved = JSON.parse(readFileSync(record, "utf8"));
    if (mode === "expanded") {
      const {engineIds} = await import(
        resolveModule(
          "source/packages/shared/engines.ts",
          "source/applications/server/src/shared/engines.ts",
          "src/shared/engines.ts",
        )
      );
      const {defaultMethods} = await import(
        resolveModule(
          "source/packages/shared/connection-methods.ts",
          "source/applications/server/src/shared/connection-methods.ts",
          "src/shared/connection-methods.ts",
        )
      );
      const {config} = await import(
    resolveModule(
      "source/packages/core/config.ts",
      "source/applications/server/src/config.ts",
      "source/applications/server/src/server/config.ts",
      "src/server/config.ts",
    )
  );
      db.engines.recoverInstallations();
      const seededMethods = defaultMethods(engineIds, {xhttp:config.xhttpPath, grpc:config.grpcService});
      if (typeof db.methods?.replace === "function") db.methods.replace(seededMethods);
      else db.setSetting("connection_methods", seededMethods);
      const {EngineConfigService} = await import(
        resolveModule(
          "source/packages/core/engines/engines.ts",
          "source/applications/server/src/engines/engines.ts",
          "source/applications/server/src/server/engines/engines.ts",
          "src/server/engines/engines.ts",
          "src/server/adapters/engines.ts",
        )
      );
      const {EngineRuntimeService} = await import(
        resolveModule(
          "source/packages/core/engines/engine-runtime.ts",
          "source/applications/server/src/engines/engine-runtime.ts",
          "source/applications/server/src/server/engines/engine-runtime.ts",
          "src/server/engines/engine-runtime.ts",
          "src/server/services/engine-runtime.ts",
        )
      );
      await new EngineConfigService(db).reconcilePresets(app.connections.activeCredentials(), "release-smoke", Object.fromEntries(engineIds.map((id: string) => [id,false])));
      await new EngineRuntimeService(db).prepareRecovery();
      saved.identity = hash(identity());
      saved.restoreIdentity = restoreIdentity();
    }
    const {applications, advancedDefinitions} = await import(
      resolveModule(
        "source/packages/core/subscriptions/catalog.ts",
        "source/applications/server/src/subscriptions/catalog.ts",
        "source/applications/server/src/server/subscriptions/catalog.ts",
        "src/server/subscriptions/catalog.ts",
        "src/server/adapters/catalog.ts",
      )
    );
    const profiles: Profile[] = [];
    for (const credential of app.connections.activeCredentials()) {
      const path = new URL(app.connections.subscription(credential.connectionId).url).pathname;
      for (const agent of ["Clash/1.0", "sing-box/1.0", "INCY/1.0", "Happ/1.0", "Xray/26.3.1", "v2rayN/7.0", "v2rayNG/1.10.0", "FoXray/1.0", "Streisand/1.0", "UnknownClient/1.0", ""]) {
        profiles.push({path, agent});
      }
      for (const item of applications) profiles.push({path: `${path}/apps/${item.id}`, agent: ""});
      for (const item of advancedDefinitions) profiles.push({path: `${path}/advanced/${item.id}`, agent: ""});
      profiles.push({path: `${path}/routes`, agent: ""});
    }
    for (const profile of profiles) profile.fingerprint = await profileFingerprint(profile, mode === "baseline");
    writeFileSync(record, JSON.stringify({...saved, profiles}), {mode: 0o600});
    console.log(`Recorded ${profiles.length} subscription responses from ${mode === "baseline" ? "the actual beta.4 server" : "the full restore source"}`);
  } else if (mode === "diagnostics") {
    const {config} = await import(
    resolveModule(
      "source/packages/core/config.ts",
      "source/applications/server/src/config.ts",
      "source/applications/server/src/server/config.ts",
      "src/server/config.ts",
    )
  );
    const token = app.auth.createApiToken("release-smoke-diagnostics", ["diagnostics:read", "diagnostics:run", "connections:read"]).token;
    const headers = {host: config.domain, authorization: `Bearer ${token}`, "content-type": "application/json"};
    // Hit the installed service over HTTP: this process runs as root, while the
    // real API runs as outpost with NoNewPrivileges and must delegate to agent.
    const start = await fetch("http://127.0.0.1:8181/api/v1/diagnostics", {
      method: "POST", headers, body: JSON.stringify({kind: "latency", target: "http://11.0.0.1/", count: 3}),
    });
    if (start.status !== 202) throw new Error(`Diagnostic start failed: HTTP ${start.status}`);
    let operation = await start.json() as any;
    for (let i = 0; i < 100 && ["queued", "running"].includes(operation.status); i++) {
      await Bun.sleep(100);
      const response = await fetch(`http://127.0.0.1:8181/api/v1/diagnostics/${operation.id}`, {headers});
      if (!response.ok) throw new Error(`Diagnostic read failed: HTTP ${response.status}`);
      operation = await response.json();
    }
    const icmp = operation.result?.stages?.find((stage: any) => stage.type === "icmp");
    if (operation.status !== "completed" || !icmp?.ok || icmp.metrics.sent !== 3 || icmp.metrics.received !== 3 || icmp.metrics.icmpLossPercent !== 0) {
      throw new Error(`Sandboxed ICMP failed: ${JSON.stringify(icmp ?? {status: operation.status})}`);
    }
    console.log("Installed sandboxed API measured 3/3 ICMP replies through root-agent with unprivileged ping denied");
    const saved = JSON.parse(readFileSync(record, "utf8"));
    const response = await fetch(`http://127.0.0.1:8181/api/v1/connections/${saved.journalConnectionId}/diagnostics?includeEvents=true`, {headers});
    if (!response.ok) throw new Error(`Connection diagnostics failed: HTTP ${response.status}`);
    const diagnostics = await response.json() as any;
    const journal = diagnostics.recentEvents?.find((row: any) => row.engine === "hysteria");
    if (journal?.status !== "available" || !journal.events.some((event: any) => event.type === "connected" && event.reason === "connected")) {
      throw new Error("Installed API did not decode the Hysteria journal MESSAGE byte array");
    }
    for (const reason of ["client_cancelled_stream", "upstream_connect_timeout"]) {
      if (!journal.events.some((event: any) => event.reason === reason && event.level === "warn" && event.count === 1)) {
        throw new Error(`Installed API lost transport reason/level: ${reason}`);
      }
    }
    const idle = journal.events.find((event: any) => event.type === "disconnected" && event.reason === "idle_timeout" && event.count === 3);
    if (idle?.level !== "info" || idle.firstSampledAt > idle.sampledAt || idle.lastSampledAt < idle.sampledAt ||
      idle.related?.length !== 2 || !["warn", "error"].every(level => idle.related.some((row: any) => row.type === "error" && row.level === level && row.count === 1))) {
      throw new Error("Installed API did not group idle disconnect consequences with their original levels");
    }
    const normalized = JSON.stringify(journal.events);
    const eventFields = ["engine", "reason", "sampledAt", "type", "level", "count", "firstSampledAt", "lastSampledAt", "related"];
    if (normalized.includes("release-smoke-private") || normalized.includes("203.0.113.123") || normalized.includes("\\u001b") ||
      journal.events.some((event: any) => Object.keys(event).some(key => !eventFields.includes(key)) ||
        event.related?.some((row: any) => Object.keys(row).sort().join(",") !== "count,level,type"))) {
      throw new Error("Raw journal fields escaped the installed agent");
    }
    console.log("Installed API decoded real journald ANSI/byte-array Hysteria events, separated cancellation/connect timeout and grouped idle consequences with original levels, without exposing raw fields");
  } else {
    const saved = JSON.parse(readFileSync(record, "utf8"));
    if (mode === "verify" && YAML.parse(readFileSync("/etc/outpost/engines/hysteria.yaml", "utf8")).speedTest !== true) throw new Error("Hysteria speedtest preset was not applied");
    if (mode === "verify") {
      const xrayCfg = JSON.parse(readFileSync("/etc/outpost/engines/xray.json", "utf8"));
      if (xrayCfg?.routing?.domainStrategy !== "IPIfNonMatch") throw new Error("Xray v3 preset domainStrategy was not applied");
      const hasPrivateBlock = Array.isArray(xrayCfg?.routing?.rules) && xrayCfg.routing.rules.some((rule: any) =>
        rule?.outboundTag === "block" && Array.isArray(rule?.ip) && rule.ip.includes("127.0.0.0/8"));
      if (!hasPrivateBlock) throw new Error("Xray v3 preset private-IP block rule was not applied");
    }
    if (hash(identity()) !== saved.identity) throw new Error("Owner, passkey, credentials or master key changed");
    if (mode === "restored" && restoreIdentity() !== saved.restoreIdentity) throw new Error("Restored credentials, methods or routes changed");
    if (!saved.profiles?.length) throw new Error("Missing baseline subscription responses");
    for (const profile of saved.profiles as Profile[]) {
      if (await profileFingerprint(profile, mode === "verify") !== profile.fingerprint) {
        throw new Error(`Existing subscription changed: ${profile.path.replace(/\/s\/[^/]+/, "/s/<token>")} (${profile.agent || "no User-Agent"})`);
      }
    }
    const { config } = await import(
      resolveModule(
        "source/packages/core/config.ts",
      "source/applications/server/src/config.ts",
        "source/applications/server/src/server/config.ts",
        "src/server/config.ts",
      )
    );
    if (mode === "verify") {
      const singBox = await fetch(`http://127.0.0.1:8181${saved.path}`, {
        headers: { host: config.domain, "user-agent": "sing-box/1.0" },
      });
      if (!singBox.ok) throw new Error(`sing-box subscription failed: HTTP ${singBox.status}`);
      const singBoxBody = await singBox.json() as any;
      const routeRules = Array.isArray(singBoxBody?.route?.rules) ? singBoxBody.route.rules : [];
      const hasSniff = routeRules.some((rule: any) =>
        rule && typeof rule === "object" && !Array.isArray(rule) && Object.keys(rule).length === 1 && rule.action === "sniff");
      const hasHijack = routeRules.some((rule: any) =>
        rule && typeof rule === "object" && !Array.isArray(rule) && Object.keys(rule).length === 2 && rule.protocol === "dns" && rule.action === "hijack-dns");
      if (!singBoxBody?.dns?.final || !hasSniff || !hasHijack) {
        throw new Error("Upgraded sing-box subscription is missing DNS leak protections (dns.final, sniff, hijack-dns)");
      }
    }
    const profile = await fetch(`http://127.0.0.1:8181${saved.path}`, {
      headers: { host: config.domain, "user-agent": "Clash/1.0" },
    });
    const body = await profile.text();
    if (!profile.ok || !body.includes("proxies:")) throw new Error(`Legacy subscription failed: HTTP ${profile.status}`);
    if (mode === "verify") {
      const clash = YAML.parse(body) as any;
      if (clash?.["proxy-groups"]?.[0]?.url !== "https://www.gstatic.com/generate_204") {
        throw new Error("Upgraded Mihomo subscription did not switch fallback probe URL to https://www.gstatic.com/generate_204");
      }
      const happ = await fetch(`http://127.0.0.1:8181${saved.path}`, {
        headers: { host: config.domain, "user-agent": "Happ/1.0" },
      });
      const happBody = await happ.text();
      if (!happ.ok || !happBody.includes("happ://routing/onadd/") || !happBody.includes("hysteria2://") || !happBody.includes("vless://")) {
        throw new Error("Upgraded universal Happ subscription did not deliver Happ routing + Hysteria2 + VLESS links");
      }
    }
    const settings = await fetch("http://127.0.0.1:8181/api/v1/system", {
      headers: { host: config.domain, authorization: `Bearer ${saved.apiToken}` },
    });
    if (!settings.ok) throw new Error(`Preserved API token failed: HTTP ${settings.status}`);
    if (mode === "restored" && config.publicIp !== "203.0.113.77") throw new Error("Restore replaced the destination server's IP");
    if (db.raw.query("PRAGMA integrity_check").get().integrity_check !== "ok") throw new Error("Database integrity failed");
    console.log(`Identity, ${saved.profiles.length} subscription responses, API token and SQLite verified (${mode})`);
  }
} finally {
  db.close();
}

function restoreIdentity() {
  return hash({credentials:app.connections.activeCredentials(), methods:db.methods.list(),
    drafts:db.raw.query("SELECT * FROM route_drafts ORDER BY position").all(),
    revisions:db.raw.query("SELECT * FROM route_revisions ORDER BY version").all()});
}
