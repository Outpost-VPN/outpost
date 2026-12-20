import { engineIds, isEngine, type EngineId } from "@outpost/shared/engines";
import { defaultMethods, methodInputSchema, engineCapabilities, managedEdge, methodNetworks, methodSettings, singletonEngine, type ConnectionMethod } from "@outpost/shared/connection-methods";
import { protocols } from "@outpost/shared/protocols";
import type { OutpostDatabase } from "../db/database";
import { config } from "../config";
import { ServiceError } from "../errors";
import { JournalService } from "../observability/journal";
import {engineApi} from "./engine-api";

const paths = () => ({ xhttp: config.xhttpPath, grpc: config.grpcService });
const reservedPorts = [8181, 8443, 10000, 10001, ...Object.values(engineApi).map((address) => Number(address.split(":")[1]))];

type MethodRow = {
  id: string;
  position: number;
  engine: EngineId;
  protocol: ConnectionMethod["protocol"];
  name: string;
  enabled: number;
  port: number;
  path: string | null;
  fingerprint: NonNullable<ConnectionMethod["settings"]["fingerprint"]> | null;
  updated_at: number;
};

export class ConnectionMethodStore {
  constructor(protected db: OutpostDatabase) {}

  list(): ConnectionMethod[] {
    const rows = this.db.raw.query<MethodRow, []>(
      "SELECT id, position, engine, protocol, name, enabled, port, path, fingerprint, updated_at FROM connection_methods ORDER BY position",
    ).all();
    return rows.map((row) => {
      const method: ConnectionMethod = {
        id: row.id,
        engine: row.engine,
        protocol: row.protocol,
        name: row.name,
        enabled: Boolean(row.enabled),
        settings: {
          port: row.port,
          ...(row.path !== null ? { path: row.path } : {}),
          ...(row.fingerprint !== null ? { fingerprint: row.fingerprint } : {}),
        },
        updatedAt: row.updated_at,
      };
      return managedEdge(method)
        ? { ...method, settings: { ...method.settings, port: 443, path: paths()[method.protocol as "xhttp" | "grpc"] } }
        : method;
    });
  }

  replace(methods: readonly ConnectionMethod[]) {
    this.db.raw.transaction(() => {
      this.db.raw.exec("DELETE FROM connection_methods");
      const insert = this.db.raw.query(`
        INSERT INTO connection_methods (id, position, engine, protocol, name, enabled, port, path, fingerprint, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      methods.forEach((method, position) => {
        insert.run(
          method.id,
          position,
          method.engine,
          method.protocol,
          method.name,
          method.enabled ? 1 : 0,
          method.settings.port,
          method.settings.path ?? null,
          method.settings.fingerprint ?? null,
          method.updatedAt,
        );
      });
      this.db.setSetting("methods_initialized", true);
    })();
  }

  seedDefaults() {
    if (this.db.setting("methods_initialized", false)) return;
    const order = this.db.setting<EngineId[]>("engine_order", engineIds);
    const valid = [...new Set([...order.filter(isEngine), ...engineIds])].filter((id) => this.db.engines.has(id));
    this.replace(defaultMethods(valid, paths()));
  }

  state() {
    const items = this.list();
    return { items, capabilities: engineCapabilities, defaults: Object.fromEntries(engineIds.map((engine) => [engine,
      Object.fromEntries(engineCapabilities[engine].map((protocol) => {
        const settings = methodSettings(engine, protocol, paths());
        if (!managedEdge({ engine }) && !singletonEngine(engine)) {
          while (reservedPorts.includes(settings.port) || items.some((method) => method.settings.port === settings.port && methodNetworks(method).some((network) => protocols[protocol].networks.includes(network)))) settings.port++;
        }
        return [protocol, settings];
      })),
    ])) };
  }

}

export class ConnectionMethodService extends ConnectionMethodStore {
  constructor(db: OutpostDatabase, private apply: (engine: EngineId, methods: ConnectionMethod[]) => Promise<unknown>) { super(db); }

  async save(value: unknown, actor: string, id?: string) {
    const parsed = methodInputSchema.safeParse(value);
    if (!parsed.success) throw new ServiceError(400, "Invalid connection method", parsed.error.issues.map((issue) => issue.message), "method.invalid");
    const before = this.list();
    const previous = id ? before.find((method) => method.id === id) : undefined;
    if (id && !previous) throw new ServiceError(404, "Connection method not found", undefined, "method.not_found");
    const method: ConnectionMethod = { ...parsed.data, id: previous?.id ?? crypto.randomUUID(), updatedAt: Date.now() };
    if (previous && (previous.engine !== method.engine || previous.protocol !== method.protocol)) throw new ServiceError(400, "Create a new method to change its engine or protocol", undefined, "method.identity_locked");
    const next = previous ? before.map((item) => item.id === id ? method : item) : [...before, method];
    this.validate(next, method);
    await this.commit(before, next, actor, method.engine);
    return method;
  }

  async remove(id: string, actor: string) {
    const before = this.list();
    const method = before.find((item) => item.id === id);
    if (!method) throw new ServiceError(404, "Connection method not found", undefined, "method.not_found");
    await this.commit(before, before.filter((item) => item.id !== id), actor, method.engine);
  }

  async reorder(value: unknown, actor: string) {
    const before = this.list();
    if (!Array.isArray(value) || value.length !== before.length || new Set(value).size !== before.length || value.some((id) => !before.some((method) => method.id === id))) throw new ServiceError(400, "Specify every connection method exactly once", undefined, "method.invalid_order");
    const next = value.map((id) => before.find((method) => method.id === id)!);
    await this.commit(before, next, actor);
    return next;
  }

  private validate(methods: ConnectionMethod[], method: ConnectionMethod) {
    if (!this.db.engines.has(method.engine)) throw new ServiceError(409, "Install the selected engine first", undefined, "method.engine_missing");
    if (!engineCapabilities[method.engine].includes(method.protocol)) throw new ServiceError(400, "Unsupported server protocol for this engine", undefined, "method.unsupported");
    const peers = methods.filter((item) => item.id !== method.id);
    if (["PROXY", "DIRECT", "REJECT", "GLOBAL"].includes(method.name.toUpperCase())) throw new ServiceError(400, "This name is reserved by client routing policies", undefined, "method.reserved_name");
    if (peers.some((item) => item.name.toLocaleLowerCase() === method.name.toLocaleLowerCase())) throw new ServiceError(409, "Choose a unique connection method name", undefined, "method.duplicate_name");
    if ((singletonEngine(method.engine) && peers.some((item) => item.engine === method.engine)) || (managedEdge(method) && peers.some((item) => item.engine === method.engine && item.protocol === method.protocol))) throw new ServiceError(409, "This managed listener already exists", undefined, "method.duplicate_listener");
    const expected = methodSettings(method.engine, method.protocol, paths());
    if (managedEdge(method) && (method.settings.port !== expected.port || method.settings.path !== expected.path)) throw new ServiceError(400, "This listener uses the managed HTTPS edge address and path", undefined, "method.managed_edge");
    if (!managedEdge(method) && method.settings.port < 1024 && !(method.engine === "hysteria" && method.settings.port === 443)) throw new ServiceError(400, "Use an unprivileged public port (1024–65535)", undefined, "method.invalid_port");
    if (reservedPorts.includes(method.settings.port)) throw new ServiceError(409, "Port is reserved for an existing service", undefined, "method.reserved_port");
    if (method.protocol === "xhttp" && !/^\/[A-Za-z0-9_./-]+$/.test(method.settings.path ?? "")) throw new ServiceError(400, "Invalid XHTTP path", undefined, "method.invalid_xhttp_path");
    if (method.protocol === "grpc" && !/^[A-Za-z0-9_.-]+$/.test(method.settings.path ?? "")) throw new ServiceError(400, "Invalid gRPC service name", undefined, "method.invalid_grpc_path");
    if (method.settings.path && !["xhttp", "grpc"].includes(method.protocol)) throw new ServiceError(400, "This protocol has no transport path", undefined, "method.unused_path");
    if (method.enabled && peers.some((item) => item.enabled && item.settings.port === method.settings.port && methodNetworks(item).some((network) => methodNetworks(method).includes(network)) && !(managedEdge(item) && managedEdge(method)))) throw new ServiceError(409, "Another connection method already uses this port and network", undefined, "method.port_conflict");
  }

  private async commit(before: ConnectionMethod[], next: ConnectionMethod[], actor: string, engine?: EngineId) {
    if (engine) await this.apply(engine, next);
    try {
      this.db.raw.transaction(() => {
        this.replace(next);
        const auditId = this.db.audit({ actor, action: engine ? "methods.configure" : "methods.reorder", resource: "connection_methods", before, after: next });
        new JournalService(this.db).record(engine ? "method.configured" : "method.reordered", {
          actor, auditId, source: engine ?? "engines", subjectType: "connection_methods", data: { engine, count: next.length },
        });
      })();
    } catch (error) {
      if (engine) await this.apply(engine, before);
      throw error;
    }
  }
}
