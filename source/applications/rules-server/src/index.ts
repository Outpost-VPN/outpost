import pkg from "../package.json";
import { normalizeBasePath, RulesAuth } from "./auth";
import { RulesDatabase } from "./db";
import { seedRulesDemo } from "./demo";
import { RulesStore } from "./rules";
import { createRulesHandler } from "./server";

const listen = process.env.RULES_LISTEN ?? "127.0.0.1:8282";
const [hostname, rawPort] = listen.split(":");
const port = Number(rawPort || "8282");
const demo = process.env.RULES_DEMO === "1";
const dataDir = process.env.RULES_DATA_DIR ?? (demo ? ".data" : "/var/lib/outpost-rules");
const dbPath = `${dataDir.replace(/\/$/, "")}/rules.sqlite`;
const origin = new URL(process.env.RULES_ORIGIN ?? `http://localhost:${port}`).origin;
const basePath = normalizeBasePath(process.env.RULES_BASE_PATH);
const rpID = process.env.RULES_RP_ID ?? new URL(origin).hostname;
const rpName = process.env.RULES_RP_NAME ?? "Outpost Rules";

const db = new RulesDatabase(dbPath);
const auth = new RulesAuth(db, { rpName, rpID, origin, basePath });
const rules = new RulesStore(db);

if (demo) seedRulesDemo(db, auth, rules);

const args = Bun.argv.slice(2);
if (args[0] === "init-link") {
  console.log(auth.issueClaim().url);
  db.close();
  process.exit(0);
}
if (args[0] === "import-rules") {
  if (!args[1]) {
    console.error("Usage: outpost-rules import-rules <path-to-json>");
    db.close();
    process.exit(1);
  }
  const raw = JSON.parse(await Bun.file(args[1]).text());
  const list = Array.isArray(raw) ? raw : raw.rules;
  const imported = rules.importRules({ mode: "replace", rules: list }, "cli");
  const published = rules.publish("Initial import", "cli");
  console.log(JSON.stringify({ imported: imported.draft.length, activeVersion: published.activeVersion }));
  db.close();
  process.exit(0);
}
if (args[0] === "auto-group") {
  const state = rules.autoGroup("cli");
  console.log(JSON.stringify({ groups: state.groups, count: state.draft.length }));
  db.close();
  process.exit(0);
}
if (args[0] === "create-feed-token") {
  if (!args[1]) {
    console.error("Usage: outpost-rules create-feed-token <name>");
    db.close();
    process.exit(1);
  }
  console.log(JSON.stringify(rules.createFeedToken(args[1], "cli")));
  db.close();
  process.exit(0);
}

const server = Bun.serve({
  hostname: hostname || "127.0.0.1",
  port,
  fetch: createRulesHandler(auth, rules, { origin, basePath, demo, version: pkg.version }),
});
console.info(`Outpost Rules Server listening on ${server.url.origin} (public origin: ${origin})`);
if (!demo && !auth.owner()) {
  console.info(`First-run Passkey setup link: ${auth.issueClaim().url}`);
}

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => {
    server.stop(true);
    db.close();
    process.exit(0);
  });
}
