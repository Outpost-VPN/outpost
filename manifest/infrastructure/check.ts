import { resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");

const steps: Array<{ name: string; cwd: string; cmd: string[] }> = [
  { name: "Outpost Server (tsc + build:web + test)", cwd: resolve(root, "applications/server"), cmd: ["bun", "run", "check"] },
  { name: "Outpost Agent (go test)", cwd: resolve(root, "applications/server/agent"), cmd: ["go", "test", "./..."] },
  { name: "Outpost Website (tsc + build + test)", cwd: resolve(root, "applications/website"), cmd: ["bun", "run", "check"] },
];

for (const step of steps) {
  console.log(`\n==> ${step.name}`);
  const proc = Bun.spawn(step.cmd, { cwd: step.cwd, stdout: "inherit", stderr: "inherit" });
  const code = await proc.exited;
  if (code !== 0) process.exit(code);
}

console.log("\nAll Outpost checks passed.");
