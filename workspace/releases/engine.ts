import { createHash } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { compareVersions, parseVersion } from "@outpost/core/releases";
import pinnedSources from "./amneziawg-sources.json";

// A standalone, signed engine release. It never builds/publishes the panel.
const version = Bun.argv[2] ?? "";
if (process.platform !== "linux" || process.arch !== "x64" || !parseVersion(version) || !/^[0-9.]+$/.test(version)) throw new Error("Linux x64 runner and a stable engine version are required");
const monorepoRoot = resolve(import.meta.dir, "../..");
const directory = resolve(monorepoRoot, ".cache/engine-release");
const output = join(directory, "runtime");
mkdirSync(directory, { recursive: true });
async function github(repository: string, path: string) {
  const headers: Record<string, string> = { accept: "application/vnd.github+json", "user-agent": "Outpost-runtime-builder" };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const response = await fetch(`https://api.github.com/repos/${repository}/${path}`, { headers, signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`Official source metadata: HTTP ${response.status}`);
  return response.json();
}
const sources = [];
for (const source of pinnedSources) {
  let tag = `v${version}`;
  if (source.name === "amneziawg-tools") {
    const tags = await github(source.repository, "tags?per_page=100") as Array<{ name: string }>;
    const family = version.split(".").slice(0, 2).join(".") + ".";
    const compatible = tags.map(({ name }) => name.replace(/^v/, "")).filter((candidate) => parseVersion(candidate) && candidate.startsWith(family) && compareVersions(candidate, version) <= 0).sort((a, b) => compareVersions(b, a));
    if (!compatible[0]) throw new Error("No compatible official AWG tools tag");
    tag = `v${compatible[0]}`;
  }
  const info = await github(source.repository, `commits/${encodeURIComponent(tag)}`) as { sha: string };
  if (!/^[a-f0-9]{40}$/.test(info.sha)) throw new Error("Invalid source commit");
  const url = `https://codeload.github.com/${source.repository}/tar.gz/${info.sha}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error("Official source archive unavailable");
  const sha256 = createHash("sha256").update(new Uint8Array(await response.arrayBuffer())).digest("hex");
  sources.push({ ...source, tag, commit: info.sha, url, sha256 });
}
const manifest = join(directory, "sources.json");
writeFileSync(manifest, JSON.stringify(sources, null, 2));
const child = Bun.spawn(["bun", join(import.meta.dir, "build-amneziawg.ts")], {
  cwd: monorepoRoot,
  stdout: "inherit",
  stderr: "inherit",
  env: { ...process.env, OUTPOST_AMNEZIA_SOURCES_FILE: manifest, OUTPOST_AMNEZIA_OUTPUT: output },
});
if (await child.exited) throw new Error("Runtime build failed");
const releaseOutput = resolve(process.env.OUTPOST_RELEASE_OUTPUT ?? join(monorepoRoot, "workspace/releases/builds/release"));
mkdirSync(releaseOutput, { recursive: true });
const archive = join(releaseOutput, `outpost-engine-amneziawg-${version}-linux-amd64.tar.gz`);
const packed = Bun.spawn(["tar", "--owner=0", "--group=0", "--numeric-owner", "-czf", archive, "-C", output, "."], { stdout: "inherit", stderr: "inherit" });
if (await packed.exited) throw new Error("Runtime packaging failed");
const secretKey = process.env.OUTPOST_MINISIGN_SECRET_KEY;
if (secretKey) {
  if (!existsSync(secretKey)) throw new Error(`Minisign secret key not found: ${secretKey}`);
  const signature = `${archive}.minisig`;
  const sign = Bun.spawn([
    "minisign", "-S", "-W", "-s", secretKey, "-m", archive, "-x", signature,
    "-t", `Outpost engine amneziawg ${version} linux-amd64`,
  ], { stdout: "inherit", stderr: "inherit" });
  if (await sign.exited) throw new Error("Minisign signing failed");
  const verify = Bun.spawn([
    "minisign", "-V", "-m", archive, "-x", signature, "-p", join(monorepoRoot, "source/packages/host/release/minisign.pub"),
  ], { stdout: "inherit", stderr: "inherit" });
  if (await verify.exited) throw new Error("Minisign verification failed");
  console.log(signature);
} else if (process.env.OUTPOST_REQUIRE_SIGNATURE === "1") {
  throw new Error("OUTPOST_MINISIGN_SECRET_KEY is required for a signed engine release");
}
console.log(archive);
