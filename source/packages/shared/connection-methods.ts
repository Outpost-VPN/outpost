import {z} from "zod";
import { engineIds, engines, type EngineId } from "./engines";
import { protocols, type ProtocolId } from "./protocols";

export const obfsModes = ["none", "salamander", "gecko"] as const;
export type ObfsMode = (typeof obfsModes)[number];
export const awgProfiles = ["legacy", "unique"] as const;
export type AwgProfile = (typeof awgProfiles)[number];
export const congestionControllers = ["bbr", "cubic"] as const;
export type CongestionController = (typeof congestionControllers)[number];
export const tlsWrappers = ["none", "shadowtls", "restls", "jls"] as const;
export type TlsWrapper = (typeof tlsWrappers)[number];
export const sudokuTableTypes = ["prefer_ascii", "prefer_entropy", "up_ascii_down_entropy", "up_entropy_down_ascii"] as const;
export type SudokuTableType = (typeof sudokuTableTypes)[number];
export const sudokuHttpModes = ["legacy", "stream", "poll", "auto", "ws"] as const;
export type SudokuHttpMode = (typeof sudokuHttpModes)[number];
export const mieruTransports = ["TCP", "UDP"] as const;
export type MieruTransport = (typeof mieruTransports)[number];
const experimentalProtocols: readonly string[] = ["sudoku", "mieru"];

export const hopPortsPattern = /^(\d{1,5})-(\d{1,5})$/;
export function parsePortRange(value: string): { start: number; end: number } | null {
  const match = hopPortsPattern.exec(value.trim());
  if (!match) return null;
  const start = Number(match[1]);
  const end = Number(match[2]);
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1024 || end > 65535 || start >= end) return null;
  if (end - start > 10000) return null;
  return { start, end };
}

export const methodSettingsSchema = z.object({
  port: z.number().int().min(1).max(65535),
  path: z.string().max(180).optional(),
  fingerprint: z.enum(["chrome", "firefox", "safari", "none"]).optional(),
  obfs: z.enum(obfsModes).optional(),
  masqueradeUrl: z.string().max(240).optional(),
  hopPorts: z.string().trim().max(20).optional(),
  minHopInterval: z.number().int().min(5).max(300).optional(),
  maxHopInterval: z.number().int().min(5).max(600).optional(),
  awgProfile: z.enum(awgProfiles).optional(),
  fragment: z.boolean().optional(),
  quic: z.boolean().optional(),
  congestionController: z.enum(congestionControllers).optional(),
  tlsWrapper: z.enum(tlsWrappers).optional(),
  wrapperDest: z.string().max(180).optional(),
  sudokuTable: z.enum(sudokuTableTypes).optional(),
  sudokuHttpMode: z.enum(sudokuHttpModes).optional(),
  mieruTransport: z.enum(mieruTransports).optional(),
}).strict();

export const methodInputSchema = z.object({
  engine: z.enum(engineIds as [EngineId, ...EngineId[]]),
  protocol: z.enum(Object.keys(protocols) as [ProtocolId, ...ProtocolId[]]),
  name: z.string().trim().min(1).max(80).regex(/^[^\p{Cc}]+$/u),
  enabled: z.boolean(),
  settings: methodSettingsSchema,
}).strict();
export type MethodSettings = z.infer<typeof methodSettingsSchema>;
export type ConnectionMethod = z.infer<typeof methodInputSchema> & {id: string; updatedAt: number};

// Server capabilities, independently of which engine supplies the migrated default.
export const engineCapabilities: Record<EngineId, readonly ProtocolId[]> = {
  hysteria: ["hysteria2"], xray: ["xhttp", "grpc"],
  mihomo: ["hysteria2", "xhttp", "grpc", "anytls", "trusttunnel", "sudoku", "mieru"],
  "sing-box": ["hysteria2", "grpc", "anytls", "naive"], amneziawg: ["amneziawg"],
};
export const methodNetworks = (method: Pick<ConnectionMethod, "protocol" | "settings">) =>
  method.protocol === "trusttunnel" && method.settings.quic
    ? [...new Set([...protocols[method.protocol].networks, "udp"])]
    : method.protocol === "mieru" && method.settings.mieruTransport === "UDP"
      ? ["udp"]
      : protocols[method.protocol].networks;
export const singletonEngine = (engine: EngineId) => engine === "hysteria" || engine === "amneziawg";
export const managedEdge = (method: Pick<ConnectionMethod, "engine">) => method.engine === "xray";
export const methodFields = (protocol: ProtocolId, engine?: EngineId) => ({
  path: protocol === "xhttp" || protocol === "grpc",
  fingerprint: ["xhttp", "grpc", "anytls", "trusttunnel"].includes(protocol),
  obfs: protocol === "hysteria2",
  masquerade: protocol === "hysteria2" && (!engine || engine === "hysteria"),
  hopPorts: protocol === "hysteria2",
  awgProfile: protocol === "amneziawg",
  fragment: engine === "xray" && (protocol === "xhttp" || protocol === "grpc"),
  quic: protocol === "trusttunnel",
  tlsWrapper: protocol === "anytls" && (!engine || engine === "mihomo"),
  sudoku: protocol === "sudoku",
  mieru: protocol === "mieru",
});

export function methodSettings(engine: EngineId, protocol: ProtocolId, paths = { xhttp: "/tunnel", grpc: "tunnel" }): MethodSettings {
  return { port: engine === "xray" ? 443 : protocols[protocol].port + (protocols[protocol].defaultEngine !== engine ? engineIds.indexOf(engine) * 1000 : 0),
    ...(methodFields(protocol).path ? { path: paths[protocol as "xhttp" | "grpc"] } : {}),
    ...(methodFields(protocol).fingerprint ? { fingerprint: "chrome" as const } : {}),
    ...(protocol === "sudoku" ? { sudokuTable: "prefer_ascii" as const, sudokuHttpMode: "legacy" as const } : {}),
    ...(protocol === "mieru" ? { mieruTransport: "TCP" as const } : {}),
  };
}

export function defaultMethods(order: readonly EngineId[] = engineIds, paths?: { xhttp: string; grpc: string }): ConnectionMethod[] {
  return order.flatMap((engine) => Object.keys(engines[engine].protocols)
    .filter((protocol) => !experimentalProtocols.includes(protocol))
    .map((value) => {
    const protocol = value as ProtocolId;
    return { id: `${engine}-${protocol}`, engine, protocol, name: protocols[protocol].name, enabled: true,
      settings: methodSettings(engine, protocol, paths), updatedAt: 0 };
  }));
}

export const clientProfiles = {
  mihomo: { client: "Mihomo", routing: "embedded", name: "Mihomo YAML", protocols: ["hysteria2", "xhttp", "grpc"], minimumCore: "" },
  "mihomo-modern": { client: "Mihomo", routing: "embedded", name: "Mihomo · modern YAML", protocols: ["hysteria2", "xhttp", "grpc", "anytls", "trusttunnel", "amneziawg", "sudoku", "mieru"], minimumCore: "", requirements: {anytls: "Mihomo ≥1.19.4", trusttunnel: "Mihomo ≥1.19.21", amneziawg: "Mihomo ≥1.19.31", sudoku: "Mihomo ≥1.19.32", mieru: "Mihomo ≥1.19.23"} },
  "sing-box": { client: "sing-box", routing: "embedded", name: "sing-box JSON", protocols: ["hysteria2", "grpc"], minimumCore: "" },
  "sing-box-modern": { client: "sing-box", routing: "embedded", name: "sing-box · modern JSON", protocols: ["hysteria2", "grpc", "anytls", "naive"], minimumCore: "", requirements: {anytls: "sing-box ≥1.12.0", naive: "sing-box ≥1.13.0 · Naive: Cronet"} },
  "xray-json": { client: "Xray", routing: "embedded", name: "Xray JSON", protocols: ["xhttp", "grpc"], minimumCore: "" },
  links: { client: "URI", routing: "client", name: "URI links", protocols: ["hysteria2", "xhttp", "grpc"], minimumCore: "" },
  naive: { client: "NaiveProxy", routing: "none", name: "NaiveProxy JSON", protocols: ["naive"], minimumCore: "NaiveProxy", requirements: {naive: "Naive: Cronet"} },
  amneziawg: { client: "AmneziaVPN", routing: "none", name: "AmneziaWG .conf", protocols: ["amneziawg"], minimumCore: "AmneziaVPN ≥5.0.1.5 / AWG 3.1" },
} satisfies Record<string, { client: string; routing: "embedded" | "client" | "none"; name: string; protocols: readonly ProtocolId[]; minimumCore: string; requirements?: Partial<Record<ProtocolId, string>> }>;
export type ClientProfile = keyof typeof clientProfiles;
export const clientProfileFormat = (profile: ClientProfile) => profile.replace(/-modern$/, "");

export function clientProfileRequirements(id: ClientProfile, selected?: readonly ProtocolId[]) {
  const profile = clientProfiles[id];
  const requirements = "requirements" in profile ? Object.entries(profile.requirements).filter(([protocol]) => !selected || selected.includes(protocol as ProtocolId)).map(([, requirement]) => requirement) : [];
  return [profile.minimumCore, ...requirements].filter(Boolean).join(" · ");
}

function hasAnyTlsWrapper(method: Pick<ConnectionMethod, "protocol" | "settings">) {
  return method.protocol === "anytls" && Boolean(method.settings?.tlsWrapper && method.settings.tlsWrapper !== "none");
}

function hasGeckoObfs(method: Pick<ConnectionMethod, "protocol" | "settings">) {
  return method.protocol === "hysteria2" && method.settings?.obfs === "gecko";
}

const geckoProfiles = new Set<ClientProfile>(["mihomo-modern", "sing-box-modern"]);

export function methodClientProfiles(method: string | Pick<ConnectionMethod, "protocol" | "settings">) {
  const protocol = (typeof method === "string" ? method : method.protocol) as ProtocolId;
  const hasTlsWrapper = typeof method === "string" ? false : hasAnyTlsWrapper(method);
  const gecko = typeof method === "string" ? false : hasGeckoObfs(method);
  return Object.entries(clientProfiles)
    .filter(([id, profile]) => {
      if (!(profile.protocols as readonly ProtocolId[]).includes(protocol)) return false;
      if (hasTlsWrapper && clientProfileFormat(id as ClientProfile) === "sing-box") return false;
      if (gecko && !geckoProfiles.has(id as ClientProfile)) return false;
      return true;
    })
    .map(([id, profile]) => ({...profile, id: id as ClientProfile, minimumCore: clientProfileRequirements(id as ClientProfile, [protocol])}));
}

export function methodUsage(method: string | Pick<ConnectionMethod, "protocol" | "settings">) {
  const profiles = methodClientProfiles(method);
  const routed = profiles.filter((profile) => profile.routing === "embedded");
  const clients = [...new Set(routed.map((profile) => profile.client))].map((client) => {
    const variants = routed.filter((profile) => profile.client === client);
    return variants.find((profile) => !profile.minimumCore)?.client ?? variants[0]!.minimumCore;
  });
  const standalone = profiles.filter((profile) => profile.routing === "none");
  return {clients, routed, standalone, profiles};
}

export function compatibleMethods(methods: readonly ConnectionMethod[], profile: ClientProfile, installed: readonly EngineId[], selected?: readonly ProtocolId[]) {
  const supported: readonly string[] = clientProfiles[profile].protocols;
  const singBox = clientProfileFormat(profile) === "sing-box";
  return methods.filter((method) => {
    if (!method.enabled || !installed.includes(method.engine) || !supported.includes(method.protocol)) return false;
    if (selected && !selected.includes(method.protocol)) return false;
    if (singBox && hasAnyTlsWrapper(method)) {
      return false;
    }
    if (hasGeckoObfs(method) && !geckoProfiles.has(profile)) {
      return false;
    }
    return true;
  });
}
