import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const root = path.resolve(import.meta.dirname, '..');
const release = path.join(root, 'release');
const site = path.join(release, 'site');
const marker = path.join(release, '.slimewar-build');
const previous = path.join(release, '.previous');

async function readSources() {
  const names = ['index.html', 'water-lab.html', 'styles.css', 'manifest.webmanifest', 'sw.js'];
  for (const dir of ['src', 'assets']) {
    const location = path.join(root, dir);
    if (!(await fs.lstat(location)).isDirectory()) throw new Error(`Source directory ${dir} must be regular, not a symlink.`);
    for (const name of (await fs.readdir(location)).sort()) names.push(`${dir}/${name}`);
  }

  const files = new Map();
  for (const name of names) {
    const location = path.join(root, name);
    if (!(await fs.lstat(location)).isFile()) throw new Error(`Expected regular source file ${name}`);
    files.set(name, await fs.readFile(location));
  }
  for (const [name, bytes] of files) {
    if (!name.endsWith('.js') && !name.endsWith('.html')) continue;
    const references = /(?:from\s*|import\s*\(\s*|src=|href=)["']([^"']+)["']/g;
    for (const [, ref] of bytes.toString().matchAll(references)) {
      if (ref.startsWith('#') || ref === './' || /^[a-z]+:/i.test(ref)) continue;
      const target = path.posix.join(path.posix.dirname(name), ref);
      if (!files.has(target)) throw new Error(`${name} references missing ${target}`);
    }
  }
  return files;
}

function inventoryFor(sources) {
  const files = Array.from(sources, ([name, bytes]) => ({
    path: name, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'),
  }));
  // The installed worker compares the manifest text, including entry order.
  files.sort((a, b) => a.path.localeCompare(b.path, 'en'));
  const totalBytes = files.reduce((n, file) => n + file.bytes, 0);
  return { inventory: JSON.stringify({ files, totalBytes }, null, 2) + '\n', totalBytes };
}

async function existing(file) {
  try { return await fs.lstat(file); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

async function publish(sources, inventory) {
  const releaseStat = await existing(release);
  if (!releaseStat) await fs.mkdir(release);
  else if (!releaseStat.isDirectory()) throw new Error('release must be a regular directory.');

  const siteStat = await existing(site), markerStat = await existing(marker);
  if (markerStat && !markerStat.isFile()) throw new Error('Build ownership marker must be a regular file.');
  if (siteStat && !siteStat.isDirectory()) throw new Error('Release site must be a regular directory.');
  if ((siteStat && !markerStat) || (markerStat && await fs.readFile(marker, 'utf8') !== 'slimewar\n')) {
    throw new Error('Existing release is not owned by this builder.');
  }
  if (await existing(previous)) throw new Error('Inspect the previous release recovery before rebuilding.');
  if (!markerStat) await fs.writeFile(marker, 'slimewar\n', { flag: 'wx' });

  const stage = await fs.mkdtemp(path.join(release, '.build-'));
  try {
    for (const [name, bytes] of sources) {
      const destination = path.join(stage, name);
      await fs.mkdir(path.dirname(destination), { recursive: true });
      await fs.writeFile(destination, bytes);
    }
    await fs.writeFile(path.join(stage, 'integrity.json'), inventory);
    if (siteStat) await fs.rename(site, previous);
    try {
      await fs.rename(stage, site);
    } catch (error) {
      if (siteStat) await fs.rename(previous, site);
      throw error;
    }
    if (siteStat) await fs.rm(previous, { recursive: true });
  } finally {
    await fs.rm(stage, { recursive: true, force: true });
  }
}

const mode = process.argv[2];
if (process.argv.length > 3 || (mode !== undefined && !['--review', '--prepare'].includes(mode))) {
  throw new Error('Usage: node scripts/build.mjs [--review | --prepare]');
}
const sources = await readSources();
const { inventory, totalBytes } = inventoryFor(sources);
if (mode) {
  // Review the exact snapshot to be published. Drafts and failures leave the site alone.
  const { reviewBuild } = await import('./modernization.mjs');
  reviewBuild({ inventory, worker: sources.get('sw.js').toString(), prepare: mode === '--prepare' });
}
if (mode !== '--prepare') {
  await publish(sources, inventory);
  console.log(`Built ${sources.size} files, ${totalBytes} bytes in release/site.`);
}
