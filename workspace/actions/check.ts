import { resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");

const steps: Array<{ name: string; cwd: string; cmd: string[] }> = [
  { name: "Outpost Monorepo TypeScript (packages, server, rules-server, panel, workspace)", cwd: root, cmd: ["bunx", "tsc", "--noEmit"] },
  { name: "Outpost Regression Tests (bun test)", cwd: root, cmd: ["bun", "test", "workspace/actions/verification/regression.test.ts"] },
  { name: "Outpost Panel (assets + Imba build)", cwd: resolve(root, "source/applications/panel"), cmd: ["bun", "run", "build"] },
  { name: "Outpost Agent (go test)", cwd: resolve(root, "source/applications/agent"), cmd: ["go", "test", "./..."] },
  { name: "Outpost Website (tsc + build)", cwd: resolve(root, "source/applications/website"), cmd: ["bun", "run", "check"] },
];

for (const step of steps) {
  console.log(`\n==> ${step.name}`);
  const proc = Bun.spawn(step.cmd, { cwd: step.cwd, stdout: "inherit", stderr: "inherit" });
  const code = await proc.exited;
  if (code !== 0) process.exit(code);
}

console.log("\nAll Outpost checks passed.");
