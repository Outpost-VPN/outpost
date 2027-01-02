import YAML from "yaml";
import { config } from "../config";
import type { ConnectionCredential } from "../models";
import { defaultMethods, type ConnectionMethod } from "@outpost/shared/connection-methods";
import { isPublicHttpsUrl } from "@outpost/shared/diagnostics";
import type { EngineId } from "@outpost/shared/engines";
import { protocols } from "@outpost/shared/protocols";
import { amneziaNative, amneziaSnapshot } from "./amneziawg";
import { engineApi, engineApiSecret, hy2ObfsPassword } from "./engine-api";
import { createYamlPlaceholderNonce, parseEngineTemplate, placeholderMarker } from "./engine-presets";
import { mihomoListeners, singBoxInbounds } from "./method-listeners";

export interface EngineDriver {
  readonly id: EngineId;
  readonly protectedBlocks: readonly string[];
  validateParsed(parsed: unknown, nonce?: string): string[];
  render(template: string, credentials: ConnectionCredential[], methods: readonly ConnectionMethod[]): string;
  supportsHotUserSync?(methods: readonly ConnectionMethod[]): boolean;
}

export function renderHysteriaTemplate(template: string): string {
  assertValidTemplate("hysteria", template);
  const rendered = template
    .replace("{{OUTPOST_TLS_CERT}}", () => "/run/credentials/hysteria-server.service/tls-fullchain.pem")
    .replace("{{OUTPOST_TLS_KEY}}", () => "/run/credentials/hysteria-server.service/tls-privkey.pem")
    .replace("{{OUTPOST_AUTH_URL}}", () => "http://127.0.0.1:8181/internal/hysteria/auth")
    .replace("{{OUTPOST_STATS_LISTEN}}", () => engineApi.hysteria)
    .replace("{{OUTPOST_STATS_SECRET}}", () => config.hysteriaStatsSecret);
  YAML.parse(rendered);
  return rendered;
}

export function renderXrayTemplate(template: string, credentials: ConnectionCredential[]): string {
  assertValidTemplate("xray", template);
  const users = JSON.stringify(credentials.map((item) => ({
    id: item.xray.id,
    email: item.xray.email,
    flow: "",
  })));
  const rendered = template
    .replace('"{{OUTPOST_STATS}}"', () => JSON.stringify({}))
    .replace('"{{OUTPOST_API}}"', () => JSON.stringify({ tag: "api", listen: engineApi.xray, services: ["HandlerService", "StatsService", "LoggerService"] }))
    .replace('"{{OUTPOST_XHTTP_USERS}}"', () => users)
    .replace('"{{OUTPOST_GRPC_USERS}}"', () => users)
    .replace("{{OUTPOST_XHTTP_PATH}}", () => config.xhttpPath)
    .replace("{{OUTPOST_GRPC_SERVICE}}", () => config.grpcService);
  JSON.parse(rendered);
  return rendered;
}

export const hysteriaDriver: EngineDriver = {
  id: "hysteria",
  protectedBlocks: [
    "{{OUTPOST_AUTH_URL}}",
    "{{OUTPOST_STATS_LISTEN}}",
    "{{OUTPOST_STATS_SECRET}}",
    "{{OUTPOST_TLS_CERT}}",
    "{{OUTPOST_TLS_KEY}}",
  ],
  validateParsed(parsed, nonce) {
    const errors: string[] = [];
    if (
      nestedValue(parsed, "tls", "cert") !== placeholderMarker("{{OUTPOST_TLS_CERT}}", nonce) ||
      nestedValue(parsed, "tls", "key") !== placeholderMarker("{{OUTPOST_TLS_KEY}}", nonce)
    ) {
      errors.push("Системные пути TLS-сертификата нельзя изменить");
    }
    if (
      nestedValue(parsed, "auth", "type") !== "http" ||
      nestedValue(parsed, "auth", "http", "url") !== placeholderMarker("{{OUTPOST_AUTH_URL}}", nonce)
    ) {
      errors.push("Системный блок HTTP-аутентификации нельзя изменить");
    }
    if (
      nestedValue(parsed, "trafficStats", "listen") !== placeholderMarker("{{OUTPOST_STATS_LISTEN}}", nonce) ||
      nestedValue(parsed, "trafficStats", "secret") !== placeholderMarker("{{OUTPOST_STATS_SECRET}}", nonce)
    ) {
      errors.push("Системный блок локальной статистики нельзя изменить");
    }
    if (nestedValue(parsed, "masquerade", "file") !== undefined) {
      errors.push("Локальный masquerade.file запрещён по соображениям безопасности");
    }
    const rawMasqType = nestedValue(parsed, "masquerade", "type");
    const masqType = typeof rawMasqType === "string" ? rawMasqType.trim().toLowerCase() : rawMasqType;
    if (masqType !== undefined && masqType !== "proxy" && masqType !== "string") {
      errors.push("Разрешены только masquerade типа proxy или string");
    } else if (masqType === "proxy") {
      const proxyUrl = nestedValue(parsed, "masquerade", "proxy", "url");
      if (typeof proxyUrl !== "string" || !isPublicHttpsUrl(proxyUrl)) {
        errors.push("URL masquerade.proxy.url должен быть публичным https:// адресом без учётных данных");
      }
      if (nestedValue(parsed, "masquerade", "proxy", "insecure") === true) {
        errors.push("Небезопасный параметр masquerade.proxy.insecure запрещён");
      }
    }
    const rules = nestedArray(parsed, "acl", "inline").map((rule) => typeof rule === "string" ? rule.trim() : "");
    const normalizedRules = rules.map(normalizeAclRule);
    const firstNonReject = normalizedRules.findIndex((rule) => !rule.startsWith("reject("));
    const rejectIndex = normalizedRules.indexOf("reject(all,udp/443)");
    if (rejectIndex < 0) {
      errors.push("Системное правило reject(all, udp/443) нельзя удалить");
    } else if (firstNonReject >= 0 && firstNonReject < rejectIndex) {
      errors.push("Системное правило reject(all, udp/443) должно идти до разрешающих правил");
    }
    const missingPrivate = requiredPrivateCidrs.filter((cidr) => {
      const expected = `reject(${cidr.toLowerCase()})`;
      const idx = normalizedRules.indexOf(expected);
      return idx < 0 || (firstNonReject >= 0 && idx > firstNonReject);
    });
    if (missingPrivate.length > 0) {
      errors.push(`Системные правила блокировки локальных сетей должны идти до разрешающих правил: ${missingPrivate.join(", ")}`);
    }
    return errors;
  },
  render(template, _credentials, methods) {
    const selected = methods.filter((method) => method.engine === "hysteria" && method.enabled);
    const profile = YAML.parse(renderHysteriaTemplate(template));
    const method = selected[0];
    profile.listen = method ? `:${method.settings.port}` : "127.0.0.1:0";
    if (method) {
      const obfs = method.settings.obfs;
      if (obfs === "salamander" || obfs === "gecko") {
        // Hysteria 2 obfuscation and HTTP/3 masquerade are mutually exclusive on the same port.
        delete profile.masquerade;
        const password = hy2ObfsPassword(method.id);
        profile.obfs = obfs === "gecko"
          ? { type: "gecko", gecko: { password, minPacketSize: 512, maxPacketSize: 1200 } }
          : { type: "salamander", salamander: { password } };
      } else {
        delete profile.obfs;
        const masqueradeUrl = method.settings.masqueradeUrl;
        if (masqueradeUrl === "local") {
          profile.masquerade = { type: "string", string: { content: "Not Found", statusCode: 404 } };
        } else if (masqueradeUrl) {
          profile.masquerade = { type: "proxy", proxy: { url: masqueradeUrl, rewriteHost: true } };
        }
      }
    }
    return YAML.stringify(profile);
  },
};

export const xrayDriver: EngineDriver = {
  id: "xray",
  protectedBlocks: [
    "{{OUTPOST_XHTTP_USERS}}",
    "{{OUTPOST_GRPC_USERS}}",
    "{{OUTPOST_API}}",
    "{{OUTPOST_STATS}}",
    "{{OUTPOST_XHTTP_PATH}}",
    "{{OUTPOST_GRPC_SERVICE}}",
  ],
  validateParsed(parsed) {
    const errors: string[] = [];
    const value = parsed as Record<string, unknown>;
    if (value.api !== "{{OUTPOST_API}}" || value.stats !== "{{OUTPOST_STATS}}") {
      errors.push("Системные блоки api и stats нельзя изменить");
    }
    for (const field of ["access", "error"] as const) {
      const logTarget = nestedValue(parsed, "log", field);
      if (logTarget !== undefined && logTarget !== "" && logTarget !== "none") {
        errors.push(`Файловый журнал log.${field} запрещён по соображениям безопасности`);
      }
    }
    const inbounds = nestedArray(parsed, "inbounds");
    if (!Array.isArray(value.inbounds) || inbounds.length !== 2) {
      errors.push("Разрешены только системные inbound vless-xhttp и vless-grpc");
    }
    const xhttp = inbounds.find((item) => matches(item, { tag: "vless-xhttp" }));
    const grpc = inbounds.find((item) => matches(item, { tag: "vless-grpc" }));
    if (
      !xhttp ||
      nestedValue(xhttp, "listen") !== "127.0.0.1" ||
      nestedValue(xhttp, "port") !== 10000 ||
      nestedValue(xhttp, "protocol") !== "vless" ||
      nestedValue(xhttp, "settings", "clients") !== "{{OUTPOST_XHTTP_USERS}}" ||
      nestedValue(xhttp, "settings", "decryption") !== "none" ||
      nestedValue(xhttp, "streamSettings", "network") !== "xhttp" ||
      nestedValue(xhttp, "streamSettings", "xhttpSettings", "path") !== "{{OUTPOST_XHTTP_PATH}}"
    ) {
      errors.push("Системный inbound vless-xhttp нельзя изменить");
    }
    if (
      !grpc ||
      nestedValue(grpc, "listen") !== "127.0.0.1" ||
      nestedValue(grpc, "port") !== 10001 ||
      nestedValue(grpc, "protocol") !== "vless" ||
      nestedValue(grpc, "settings", "clients") !== "{{OUTPOST_GRPC_USERS}}" ||
      nestedValue(grpc, "settings", "decryption") !== "none" ||
      nestedValue(grpc, "streamSettings", "network") !== "grpc" ||
      nestedValue(grpc, "streamSettings", "grpcSettings", "serviceName") !== "{{OUTPOST_GRPC_SERVICE}}"
    ) {
      errors.push("Системный inbound vless-grpc нельзя изменить");
    }
    const outbounds = nestedArray(parsed, "outbounds");
    const rules = nestedArray(parsed, "routing", "rules");
    const domainStrategy = nestedValue(parsed, "routing", "domainStrategy");
    const hasNonBlockDomainRule = rules.some((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return false;
      const rule = item as Record<string, unknown>;
      return rule.outboundTag !== "block" && rule.domain !== undefined;
    });
    if (hasNonBlockDomainRule && domainStrategy !== "IPOnDemand") {
      errors.push("При наличии доменных разрешающих правил routing.domainStrategy в Xray должен быть IPOnDemand");
    } else if (domainStrategy !== "IPIfNonMatch" && domainStrategy !== "IPOnDemand") {
      errors.push("routing.domainStrategy в Xray должен быть IPIfNonMatch или IPOnDemand для блокировки локальных сетей");
    }
    if (!outbounds.some((item) => matches(item, { protocol: "blackhole", tag: "block" }))) {
      errors.push("Системный outbound block нельзя удалить или изменить");
    }
    const firstNonBlockIndex = rules.findIndex((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return true;
      const rule = item as Record<string, unknown>;
      return rule.type !== "field" || rule.outboundTag !== "block" || rule.balancerTag !== undefined;
    });
    const blockedPrivateCidrs = new Set<string>();
    const allowedPrivateKeys = ["type", "ip", "network", "outboundTag", "ruleTag"];
    for (let i = 0; i < rules.length; i += 1) {
      if (firstNonBlockIndex >= 0 && i >= firstNonBlockIndex) break;
      const item = rules[i];
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const rule = item as Record<string, unknown>;
      if (rule.type !== "field" || rule.outboundTag !== "block" || !Array.isArray(rule.ip)) continue;
      if (rule.network !== undefined && !/^(?:tcp,udp|udp,tcp)$/i.test(String(rule.network).trim())) continue;
      if (!Object.keys(rule).every((key) => allowedPrivateKeys.includes(key))) continue;
      for (const entry of rule.ip) {
        if (typeof entry === "string") blockedPrivateCidrs.add(entry.trim().toLowerCase());
      }
    }
    const missingPrivate = requiredPrivateCidrs.filter((cidr) => !blockedPrivateCidrs.has(cidr.toLowerCase()));
    if (missingPrivate.length > 0) {
      errors.push(`Системные правила блокировки локальных сетей должны идти до разрешающих правил: ${missingPrivate.join(", ")}`);
    }
    const udpIndex = rules.findIndex((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return false;
      const rule = item as Record<string, unknown>;
      const allowed = ["type", "network", "port", "outboundTag", "ruleTag"];
      return rule.type === "field"
        && rule.network === "udp"
        && rule.port === 443
        && rule.outboundTag === "block"
        && Object.keys(rule).every((key) => allowed.includes(key));
    });
    if (udpIndex < 0) {
      errors.push("Системное правило блокировки UDP/443 нельзя удалить или изменить");
    } else if (firstNonBlockIndex >= 0 && firstNonBlockIndex < udpIndex) {
      errors.push("Системное правило блокировки UDP/443 должно идти до разрешающих правил");
    }
    return errors;
  },
  render(template, credentials, methods) {
    const selected = methods.filter((method) => method.engine === "xray" && method.enabled);
    const profile = JSON.parse(renderXrayTemplate(template, credentials));
    profile.inbounds = profile.inbounds.filter(
      (inbound: { tag: string }) =>
        ["vless-xhttp", "vless-grpc"].includes(inbound.tag) &&
        selected.some((method) => `vless-${method.protocol}` === inbound.tag),
    );
    return JSON.stringify(profile, null, 2);
  },
  supportsHotUserSync(methods) {
    const enabled = methods.filter((method) => method.engine === "xray" && method.enabled);
    return (
      enabled.length === 2 &&
      enabled.some((method) => method.protocol === "xhttp" && method.settings.path === config.xhttpPath) &&
      enabled.some((method) => method.protocol === "grpc" && method.settings.path === config.grpcService)
    );
  },
};

export const amneziaWgDriver: EngineDriver = {
  id: "amneziawg",
  protectedBlocks: ["{{OUTPOST_AWG_SERVER}}", "{{OUTPOST_AWG_PEERS}}"],
  validateParsed(parsed) {
    if (!matches(parsed, { server: "{{OUTPOST_AWG_SERVER}}", peers: "{{OUTPOST_AWG_PEERS}}" }) || Object.keys(parsed as object).length !== 2) {
      return ["Сетевые параметры AmneziaWG управляются Outpost"];
    }
    return [];
  },
  render(template, credentials, methods) {
    assertValidTemplate("amneziawg", template);
    const selected = methods.filter((method) => method.engine === "amneziawg" && method.enabled);
    const configured = selected[0] ?? methods.find((method) => method.engine === "amneziawg");
    const snapshot = amneziaSnapshot(selected.length ? credentials : []);
    snapshot.listenPort = selected.length ? (selected[0]!.settings.port ?? protocols.amneziawg.port) : 0;
    if (configured?.settings.awgProfile === "unique") snapshot.profile = "unique";
    amneziaNative(snapshot);
    return JSON.stringify(snapshot, null, 2);
  },
};

export const mihomoDriver: EngineDriver = {
  id: "mihomo",
  protectedBlocks: ["{{OUTPOST_LISTENERS}}", "{{OUTPOST_CONTROLLER_SECRET}}"],
  validateParsed(parsed, nonce) {
    const errors: string[] = [];
    const rules = nestedArray(parsed, "rules");
    const normalizedRules = rules.map((rule) => typeof rule === "string" ? normalizeAclRule(rule) : "");
    const firstNonReject = normalizedRules.findIndex((rule) => !rule.endsWith(",reject") && !rule.endsWith(",reject-drop"));
    const udpIndex = normalizedRules.indexOf("and,((network,udp),(dst-port,443)),reject");
    if (udpIndex < 0) {
      errors.push("Системное правило блокировки UDP/443 нельзя удалить");
    } else if (firstNonReject >= 0 && firstNonReject < udpIndex) {
      errors.push("Системное правило блокировки UDP/443 должно идти до разрешающих правил");
    }
    const missingPrivate = requiredPrivateCidrs.filter((cidr) => {
      const ruleType = cidr.includes(":") ? "ip-cidr6" : "ip-cidr";
      const expected = `${ruleType},${cidr.toLowerCase()},reject`;
      const idx = normalizedRules.findIndex((rule) => rule === expected);
      return idx < 0 || (firstNonReject >= 0 && idx > firstNonReject);
    });
    if (missingPrivate.length > 0) {
      errors.push(`Системные правила блокировки локальных сетей должны идти до разрешающих правил: ${missingPrivate.join(", ")}`);
    }
    const value = parsed as Record<string, unknown>;
    if (
      value.listeners !== placeholderMarker("{{OUTPOST_LISTENERS}}", nonce) ||
      value["external-controller"] !== engineApi.mihomo ||
      value.secret !== placeholderMarker("{{OUTPOST_CONTROLLER_SECRET}}", nonce)
    ) {
      errors.push("Системные listeners и локальный API нельзя изменить");
    }
    if (
      value.mode !== "rule" ||
      value["mixed-port"] ||
      value.port ||
      value["socks-port"] ||
      value["redir-port"] ||
      value["tproxy-port"] ||
      value["external-controller-tls"] ||
      value["external-controller-unix"] ||
      value["external-controller-pipe"] ||
      value["external-controller-cors"] !== undefined ||
      value["external-ui"] ||
      value.inbounds !== undefined ||
      value.tun
    ) {
      errors.push("Дополнительные входящие интерфейсы запрещены");
    }
    for (const section of ["rule-providers", "proxy-providers"] as const) {
      const providers = value[section];
      if (!providers || typeof providers !== "object" || Array.isArray(providers)) continue;
      for (const [name, provider] of Object.entries(providers as Record<string, unknown>)) {
        if (!provider || typeof provider !== "object" || Array.isArray(provider)) continue;
        const entry = provider as Record<string, unknown>;
        const providerType = typeof entry.type === "string" ? entry.type.trim().toLowerCase() : undefined;
        if (providerType === "file" || entry.path !== undefined) {
          errors.push(`Локальный провайдер ${section}.${name} запрещён по соображениям безопасности`);
        }
        if ((providerType === "http" || entry.url !== undefined) && (typeof entry.url !== "string" || !isPublicHttpsUrl(entry.url))) {
          errors.push(`URL провайдера ${section}.${name} должен быть публичным https:// адресом без учётных данных`);
        }
      }
    }
    return errors;
  },
  render(template, credentials, methods) {
    assertValidTemplate("mihomo", template);
    const profile = parseEngineTemplate("mihomo", template) as Record<string, unknown>;
    profile.secret = engineApiSecret("mihomo");
    profile.listeners = mihomoListeners(methods, credentials);
    return YAML.stringify(profile);
  },
};

export const singBoxDriver: EngineDriver = {
  id: "sing-box",
  protectedBlocks: ["{{OUTPOST_INBOUNDS}}", "{{OUTPOST_API}}"],
  validateParsed(parsed) {
    const errors: string[] = [];
    const value = parsed as Record<string, unknown>;
    if (value.inbounds !== "{{OUTPOST_INBOUNDS}}") {
      errors.push("Системный блок inbounds нельзя изменить");
    }
    if (value.services !== "{{OUTPOST_API}}") {
      errors.push("Системный блок локального API нельзя изменить");
    }
    if (nestedValue(parsed, "experimental", "clash_api") || nestedValue(parsed, "experimental", "v2ray_api") !== undefined || Array.isArray(value.endpoints)) {
      errors.push("Дополнительные входящие интерфейсы запрещены");
    }
    const logOutput = nestedValue(parsed, "log", "output");
    if (logOutput !== undefined && logOutput !== "") {
      errors.push("Файловый журнал log.output запрещён по соображениям безопасности");
    }
    const cacheFilePath = nestedValue(parsed, "experimental", "cache_file", "path");
    if (cacheFilePath !== undefined && cacheFilePath !== "") {
      errors.push("Локальный путь experimental.cache_file.path запрещён по соображениям безопасности");
    }
    for (const ruleSet of nestedArray(parsed, "route", "rule_set")) {
      if (!ruleSet || typeof ruleSet !== "object" || Array.isArray(ruleSet)) continue;
      const entry = ruleSet as Record<string, unknown>;
      const type = typeof entry.type === "string" ? entry.type.trim().toLowerCase() : undefined;
      if (type === "local" || entry.path !== undefined) {
        errors.push("Локальный набор правил route.rule_set запрещён по соображениям безопасности");
      }
      if ((type === "remote" || entry.url !== undefined) && (typeof entry.url !== "string" || !isPublicHttpsUrl(entry.url))) {
        errors.push("URL удалённого набора правил route.rule_set должен быть публичным https:// адресом без учётных данных");
      }
    }
    const routeRules = nestedArray(parsed, "route", "rules");
    const firstNonSystemIndex = routeRules.findIndex((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return true;
      const action = (item as Record<string, unknown>).action;
      return action !== "reject" && action !== "sniff" && action !== "resolve";
    });
    const privateIndex = routeRules.findIndex((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return false;
      const rule = item as Record<string, unknown>;
      const allowed = ["ip_is_private", "action", "method", "no_drop"];
      return rule.ip_is_private === true
        && rule.action === "reject"
        && Object.keys(rule).every((key) => allowed.includes(key));
    });
    if (privateIndex < 0) {
      errors.push("Системное правило блокировки локальных сетей нельзя удалить");
    } else if (firstNonSystemIndex >= 0 && firstNonSystemIndex < privateIndex) {
      errors.push("Системное правило блокировки локальных сетей должно идти до разрешающих правил");
    }
    const udpIndex = routeRules.findIndex((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return false;
      const rule = item as Record<string, unknown>;
      const allowed = ["network", "port", "action", "method", "no_drop"];
      return rule.network === "udp"
        && rule.port === 443
        && rule.action === "reject"
        && Object.keys(rule).every((key) => allowed.includes(key));
    });
    if (udpIndex < 0) {
      errors.push("Системное правило блокировки UDP/443 нельзя удалить");
    } else if (firstNonSystemIndex >= 0 && firstNonSystemIndex < udpIndex) {
      errors.push("Системное правило блокировки UDP/443 должно идти до разрешающих правил");
    }
    return errors;
  },
  render(template, credentials, methods) {
    assertValidTemplate("sing-box", template);
    const profile = parseEngineTemplate("sing-box", template) as Record<string, unknown>;
    profile.inbounds = singBoxInbounds(methods, credentials);
    profile.services = [{
      type: "api",
      tag: "outpost-telemetry",
      listen: "127.0.0.1",
      listen_port: Number(engineApi["sing-box"].split(":")[1]),
      secret: engineApiSecret("sing-box"),
    }];
    return JSON.stringify(profile, null, 2);
  },
};

export const engineDrivers: Record<EngineId, EngineDriver> = {
  hysteria: hysteriaDriver,
  xray: xrayDriver,
  amneziawg: amneziaWgDriver,
  mihomo: mihomoDriver,
  "sing-box": singBoxDriver,
};

export function validateEngineTemplate(engine: EngineId, template: string) {
  const driver = engineDrivers[engine];
  const errors = driver.protectedBlocks
    .filter((block) => countOccurrences(template, block) !== 1)
    .map((block) => `Защищённый блок ${block} должен встречаться ровно один раз`);
  try {
    const nonce = createYamlPlaceholderNonce();
    const parsed = parseEngineTemplate(engine, template, nonce);
    errors.push(...driver.validateParsed(parsed, nonce));
  } catch (error) {
    errors.push(`Не удалось разобрать шаблон: ${error instanceof Error ? error.message : String(error)}`);
  }
  return {
    valid: errors.length === 0,
    errors,
  };
}

export function renderEngineConfig(
  engine: EngineId,
  template: string,
  credentials: ConnectionCredential[] = [],
  methods: readonly ConnectionMethod[] = defaultMethods([engine], { xhttp: config.xhttpPath, grpc: config.grpcService }),
): string {
  return engineDrivers[engine].render(template, credentials, methods);
}

function assertValidTemplate(engine: EngineId, template: string) {
  const result = validateEngineTemplate(engine, template);
  if (!result.valid) throw new Error(result.errors.join("; "));
}

function countOccurrences(text: string, needle: string) {
  return text.split(needle).length - 1;
}

function nestedValue(value: unknown, ...path: string[]): unknown {
  let current = value;
  for (const key of path) {
    if (!current || typeof current !== "object" || Array.isArray(current)) return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

function nestedArray(value: unknown, ...path: string[]): unknown[] {
  const current = nestedValue(value, ...path);
  return Array.isArray(current) ? current : [];
}

function matches(value: unknown, expected: Record<string, unknown>) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
    && Object.entries(expected).every(([key, entry]) => (value as Record<string, unknown>)[key] === entry);
}

const requiredPrivateCidrs = [
  "0.0.0.0/8",
  "127.0.0.0/8",
  "10.0.0.0/8",
  "172.16.0.0/12",
  "192.168.0.0/16",
  "169.254.0.0/16",
  "100.64.0.0/10",
  "::/128",
  "::1/128",
  "fc00::/7",
  "fe80::/10",
];

function normalizeAclRule(rule: string) {
  return rule.trim().toLowerCase().replace(/\s+/g, "");
}
