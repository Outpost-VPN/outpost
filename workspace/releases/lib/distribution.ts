import { cpSync } from "node:fs";
import { basename } from "node:path";

export function copyDistribution(source: string, destination: string) {
  cpSync(source, destination, {
    recursive: true,
    filter: (path) => !basename(path).startsWith(".manifest"),
  });
}
