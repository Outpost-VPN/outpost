import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ConnectionCredential } from "../models";
import type { OutpostDatabase } from "../db/database";
import { config } from "../config";
import { ConnectionService } from "../connections/connections";
import { engineFile, type EngineId } from "@outpost/shared/engines";
import type { ConnectionMethod } from "@outpost/shared/connection-methods";
import { engineApi } from "./engine-api";
import { defaultEngineTemplates } from "./engine-presets";
import { engineDrivers, renderEngine } from "./engines";
import { callAgent } from "../agent-client";

export function renderXrayUserAdd(credential: ConnectionCredential) {
  return {
    inbounds: [
      {
        tag: "vless-xhttp",
        listen: "127.0.0.1",
        port: 10000,
        protocol: "vless",
        settings: { clients: [{ id: credential.xray.id, email: credential.xray.email, flow: "" }], decryption: "none" },
        streamSettings: { network: "xhttp", xhttpSettings: { path: config.xhttpPath, mode: "auto" } },
      },
      {
        tag: "vless-grpc",
        listen: "127.0.0.1",
        port: 10001,
        protocol: "vless",
        settings: { clients: [{ id: credential.xray.id, email: credential.xray.email, flow: "" }], decryption: "none" },
        streamSettings: { network: "grpc", grpcSettings: { serviceName: config.grpcService } },
      },
    ],
  };
}

export class EngineRuntimeService {
  private runtimeDir = join(config.dataDir, "runtime");
  private connections: ConnectionService;

  constructor(private db: OutpostDatabase, private runner: typeof callAgent = callAgent, connections?: ConnectionService) {
    mkdirSync(this.runtimeDir, { recursive: true, mode: 0o750 });
    this.connections = connections ?? new ConnectionService(db);
  }

  async add(connectionId: string, generation: number) {
    if (config.demo) return { ok: true, demo: true };
    const credential = this.credential(connectionId, generation);
    if (!this.defaultXrayListeners()) {
      await this.syncEngine("xray", this.activeCredentials({ include: { id: connectionId, generation } }));
      return this.syncOptional({ include: { id: connectionId, generation } });
    }
    const source = join(this.runtimeDir, `xray-add-${connectionId}-${generation}.json`);
    writeFileSync(source, JSON.stringify(renderXrayUserAdd(credential), null, 2), { mode: 0o640 });
    let rendered: string | null = null;
    try {
      rendered = this.renderRecovery({ include: { id: connectionId, generation } });
      await this.runner({ action: "xray.user.add", payload: { source, rendered } });
    } finally {
      rmSync(source, { force: true });
      if (rendered) rmSync(rendered, { force: true });
    }
    return this.syncOptional({ include: { id: connectionId, generation } });
  }

  async rotate(connectionId: string, _previousGeneration: number, generation: number) {
    if (config.demo) return { ok: true, demo: true };
    await this.syncEngine("xray", this.activeCredentials({ include: { id: connectionId, generation } }));
    return this.syncOptional({ include: { id: connectionId, generation } });
  }

  async revoke(connectionId: string, generation: number, options: { syncOptional?: boolean } = {}) {
    if (config.demo) return { ok: true, demo: true };
    if (!this.defaultXrayListeners()) {
      await this.syncEngine("xray", this.activeCredentials({ exclude: connectionId }));
      if (options.syncOptional === false) return { ok: true };
      return this.syncOptional({ exclude: connectionId });
    }
    const email = this.credential(connectionId, generation).xray.email;
    const rendered = this.renderRecovery({ exclude: connectionId });
    try {
      await this.runner({ action: "xray.user.revoke", payload: { email, rendered } });
    } finally {
      rmSync(rendered, { force: true });
    }
    if (options.syncOptional === false) return { ok: true };
    return this.syncOptional({ exclude: connectionId });
  }

  async kickHysteria(connectionId: string) {
    if (config.demo) return;
    try {
      await fetch(`http://${engineApi.hysteria}/kick`, {
        method: "POST",
        headers: {
          authorization: config.hysteriaStatsSecret,
          "content-type": "application/json",
        },
        body: JSON.stringify([connectionId]),
        signal: AbortSignal.timeout(3_000),
      });
    } catch {
      // Best-effort disconnect; revoked credentials already block new auth.
    }
  }

  renderRecovery(options: { include?: { id: string; generation: number }; exclude?: string } = {}) {
    return this.renderSnapshot("xray", this.activeCredentials(options));
  }

  async prepareRecovery() {
    if (config.demo) return { ok: true, demo: true };
    const credentials = this.activeCredentials({});
    for (const engine of this.db.engines.installed()) {
      const source = this.renderSnapshot(engine, credentials);
      try {
        await this.runner({ action: "config.apply", payload: { source, target: join(config.configDir, "engines", engineFile(engine)), engine, restart: false } });
      } finally {
        rmSync(source, { force: true });
      }
    }
  }

  private activeCredentials(options: { include?: { id: string; generation: number }; exclude?: string }) {
    return this.connections.activeCredentials(options);
  }

  private async syncOptional(options: { include?: { id: string; generation: number }; exclude?: string }) {
    const credentials = this.activeCredentials(options);
    for (const engine of this.db.engines.optionalInstalled()) {
      await this.syncEngine(engine, credentials);
    }
    return { ok: true };
  }

  async reconcile(engine: EngineId) {
    if (config.demo) return { ok: true, demo: true };
    return this.syncEngine(engine, this.activeCredentials({}));
  }

  async reconfigure(engine: EngineId, methods: ConnectionMethod[]) {
    if (config.demo) return { ok: true, demo: true };
    const source = this.renderSnapshot(engine, this.activeCredentials({}), methods);
    try {
      return await this.runner({ action: "config.sync", payload: { source, engine } });
    } finally {
      rmSync(source, { force: true });
    }
  }

  private defaultXrayListeners() {
    return Boolean(engineDrivers.xray.supportsHotUserSync?.(this.db.methods.list()));
  }

  private async syncEngine(engine: EngineId, credentials: ConnectionCredential[]) {
    const source = this.renderSnapshot(engine, credentials);
    try {
      return await this.runner({ action: "config.sync", payload: { source, engine } });
    } finally {
      rmSync(source, { force: true });
    }
  }

  private renderSnapshot(engine: EngineId, credentials: ConnectionCredential[], methods = this.db.methods.list()) {
    const stored = this.db.raw.query<{ template: string }, string>("SELECT template FROM engine_configs WHERE engine = ? AND active = 1").get(engine);
    const source = join(this.runtimeDir, engineFile(engine));
    const temporary = `${source}.${crypto.randomUUID()}.tmp`;
    writeFileSync(temporary, renderEngine(engine, stored?.template ?? defaultEngineTemplates[engine], credentials, methods), { mode: 0o640 });
    renameSync(temporary, source);
    return source;
  }

  private credential(connectionId: string, generation: number): ConnectionCredential {
    return this.connections.credentials(connectionId, generation);
  }
}
