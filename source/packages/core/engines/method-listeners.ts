import type { ConnectionMethod } from "@outpost/shared/connection-methods";
import type { ConnectionCredential, EngineId } from "../models";
import { anytlsWrapperCredentials, hy2ObfsPassword, protocolCredential, sudokuKey, sudokuPathRoot } from "../connections/protocol-credentials";

function tlsPaths(service: "outpost-mihomo.service" | "outpost-sing-box.service") {
  return {
    certificate: `/run/credentials/${service}/tls-fullchain.pem`,
    key: `/run/credentials/${service}/tls-privkey.pem`,
  };
}

export function mihomoListeners(methods: readonly ConnectionMethod[], credentials: ConnectionCredential[]) {
  if (!credentials.length) return [];
  const { certificate, key } = tlsPaths("outpost-mihomo.service");
  return methods
    .filter((method) => method.engine === "mihomo" && method.enabled)
    .map(({ protocol, settings, id }) => {
      const listener = {
        name: id,
        type: protocol === "xhttp" || protocol === "grpc" ? "vless" : protocol,
        listen: "0.0.0.0",
        port: settings.port,
        certificate,
        "private-key": key,
      };
      if (protocol === "anytls") {
        const users = Object.fromEntries(credentials.map((credential) => {
          const user = protocolCredential(credential, "anytls");
          return [user.username, user.password];
        }));
        const wrapper = settings.tlsWrapper;
        const dest = settings.wrapperDest?.trim();
        if (wrapper && wrapper !== "none" && dest) {
          // Mihomo forbids root certificate/private-key when ShadowTLS, ResTLS or JLS is enabled.
          const { certificate: _cert, "private-key": _key, ...bare } = listener;
          const auth = anytlsWrapperCredentials(id);
          const target = `${dest}:443`;
          if (wrapper === "shadowtls") {
            return { ...bare, users, "shadow-tls": { enable: true, version: 3, users: [{ name: auth.username, password: auth.password }], handshake: { dest: target } } };
          }
          if (wrapper === "restls") {
            return { ...bare, users, "res-tls": { enable: true, dest: target, password: auth.password } };
          }
          return { ...bare, users, "jls-config": { enable: true, users: [{ username: auth.username, password: auth.password }], dest: target } };
        }
        return { ...listener, users };
      }
      if (protocol === "sudoku") {
        const { certificate: _cert, "private-key": _key, ...bare } = listener;
        const mode = settings.sudokuHttpMode ?? "legacy";
        return {
          ...bare,
          key: sudokuKey(id),
          "aead-method": "chacha20-poly1305",
          "padding-min": 2,
          "padding-max": 7,
          "table-type": settings.sudokuTable ?? "prefer_ascii",
          httpmask: { disable: false, mode, ...(mode !== "legacy" ? { "path-root": sudokuPathRoot(id) } : {}) },
        };
      }
      if (protocol === "mieru") {
        const { certificate: _cert, "private-key": _key, ...bare } = listener;
        return {
          ...bare,
          transport: settings.mieruTransport ?? "TCP",
          users: Object.fromEntries(credentials.map((credential) => {
            const user = protocolCredential(credential, "mieru");
            return [user.username, user.password];
          })),
        };
      }
      if (protocol === "trusttunnel") {
        const quic = Boolean(settings.quic);
        return {
          ...listener,
          network: quic ? ["tcp", "udp"] : ["tcp"],
          ...(quic && settings.congestionController ? { "congestion-controller": settings.congestionController } : {}),
          users: credentials.map((credential) => protocolCredential(credential, "trusttunnel")),
        };
      }
      if (protocol === "hysteria2") {
        const obfs = settings.obfs;
        return {
          ...listener,
          alpn: ["h3"],
          ...(obfs === "salamander" || obfs === "gecko"
            ? {
                obfs,
                "obfs-password": hy2ObfsPassword(id),
                ...(obfs === "gecko" ? { "obfs-min-packet-size": 512, "obfs-max-packet-size": 1200 } : {}),
              }
            : {}),
          users: Object.fromEntries(credentials.map((credential) => [credential.hysteria.id, credential.hysteria.password])),
        };
      }
      return {
        ...listener,
        users: credentials.map((credential) => ({ username: credential.xray.email, uuid: credential.xray.id })),
        ...(protocol === "xhttp"
          ? { "xhttp-config": { path: settings.path, mode: "auto" } }
          : { "grpc-service-name": settings.path }),
      };
    });
}

export function singBoxInbounds(methods: readonly ConnectionMethod[], credentials: ConnectionCredential[]) {
  if (!credentials.length) return [];
  const { certificate, key } = tlsPaths("outpost-sing-box.service");
  return methods
    .filter((method) => method.engine === "sing-box" && method.enabled)
    .map(({ protocol, settings, id }) => {
      const inbound = {
        type: protocol === "grpc" ? "vless" : protocol,
        tag: id,
        listen: "0.0.0.0",
        listen_port: settings.port,
        tls: { enabled: true, certificate_path: certificate, key_path: key },
      };
      if (protocol === "grpc") {
        return {
          ...inbound,
          users: credentials.map((credential) => ({ name: credential.xray.email, uuid: credential.xray.id })),
          transport: { type: "grpc", service_name: settings.path },
        };
      }
      if (protocol === "hysteria2") {
        const obfs = settings.obfs;
        return {
          ...inbound,
          ...(obfs === "salamander" || obfs === "gecko"
            ? {
                obfs: {
                  type: obfs,
                  password: hy2ObfsPassword(id),
                  ...(obfs === "gecko" ? { min_packet_size: 512, max_packet_size: 1200 } : {}),
                },
              }
            : {}),
          users: credentials.map((credential) => ({ name: credential.hysteria.id, password: credential.hysteria.password })),
        };
      }
      return {
        ...inbound,
        ...(protocol === "naive" ? { network: "tcp" } : {}),
        users: credentials.map((credential) => {
          const user = protocolCredential(credential, protocol as "anytls" | "naive");
          return protocol === "anytls" ? { name: user.username, password: user.password } : user;
        }),
      };
    });
}
