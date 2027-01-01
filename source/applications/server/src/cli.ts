import { Database } from "bun:sqlite";
import { accessSync, constants, existsSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import { AuthService } from "@outpost/core/auth/webauthn";
import { config } from "@outpost/core/config";
import { ConnectionService } from "@outpost/core/connections/connections";
import { OutpostDatabase } from "@outpost/core/db/database";
import { amneziaNative } from "@outpost/core/engines/amneziawg";
import { ConnectionMethodStore } from "@outpost/core/engines/connection-methods";
import { engineNatRedirects, runtimePorts } from "@outpost/core/engines/engine-ports";
import { EngineReleases } from "@outpost/core/engines/engine-releases";
import { EngineRuntimeService } from "@outpost/core/engines/engine-runtime";
import { EngineConfigService } from "@outpost/core/engines/engines";
import { remoteDiagnostic } from "@outpost/diagnostics/client";
import { OutpostApi } from "@outpost/shared/api";
import { engineIds, engines, isEngine } from "@outpost/shared/engines";
import { engineHealth, enginePorts } from "@outpost/shared/protocols";

export async function runCli(argv: string[]) {
  const [command = "help", ...args] = argv;
  try {
    switch (command) {
      case "diagnose":
        await diagnose(args);
        break;
      case "engine-release-info": {
        const [engine, version, checksum] = args;
        if (!isEngine(engine) || !version) throw new Error("Unknown engine/version");
        const artifact = await new EngineReleases().resolve(engine, version);
        if (checksum !== undefined && artifact.checksum !== checksum) throw new Error("Official release checksum changed; check versions again");
        console.log([artifact.checksum, artifact.url, artifact.archive, artifact.signatureUrl ?? "-"].join("\n"));
        break;
      }
      case "engine-public-ports":
      case "engine-health-ports": {
        const id = args[0];
        if (!isEngine(id)) throw new Error("Unknown engine");
        const ports = runtimePorts(id, await Bun.file(`/etc/outpost/engines/${engines[id].file}`).text(), command === "engine-health-ports");
        if (ports.length) console.log(ports.join("\n"));
        break;
      }
      case "engine-nat-redirects": {
        const id = args[0];
        if (!isEngine(id)) throw new Error("Unknown engine");
        if (!existsSync(config.databasePath)) break;
        const raw = new Database(config.databasePath, { readonly: true, strict: true });
        try {
          const table = raw.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'connection_methods'").get();
          if (!table) break;
          const redirects = engineNatRedirects(id, new ConnectionMethodStore({ raw } as OutpostDatabase).list());
          if (redirects.length) console.log(redirects.join("\n"));
        } finally {
          raw.close();
        }
        break;
      }
      case "awg-native": {
        const path = args[0];
        if (!path) throw new Error("Snapshot path is required");
        process.stdout.write(amneziaNative(await Bun.file(path).json()));
        break;
      }
      case "engine-info": {
        const id = args[0];
        if (!isEngine(id)) throw new Error("Unknown engine");
        const pin = engines[id];
        const url = `https://github.com/${pin.repository}/releases/download/${encodeURIComponent(pin.tag)}/${pin.asset}`;
        console.log([pin.service, pin.file, pin.archive, pin.binary, pin.version, pin.sha256, url, enginePorts(id).join(","), engineHealth(id).join(",")].join("\n"));
        break;
      }
      case "engine-list":
        console.log(engineIds.filter((id) => args.includes("--all") || engines[id].optional === args.includes("--optional")).join("\n"));
        break;
      case "doctor":
        await doctor(args);
        break;
      case "deploy":
        await deploy(args);
        break;
      case "update":
        await update(args);
        break;
      case "backup":
        await backup(args);
        break;
      case "restore":
        await restore(args);
        break;
      case "bootstrap-reset":
        resetBootstrap(args);
        break;
      case "migrate":
        migrate(args);
        break;
      case "reconcile-runtime": {
        const db = new OutpostDatabase();
        try {
          db.engines.recoverInstallations();
          await new EngineConfigService(db).reconcilePresets(new ConnectionService(db).activeCredentials(), "system:restore", Object.fromEntries(engineIds.map((id) => [id, false])));
          await new EngineRuntimeService(db).prepareRecovery();
        } finally {
          db.close();
        }
        break;
      }
      case "reconcile-engine-presets":
        await reconcileEnginePresets(args);
        break;
      case "help":
      case "--help":
      case "-h":
        help();
        break;
      default:
        throw new Error(`Неизвестная команда: ${command}`);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

const sshTargetPattern = /^root@[A-Za-z0-9][A-Za-z0-9._:-]*$/;

async function diagnose(args: string[]) {
  const id = z.string().uuid().parse(option(args, "--operation"));
  const networkInterface = z.string().min(1).max(80).parse(option(args, "--interface"));
  const url = process.env.OUTPOST_URL;
  if (!url || !process.env.OUTPOST_TOKEN) throw new Error("Set OUTPOST_URL and OUTPOST_TOKEN in the environment");
  const origin = new URL(url);
  if (
    origin.username ||
    origin.password ||
    origin.search ||
    origin.hash ||
    (origin.protocol !== "https:" && !(origin.protocol === "http:" && ["127.0.0.1", "localhost"].includes(origin.hostname)))
  ) {
    throw new Error("Use an HTTPS Outpost origin without credentials");
  }
  const api = new OutpostApi({ url, token: process.env.OUTPOST_TOKEN, timeoutMs: 5000 });
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    console.log(JSON.stringify(await remoteDiagnostic(api, id, {
      interface: networkInterface,
      mihomo: option(args, "--mihomo"),
      singBox: option(args, "--sing-box"),
      hysteria: option(args, "--hysteria"),
      python: option(args, "--python"),
      curl: option(args, "--curl"),
      dnsServer: option(args, "--dns-server"),
    }, controller.signal), null, 2));
  } finally {
    process.removeListener("SIGINT", stop);
    process.removeListener("SIGTERM", stop);
  }
}

async function doctor(args: string[]) {
  const url = option(args, "--url") ?? process.env.OUTPOST_URL;
  if (!url) throw new Error("doctor требует --url или OUTPOST_URL");
  const api = new OutpostApi({ url, token: process.env.OUTPOST_TOKEN });
  const started = performance.now();
  const health = await api.get<{ ok: boolean; version: string }>("/healthz");
  const ready = await api.get<{ ok: boolean }>("/readyz");
  console.log(JSON.stringify({ url, latencyMs: Math.round(performance.now() - started), health, ready }, null, 2));
}

async function deploy(args: string[]) {
  const target = args.find((value) => !value.startsWith("-"));
  if (!target) throw new Error("Использование: outpostctl deploy root@server");
  if (!sshTargetPattern.test(target)) throw new Error("Первая установка выполняется от root: root@server");
  const script = resolveDeployScript();
  await run([script, target]);
}

function resolveDeployScript() {
  const candidates = [
    process.env.OUTPOST_SOURCE_DIR,
    process.cwd(),
    resolve(import.meta.dir, "../../../.."),
  ].filter((value): value is string => Boolean(value));
  for (const candidate of candidates) {
    const script = resolve(candidate, "workspace/releases/deploy-remote");
    try {
      accessSync(script, constants.X_OK);
      return script;
    } catch {}
  }
  throw new Error("Не найден исходный монорепозиторий Outpost. Запустите deploy из корня репозитория или задайте OUTPOST_SOURCE_DIR.");
}

async function update(args: string[]) {
  const positionals: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "--bundle" || arg === "--signature") {
      if (args[i + 1] && !args[i + 1]!.startsWith("--")) i++;
      continue;
    }
    if (arg.startsWith("--bundle=") || arg.startsWith("--signature=")) continue;
    if (!arg.startsWith("-")) positionals.push(arg);
  }
  const target = positionals[0];
  const bundle = option(args, "--bundle");
  const signature = option(args, "--signature") ?? (bundle ? `${bundle}.minisig` : undefined);
  if (!target || !bundle || !signature) throw new Error("Использование: outpostctl update root@server --bundle release.tar.gz [--signature release.tar.gz.minisig]");
  if (!sshTargetPattern.test(target)) throw new Error("Обновление выполняется от root: root@server");
  await run(["scp", "--", bundle, `${target}:/var/lib/outpost/incoming/update.tar.gz`]);
  await run(["scp", "--", signature, `${target}:/var/lib/outpost/incoming/update.tar.gz.minisig`]);
  await run([
    "ssh", "--", target, "/opt/outpost/current/bin/outpost-agent", "apply-update",
    "/var/lib/outpost/incoming/update.tar.gz", "/var/lib/outpost/incoming/update.tar.gz.minisig",
  ]);
}

async function backup(args: string[]) {
  const [subcommand, output] = args;
  if (subcommand !== "export" || !output) throw new Error("Использование: outpostctl backup export /var/lib/outpost/backups/backup.age");
  await run(["/opt/outpost/current/bin/outpost-agent", "export-backup", resolve(output)]);
}

async function restore(args: string[]) {
  const [archive] = args;
  if (!archive) throw new Error("Использование: outpostctl restore /path/backup.age");
  await run(["/opt/outpost/current/bin/outpost-agent", "restore-backup", resolve(archive)]);
}

function resetBootstrap(args: string[]) {
  const path = option(args, "--database") ?? process.env.OUTPOST_DATABASE ?? config.databasePath;
  const db = new OutpostDatabase(path);
  try {
    console.log(new AuthService(db).resetBootstrap());
  } finally {
    db.close();
  }
}

function migrate(args: string[]) {
  const path = option(args, "--database") ?? process.env.OUTPOST_DATABASE ?? config.databasePath;
  const db = new OutpostDatabase(path);
  try {
    console.log(`Миграции применены: ${path}`);
  } finally {
    db.close();
  }
}

async function reconcileEnginePresets(args: string[]) {
  const path = option(args, "--database") ?? process.env.OUTPOST_DATABASE ?? config.databasePath;
  const db = new OutpostDatabase(path);
  try {
    const credentials = new ConnectionService(db).activeCredentials();
    const result = await new EngineConfigService(db).reconcilePresets(credentials, "system:update", {
      hysteria: process.env.OUTPOST_RESTART_HYSTERIA !== "0",
      xray: process.env.OUTPOST_RESTART_XRAY !== "0",
      mihomo: false,
      "sing-box": false,
      amneziawg: false,
    });
    console.log(JSON.stringify(result, null, 2));
  } finally {
    db.close();
  }
}

async function run(argv: string[]) {
  const child = Bun.spawn(argv, { stdin: "inherit", stdout: "inherit", stderr: "inherit" });
  const code = await child.exited;
  if (code !== 0) throw new Error(`Команда завершилась с кодом ${code}: ${argv[0]}`);
}

function option(args: string[], name: string) {
  const prefix = `${name}=`;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === name) {
      const next = args[i + 1];
      return next && !next.startsWith("--") ? next : undefined;
    }
    if (arg.startsWith(prefix)) {
      return arg.slice(prefix.length) || undefined;
    }
  }
  return undefined;
}

function help() {
  console.log(`Outpost CLI

outpostctl doctor --url https://proxy.example.com
outpostctl diagnose --operation UUID --interface en0 [--mihomo /path/to/mihomo] [--sing-box /path/to/sing-box] [--hysteria /path/to/hysteria]
outpostctl deploy root@server
outpostctl update root@server --bundle release.tar.gz [--signature release.tar.gz.minisig]
outpostctl backup export /var/lib/outpost/backups/backup.age
outpostctl restore backup.age
outpostctl bootstrap-reset [--database /var/lib/outpost/outpost.sqlite]
outpostctl migrate [--database /var/lib/outpost/outpost.sqlite]
outpostctl reconcile-engine-presets [--database /var/lib/outpost/outpost.sqlite]

API: OUTPOST_URL and OUTPOST_TOKEN.
`);
}
