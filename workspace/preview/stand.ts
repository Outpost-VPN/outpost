import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, normalize, resolve, sep } from "node:path";

const root = resolve(import.meta.dir, "../..");
const panelDist = resolve(root, "workspace/releases/builds/panel");
const websiteDist = resolve(root, "workspace/releases/builds/website");

if (!existsSync(join(panelDist, "app.js")) || !existsSync(join(websiteDist, "index.html"))) {
  const buildProc = Bun.spawn(["bun", resolve(root, "workspace/actions/build.ts")], {
    cwd: root,
    stdout: "inherit",
    stderr: "inherit",
  });
  const buildExit = await buildProc.exited;
  if (buildExit !== 0) process.exit(buildExit);
}

const port = Number(process.env.OUTPOST_STAND_PORT ?? 4329);
const demoDataDir = resolve(process.env.OUTPOST_PREVIEW_DATA_DIR ?? join(tmpdir(), "outpost-preview-stand"));

process.env.OUTPOST_DEMO = "1";
process.env.OUTPOST_DATA_DIR = demoDataDir;
process.env.OUTPOST_WEB_ROOT = panelDist;
process.env.OUTPOST_LISTEN = `127.0.0.1:${port}`;
process.env.OUTPOST_DOMAIN = "127.0.0.1";
process.env.OUTPOST_ORIGIN = `http://127.0.0.1:${port}`;

const { OutpostDatabase } = await import("@outpost/core/db/database");
const { version } = await import("@outpost/core/version");
const { HttpApplication } = await import("@outpost/server/http");
const { seedDemo } = await import("@outpost/core/demo");
const { RulesDatabase } = await import("../../source/applications/rules-server/src/db");
const { RulesAuth } = await import("../../source/applications/rules-server/src/auth");
const { RulesStore } = await import("../../source/applications/rules-server/src/rules");
const { seedRulesDemo } = await import("../../source/applications/rules-server/src/demo");
const { createRulesHandler } = await import("../../source/applications/rules-server/src/server");

const db = new OutpostDatabase();
const app = new HttpApplication(db);
await seedDemo(app);
await app.monitoring.resources.sample();
void app.collectMonitoring();

const rulesDb = new RulesDatabase(join(demoDataDir, "rules.sqlite"));
const rulesAuth = new RulesAuth(rulesDb, {
  rpName: "Outpost Rules",
  rpID: "127.0.0.1",
  origin: `http://127.0.0.1:${port}`,
  basePath: "/rules",
});
const rulesStore = new RulesStore(rulesDb);
seedRulesDemo(rulesDb, rulesAuth, rulesStore);
const handleRules = createRulesHandler(rulesAuth, rulesStore, {
  origin: `http://127.0.0.1:${port}`,
  basePath: "/rules",
  demo: true,
  version,
});

const mime: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".sh": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".webp": "image/webp",
  ".xml": "application/xml; charset=utf-8",
};

function isPanelPath(pathname: string): boolean {
  return (
    pathname === "/admin" ||
    pathname.startsWith("/admin/") ||
    pathname.startsWith("/api/") ||
    pathname === "/app.js" ||
    pathname.startsWith("/chunk-") ||
    pathname === "/catalog.js" ||
    pathname === "/brand.css" ||
    pathname === "/client-compatibility.css" ||
    pathname === "/readyz" ||
    pathname === "/healthz" ||
    pathname.startsWith("/vendor/") ||
    pathname === "/brand-mark.png" ||
    pathname.startsWith("/assets/apps/") ||
    pathname.startsWith("/assets/avatars/") ||
    pathname.startsWith("/assets/devices/") ||
    pathname.startsWith("/assets/engines/") ||
    pathname.startsWith("/rulesets/") ||
    pathname.startsWith("/s/")
  );
}

interface RedirectRule {
  from: string;
  to: string;
  status: number;
  splat: boolean;
  prefix: string;
}

async function loadRedirects(rootDir: string): Promise<RedirectRule[]> {
  const file = Bun.file(join(rootDir, "_redirects"));
  if (!(await file.exists())) return [];
  const text = await file.text();
  const rules: RedirectRule[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const [from, to, rawStatus] = line.split(/\s+/);
    const status = rawStatus ? Number(rawStatus) : 302;
    if (!from || !to || !Number.isInteger(status) || status < 300 || status >= 400) continue;
    const splat = from.endsWith("/*");
    rules.push({ from, to, status, splat, prefix: splat ? from.slice(0, -1) : from });
  }
  return rules;
}

function matchRedirect(rules: RedirectRule[], pathname: string, search: string): Response | null {
  for (const rule of rules) {
    if (rule.splat) {
      if (pathname.startsWith(rule.prefix)) {
        const target = rule.to.replace(":splat", pathname.slice(rule.prefix.length));
        const safeTarget = target.startsWith("/") ? `/${target.replace(/^\/+/, "")}` : `/${target}`;
        return new Response(null, { status: rule.status, headers: { location: `${safeTarget}${search}` } });
      }
    } else if (pathname === rule.from) {
      return new Response(null, { status: rule.status, headers: { location: `${rule.to}${search}` } });
    }
  }
  return null;
}

const redirects = await loadRedirects(websiteDist);

const server = Bun.serve({
  hostname: "127.0.0.1",
  port,
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/rules" || url.pathname.startsWith("/rules/")) {
      return handleRules(request);
    }
    if (isPanelPath(url.pathname)) {
      return app.fetch(request);
    }
    const redirect = matchRedirect(redirects, url.pathname, url.search);
    if (redirect) return redirect;

    let decoded: string;
    try {
      decoded = decodeURIComponent(url.pathname);
    } catch {
      return new Response("Bad Request", { status: 400 });
    }
    const requested = decoded.endsWith("/") ? `${decoded}index.html` : decoded;
    const relative = normalize(requested).replace(/^[/\\]+/, "");
    let filePath = join(websiteDist, relative);
    const prefix = websiteDist.endsWith(sep) ? websiteDist : websiteDist + sep;
    if (filePath !== websiteDist && !filePath.startsWith(prefix)) return new Response("Forbidden", { status: 403 });
    let file = Bun.file(filePath);
    if (!(await file.exists()) && !extname(filePath)) {
      filePath = join(filePath, "index.html");
      file = Bun.file(filePath);
    }
    if (!(await file.exists())) {
      return new Response(Bun.file(join(websiteDist, "404.html")), {
        status: 404,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
    return new Response(file, {
      headers: { "content-type": mime[extname(filePath)] ?? "application/octet-stream" },
    });
  },
});

console.log(`Outpost Preview Stand ready at ${server.url}`);

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => {
    server.stop(true);
    rulesDb.close();
    db.close();
    process.exit(0);
  });
}
