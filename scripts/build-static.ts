import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = path.join(root, 'dist');
const html = await readFile(path.join(root, 'index.html'));
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });
// Explicit allowlist: never publish repository metadata, tests or original backups.
await cp(path.join(root, 'index.html'), path.join(dist, 'index.html'));
await cp(path.join(root, '_headers'), path.join(dist, '_headers'));
await cp(path.join(root, 'assets'), path.join(dist, 'assets'), { recursive: true });
await writeFile(path.join(dist, 'release.json'), JSON.stringify({
  app: 'kpl-bp-simulator', commit, builtAt: new Date().toISOString(),
  indexSha256: createHash('sha256').update(html).digest('hex'),
}, null, 2) + '\n');
console.log(`Built static site for ${commit.slice(0, 7)} into dist/`);
