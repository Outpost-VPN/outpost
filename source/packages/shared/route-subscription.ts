import { z } from "zod";

export const routeActions = ["DIRECT", "PROXY", "BLOCK"] as const;
export const routeMatchers = ["DOMAIN", "SUFFIX", "IP_CIDR", "GEOSITE", "GEOIP"] as const;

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

export function isValidSubscriptionUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    if (parsed.username || parsed.password || parsed.hash) return false;
    if (parsed.protocol === "https:") return true;
    return parsed.protocol === "http:" && (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost");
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
