import { z } from "zod";

export const avatarSchema = z.string().regex(/^avatar-(?:person|group|current|[1-9]|[1-9]\d|1\d\d|2[01]\d)$/);

export type ApiOptions = {
  url: string;
  token?: string;
  timeoutMs?: number;
};

export class OutpostApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
    readonly details?: unknown,
    readonly requestId?: string,
  ) {
    super(`Outpost API ${status}: ${message}`);
    this.name = "OutpostApiError";
  }
}

export class OutpostApi {
  constructor(
    private options: ApiOptions,
    private fetcher: (request: Request) => Promise<Response> = fetch,
  ) {}

  async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers = new Headers({ accept: "application/json" });
    if (body !== undefined) headers.set("content-type", "application/json");
    if (this.options.token) headers.set("authorization", `Bearer ${this.options.token}`);
    const base = new URL(ensureSlash(this.options.url));
    const relativePath = base.pathname !== "/" ? path.replace(/^\/+/, "") : path;
    const response = await this.fetcher(new Request(new URL(relativePath, base), {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      ...(this.options.timeoutMs ? {signal: AbortSignal.timeout(this.options.timeoutMs)} : {}),
    }));
    const text = await response.text();
    const payload = text ? safeJson(text) : null;
    if (!response.ok) {
      const info = errorInfo(payload, text, response.statusText);
      throw new OutpostApiError(response.status, info.message, info.code, info.details, info.requestId);
    }
    return payload as T;
  }

  get<T>(path: string) { return this.request<T>("GET", path); }
  post<T>(path: string, body: unknown = {}) { return this.request<T>("POST", path, body); }
  put<T>(path: string, body: unknown) { return this.request<T>("PUT", path, body); }
  patch<T>(path: string, body: unknown) { return this.request<T>("PATCH", path, body); }
  delete<T>(path: string) { return this.request<T>("DELETE", path); }
}

function ensureSlash(value: string) {
  return value.endsWith("/") ? value : `${value}/`;
}

function safeJson(value: string): unknown {
  try { return JSON.parse(value); } catch { return value; }
}

function errorInfo(payload: unknown, text: string, statusText: string) {
  if (payload && typeof payload === "object") {
    const body = payload as {
      message?: unknown;
      code?: unknown;
      details?: unknown;
      requestId?: unknown;
      error?: { message?: unknown; code?: unknown; details?: unknown; requestId?: unknown };
    };
    const nested = body.error && typeof body.error === "object" ? body.error : undefined;
    const message = (typeof body.message === "string" && body.message)
      || (typeof nested?.message === "string" && nested.message)
      || text
      || statusText;
    const code = typeof body.code === "string" ? body.code : typeof nested?.code === "string" ? nested.code : undefined;
    const details = body.details !== undefined ? body.details : nested?.details;
    const requestId = typeof body.requestId === "string" ? body.requestId : typeof nested?.requestId === "string" ? nested.requestId : undefined;
    return { message, code, details, requestId };
  }
  return { message: text || statusText };
}
