import { realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const project = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const installation = process.env.OUTPOST_MANIFEST_ROOT
  ? resolve(process.env.OUTPOST_MANIFEST_ROOT)
  : resolve(realpathSync(resolve(process.env.CODEX_HOME ?? resolve(homedir(), '.codex'), 'skills/manifest')), '../../..');

// Compile the installed CLI with its own Imba version, then select Outpost.
// No application compiler, package versions or model storage are replaced.
process.chdir(installation);
await import(pathToFileURL(resolve(installation, 'packages/toolchain/runtime.js')).href);
const { main } = await import(pathToFileURL(resolve(installation, 'infrastructure/cli/cli.imba')).href);
process.chdir(project);
process.exitCode = await main(process.argv.slice(2));
