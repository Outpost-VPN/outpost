import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { loadWebsiteRedirects, matchWebsiteRedirect, serveWebsiteStatic } from "../actions/website-dev.ts";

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
process.env.OUTPOST_SETUP = "0";
process.env.OUTPOST_ADMIN_PATH = "/admin";
process.env.OUTPOST_ENV = "development";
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

const redirects = await loadWebsiteRedirects(websiteDist);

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
    const redirect = matchWebsiteRedirect(redirects, url.pathname, url.search);
    if (redirect) return redirect;
    return serveWebsiteStatic(websiteDist, url.pathname);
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
