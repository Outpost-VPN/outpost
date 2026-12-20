import { resolve } from "node:path";

const root = resolve(import.meta.dir, "../../source/applications/website");
const message = Bun.argv.slice(2).join(" ").trim();

if (!message) fail('Usage: bun run deploy -- "Describe the change"');

const branch = await capture("git", "branch", "--show-current");
if (branch !== "main") fail(`Deployments must run from main, not ${branch || "detached HEAD"}`);

await run("git", "fetch", "origin", "main");
const behind = Number(await capture("git", "rev-list", "--count", "HEAD..origin/main"));
if (behind) fail(`Local main is ${behind} commit(s) behind origin/main. Update it before deploying.`);

await run("bun", "install", "--frozen-lockfile");
await run("bun", "run", "check");
await run("git", "add", "-A");

const staged = await capture("git", "diff", "--cached", "--name-only");
if (staged) {
  console.log(`\nCommitting:\n${staged}\n`);
  await run("git", "commit", "-m", message);
} else {
  console.log("\nProduction build is already current; nothing to commit.\n");
}

await run("git", "push", "origin", "main");

async function run(...command: string[]): Promise<void> {
  const child = Bun.spawn(command, {
    cwd: root,
    stdin: "inherit",
    stdout: "inherit",
    stderr: "inherit",
  });
  const code = await child.exited;
  if (code !== 0) process.exit(code);
}

async function capture(...command: string[]): Promise<string> {
  const child = Bun.spawn(command, { cwd: root, stdout: "pipe", stderr: "inherit" });
  const output = await new Response(child.stdout).text();
  const code = await child.exited;
  if (code !== 0) process.exit(code);
  return output.trim();
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
