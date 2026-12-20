// Keep syntax checks and unit tests aligned with the source tree. Each file
// gets its own Node process so test globals and module caches stay isolated.
import { spawnSync } from 'node:child_process';
import { lstatSync, readdirSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const mode = process.argv[2];
if (!['check', 'test'].includes(mode)) throw new Error('Usage: node scripts/verify.mjs check|test');

function files(dir, pattern) {
  const directory = path.join(root, dir);
  if (!lstatSync(directory).isDirectory()) throw new Error(`Expected a regular directory at ${dir}`);
  const paths = readdirSync(directory).filter(name => pattern.test(name)).sort().map(name => path.join(dir, name));
  if (!paths.length) throw new Error(`No matching files in ${dir}`);
  return paths;
}

const check = mode === 'check';
const scripts = check
  ? ['sw.js', ...files('src', /\.[cm]?js$/), ...files('scripts', /\.[cm]?js$/)]
  : files('tests', /\.test\.mjs$/);
for (const script of scripts) {
  if (!lstatSync(path.join(root, script)).isFile()) throw new Error(`Expected a regular file at ${script}`);
  const result = spawnSync(process.execPath, check ? ['--check', script] : [script], { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    console.error(`Failed ${mode} for ${script} (${result.signal ?? result.status})`);
    process.exit(result.status ?? 1);
  }
}
console.log(`Completed ${mode} for ${scripts.length} files.`);
