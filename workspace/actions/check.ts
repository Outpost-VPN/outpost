import { resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");

const versionPackages = [
  "package.json",
  "source/applications/server/package.json",
  "source/applications/rules-server/package.json",
  "source/applications/panel/package.json",
  "source/applications/website/package.json",
  "source/packages/core/package.json",
  "source/packages/shared/package.json",
  "source/packages/diagnostics/package.json",
];

console.log("==> Outpost Version Sync (.manifest/project.json + package.json)");
const manifestPath = ".manifest/project.json";
const manifest = await Bun.file(resolve(root, manifestPath)).json() as { version?: { value?: unknown } };
const expectedVersion = typeof manifest.version?.value === "string" ? manifest.version.value : "";
if (!expectedVersion) {
  console.error(`Missing version.value in ${manifestPath}`);
  process.exit(1);
}
const mismatches: string[] = [];
for (const relPath of versionPackages) {
  const pkg = await Bun.file(resolve(root, relPath)).json() as { version?: unknown };
  const actual = typeof pkg.version === "string" ? pkg.version : "(missing)";
  if (actual !== expectedVersion) {
    mismatches.push(`  ${relPath}: expected ${expectedVersion}, got ${actual}`);
  }
}
if (mismatches.length > 0) {
  console.error(`Version mismatch against ${manifestPath} (${expectedVersion}):\n${mismatches.join("\n")}`);
  process.exit(1);
}

const steps: Array<{ name: string; cwd: string; cmd: string[] }> = [
  { name: "Outpost Monorepo TypeScript (packages, server, rules-server, panel, workspace)", cwd: root, cmd: ["bunx", "tsc", "--noEmit"] },
  { name: "Outpost Regression Tests (bun test)", cwd: root, cmd: ["bun", "test", "workspace/actions/verification/regression.test.ts"] },
  { name: "Outpost Panel (assets + Imba build)", cwd: resolve(root, "source/applications/panel"), cmd: ["bun", "run", "build"] },
  { name: "Outpost Agent (go vet)", cwd: resolve(root, "source/applications/agent"), cmd: ["go", "vet", "./..."] },
  { name: "Outpost Agent (go test -race)", cwd: resolve(root, "source/applications/agent"), cmd: ["go", "test", "-race", "./..."] },
  { name: "Outpost Website (tsc + build)", cwd: resolve(root, "source/applications/website"), cmd: ["bun", "run", "check"] },
];

for (const step of steps) {
  console.log(`\n==> ${step.name}`);
  const proc = Bun.spawn(step.cmd, { cwd: step.cwd, stdout: "inherit", stderr: "inherit" });
  const code = await proc.exited;
  if (code !== 0) process.exit(code);
}

console.log("\nAll Outpost checks passed.");
