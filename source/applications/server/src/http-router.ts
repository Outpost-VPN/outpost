import type { Locale } from "@outpost/shared/i18n";
import { ServiceError } from "@outpost/core/errors";
import { readJsonBody } from "./http-body";

export type Owner = { id: string; timezone: string; language: Locale; scopes?: string[] };

export type RequestContext = {
  request: Request;
  url: URL;
  params: Record<string, string>;
  owner: Owner | null;
  language: Locale;
  json<T = unknown>(options?: { allowEmpty?: boolean }): Promise<T>;
};

export type RouteHandler = (context: RequestContext) => Response | Promise<Response>;

export type RouteAccess =
  | "public"
  | "owner"
  | {
      scope: string;
      strict?: boolean;
    };

export type RegisteredRoute = {
  method: string;
  pattern: URLPattern;
  access: RouteAccess;
  handler: RouteHandler;
};

export class HttpRouter {
  private readonly routes: RegisteredRoute[] = [];

  register(method: string, path: string, access: RouteAccess, handler: RouteHandler) {
    this.routes.push({
      method,
      pattern: new URLPattern({ pathname: path }),
      access,
      handler,
    });
  }

  get(path: string, access: RouteAccess, handler: RouteHandler) {
    this.register("GET", path, access, handler);
  }

  head(path: string, access: RouteAccess, handler: RouteHandler) {
    this.register("HEAD", path, access, handler);
  }

  post(path: string, access: RouteAccess, handler: RouteHandler) {
    this.register("POST", path, access, handler);
  }

  put(path: string, access: RouteAccess, handler: RouteHandler) {
    this.register("PUT", path, access, handler);
  }

  patch(path: string, access: RouteAccess, handler: RouteHandler) {
    this.register("PATCH", path, access, handler);
  }

  delete(path: string, access: RouteAccess, handler: RouteHandler) {
    this.register("DELETE", path, access, handler);
  }

  allowedMethods(url: URL): string[] {
    const methods = new Set<string>();
    for (const candidate of this.routes) {
      if (candidate.pattern.test(url)) methods.add(candidate.method);
    }
    return [...methods];
  }

  match(method: string, url: URL): { route: RegisteredRoute; params: Record<string, string> } | null {
    const route = this.routes.find((candidate) => candidate.method === method && candidate.pattern.test(url));
    if (!route) return null;
    const matched = route.pattern.exec(url);
    const params = Object.fromEntries(
      Object.entries(matched?.pathname.groups ?? {}).map(([key, value]) => {
        try {
          return [key, value === undefined ? "" : decodeURIComponent(value)];
        } catch (error) {
          if (error instanceof URIError) {
            throw new ServiceError(400, "Некорректный путь", undefined, "request.invalid_path");
          }
          throw error;
        }
      }),
    );
    return { route, params };
  }
}

export function enforceRouteAccess(method: string, access: RouteAccess, owner: Owner | null) {
  if (access === "public") return;
  if (!owner) {
    throw new ServiceError(401, "Сессия истекла — войдите снова", undefined, "auth.session_expired");
  }
  if (access === "owner") {
    if (owner.scopes) {
      throw new ServiceError(403, "Действие доступно только владельцу панели", undefined, "auth.owner_required");
    }
    return;
  }
  if (!owner.scopes) return;
  if (!hasScope(method, owner.scopes, access.scope, access.strict)) {
    throw new ServiceError(403, "API token не имеет нужного scope", undefined, "auth.insufficient_scope");
  }
}

function hasScope(method: string, scopes: string[], required: string, strict = false): boolean {
  if (scopes.includes("*")) return true;
  if (scopes.includes(required)) return true;
  if (strict) return false;
  const isRead = method === "GET" || method === "HEAD";
  return (isRead && scopes.includes("read")) || (!isRead && scopes.includes("write"));
}

export function requireApiScope(ctx: RequestContext, scope: string) {
  if (ctx.owner?.scopes && !ctx.owner.scopes.includes("*") && !ctx.owner.scopes.includes(scope)) {
    throw new ServiceError(403, "API token не имеет нужного scope", undefined, "auth.insufficient_scope");
  }
}

export function actor(ctx: RequestContext) {
  return ctx.owner?.id ?? "anonymous";
}

export function json(value: unknown, status = 200, headers?: HeadersInit) {
  const merged = new Headers(headers);
  if (!merged.has("cache-control")) merged.set("cache-control", "no-store");
  return Response.json(value, { status, headers: merged });
}

export function empty() {
  return new Response(null, { status: 204 });
}

export function cookie(request: Request, name: string) {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) {
      try {
        return decodeURIComponent(rest.join("="));
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

export function queryOptions(url: URL, names: string[]) {
  return Object.fromEntries(
    names.flatMap((name) => {
      const value = url.searchParams.get(name);
      if (value === null) return [];
      const parsed =
        ["before", "limit", "maxPoints"].includes(name)
          ? Number(value)
          : name === "includeSeries" && ["true", "false"].includes(value)
            ? value === "true"
            : value;
      return [[name, parsed]];
    }),
  );
}

export async function contentResponse(
  request: Request,
  body: string,
  contentType: string,
  head = false,
  extra: HeadersInit = {},
) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body));
  const tag = `"${Buffer.from(digest).toString("base64url")}"`;
  const headers = new Headers(extra);
  headers.set("content-type", contentType);
  headers.set("cache-control", "private, no-cache");
  headers.set("etag", tag);
  if (matchesIfNoneMatch(request.headers.get("if-none-match"), tag)) {
    return new Response(null, { status: 304, headers });
  }
  headers.set("content-length", String(Buffer.byteLength(body)));
  return new Response(head ? null : body, { headers });
}

function matchesIfNoneMatch(header: string | null, tag: string) {
  if (!header) return false;
  return header.split(",").some((raw) => {
    const candidate = raw.trim();
    return candidate === "*" || candidate.replace(/^W\//, "") === tag;
  });
}

export function requireObjectBody<T extends Record<string, unknown> = Record<string, unknown>>(value: unknown): T {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ServiceError(400, "Ожидался корректный JSON", undefined, "request.invalid_json");
  }
  return value as T;
}

export function createRequestContext(
  request: Request,
  url: URL,
  params: Record<string, string>,
  owner: Owner | null,
  language: Locale,
): RequestContext {
  return {
    request,
    url,
    params,
    owner,
    language,
    json: <T>(options?: { allowEmpty?: boolean }) => readJsonBody<T>(request, options),
  };
}
