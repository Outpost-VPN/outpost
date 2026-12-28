import { existsSync } from "node:fs";
import { copyFile, mkdir, readdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";

const monorepoRoot = resolve(import.meta.dir, "../..");
const panelRoot = join(monorepoRoot, "source/applications/panel");
const outDir = join(monorepoRoot, "workspace/releases/builds/panel");
const rootPhosphor = join(monorepoRoot, "node_modules/@phosphor-icons/web/src/regular");
const source = existsSync(rootPhosphor)
  ? rootPhosphor
  : join(panelRoot, "node_modules/@phosphor-icons/web/src/regular");
const target = join(outDir, "vendor/phosphor");
const assetTarget = join(outDir, "assets");
const avatarSource = join(panelRoot, "assets/avatars");
const avatarTarget = join(assetTarget, "avatars");
const deviceSource = join(panelRoot, "assets/devices");
const deviceTarget = join(assetTarget, "devices");
const appSource = join(panelRoot, "assets/apps");
const appTarget = join(assetTarget, "apps");
const brandSource = join(panelRoot, "assets/brand");

await mkdir(target, { recursive: true });
await mkdir(assetTarget, { recursive: true });
await mkdir(avatarTarget, { recursive: true });
await mkdir(deviceTarget, { recursive: true });
await mkdir(appTarget, { recursive: true });
for (const filename of await readdir(outDir)) {
  if (/^chunk-[a-z0-9]+\.js(?:\.map)?$/i.test(filename)) {
    await rm(join(outDir, filename));
  }
}
for (const filename of await readdir(avatarTarget)) {
  if (/^avatar-(?:person|group|current|\d+)\.(?:png|webp|avif)$/.test(filename)) {
    await rm(join(avatarTarget, filename));
  }
}
for (const filename of ["style.css", "Phosphor.woff2", "Phosphor.woff"]) {
  await Bun.write(join(target, filename), Bun.file(join(source, filename)));
}
for (const filename of await readdir(avatarSource)) {
  if (/^avatar-(?:person|group|current|\d+)\.avif$/.test(filename)) {
    await copyFile(join(avatarSource, filename), join(avatarTarget, filename));
  }
}
for (const filename of await readdir(deviceTarget)) {
  if (/^device-[a-z]+-v\d+\.png$/.test(filename)) {
    await rm(join(deviceTarget, filename));
  }
}
for (const filename of await readdir(deviceSource)) {
  if (/^device-[a-z]+-v\d+\.png$/.test(filename)) {
    await copyFile(join(deviceSource, filename), join(deviceTarget, filename));
  }
}
for (const [from, to] of [[appSource, appTarget], [join(panelRoot, "assets/engines"), join(assetTarget, "engines")]]) {
  await mkdir(to!, { recursive: true });
  for (const filename of await readdir(to!)) {
    if (/^[a-z0-9-]+\.(?:jpg|png|svg)$/.test(filename)) await rm(join(to!, filename));
  }
  for (const filename of await readdir(from!)) {
    if (/^[a-z0-9-]+\.(?:jpg|png|svg)$/.test(filename)) await copyFile(join(from!, filename), join(to!, filename));
  }
}
for (const filename of ["index.html", "brand.css"]) {
  await copyFile(join(panelRoot, "src", filename), join(outDir, filename));
}
for (const filename of ["catalog.js", "client-compatibility.css"]) {
  await copyFile(join(panelRoot, "src/pages/catalog", filename), join(outDir, filename));
}
for (const filename of ["brand-mark.png"]) {
  await copyFile(join(brandSource, filename), join(outDir, filename));
}
