import { engineIds, isEngine, type EngineId } from "@outpost/shared/engines";
import { defaultMethods, methodInputSchema, engineCapabilities, managedEdge, methodNetworks, methodSettings, parsePortRange, singletonEngine, type ConnectionMethod, type MethodSettings } from "@outpost/shared/connection-methods";
import { protocols } from "@outpost/shared/protocols";
import { isPublicHttpsUrl } from "@outpost/shared/diagnostics";
import type { OutpostDatabase } from "../db/database";
import { config } from "../config";
import { ServiceError } from "../errors";
import { JournalService } from "../journal/journal";
import { engineApi } from "./engine-api";

const paths = () => ({ xhttp: config.xhttpPath, grpc: config.grpcService });
const reservedPorts = () => [config.port, 8181, 8443, 10000, 10001, ...Object.values(engineApi).map((address) => Number(address.split(":")[1]))];
const extraOptionKeys = [
  "obfs", "masqueradeUrl", "hopPorts", "minHopInterval", "maxHopInterval",
  "awgProfile", "fragment", "quic", "congestionController",
  "tlsWrapper", "wrapperDest", "sudokuTable", "sudokuHttpMode", "mieruTransport",
] as const;
const wrapperHostPattern = /^(?=.{4,180}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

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
  options_json: string | null;
  updated_at: number;
};

function extractExtraOptions(settings: MethodSettings): Record<string, unknown> {
  const options: Record<string, unknown> = {};
  for (const key of extraOptionKeys) {
    const value = settings[key];
    if (value !== undefined && value !== "") options[key] = value;
  }
  return options;
}

function parseExtraOptions(raw: string | null): Partial<MethodSettings> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const options: Record<string, unknown> = {};
    for (const key of extraOptionKeys) {
      if (key in parsed && parsed[key] !== undefined && parsed[key] !== null) options[key] = parsed[key];
    }
    return options as Partial<MethodSettings>;
  } catch {
    return {};
  }
}

export class ConnectionMethodStore {
  constructor(protected db: OutpostDatabase) {}

  list(): ConnectionMethod[] {
    const rows = this.db.raw.query<MethodRow, []>(
      "SELECT id, position, engine, protocol, name, enabled, port, path, fingerprint, options_json, updated_at FROM connection_methods ORDER BY position",
    ).all();
    return rows.map((row) => {
      const extras = parseExtraOptions(row.options_json);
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
          ...extras,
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
        INSERT INTO connection_methods (id, position, engine, protocol, name, enabled, port, path, fingerprint, options_json, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      methods.forEach((method, position) => {
        const extras = extractExtraOptions(method.settings);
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
          Object.keys(extras).length ? JSON.stringify(extras) : null,
          method.updatedAt,
        );
      });
      this.db.setSetting("methods_initialized", true);
    }).immediate();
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
          const reserved = reservedPorts();
          const targetNetworks = protocols[protocol].networks;
          const usesUdp = targetNetworks.includes("udp");
          while (
            settings.port < 65535 && (
              reserved.includes(settings.port) ||
              items.some((method) => {
                const peerNetworks = methodNetworks(method);
                if (!peerNetworks.some((network) => targetNetworks.includes(network))) return false;
                if (method.settings.port === settings.port) return true;
                if (usesUdp && peerNetworks.includes("udp") && method.settings.hopPorts) {
                  const range = parsePortRange(method.settings.hopPorts);
                  return Boolean(range && settings.port >= range.start && settings.port <= range.end);
                }
                return false;
              })
            )
          ) settings.port++;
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
    const settings = parsed.data.settings.hopPorts === ""
      ? (() => { const { hopPorts: _empty, ...rest } = parsed.data.settings; return rest; })()
      : parsed.data.settings;
    const method: ConnectionMethod = { ...parsed.data, settings, id: previous?.id ?? crypto.randomUUID(), updatedAt: Date.now() };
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
    const reserved = reservedPorts();
    if (reserved.includes(method.settings.port)) throw new ServiceError(409, "Port is reserved for an existing service", undefined, "method.reserved_port");
    if (method.protocol === "xhttp" && (!/^\/[A-Za-z0-9_./-]+$/.test(method.settings.path ?? "") || (method.settings.path ?? "").includes(".."))) throw new ServiceError(400, "Invalid XHTTP path", undefined, "method.invalid_xhttp_path");
    if (method.protocol === "grpc" && !/^[A-Za-z0-9_.-]+$/.test(method.settings.path ?? "")) throw new ServiceError(400, "Invalid gRPC service name", undefined, "method.invalid_grpc_path");
    if (method.settings.path && !["xhttp", "grpc"].includes(method.protocol)) throw new ServiceError(400, "This protocol has no transport path", undefined, "method.unused_path");
    const { obfs, masqueradeUrl, hopPorts, minHopInterval, maxHopInterval, awgProfile, fragment, quic, congestionController } = method.settings;
    if ((obfs !== undefined || hopPorts !== undefined || minHopInterval !== undefined || maxHopInterval !== undefined) && method.protocol !== "hysteria2") {
      throw new ServiceError(400, "These options apply only to Hysteria 2", undefined, "method.unused_option");
    }
    if (masqueradeUrl !== undefined && (method.engine !== "hysteria" || method.protocol !== "hysteria2")) {
      throw new ServiceError(400, "Masquerade URL applies only to the native Hysteria 2 engine", undefined, "method.unused_option");
    }
    if (masqueradeUrl && masqueradeUrl !== "local" && !isPublicHttpsUrl(masqueradeUrl)) {
      throw new ServiceError(400, "Masquerade URL must be a valid public https:// URL or 'local'", undefined, "method.invalid_masquerade");
    }
    if (hopPorts) {
      const range = parsePortRange(hopPorts);
      if (!range) throw new ServiceError(400, "Port hopping range must look like 20000-29999 within 1024-65535 (max span 10000)", undefined, "method.invalid_hop_ports");
      if (method.settings.port >= range.start && method.settings.port <= range.end) throw new ServiceError(400, "Port hopping range must not include the method port", undefined, "method.invalid_hop_ports");
      if (reserved.some((port) => port >= range.start && port <= range.end)) throw new ServiceError(409, "Port hopping range overlaps a reserved port", undefined, "method.reserved_port");
      if (method.enabled && peers.some((item) => {
        if (!item.enabled || !methodNetworks(item).includes("udp")) return false;
        if (item.settings.port >= range.start && item.settings.port <= range.end) return true;
        const peerRange = item.settings.hopPorts ? parsePortRange(item.settings.hopPorts) : null;
        return Boolean(peerRange && range.start <= peerRange.end && peerRange.start <= range.end);
      })) throw new ServiceError(409, "Port hopping range overlaps another enabled UDP listener", undefined, "method.port_conflict");
    }
    if ((minHopInterval !== undefined || maxHopInterval !== undefined) && !hopPorts) {
      throw new ServiceError(400, "Hop interval requires a port hopping range", undefined, "method.unused_option");
    }
    if (minHopInterval !== undefined && maxHopInterval !== undefined && minHopInterval > maxHopInterval) {
      throw new ServiceError(400, "Minimum hop interval must not exceed maximum hop interval", undefined, "method.invalid_hop_interval");
    }
    if (awgProfile !== undefined && method.protocol !== "amneziawg") throw new ServiceError(400, "AmneziaWG profile applies only to AmneziaWG", undefined, "method.unused_option");
    if (fragment !== undefined && (!managedEdge(method) || !["xhttp", "grpc"].includes(method.protocol))) throw new ServiceError(400, "Fragmentation applies only to Xray methods", undefined, "method.unused_option");
    if ((quic !== undefined || congestionController !== undefined) && method.protocol !== "trusttunnel") throw new ServiceError(400, "QUIC options apply only to TrustTunnel", undefined, "method.unused_option");
    const { tlsWrapper, wrapperDest, sudokuTable, sudokuHttpMode, mieruTransport } = method.settings;
    if ((tlsWrapper !== undefined || wrapperDest !== undefined) && (method.engine !== "mihomo" || method.protocol !== "anytls")) {
      throw new ServiceError(400, "TLS wrapper options apply only to AnyTLS on Mihomo", undefined, "method.unused_option");
    }
    if (tlsWrapper && tlsWrapper !== "none") {
      if (!wrapperDest || !wrapperHostPattern.test(wrapperDest.trim())) {
        throw new ServiceError(400, "Specify a valid decoy hostname (for example www.cloudflare.com) for the TLS wrapper", undefined, "method.invalid_wrapper_dest");
      }
    }
    if ((sudokuTable !== undefined || sudokuHttpMode !== undefined) && method.protocol !== "sudoku") {
      throw new ServiceError(400, "Sudoku options apply only to Sudoku", undefined, "method.unused_option");
    }
    if (mieruTransport !== undefined && method.protocol !== "mieru") {
      throw new ServiceError(400, "Mieru transport applies only to Mieru", undefined, "method.unused_option");
    }
    if (method.enabled && peers.some((item) => {
      if (!item.enabled || !methodNetworks(item).some((network) => methodNetworks(method).includes(network))) return false;
      if (item.settings.port === method.settings.port && !(managedEdge(item) && managedEdge(method))) return true;
      const peerRange = methodNetworks(method).includes("udp") && methodNetworks(item).includes("udp") && item.settings.hopPorts ? parsePortRange(item.settings.hopPorts) : null;
      return Boolean(peerRange && method.settings.port >= peerRange.start && method.settings.port <= peerRange.end);
    })) throw new ServiceError(409, "Another connection method already uses this port and network", undefined, "method.port_conflict");
  }

  private async commit(before: ConnectionMethod[], next: ConnectionMethod[], actor: string, engine?: EngineId) {
    if (engine) await this.apply(engine, next);
    try {
      this.replace(next);
    } catch (error) {
      if (engine) {
        try {
          await this.apply(engine, before);
        } catch (rollbackError) {
          console.error(`Failed to roll back ${engine} configuration after database error`, rollbackError);
          throw new ServiceError(
            500,
            `Failed to persist connection methods and failed to roll back ${engine} configuration`,
            { error: String(error), rollbackError: String(rollbackError) },
            "method.rollback_failed",
          );
        }
      }
      throw error;
    }
    if (engine && this.natChanged(engine, before, next)) {
      // engine-nat-redirects reads persisted methods from SQLite; re-running
      // apply hits the FilesEqual path and refreshes iptables/NAT without restart.
      try {
        await this.apply(engine, next);
      } catch (error) {
        try {
          this.replace(before);
          await this.apply(engine, before);
        } catch (rollbackError) {
          console.error(`Failed to roll back ${engine} methods and NAT after refresh error`, rollbackError);
          throw new ServiceError(
            500,
            `Failed to refresh NAT rules and failed to roll back ${engine} configuration`,
            { error: String(error), rollbackError: String(rollbackError) },
            "method.rollback_failed",
          );
        }
        throw error;
      }
    }
    this.db.raw.transaction(() => {
      const auditId = this.db.audit({ actor, action: engine ? "methods.configure" : "methods.reorder", resource: "connection_methods", before, after: next });
      new JournalService(this.db).record(engine ? "method.configured" : "method.reordered", {
        actor, auditId, source: engine ?? "engines", subjectType: "connection_methods", data: { engine, count: next.length },
      });
    }).immediate();
  }

  private natChanged(engine: EngineId, before: readonly ConnectionMethod[], next: readonly ConnectionMethod[]) {
    const key = (items: readonly ConnectionMethod[]) => items
      .filter((item) => item.engine === engine && item.enabled && item.protocol === "hysteria2" && item.settings.hopPorts)
      .map((item) => `${item.settings.hopPorts}->${item.settings.port}`)
      .sort()
      .join(",");
    return key(before) !== key(next);
  }
}
