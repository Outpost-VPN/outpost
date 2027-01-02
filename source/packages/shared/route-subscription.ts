import { z } from "zod";

export const routeActions = ["DIRECT", "PROXY", "BLOCK"] as const;
export const routeMatchers = ["DOMAIN", "SUFFIX", "IP_CIDR", "GEOSITE", "GEOIP"] as const;
export type RouteRuleMatcher = (typeof routeMatchers)[number] | "DOMAIN_KEYWORD" | "DOMAIN_REGEX";

export const localNetworks: readonly string[] = ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"];
const dnsLabel = String.raw`[\p{L}0-9](?:[\p{L}0-9-]{0,61}[\p{L}0-9])?`;
export const domainPattern = new RegExp(`^${dnsLabel}(?:\\.${dnsLabel})+$`, "u");
export const suffixPattern = new RegExp(`^${dnsLabel}(?:\\.${dnsLabel})*$`, "u");
export const geoCodePattern = /^[a-z0-9_@.!+-]{1,80}$/;

export type RouteRuleValidationCode =
  | "cidr_invalid"
  | "domain_invalid"
  | "suffix_invalid"
  | "geo_invalid"
  | "keyword_invalid"
  | "regex_invalid";

export class RouteRuleValidationError extends Error {
  constructor(readonly code: RouteRuleValidationCode, message: string) {
    super(message);
    this.name = "RouteRuleValidationError";
  }
}

export function normalizeRouteRuleValue(matcher: string, raw: string): string {
  if (matcher === "DOMAIN_REGEX") return raw.trim();
  let value = raw.trim().toLowerCase();
  if (matcher === "SUFFIX" && value !== "*") value = value.replace(/^\./, "");
  if (matcher === "IP_CIDR" && value.includes(":")) return canonicalizeIpv6Cidr(value);
  return value;
}

export function validateRouteRuleValue(matcher: RouteRuleMatcher, raw: string): string {
  const value = normalizeRouteRuleValue(matcher, raw);
  if (matcher === "IP_CIDR") {
    if (!value.includes("/")) {
      if (parseIpv4Tail(value)) return `${value}/32`;
      if (canonicalizeIpv6(value)) return `${value}/128`;
      throw new RouteRuleValidationError(
        "cidr_invalid",
        "Укажите IP-адрес или CIDR, например 192.0.2.1 или 2001:db8::/32",
      );
    }
    const [address, rawPrefix, extra] = value.split("/");
    const family = address ? (parseIpv4Tail(address) ? 4 : canonicalizeIpv6(address) ? 6 : 0) : 0;
    const prefix = Number(rawPrefix);
    if (
      extra !== undefined
      || !family
      || rawPrefix === undefined
      || !/^\d{1,3}$/.test(rawPrefix)
      || rawPrefix !== String(prefix)
      || !Number.isInteger(prefix)
      || prefix < 0
      || prefix > (family === 4 ? 32 : 128)
    ) {
      throw new RouteRuleValidationError(
        "cidr_invalid",
        "Укажите IP-адрес или CIDR, например 192.0.2.1 или 2001:db8::/32",
      );
    }
    return value;
  }
  if (matcher === "DOMAIN" && !domainPattern.test(value)) {
    throw new RouteRuleValidationError("domain_invalid", "Укажите полный домен, например example.com");
  }
  if (matcher === "SUFFIX" && value !== "*" && !suffixPattern.test(value)) {
    throw new RouteRuleValidationError("suffix_invalid", "Укажите доменный суффикс, например example.com или ru");
  }
  if ((matcher === "GEOSITE" || matcher === "GEOIP") && !geoCodePattern.test(value)) {
    throw new RouteRuleValidationError(
      "geo_invalid",
      "Укажите код GeoSite/GeoIP без префикса, например google или ru",
    );
  }
  if (matcher === "DOMAIN_KEYWORD" && (!value || value.length > 255 || /[\0\r\n]/.test(value))) {
    throw new RouteRuleValidationError("keyword_invalid", "Укажите непустое ключевое слово домена без переводов строк");
  }
  if (matcher === "DOMAIN_REGEX") {
    if (!value || value.length > 255 || /[\0\r\n]/.test(value)) {
      throw new RouteRuleValidationError("regex_invalid", "Укажите корректное регулярное выражение для домена");
    }
    try {
      new RegExp(value);
    } catch {
      throw new RouteRuleValidationError("regex_invalid", "Укажите корректное регулярное выражение для домена");
    }
  }
  return value;
}

function canonicalizeIpv6Cidr(value: string): string {
  const slashIndex = value.indexOf("/");
  if (slashIndex === -1) return canonicalizeIpv6(value) ?? value;
  const addr = value.slice(0, slashIndex);
  const prefix = value.slice(slashIndex + 1);
  if (prefix.includes("/")) return value;
  const canonical = canonicalizeIpv6(addr);
  return canonical ? `${canonical}/${prefix}` : value;
}

function parseIpv4Tail(part: string): [number, number] | null {
  const octets = part.split(".");
  if (octets.length !== 4) return null;
  const nums: number[] = [];
  for (const octet of octets) {
    if (!/^(?:0|[1-9]\d{0,2})$/.test(octet)) return null;
    const n = Number(octet);
    if (n > 255) return null;
    nums.push(n);
  }
  return [(nums[0]! << 8) | nums[1]!, (nums[2]! << 8) | nums[3]!];
}

function parseIpv6Groups(raw: string): number[] | null {
  if (!raw || raw.includes("%")) return null;
  const halves = raw.split("::");
  if (halves.length > 2) return null;
  const parseSide = (side: string, allowIpv4: boolean): number[] | null => {
    if (!side) return [];
    const parts = side.split(":");
    const groups: number[] = [];
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]!;
      if (!part) return null;
      if (allowIpv4 && i === parts.length - 1 && part.includes(".")) {
        const tail = parseIpv4Tail(part);
        if (!tail) return null;
        groups.push(tail[0], tail[1]);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(part)) return null;
        groups.push(parseInt(part, 16));
      }
    }
    return groups;
  };
  if (halves.length === 1) {
    const groups = parseSide(halves[0]!, true);
    return groups && groups.length === 8 ? groups : null;
  }
  const left = parseSide(halves[0]!, false);
  const right = parseSide(halves[1]!, true);
  if (!left || !right || left.length + right.length >= 8) return null;
  const zeros = new Array<number>(8 - left.length - right.length).fill(0);
  return [...left, ...zeros, ...right];
}

// RFC 5952 canonical compressed IPv6 representation.
function canonicalizeIpv6(raw: string): string | null {
  const groups = parseIpv6Groups(raw);
  if (!groups) return null;
  let bestStart = -1;
  let bestLen = 0;
  let runStart = -1;
  let runLen = 0;
  for (let i = 0; i < 8; i++) {
    if (groups[i] === 0) {
      if (runStart === -1) runStart = i;
      runLen++;
      if (runLen > bestLen) {
        bestStart = runStart;
        bestLen = runLen;
      }
    } else {
      runStart = -1;
      runLen = 0;
    }
  }
  if (bestLen < 2) return groups.map((g) => g.toString(16)).join(":");
  const left = groups.slice(0, bestStart).map((g) => g.toString(16)).join(":");
  const right = groups.slice(bestStart + bestLen).map((g) => g.toString(16)).join(":");
  return `${left}::${right}`;
}

export function routeRuleIdentity(rule: { matcher: string; value: string }): string {
  return `${rule.matcher}\u0000${normalizeRouteRuleValue(rule.matcher, rule.value)}`;
}

export function isSystemRouteRule(matcher: string, value: string): boolean {
  const normalized = normalizeRouteRuleValue(matcher, value);
  return (matcher === "SUFFIX" && normalized === "*") || (matcher === "IP_CIDR" && localNetworks.includes(normalized));
}

export const routeRuleActionSchema = z.enum(routeActions);
export const routeRuleMatcherSchema = z.enum(routeMatchers);

export const feedRouteRuleSchema = z.object({
  action: routeRuleActionSchema,
  matcher: routeRuleMatcherSchema,
  value: z.string().trim().min(1).max(255),
  enabled: z.boolean().default(true),
});

export type FeedRouteRule = z.infer<typeof feedRouteRuleSchema>;

export const routeFeedSchema = z.object({
  version: z.number().int().min(1),
  publishedAt: z.string().min(1).max(80),
  rules: z.array(feedRouteRuleSchema).max(10_000),
});

export type RouteFeed = z.infer<typeof routeFeedSchema>;

export function isValidSubscriptionUrl(value: string, options?: { allowLocal?: boolean }): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  const allowLocal = options?.allowLocal ?? true;
  try {
    const parsed = new URL(trimmed);
    if (parsed.username || parsed.password || parsed.hash) return false;
    const host = parsed.hostname.replace(/^\[|\]$/g, "").replace(/\.+$/, "").toLowerCase();
    const isLocal = host === "127.0.0.1" || host === "localhost" || host === "::1";
    if (parsed.protocol === "https:") return allowLocal || !isLocal;
    return parsed.protocol === "http:" && allowLocal && isLocal;
  } catch {
    return false;
  }
}

export const routeSubscriptionConfigSchema = z.object({
  enabled: z.boolean(),
  url: z.string().trim().max(512).refine(isValidSubscriptionUrl, "Use an HTTPS feed URL without credentials"),
  token: z.string().trim().max(512).optional(),
  intervalMinutes: z.number().int().min(5).max(1440).default(30),
}).refine((value) => !value.enabled || Boolean(value.url), {
  message: "Feed URL is required when subscription is enabled",
  path: ["url"],
});

export type RouteSubscriptionConfigInput = z.infer<typeof routeSubscriptionConfigSchema>;

export type RouteSubscriptionStatus = "idle" | "ready" | "error";

export interface RouteSubscriptionSummary {
  enabled: boolean;
  url: string;
  hasToken: boolean;
  intervalMinutes: number;
  status: RouteSubscriptionStatus;
  remoteVersion: number | null;
  remotePublishedAt: string | null;
  checkedAt: string | null;
  updatedAt: string | null;
  lastError: string | null;
  rulesCount: number;
  appliedCount: number;
  overriddenCount: number;
}
