import { resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");

// Release preflight: verify server, Go agent, and public website before publishing a release.
const check = Bun.spawn(["bun", "manifest/infrastructure/check.ts"], {
  cwd: root,
  stdout: "inherit",
  stderr: "inherit",
});

const code = await check.exited;
if (code !== 0) process.exit(code);

console.log("\nRelease preflight checks passed.");
