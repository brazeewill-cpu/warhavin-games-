// Release records live in the source tree. No Git history or external artifacts
// are needed for a checkout, CI build or extracted source archive.
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const first = '0.80.0';
const topics = ['gameplay', 'accessibility', 'savesAndOffline', 'performance', 'security', 'toolingAndDelivery'];
const root = path.resolve(import.meta.dirname, '..');
const directory = path.join(root, 'docs', 'modernization');

function requireValue(condition, message) {
  if (!condition) throw new Error(message);
}

function parts(version) {
  const fields = typeof version === 'string' ? version.split('.') : [];
  requireValue(fields.length === 3 && fields.every(value => /^(0|[1-9][0-9]*)$/.test(value)),
    `Expected a stable major.minor.patch version, got ${version}`);
  const values = fields.map(Number);
  requireValue(values.every(Number.isSafeInteger), `Unsafe version number in ${version}`);
  return values;
}

function compare(a, b) {
  const [x, y, z] = parts(a), [i, j, k] = parts(b);
  return x - i || y - j || z - k;
}

export function cycleFor(version) {
  const [major, minor] = parts(version);
  const start = minor - minor % 10;
  requireValue(Number.isSafeInteger(start + 10), `Next milestone exceeds the safe range for ${version}`);
  return { milestone: `${major}.${start}.0`, next: `${major}.${start + 10}.0` };
}

function checkTransition(previous, current) {
  const { version, versionCode, cacheGeneration, integritySha256, runtimeBytes } = current;
  for (const [field, value] of Object.entries({ versionCode, cacheGeneration, runtimeBytes })) {
    requireValue(Number.isSafeInteger(value) && value > 0, `${version} needs a positive integer ${field}`);
  }
  requireValue(typeof integritySha256 === 'string' && /^[a-f0-9]{64}$/.test(integritySha256),
    `${version} needs a SHA-256 digest of integrity.json`);
  if (!previous) {
    requireValue(version === first, `Release history must start with ${first}`);
    return;
  }
  requireValue(compare(previous.version, version) < 0, `Duplicate or out-of-order release ${version}`);
  const major = parts(previous.version)[0];
  const required = parts(version)[0] === major ? cycleFor(previous.version).next : `${major + 1}.0.0`;
  requireValue(compare(version, required) <= 0, `Missing modernization review for ${required} before ${version}`);
  requireValue(versionCode > previous.versionCode, `${version} must advance Android versionCode`);
  const changed = integritySha256 !== previous.integritySha256;
  requireValue(cacheGeneration >= previous.cacheGeneration, `${version} cannot roll back the offline cache generation`);
  requireValue(!changed || cacheGeneration > previous.cacheGeneration,
    `${version} changed the inventory. Advance the offline cache generation in sw.js.`);
  requireValue(changed || runtimeBytes === previous.runtimeBytes, `${version} changed size without a new inventory`);
}

function text(value) {
  return typeof value === 'string' && value.trim() && !/^(todo|tbd|pending|n\/a)$/i.test(value.trim());
}

function checkNotes(record, previous) {
  const { version, open, resolved } = record;
  for (const field of ['summary', 'verification']) {
    requireValue(text(record[field]), `${version} needs ${field}`);
  }
  if (cycleFor(version).milestone === version) {
    for (const topic of topics) {
      requireValue(text(record.review?.[topic]), `${version} needs review.${topic}`);
    }
  }
  for (const [field, notes] of Object.entries({ open, resolved })) {
    requireValue(notes && typeof notes === 'object' && !Array.isArray(notes), `${version} needs a ${field} object`);
    for (const [id, detail] of Object.entries(notes)) {
      requireValue(id.trim() && text(detail), `${version} needs evidence for ${field}.${id}`);
    }
  }
  const prior = previous?.open ?? {};
  for (const id of Object.keys(prior)) {
    requireValue(Object.hasOwn(open, id) || Object.hasOwn(resolved, id),
      `${version} dropped ${id}. Keep it open or record how it was resolved.`);
  }
  for (const id of Object.keys(resolved)) {
    requireValue(Object.hasOwn(prior, id) && !Object.hasOwn(open, id), `${version} has an invalid resolution for ${id}`);
  }
}

function checkRecords(records) {
  let last;
  for (const record of records) {
    checkTransition(last, record);
    checkNotes(record, last);
    last = record;
  }
  return last;
}

export function validateHistory(records, current) {
  const last = checkRecords(records);
  if (last?.version !== current.version) {
    checkTransition(last, current);
    throw new Error(`Missing ${current.version} record. Run npm run modernization:prepare and complete the review.`);
  }
  for (const [field, value] of Object.entries(current)) {
    requireValue(last[field] === value, `${current.version} ${field} differs from the build (${value}). Check the release version and inventory.`);
  }
}

function readSnapshot(inventory, worker) {
  const read = file => readFileSync(path.join(root, file), 'utf8');
  const { version } = JSON.parse(read('package.json'));
  parts(version);
  const lock = JSON.parse(read('package-lock.json'));
  requireValue(lock.version === version && lock.packages?.['']?.version === version, 'Synchronize both package-lock.json versions');
  const gradle = read('android/app/build.gradle');
  const name = gradle.match(/^\s*versionName\s+['"]([^'"]+)['"]\s*$/m)?.[1];
  requireValue(name === version, 'Android versionName must match package.json');
  return {
    version,
    versionCode: Number(gradle.match(/^\s*versionCode\s+(\d+)\s*$/m)?.[1]),
    cacheGeneration: Number(worker.match(/^const CACHE='slimewar-rebuild-(\d+)';/)?.[1]),
    runtimeBytes: JSON.parse(inventory).totalBytes,
    integritySha256: createHash('sha256').update(inventory).digest('hex'),
  };
}

function readHistory() {
  requireValue(lstatSync(path.dirname(directory)).isDirectory() && lstatSync(directory).isDirectory(),
    'Expected a regular docs/modernization directory');
  const records = readdirSync(directory).filter(file => file.endsWith('.json')).map(file => {
    const location = path.join(directory, file);
    requireValue(lstatSync(location).isFile(), `Expected a regular record at ${file}`);
    const record = JSON.parse(readFileSync(location, 'utf8'));
    requireValue(file === record.version + '.json', `Version and filename must match in ${file}`);
    return record;
  });
  return records.sort((a, b) => compare(a.version, b.version));
}

export function reviewBuild({ inventory, worker, prepare }) {
  const current = readSnapshot(inventory, worker), records = readHistory();
  const { milestone, next } = cycleFor(current.version);
  const mode = current.version === milestone ? 'full review' : 'refinement';
  console.log(`Slimewar ${current.version} · ${mode} · cycle ${milestone} · next review ${next}`);
  if (prepare) {
    if (records.at(-1)?.version === current.version) {
      console.log(JSON.stringify(current, null, 2));
      throw new Error(`A ${current.version} record already exists. No changes written. Edit a draft in place or advance the version for a new release.`);
    }
    const last = checkRecords(records);
    checkTransition(last, current);
    const record = { ...current, summary: '', verification: '', open: last?.open ?? {}, resolved: {} };
    if (current.version === milestone) record.review = Object.fromEntries(topics.map(topic => [topic, '']));
    const destination = path.join(directory, current.version + '.json');
    writeFileSync(destination, JSON.stringify(record, null, 2) + '\n', { flag: 'wx' });
    console.log(`Complete ${path.relative(root, destination)} and run npm run validate.`);
    return;
  }
  validateHistory(records, current);
  const previous = records.at(-2);
  const delta = current.runtimeBytes - (previous?.runtimeBytes ?? current.runtimeBytes);
  const difference = previous ? ` (${delta >= 0 ? '+' : ''}${delta})` : ' (baseline)';
  const open = Object.keys(records.at(-1).open);
  console.log(`Verified ${records.length} release ${records.length === 1 ? 'record' : 'records'} · ${current.runtimeBytes} web bytes${difference} · Android ${current.versionCode} · cache ${current.cacheGeneration}`);
  if (open.length) console.log('Open follow-ups · ' + open.join(', '));
}
