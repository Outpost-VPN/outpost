import { resolve } from 'node:path';

const project = resolve(import.meta.dir, '../../..');
const binary = process.env.OUTPOST_MANIFEST_ROOT
  ? resolve(process.env.OUTPOST_MANIFEST_ROOT, 'manifest')
  : (process.platform === 'darwin' ? '/Applications/Manifest IDE.app/Contents/MacOS/manifest' : 'manifest');
const child = Bun.spawn([binary, '--root', project, ...process.argv.slice(2)], {
  cwd: project, stdin: 'inherit', stdout: 'inherit', stderr: 'inherit',
});
process.exitCode = await child.exited;
