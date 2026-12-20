import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execute = promisify(execFile);

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'slimewar-review-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  for (const dir of ['android/app', 'src', 'assets', 'scripts', 'docs/modernization']) {
    await fs.mkdir(path.join(root, dir), { recursive: true });
  }
  const cli = path.join(root, 'scripts/build.mjs');
  await fs.copyFile(new URL('../scripts/build.mjs', import.meta.url), cli);
  await fs.copyFile(new URL('../scripts/modernization.mjs', import.meta.url), path.join(root, 'scripts/modernization.mjs'));
  const write = (name, data) => fs.writeFile(path.join(root, name), data);
  const file = version => path.join(root, 'docs/modernization', version + '.json');
  const read = async version => JSON.parse(await fs.readFile(file(version), 'utf8'));
  const save = record => fs.writeFile(file(record.version), JSON.stringify(record));
  const run = (mode = '--review') => execute(process.execPath, [cli, mode], { cwd: os.tmpdir() });
  const version = async (version, code) => {
    await write('package.json', JSON.stringify({ version }));
    await write('package-lock.json', JSON.stringify({ version, packages: { '': { version } } }));
    await write('android/app/build.gradle', `versionName '${version}'\nversionCode ${code}\n`);
  };
  await version('0.80.0', 82);
  for (const name of ['index.html', 'water-lab.html', 'styles.css', 'manifest.webmanifest']) await write(name, name);
  await write('sw.js', "const CACHE='slimewar-rebuild-86';\n");
  await run('--prepare');
  const initial = {
    ...await read('0.80.0'),
    summary: 'Reviewed cycle', verification: 'Checked on Linux',
    open: { phone: 'Test on Android' }, resolved: {},
    review: { gameplay: 'Seeded replay', accessibility: 'Focus checks', savesAndOffline: 'Restored',
      performance: 'Measured', security: 'Scanned', toolingAndDelivery: 'Rebuilt' },
  };
  await save(initial);
  return { root, run, file, read, save, write, version, initial };
}

test('drafts carry issues, refuse replacement and distinguish patches from full reviews', async t => {
  const { run, read, save, version, initial } = await fixture(t);
  await run();
  for (const [number, code, full] of [['0.80.1', 83, false], ['0.90.0', 92, true], ['0.100.0', 102, true]]) {
    await version(number, code);
    await assert.rejects(run(), { code: 1 });
    await run('--prepare');
    const draft = await read(number);
    assert.deepEqual(draft.open, initial.open);
    assert.equal(Object.hasOwn(draft, 'review'), full);
    await assert.rejects(run(), { code: 1 });
    draft.summary = 'Improved the release workflow';
    draft.verification = 'Rebuilt from a clean checkout';
    if (full) {
      assert.deepEqual(Object.keys(draft.review), Object.keys(initial.review));
      await save(draft);
      await assert.rejects(run(), { code: 1 });
      draft.review = initial.review;
    }
    await save(draft);
    await run();
    await assert.rejects(run('--prepare'), { code: 1 });
    assert.deepEqual(await read(number), draft);
  }
});

test('a missed boundary cannot be bypassed by preparing a later release', async t => {
  const { run, version, file } = await fixture(t);
  await version('0.91.0', 93);
  await assert.rejects(run('--prepare'), { code: 1 });
  await assert.rejects(fs.access(file('0.91.0')), { code: 'ENOENT' });
});

test('the CLI checks both lockfile versions, Android metadata and actual build inventory', async t => {
  const { run, version, write } = await fixture(t);
  for (const [top, nested] of [['0.81.0', '0.80.0'], ['0.80.0', '0.81.0']]) {
    await write('package-lock.json', JSON.stringify({ version: top, packages: { '': { version: nested } } }));
    await assert.rejects(run(), { code: 1 });
  }
  await version('0.80.0', 83);
  await assert.rejects(run(), { code: 1 });
  await write('android/app/build.gradle', "versionName '0.81.0'\nversionCode 82\n");
  await assert.rejects(run(), { code: 1 });
  await version('0.80.0', 82);
  await write('styles.css', 'STYLES.CSS');
  await assert.rejects(run(), { code: 1 });
  await version('0.81.0', 83);
  await assert.rejects(run('--prepare'), { code: 1 });
  await write('sw.js', "const CACHE='slimewar-rebuild-89';\n");
  await run('--prepare');
});

test('review failure and draft preparation preserve the last site until the new record passes', async t => {
  const { root, run, version, write, read, save } = await fixture(t);
  const site = path.join(root, 'release/site');
  const manifest = () => fs.readFile(path.join(site, 'integrity.json'), 'utf8');
  await assert.rejects(fs.access(site), { code: 'ENOENT' });
  await run();
  const original = await manifest();
  await write('styles.css', 'body { color: green }');
  await assert.rejects(run(), { code: 1 });
  assert.equal(await manifest(), original);
  await version('0.81.0', 83);
  await write('sw.js', "const CACHE='slimewar-rebuild-87';\n");
  await run('--prepare');
  await assert.rejects(run(), { code: 1 });
  assert.equal(await manifest(), original);
  assert.equal(await fs.readFile(path.join(site, 'styles.css'), 'utf8'), 'styles.css');
  await save({ ...await read('0.81.0'), summary: 'Updated color', verification: 'Checked contrast' });
  await run();
  assert.notEqual(await manifest(), original);
  assert.equal(await fs.readFile(path.join(site, 'styles.css'), 'utf8'), 'body { color: green }');
});

test('renamed or linked files cannot stand in for the reviewed release', async t => {
  const { run, file } = await fixture(t);
  const source = file('0.80.0'), moved = file('0.80.1');
  await fs.rename(source, moved);
  await assert.rejects(run(), { code: 1 });
  await fs.rename(moved, moved + '.backup');
  await fs.symlink(moved + '.backup', source);
  await assert.rejects(run(), { code: 1 });
});
