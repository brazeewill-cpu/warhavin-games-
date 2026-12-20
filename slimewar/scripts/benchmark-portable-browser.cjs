/** Compare the real portable checkpoint UI in isolated, local Chromium contexts. */
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const http = require('node:http');
const { availableParallelism } = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const { waitForAsync } = require('./await-browser.cjs');

const [baselineInput, candidateInput, output] = process.argv.slice(2);
if (!baselineInput || !candidateInput || process.argv.length > 5) {
  console.error('Usage: node scripts/benchmark-portable-browser.cjs BASELINE_ROOT CANDIDATE_ROOT [OUTPUT_JSON]');
  process.exit(2);
}
const roots = { baseline: path.resolve(baselineInput), candidate: path.resolve(candidateInput) };
assert.notEqual(roots.baseline, roots.candidate);
const viewport = { width: 390, height: 844 };
const warmupPairs = 2;
const measuredPairs = 7;
const seed = 24681357;
const placements = [
  ['bolt', 5, 5], ['frost', 6, 5], ['mortar', 7, 5], ['barracks', 4, 6],
  ['barrier', 5, 6], ['arc', 6, 6], ['barracks', 7, 6], ['medic', 5, 7],
  ['relay', 6, 7], ['barrier', 7, 7],
];
const mime = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.webmanifest': 'application/manifest+json',
};
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

async function sourceFile(root, relativePath, optional = false) {
  const file = path.join(root, relativePath);
  try { return { path: file, sha256: hash(await fs.readFile(file)) }; }
  catch (error) { if (optional && error.code === 'ENOENT') return null; throw error; }
}

async function metadata(root) {
  const [main, portable, engine, storage, flood, previewWorker, packageJson] = await Promise.all([
    sourceFile(root, 'src/main.js'), sourceFile(root, 'src/portable.js'), sourceFile(root, 'src/engine.js'),
    sourceFile(root, 'src/storage.js'), sourceFile(root, 'src/flood.js'),
    sourceFile(root, 'src/portable-preview-worker.js', true), fs.readFile(path.join(root, 'package.json'), 'utf8'),
  ]);
  const { name, version } = JSON.parse(packageJson);
  return { root, name, version, packageJsonSha256: hash(packageJson), main, portable, engine, storage, flood, previewWorker };
}

async function load(side) {
  const source = await metadata(roots[side]);
  const [engine, portable] = await Promise.all([
    import(pathToFileURL(source.engine.path)), import(pathToFileURL(source.portable.path)),
  ]);
  return { source, engine, portable };
}

function campaign(engine, raw) {
  const state = engine.createLevel(2, 'campaign', seed);
  state.coins = 2500;
  for (const [type, x, y] of placements) {
    assert.ok(engine.placeTower(state, type, x, y).ok, 'Expected legal ' + type + ' benchmark placement.');
  }
  assert.ok(engine.startWave(state).ok);
  engine.tick(state, 0.3);
  if (raw) state.tiles.at(-1).benchmarkExtension = { 'note"\\details': '守望 🌊 — Flood', values: [1, null, true, false] };
  assert.equal(state.tiles.length, 20_000);
  assert.ok(engine.validateState(state));
  return state;
}

function localServer() {
  return http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://127.0.0.1');
      const [, side, ...segments] = decodeURIComponent(url.pathname).split('/');
      if (!Object.hasOwn(roots, side)) return response.writeHead(404).end();
      const relative = segments.join('/') || 'index.html';
      if (relative === 'fixture-seed.html') {
        return response.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' })
          .end('<!doctype html><title>Portable browser benchmark setup</title>');
      }
      const root = roots[side], file = path.resolve(root, relative);
      if (!file.startsWith(root + path.sep) || !Object.hasOwn(mime, path.extname(file))) return response.writeHead(404).end();
      const data = await fs.readFile(file);
      response.writeHead(200, { 'Content-Type': mime[path.extname(file)], 'Cache-Control': 'no-store' }).end(data);
    } catch { response.writeHead(404).end(); }
  });
}

async function preparePage(browser, origin, side, fixture, code) {
  const context = await browser.newContext({ viewport, hasTouch: true, serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    const errors = [], workers = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('worker', worker => workers.push(new URL(worker.url()).pathname));
    await page.addInitScript(() => {
      window.__benchmarkUnhandled = [];
      window.addEventListener('unhandledrejection', event => window.__benchmarkUnhandled.push(String(event.reason)));
    });
    const baseUrl = origin + '/' + side + '/';
    await page.goto(baseUrl + 'fixture-seed.html');
    await page.evaluate(async fixture => {
      const engine = await import('./src/engine.js');
      const store = await (await import('./src/storage.js')).openSaveStore();
      try {
        await store.writeSettings({ quality: 360, audio: false, announcements: false });
        await store.saveAuto(engine.createLevel(9, 'campaign', 888));
        await store.saveSlot(0, fixture);
      } finally { await store.close(); }
    }, fixture);
    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    const menu = page.locator('#menu');
    if (!await menu.evaluate(element => element.open)) await page.locator('#menu-button').click();
    await menu.getByRole('button', { name: 'Backup & restore', exact: true }).click();
    await menu.getByRole('heading', { name: 'Portable checkpoints', exact: true }).waitFor();
    await page.locator('#portable-source').selectOption('0');
    await page.locator('#portable-input').evaluate((field, value) => { field.value = value; }, code);
    await waitForAsync(page, async () => {
      const { autosave, preferences, slotLoads } = (await import('./src/main.js')).getRuntimeStats();
      return [autosave, preferences, slotLoads].every(queue => !queue.pending && !queue.inFlight && !queue.queuedResets);
    });
    const before = await page.evaluate(async () => {
      const { runEpoch, level, paused } = (await import('./src/main.js')).getRuntimeStats();
      return { runEpoch, level, paused };
    });
    assert.equal(before.level, 9);
    return { page, context, errors, workers, before };
  } catch (error) {
    await context.close();
    throw error;
  }
}

async function sample(page, kind) {
  await page.bringToFront();
  const label = kind === 'preview' ? 'Preview save code' : 'Create save code';
  const button = page.getByRole('button', { name: label, exact: true });
  await waitForAsync(page, () => document.visibilityState === 'visible');
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  return button.evaluate((trigger, kind) => new Promise((resolve, reject) => {
    const input = document.querySelector('#portable-input');
    const output = document.querySelector('#portable-code');
    const status = document.querySelector('#portable-status');
    const preview = document.querySelector('#portable-preview');
    if (trigger.disabled) { reject(Error('Portable control did not settle before measurement.')); return; }
    if (kind === 'preview') input.dispatchEvent(new Event('input', { bubbles: true }));
    else output.value = '';
    trigger.focus({ preventScroll: true });
    let complete, frame, focus, clickReturned;
    let deadline, frameRequest, focusRequest;
    const observer = new MutationObserver(check);
    const start = performance.now();

    function cleanUp() {
      observer.disconnect();
      clearTimeout(deadline);
      clearTimeout(focusRequest);
      cancelAnimationFrame(frameRequest);
    }
    function check() {
      if (status.classList.contains('error')) {
        cleanUp();
        reject(Error('Portable ' + kind + ' failed: ' + status.textContent));
        return;
      }
      const ready = kind === 'preview' ? [...preview.querySelectorAll('button')].some(node => node.textContent === 'Load this checkpoint') : !!output.value;
      if (ready && complete === undefined) complete = performance.now() - start;
      if ([complete, frame, focus, clickReturned].some(value => value === undefined)) return;
      cleanUp();
      resolve({
        completionMs: complete, clickHandlerMs: clickReturned, firstFrameMs: frame, focusProbeMs: focus,
        frameBeforeCompletion: frame < complete, focusBeforeCompletion: focus < complete,
      });
    }

    observer.observe(status, { childList: true, subtree: true, characterData: true, attributes: true });
    observer.observe(preview, { childList: true, subtree: true });
    deadline = setTimeout(() => { cleanUp(); reject(Error('Timed out waiting for portable UI or its probes.')); }, 15000);
    frameRequest = requestAnimationFrame(() => { frame = performance.now() - start; check(); });
    focusRequest = setTimeout(() => {
      output.focus({ preventScroll: true });
      if (document.activeElement !== output) { cleanUp(); reject(Error('Scheduled focus did not reach the export field.')); return; }
      focus = performance.now() - start;
      check();
    }, 0);
    trigger.click();
    clickReturned = performance.now() - start;
    check();
  }), kind);
}

function median(values) {
  return values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];
}

async function pairs(pages, kind, expected) {
  const rawPairs = [];
  let coldPair;
  const coldCount = kind === 'preview' ? 1 : 0;
  for (let index = 0; index < coldCount + warmupPairs + measuredPairs; index++) {
    const baselineFirst = index % 2 === 0;
    const pair = { baselineFirst };
    for (const side of baselineFirst ? ['baseline', 'candidate'] : ['candidate', 'baseline']) {
      const { page } = pages[side];
      pair[side] = await sample(page, kind);
      if (kind === 'preview') {
        const preview = page.locator('#portable-preview');
        assert.equal(await preview.locator('h3').textContent(), expected.summary.title);
        const previewText = await preview.textContent();
        assert.ok(previewText.includes('Level ' + expected.summary.level));
        assert.ok(previewText.includes(expected.summary.towerCount + ' defenses'));
        assert.ok(previewText.includes(expected.summary.soldierCount + ' soldiers'));
        pair[side].previewText = previewText;
        assert.match(await page.locator('#portable-status').textContent(), /^Validated checkpoint/);
      } else {
        assert.equal(await page.locator('#portable-code').inputValue(), expected.code, 'Manual-slot UI transport must match exactly.');
      }
    }
    if (kind === 'preview') assert.equal(pair.baseline.previewText, pair.candidate.previewText);
    if (coldCount && index === 0) coldPair = pair;
    else if (index >= coldCount + warmupPairs) rawPairs.push(pair);
  }
  const fields = ['completionMs', 'clickHandlerMs', 'firstFrameMs', 'focusProbeMs'];
  const medians = Object.fromEntries(Object.keys(roots).map(side => [side,
    Object.fromEntries(fields.map(field => [field, median(rawPairs.map(pair => pair[side][field]))])),
  ]));
  const beforeCounts = field => Object.fromEntries(Object.keys(roots).map(side => [side, rawPairs.filter(pair => pair[side][field]).length]));
  return {
    ...(coldPair ? { coldPair } : {}), rawPairs, medians,
    frameBeforeCompletionPairs: beforeCounts('frameBeforeCompletion'),
    focusBeforeCompletionPairs: beforeCounts('focusBeforeCompletion'),
  };
}

async function run() {
  const modules = { baseline: await load('baseline'), candidate: await load('candidate') };
  const { baseline, candidate } = modules;
  assert.equal(baseline.source.name, 'slimewar');
  assert.equal(candidate.source.name, baseline.source.name);
  for (const module of ['portable', 'engine', 'storage', 'flood']) {
    assert.equal(candidate.source[module].sha256, baseline.source[module].sha256, 'Benchmark the preview change in isolation.');
  }
  assert.notEqual(candidate.source.main.sha256, baseline.source.main.sha256);
  assert.equal(baseline.source.previewWorker, null);
  assert.ok(candidate.source.previewWorker);
  const server = localServer();
  let browser;
  try {
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] });
    const origin = 'http://127.0.0.1:' + server.address().port;
    const results = [];
    for (const raw of [false, true]) {
      const name = raw ? 'native-raw-extension' : 'native-compact';
      const fixture = campaign(baseline.engine, raw);
      assert.deepEqual(campaign(candidate.engine, raw), fixture);
      const code = baseline.portable.encodePortableSave(fixture);
      assert.equal(candidate.portable.encodePortableSave(fixture), code);
      const portable = baseline.portable.decodePortableSave(code);
      assert.deepEqual(candidate.portable.decodePortableSave(code), portable);
      assert.deepEqual(portable.state, { ...fixture, events: [] });
      const pages = {};
      try {
        for (const side of Object.keys(roots)) pages[side] = await preparePage(browser, origin, side, fixture, code);
        const expected = { code, summary: portable.summary };
        const preview = await pairs(pages, 'preview', expected);
        const exportControl = await pairs(pages, 'export', expected);
        for (const { page, before, errors } of Object.values(pages)) {
          const after = await page.evaluate(async () => {
            const { runEpoch, level, paused } = (await import('./src/main.js')).getRuntimeStats();
            return { runEpoch, level, paused };
          });
          assert.deepEqual(after, before, 'Preview and export must preserve the active run.');
          assert.deepEqual(errors, []);
          assert.deepEqual(await page.evaluate(() => window.__benchmarkUnhandled), []);
        }
        const workers = Object.fromEntries(Object.keys(roots).map(side => [side, pages[side].workers]));
        assert.deepEqual(workers.baseline, []);
        if (raw) {
          assert.equal(workers.candidate.length, 1 + warmupPairs + measuredPairs);
          assert.ok(workers.candidate.every(url => url.endsWith('/src/portable-preview-worker.js')), 'Every large candidate preview must dispatch a real preview Worker.');
        } else {
          assert.deepEqual(workers.candidate, [], 'Compact candidate previews should complete directly.');
        }
        results.push({
          name, tileCount: fixture.tiles.length, codeBytes: Buffer.byteLength(code), codeSha256: hash(code),
          checksum: JSON.parse(code).checksum, summary: portable.summary, previewText: preview.rawPairs[0].candidate.previewText,
          preview, export: exportControl, workers, completeStateMatched: true, identicalCodeBytes: true,
        });
        console.log(name, JSON.stringify({ preview: preview.medians, export: exportControl.medians }));
      } finally {
        await Promise.allSettled(Object.values(pages).map(({ context }) => context.close()));
      }
    }
    for (const side of Object.keys(roots)) assert.deepEqual(await metadata(roots[side]), modules[side].source);
    const report = {
      comparison: 'portable-browser-preview',
      scope: 'Real portable UI in isolated visible Chromium pages at a mobile viewport. A DOM click starts each action. Timings end when preview or export is reflected in the DOM. Scheduled animation-frame and readonly-field focus probes measure browser event-loop availability, not physical input latency. Fixture paste, page startup and parity checks are outside timing. Export control includes a real IndexedDB manual-slot read and main-thread encoding. No latency threshold.',
      browser: await browser.version(), node: process.version,
      host: { platform: process.platform, arch: process.arch, availableParallelism: availableParallelism() },
      viewport, sources: { baseline: baseline.source, candidate: candidate.source },
      warmupPairs, measuredPairs, completeStateMatched: true, identicalCodeBytes: true, workerObserved: true, results,
    };
    const json = JSON.stringify(report, null, 2) + '\n';
    if (output) await fs.writeFile(path.resolve(output), json);
    else process.stdout.write(json);
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
}

run().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
