import type { AwgProfile, ConnectionMethod } from "@outpost/shared/connection-methods";
import { protocols } from "@outpost/shared/protocols";
import type { Connection, ConnectionCredential } from "../models";
import { config } from "../config";
import { protocolCredential } from "../connections/protocol-credentials";
import { amneziaIdentity, amneziaOptions, amneziaPeer, publicKey } from "../engines/amneziawg";
import { anytlsWrapperCredentials, hy2ObfsPassword, sudokuKey, sudokuPathRoot } from "../engines/engine-api";

const GECKO_MIN_PACKET_SIZE = 512;
const GECKO_MAX_PACKET_SIZE = 1200;

export function hysteriaClientConfig(method: ConnectionMethod) {
  const { settings } = method;
  const obfs = settings.obfs === "salamander" || settings.obfs === "gecko" ? settings.obfs : undefined;
  const obfsPassword = obfs ? hy2ObfsPassword(method.id) : undefined;
  const minPacketSize = obfs === "gecko" ? GECKO_MIN_PACKET_SIZE : undefined;
  const maxPacketSize = obfs === "gecko" ? GECKO_MAX_PACKET_SIZE : undefined;
  const hopPorts = settings.hopPorts?.trim() || undefined;
  const maxHopInterval = settings.maxHopInterval;
  const minHopInterval = settings.minHopInterval ?? (maxHopInterval !== undefined ? Math.min(30, maxHopInterval) : 30);
  return { obfs, obfsPassword, minPacketSize, maxPacketSize, hopPorts, minHopInterval, maxHopInterval };
}

export function amneziaProxy(credential: ConnectionCredential, serial: number, host: string, server = amneziaIdentity(), profile: AwgProfile = "legacy") {
  const peer = amneziaPeer(credential, serial);
  return { name: "AmneziaWG 3.1", type: "wireguard", server: host, port: protocols.amneziawg.port,
    ip: peer.address.split("/")[0], "private-key": peer.privateKey, "public-key": publicKey(server.privateKey),
    "pre-shared-key": peer.presharedKey, udp: true, mtu: 1280, "persistent-keepalive": 25,
    "amnezia-wg-option": { version: 3, ...amneziaOptions(server.headerProtectionKey, profile) } };
}

export interface ClientEndpoint {
  connection: Pick<Connection, "name" | "serial">;
  credentials: ConnectionCredential;
  server: string;
  serverName: string;
}

export function clientEndpoint(context: Pick<ClientEndpoint, "connection" | "credentials">, server = config.publicIp || config.domain): ClientEndpoint {
  return {connection: context.connection, credentials: context.credentials, server, serverName: config.domain};
}

function tag(method: ConnectionMethod) {
  if (method.id === `${method.engine}-${method.protocol}`) return method.protocol === "grpc" ? "vless-grpc" : method.protocol;
  return `method-${method.id}`;
}

export function methodLink(method: ConnectionMethod, context: ClientEndpoint) {
  const host = context.server.includes(":") && !context.server.startsWith("[") ? `[${context.server}]` : context.server;
  const { protocol, settings } = method;
  const legacy = method.id === `${method.engine}-${protocol}`;
  const suffix = protocol === "hysteria2" ? "Hysteria" : protocol === "xhttp" ? "XHTTP" : "gRPC";
  const label = encodeURIComponent(legacy ? `${context.connection.name} ${suffix}` : `${context.connection.name} · ${method.name}`);
  if (protocol === "hysteria2") {
    const hy2 = hysteriaClientConfig(method);
    const query = new URLSearchParams({ sni: context.serverName, insecure: "0" });
    if (hy2.obfs && hy2.obfsPassword) {
      query.set("obfs", hy2.obfs);
      query.set("obfs-password", hy2.obfsPassword);
    }
    if (hy2.hopPorts) query.set("mport", hy2.hopPorts);
    return `hysteria2://${encodeURIComponent(context.credentials.hysteria.password)}@${host}:${settings.port}/?${query.toString()}#${label}`;
  }
  const fp = settings.fingerprint === "none" ? "" : `&fp=${settings.fingerprint ?? "chrome"}`;
  return `vless://${context.credentials.xray.id}@${host}:${settings.port}?encryption=none&security=tls&sni=${encodeURIComponent(context.serverName)}${fp}&type=${protocol}&${protocol === "xhttp" ? `path=${encodeURIComponent(settings.path!)}&mode=packet-up` : `serviceName=${encodeURIComponent(settings.path!)}&mode=gun`}#${label}`;
}

export function mihomoOutbound(method: ConnectionMethod, context: ClientEndpoint): Record<string, unknown> {
  const host = context.server;
  const { protocol, settings } = method;
  const credential = context.credentials;
  if (protocol === "hysteria2") {
    const hy2 = hysteriaClientConfig(method);
    return { name: method.name, type: "hysteria2", server: host, port: settings.port,
      password: credential.hysteria.password, sni: context.serverName, "skip-cert-verify": false, alpn: ["h3"],
      ...(hy2.obfs && hy2.obfsPassword
        ? {
            obfs: hy2.obfs,
            "obfs-password": hy2.obfsPassword,
            ...(hy2.minPacketSize !== undefined && hy2.maxPacketSize !== undefined
              ? { "obfs-min-packet-size": hy2.minPacketSize, "obfs-max-packet-size": hy2.maxPacketSize }
              : {}),
          }
        : {}),
      ...(hy2.hopPorts
        ? {
            ports: hy2.hopPorts,
            "hop-interval": hy2.maxHopInterval && hy2.maxHopInterval > hy2.minHopInterval
              ? `${hy2.minHopInterval}-${hy2.maxHopInterval}`
              : hy2.minHopInterval,
          }
        : {}) };
  }
  const clientFingerprint = settings.fingerprint === "none" ? {} : { "client-fingerprint": settings.fingerprint ?? "chrome" };
  if (protocol === "xhttp" || protocol === "grpc") return { name: method.name, type: "vless", server: host, port: settings.port,
    uuid: credential.xray.id, udp: true, tls: true, servername: context.serverName, ...clientFingerprint, network: protocol,
    ...(protocol === "xhttp" ? { "xhttp-opts": { path: settings.path, mode: "packet-up" } } : { "grpc-opts": { "grpc-service-name": settings.path } }) };
  if (protocol === "amneziawg") return { ...amneziaProxy(credential, context.connection.serial, host, undefined, settings.awgProfile ?? "legacy"), name: method.name, port: settings.port };
  if (protocol === "sudoku") {
    const mode = settings.sudokuHttpMode ?? "legacy";
    return {
      name: method.name,
      type: "sudoku",
      server: host,
      port: settings.port,
      key: sudokuKey(method.id),
      "aead-method": "chacha20-poly1305",
      "padding-min": 2,
      "padding-max": 7,
      "table-type": settings.sudokuTable ?? "prefer_ascii",
      httpmask: {
        disable: false,
        mode,
        ...(mode !== "legacy" ? { tls: false, host: context.serverName, "path-root": sudokuPathRoot(method.id) } : {}),
      },
    };
  }
  if (protocol === "mieru") {
    const user = protocolCredential(credential, "mieru");
    return {
      name: method.name,
      type: "mieru",
      server: host,
      port: settings.port,
      transport: settings.mieruTransport ?? "TCP",
      username: user.username,
      password: user.password,
      multiplexing: "MULTIPLEXING_LOW",
    };
  }
  const user = protocolCredential(credential, protocol as "anytls" | "trusttunnel");
  if (protocol === "anytls" && settings.tlsWrapper && settings.tlsWrapper !== "none" && settings.wrapperDest?.trim()) {
    const dest = settings.wrapperDest.trim();
    const wrapperOpts = settings.tlsWrapper === "shadowtls"
      ? { "shadow-tls-opts": { version: 3, password: protocolCredential(credential, "shadowtls").password } }
      : settings.tlsWrapper === "restls"
        ? { "restls-opts": { password: anytlsWrapperCredentials(method.id).password, "version-hint": "tls13" } }
        : { "jls-opts": protocolCredential(credential, "jls") };
    return { name: method.name, type: "anytls", server: host, port: settings.port,
      password: user.password, sni: dest, "skip-cert-verify": true,
      ...clientFingerprint, udp: true, ...wrapperOpts };
  }
  const quic = protocol === "trusttunnel" && Boolean(settings.quic);
  return { name: method.name, type: protocol, server: host, port: settings.port,
    ...(protocol === "anytls" ? { password: user.password } : user), sni: context.serverName, "skip-cert-verify": false,
    ...clientFingerprint, udp: true,
    ...(protocol === "trusttunnel" ? { quic, ...(quic && settings.congestionController ? { "congestion-controller": settings.congestionController } : {}) } : {}) };
}

export function singBoxOutbound(method: ConnectionMethod, context: ClientEndpoint, options?: { modern?: boolean }) {
  const modern = options?.modern ?? true;
  const { protocol, settings } = method;
  const base = { type: protocol === "grpc" ? "vless" : protocol, tag: tag(method), server: context.server, server_port: settings.port };
  const tls = { enabled: true, server_name: context.serverName };
  const fingerprint = settings.fingerprint ?? "chrome";
  const secure = { ...tls, ...(fingerprint !== "none" ? { utls: { enabled: true, fingerprint } } : {}) };
  if (protocol === "hysteria2") {
    const hy2 = hysteriaClientConfig(method);
    const { server_port: _port, ...withoutPort } = base;
    return {
      ...(hy2.hopPorts
        ? {
            ...withoutPort,
            server_ports: [hy2.hopPorts.replace("-", ":")],
            hop_interval: `${hy2.minHopInterval}s`,
            ...(modern && hy2.maxHopInterval && hy2.maxHopInterval > hy2.minHopInterval ? { hop_interval_max: `${hy2.maxHopInterval}s` } : {}),
          }
        : base),
      password: context.credentials.hysteria.password,
      ...(hy2.obfs && hy2.obfsPassword
        ? {
            obfs: {
              type: hy2.obfs,
              password: hy2.obfsPassword,
              ...(hy2.minPacketSize !== undefined && hy2.maxPacketSize !== undefined
                ? { min_packet_size: hy2.minPacketSize, max_packet_size: hy2.maxPacketSize }
                : {}),
            },
          }
        : {}),
      tls,
    };
  }
  if (protocol === "grpc") return { ...base, uuid: context.credentials.xray.id, tls: secure, transport: { type: "grpc", service_name: settings.path } };
  const user = protocolCredential(context.credentials, protocol as "anytls" | "naive");
  return { ...base, ...(protocol === "anytls" ? { password: user.password } : user), tls: protocol === "anytls" ? secure : tls };
}

export function xrayMethodOutbound(method: ConnectionMethod, context: ClientEndpoint) {
  const { protocol, settings } = method;
  const suffix = method.id === `xray-${protocol}` ? protocol : method.id;
  return { protocol: "vless", tag: `proxy-${suffix}`,
    settings: { vnext: [{ address: context.server, port: settings.port, users: [{ id: context.credentials.xray.id, encryption: "none" }] }] },
    streamSettings: { network: protocol, security: "tls", tlsSettings: { serverName: context.serverName, ...(settings.fingerprint !== "none" ? { fingerprint: settings.fingerprint ?? "chrome" } : {}) },
      ...(protocol === "xhttp" ? { xhttpSettings: { path: settings.path, mode: "packet-up" } } : { grpcSettings: { serviceName: settings.path, multiMode: false } }),
      ...(settings.fragment ? { finalmask: { tcp: [{ type: "fragment", settings: { packets: "tlshello", lengths: ["10-30"], delays: ["10-30"] } }] } } : {}) } };
}
