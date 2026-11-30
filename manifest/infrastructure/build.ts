import { resolve } from "node:path";

const root = resolve(import.meta.dir, "../..");

const steps: Array<{ name: string; cwd: string; cmd: string[] }> = [
  { name: "Build Outpost Server web panel", cwd: resolve(root, "applications/server"), cmd: ["bun", "run", "build:web"] },
  { name: "Build Outpost Website", cwd: resolve(root, "applications/website"), cmd: ["bun", "run", "build"] },
];

for (const step of steps) {
  console.log(`\n==> ${step.name}`);
  const proc = Bun.spawn(step.cmd, { cwd: step.cwd, stdout: "inherit", stderr: "inherit" });
  const code = await proc.exited;
  if (code !== 0) process.exit(code);
}

console.log("\nBuild complete.");
