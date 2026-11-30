import {expect, test} from "bun:test";
import {mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {copyDistribution} from "../distribution";

test("release copies keep product manifests and omit architecture and test sources", () => {
  const temporary = mkdtempSync(join(tmpdir(), "outpost-distribution-"));
  try {
    const source = join(temporary, "source"), target = join(temporary, "target");
    mkdirSync(join(source, ".manifest.tests"), {recursive: true});
    writeFileSync(join(source, "manifest.json"), "product manifest");
    writeFileSync(join(source, "index.html"), "product page");
    writeFileSync(join(source, ".manifest.md"), "architecture");
    writeFileSync(join(source, ".manifest.tests", "private.test.ts"), "test source");
    copyDistribution(source, target);
    expect(readFileSync(join(target, "manifest.json"), "utf8")).toBe("product manifest");
    expect(readFileSync(join(target, "index.html"), "utf8")).toBe("product page");
    expect(existsSync(join(target, ".manifest.md"))).toBeFalse();
    expect(existsSync(join(target, ".manifest.tests"))).toBeFalse();
  } finally {
    rmSync(temporary, {recursive: true, force: true});
  }
});
