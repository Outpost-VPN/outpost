import { realpathSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import { metadata, type Locale } from "@outpost/shared/i18n";
import { config } from "@outpost/core/config";
import { ServiceError } from "@outpost/core/errors";
import { json } from "./http-router";
import { languageCookie } from "@outpost/core/i18n";

export async function staticResponse(request: Request, url: URL, language: Locale): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", { status: 405, headers: { allow: "GET, HEAD" } });
  }
  const surface = request.headers.get("x-outpost-surface") === "setup" ? "setup" : "admin";
  if (
    url.pathname === "/setup" ||
    url.pathname.startsWith("/setup/") ||
    url.pathname === `${config.adminPath}/setup` ||
    url.pathname.startsWith(`${config.adminPath}/setup/`)
  ) {
    return new Response("Not found", { status: 404 });
  }
  if (url.pathname === "/") {
    return surface === "setup"
      ? indexResponse(`${config.webRoot}/index.html`, language, surface)
      : coverPage(language);
  }
  if (url.pathname === config.adminPath) {
    return Response.redirect(`${config.origin}${config.adminPath}/${url.search}`, 302);
  }
  if (url.pathname.startsWith(`${config.adminPath}/`)) {
    return indexResponse(`${config.webRoot}/index.html`, language, "admin");
  }
  let safePath: string;
  try {
    safePath = decodeURIComponent(url.pathname).replace(/^\/+/, "");
  } catch {
    throw new ServiceError(400, "Некорректный путь", undefined, "request.invalid_path");
  }
  if (safePath.includes("\0") || safePath.includes("..")) {
    throw new ServiceError(400, "Некорректный путь", undefined, "request.invalid_path");
  }
  const webRoot = resolve(config.webRoot);
  const target = resolve(webRoot, safePath);
  if (target !== webRoot && !target.startsWith(`${webRoot}${sep}`)) {
    throw new ServiceError(400, "Некорректный путь", undefined, "request.invalid_path");
  }
  if (relative(webRoot, target).toLowerCase() === "index.html") {
    return new Response("Not found", { status: 404 });
  }
  const file = Bun.file(target);
  if (await file.exists()) {
    let realRoot: string;
    let realTarget: string;
    try {
      realRoot = realpathSync(webRoot);
      realTarget = realpathSync(target);
    } catch {
      return new Response("Not found", { status: 404 });
    }
    if (realTarget !== realRoot && !realTarget.startsWith(`${realRoot}${sep}`)) {
      throw new ServiceError(400, "Некорректный путь", undefined, "request.invalid_path");
    }
    if (relative(realRoot, realTarget).toLowerCase() === "index.html") {
      return new Response("Not found", { status: 404 });
    }
    const versioned = url.searchParams.get("v") === config.version;
    const cache = config.production && versioned ? "public, max-age=31536000, immutable" : "no-cache";
    return new Response(Bun.file(realTarget), { headers: { "cache-control": cache } });
  }
  return new Response("Not found", { status: 404 });
}

export function secureResponse(response: Response, requestId: string, language: Locale, persistLanguage = false) {
  const headers = new Headers(response.headers);
  headers.set("x-request-id", requestId);
  headers.set("content-language", language);
  if (persistLanguage) headers.append("set-cookie", languageCookie(language));
  headers.set("x-content-type-options", "nosniff");
  headers.set("x-frame-options", "DENY");
  headers.set("referrer-policy", "no-referrer");
  headers.set("permissions-policy", "camera=(), microphone=(), geolocation=()");
  // Imba emits component CSS into runtime <style> elements. Scripts remain external-only.
  headers.set(
    "content-security-policy",
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'",
  );
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export function sessionResponse(session: { token: string; expiresAt: string }) {
  return json({ ok: true, expiresAt: session.expiresAt }, 200, {
    "set-cookie": sessionCookie(session.token, session.expiresAt),
  });
}

export function expiredSessionCookie() {
  const secure = config.origin.startsWith("https://") ? "; Secure" : "";
  return `outpost_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure}`;
}

function sessionCookie(token: string, expiresAt: string) {
  const secure = config.origin.startsWith("https://") ? "; Secure" : "";
  return `outpost_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Strict; Expires=${new Date(expiresAt).toUTCString()}${secure}`;
}

export function canonicalDemoUrl(request: Request, url: URL) {
  if (!config.demo || request.method !== "GET" || url.hostname !== "127.0.0.1" || config.domain === "127.0.0.1") {
    return null;
  }
  const isAdminPage = url.pathname === config.adminPath || url.pathname.startsWith(`${config.adminPath}/`);
  if (!isAdminPage || !request.headers.get("accept")?.includes("text/html")) return null;
  const target = new URL(url);
  target.hostname = "localhost";
  return target;
}

async function indexResponse(path: string, language: Locale, surface: "admin" | "setup") {
  const file = Bun.file(path);
  if (!(await file.exists())) return new Response("Frontend is not built", { status: 503 });
  const meta = metadata(language);
  const html = (await file.text())
    .replaceAll("__OUTPOST_VERSION__", encodeURIComponent(config.version))
    .replaceAll("__OUTPOST_SURFACE__", surface)
    .replace(/<html[^>]*>/, `<html lang="${language}" dir="${meta.direction}">`);
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-cache",
    },
  });
}

function coverPage(language: Locale) {
  const meta = metadata(language);
  const copy =
    language === "ru"
      ? { title: "Сервис", status: "Сервис работает" }
      : language === "zh-CN"
        ? { title: "服务", status: "服务正在运行" }
        : language === "fa"
          ? { title: "سرویس", status: "سرویس در حال اجرا است" }
          : { title: "Service", status: "Service is running" };
  const labels: Record<Locale, string> = { ru: "Русский", en: "English", "zh-CN": "简体中文", fa: "فارسی" };
  const switcher = (["ru", "en", "zh-CN", "fa"] as Locale[])
    .map(
      (item) =>
        `<a href="/?lang=${encodeURIComponent(item)}" lang="${item}"${item === language ? ' aria-current="true"' : ""}>${labels[item]}</a>`,
    )
    .join("");
  return new Response(
    `<!doctype html><html lang="${language}" dir="${meta.direction}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${copy.title}</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:16px system-ui;color:#344054;background:#f7f9fc}.box{text-align:center}.dot{width:10px;height:10px;border-radius:50%;background:#16a34a;display:inline-block;margin-inline-end:8px}nav{position:fixed;inset-block-start:18px;inset-inline-end:22px;display:flex;gap:4px;direction:ltr}nav a{padding:6px 8px;border-radius:7px;color:#667085;font-size:12px;text-decoration:none}nav a[aria-current=true]{background:#e8f0ff;color:#075bea;font-weight:700}</style></head><body><nav aria-label="Language">${switcher}</nav><div class="box"><p><span class="dot"></span>${copy.status}</p></div></body></html>`,
    { headers: { "content-type": "text/html; charset=utf-8" } },
  );
}
