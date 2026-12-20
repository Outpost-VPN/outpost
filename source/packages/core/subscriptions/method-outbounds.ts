import type { ConnectionMethod } from "@outpost/shared/connection-methods";
import type { Connection, ConnectionCredential } from "../models";
import { config } from "../config";
import { protocolCredential } from "../connections/protocol-credentials";
import { amneziaProxy } from "../engines/amneziawg";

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
  const host = context.server;
  const { protocol, settings } = method;
  const legacy = method.id === `${method.engine}-${protocol}`;
  const suffix = protocol === "hysteria2" ? "Hysteria" : protocol === "xhttp" ? "XHTTP" : "gRPC";
  const label = encodeURIComponent(legacy ? `${context.connection.name} ${suffix}` : `${context.connection.name} · ${method.name}`);
  if (protocol === "hysteria2") return `hysteria2://${encodeURIComponent(context.credentials.hysteria.password)}@${host}:${settings.port}/?sni=${context.serverName}&insecure=0#${label}`;
  return `vless://${context.credentials.xray.id}@${host}:${settings.port}?encryption=none&security=tls&sni=${context.serverName}&fp=${settings.fingerprint ?? "chrome"}&type=${protocol}&${protocol === "xhttp" ? `path=${encodeURIComponent(settings.path!)}&mode=packet-up` : `serviceName=${encodeURIComponent(settings.path!)}&mode=gun`}#${label}`;
}

export function mihomoOutbound(method: ConnectionMethod, context: ClientEndpoint): Record<string, unknown> {
  const host = context.server;
  const { protocol, settings } = method;
  const credential = context.credentials;
  if (protocol === "hysteria2") return { name: method.name, type: "hysteria2", server: host, port: settings.port,
    password: credential.hysteria.password, sni: context.serverName, "skip-cert-verify": false, alpn: ["h3"] };
  if (protocol === "xhttp" || protocol === "grpc") return { name: method.name, type: "vless", server: host, port: settings.port,
    uuid: credential.xray.id, udp: true, tls: true, servername: context.serverName, "client-fingerprint": settings.fingerprint ?? "chrome", network: protocol,
    ...(protocol === "xhttp" ? { "xhttp-opts": { path: settings.path, mode: "packet-up" } } : { "grpc-opts": { "grpc-service-name": settings.path } }) };
  if (protocol === "amneziawg") return { ...amneziaProxy(credential, context.connection.serial, host), name: method.name, port: settings.port };
  const user = protocolCredential(credential, protocol as "anytls" | "trusttunnel");
  return { name: method.name, type: protocol, server: host, port: settings.port,
    ...(protocol === "anytls" ? { password: user.password } : user), sni: context.serverName, "skip-cert-verify": false,
    "client-fingerprint": settings.fingerprint ?? "chrome", udp: true, ...(protocol === "trusttunnel" ? { quic: false } : {}) };
}

export function singBoxOutbound(method: ConnectionMethod, context: ClientEndpoint) {
  const { protocol, settings } = method;
  const base = { type: protocol === "grpc" ? "vless" : protocol, tag: tag(method), server: context.server, server_port: settings.port };
  const tls = { enabled: true, server_name: context.serverName };
  const fingerprint = settings.fingerprint ?? "chrome";
  const secure = { ...tls, ...(fingerprint !== "none" ? { utls: { enabled: true, fingerprint } } : {}) };
  if (protocol === "hysteria2") return { ...base, password: context.credentials.hysteria.password, tls };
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
      ...(protocol === "xhttp" ? { xhttpSettings: { path: settings.path, mode: "packet-up" } } : { grpcSettings: { serviceName: settings.path, multiMode: false } }) } };
}
