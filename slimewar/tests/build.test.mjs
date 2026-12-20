import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const execute=promisify(execFile);
async function fixture(t){const root=await fs.mkdtemp(path.join(os.tmpdir(),'slimewar-build-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));for(const dir of['scripts','src','assets'])await fs.mkdir(path.join(root,dir));await fs.copyFile(new URL('../scripts/build.mjs',import.meta.url),path.join(root,'scripts/build.mjs'));for(const[name,content]of Object.entries({'index.html':'<link href="styles.css"><script src="src/main.js"></script>','water-lab.html':'<p>Water test scene</p>','styles.css':'body{color:green}','manifest.webmanifest':'{}','sw.js':'const value=1;','src/main.js':'export const value=1;'}))await fs.writeFile(path.join(root,name),content);await fs.writeFile(path.join(root,'assets/icon.png'),Buffer.from([0,255,17,0]));return root;}
const build=root=>execute(process.execPath,['scripts/build.mjs'],{cwd:root});
test('builds preserve binary bytes and identical integrity manifests across repeats',async t=>{const root=await fixture(t);await build(root);const manifest=await fs.readFile(path.join(root,'release/site/integrity.json'),'utf8');await build(root);assert.equal(await fs.readFile(path.join(root,'release/site/integrity.json'),'utf8'),manifest);assert.deepEqual(await fs.readFile(path.join(root,'release/site/assets/icon.png')),Buffer.from([0,255,17,0]));});
test('a missing dynamic startup import preserves the previous build',async t=>{
  const root=await fixture(t);
  await fs.writeFile(path.join(root,'index.html'),'<script src="src/bootstrap.js"></script>');
  await fs.writeFile(path.join(root,'src/bootstrap.js'),"import('./main.js');");
  await build(root);
  const integrity=path.join(root,'release/site/integrity.json');
  const previous=await fs.readFile(integrity,'utf8');
  await fs.rm(path.join(root,'src/main.js'));
  await assert.rejects(build(root),/src\/bootstrap\.js references missing src\/main\.js/);
  assert.equal(await fs.readFile(integrity,'utf8'),previous);
  assert.equal(await fs.readFile(path.join(root,'release/site/src/main.js'),'utf8'),'export const value=1;');
});
test('an unrelated existing release is never replaced without an ownership marker',async t=>{const root=await fixture(t);await fs.mkdir(path.join(root,'release/site'),{recursive:true});await fs.writeFile(path.join(root,'release/site/keep.txt'),'keep');await assert.rejects(build(root),/not owned by this builder/);assert.equal(await fs.readFile(path.join(root,'release/site/keep.txt'),'utf8'),'keep');});
test('a symlinked asset directory cannot copy external files into a release',async t=>{const root=await fixture(t);const outside=await fs.mkdtemp(path.join(os.tmpdir(),'slimewar-external-'));t.after(()=>fs.rm(outside,{recursive:true,force:true}));await fs.writeFile(path.join(outside,'private.txt'),'fixture-only data');await fs.rm(path.join(root,'assets'),{recursive:true});await fs.symlink(outside,path.join(root,'assets'),'dir');await assert.rejects(build(root),/must be regular, not a symlink/);await assert.rejects(fs.access(path.join(root,'release/site')));});

test('the builder preserves a pending recovery and rejects invalid ownership even without a site', async t => {
  const root = await fixture(t);
  const release = path.join(root, 'release');
  await fs.mkdir(release);
  const marker = path.join(release, '.slimewar-build');
  await fs.writeFile(marker, 'unrelated');
  await assert.rejects(build(root), /not owned/);
  assert.equal(await fs.readFile(marker, 'utf8'), 'unrelated');
  await fs.writeFile(marker, 'slimewar\n');
  await build(root);
  const previous = path.join(release, '.previous');
  await fs.mkdir(previous);
  await fs.writeFile(path.join(previous, 'sentinel'), 'restore me');
  await fs.writeFile(path.join(root, 'src/main.js'), 'export const value=2;');
  await assert.rejects(build(root), /previous release recovery/);
  assert.equal(await fs.readFile(path.join(previous, 'sentinel'), 'utf8'), 'restore me');
  assert.equal(await fs.readFile(path.join(release, 'site/src/main.js'), 'utf8'), 'export const value=1;');
});

async function verifier(t) {
  const root = await fixture(t);
  await fs.copyFile(new URL('../scripts/verify.mjs', import.meta.url), path.join(root, 'scripts/verify.mjs'));
  await fs.mkdir(path.join(root, 'tests'));
  return {
    root,
    write: (file, source) => fs.writeFile(path.join(root, file), source),
    run: mode => execute(process.execPath, [path.join(root, 'scripts/verify.mjs'), mode], { cwd: os.tmpdir() }),
  };
}

test('syntax discovery includes new browser and module scripts without executing them', async t => {
  const { write, run } = await verifier(t);
  await write('scripts/extra browser.cjs', "throw Error('must not execute during check');");
  await write('scripts/audit.mjs', 'export const valid = true;');
  await run('check');
  for (const file of ['scripts/extra browser.cjs', 'scripts/audit.mjs']) {
    await write(file, 'const unfinished =');
    await assert.rejects(run('check'), error => error.code === 1);
    await write(file, '');
  }
});

test('unit test discovery refuses empty suites and links and propagates the first failure', async t => {
  const { root, write, run } = await verifier(t);
  const order = () => fs.readFile(path.join(root, 'order'), 'utf8');
  await write('tests/fixture.mjs', 'process.exit(9);');
  await assert.rejects(run('test'), error => error.code === 1);
  for (const name of ['b', 'a']) {
    await write(`tests/${name}.test.mjs`, `import { appendFileSync } from 'node:fs'; appendFileSync('order', '${name}');`);
  }
  await run('test');
  assert.equal(await order(), 'ab');
  await write('tests/a.test.mjs', 'process.exit(7);');
  await assert.rejects(run('test'), error => error.code === 7);
  assert.equal(await order(), 'ab');
  await fs.symlink('fixture.mjs', path.join(root, 'tests/0.test.mjs'), 'file');
  await assert.rejects(run('test'), error => error.code === 1);
});
