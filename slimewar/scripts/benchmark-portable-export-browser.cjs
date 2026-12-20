/** Profile the real manual-slot portable export and explicit clipboard action. */
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const http = require('node:http');
const { availableParallelism } = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const { waitForAsync } = require('./await-browser.cjs');

const args = process.argv.slice(2);
const baselineOnly = args[0] === '--baseline-only';
if (args.length !== 3 || args.slice(baselineOnly ? 1 : 0).some(arg => arg.startsWith('--'))) {
  console.error('Usage: node scripts/benchmark-portable-export-browser.cjs [--baseline-only] BASELINE_ROOT [CANDIDATE_ROOT] OUTPUT_JSON');
  process.exit(2);
}
const roots = baselineOnly ? { baseline: path.resolve(args[1]) } : {
  baseline: path.resolve(args[0]), candidate: path.resolve(args[1]),
};
if (!baselineOnly) assert.notEqual(roots.baseline, roots.candidate);
const output = path.resolve(args[2]);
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
const timingFields = ['completionMs', 'clickHandlerMs', 'longestFrameGapMs', 'firstFrameMs', 'frameCountBeforeCompletion'];
const phaseFields = ['slotReadMs', 'restoreStateMs', 'encodePortableSaveMs', 'outputAssignmentMs', 'statusByteCountMs'];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

async function sourceFile(root, relativePath, optional = false) {
  const file = path.join(root, relativePath);
  try { return { path: file, sha256: hash(await fs.readFile(file)) }; }
  catch (error) { if (optional && error.code === 'ENOENT') return null; throw error; }
}

async function metadata(root) {
  const [main, portable, engine, storage, flood, validate, previewWorker, exportWorker, packageJson] = await Promise.all([
    sourceFile(root, 'src/main.js'), sourceFile(root, 'src/portable.js'), sourceFile(root, 'src/engine.js'),
    sourceFile(root, 'src/storage.js'), sourceFile(root, 'src/flood.js'), sourceFile(root, 'src/validate.js'),
    sourceFile(root, 'src/portable-preview-worker.js', true), sourceFile(root, 'src/portable-export-worker.js', true),
    fs.readFile(path.join(root, 'package.json'), 'utf8'),
  ]);
  const { name, version } = JSON.parse(packageJson);
  return { root, name, version, packageJsonSha256: hash(packageJson), main, portable, engine, storage, flood, validate, previewWorker, exportWorker };
}

async function load(root) {
  const source = await metadata(root);
  const [engine, portable] = await Promise.all([
    import(pathToFileURL(source.engine.path)), import(pathToFileURL(source.portable.path)),
  ]);
  return { source, engine, portable };
}

function campaign(engine, raw) {
  const state = engine.createLevel(2, 'campaign', seed);
  state.coins = 2500;
  for (const [type, x, y] of placements) assert.ok(engine.placeTower(state, type, x, y).ok, type);
  assert.ok(engine.startWave(state).ok);
  engine.tick(state, 0.3);
  if (raw) state.tiles.at(-1).benchmarkExtension = { 'note"\\details': '守望 🌊 — Flood', values: [1, null, true, false] };
  assert.equal(state.tiles.length, 20_000);
  assert.ok(engine.validateState(state));
  return state;
}

// Serve these probes only to a separate baseline diagnostics page. The paired
// timing contexts receive byte-identical application modules from each checkout.
function instrumentBaseline(source) {
  const spans = [
    ['slotReadMs', 'const loaded=await slotLoads.request(()=>({index:Number(choice),isCurrent:current}),{urgent:true});'],
    ['restoreStateMs', 'candidate=restoreState(loaded.result);'],
    ['encodePortableSaveMs', 'const code=encodePortableSave(candidate);'],
    ['outputAssignmentMs', 'output.value=code;'],
  ];
  for (const [phase, statement] of spans) {
    assert.equal(source.split(statement).length, 2, 'Cannot isolate baseline export phase ' + phase);
    source = source.replace(statement, `const profile_${phase}=performance.now();${statement}globalThis.__portableExportPhases.${phase}=performance.now()-profile_${phase};`);
  }
  const byteCount = 'formatAmount(new TextEncoder().encode(code).length)';
  const exported = 'output.value=code;globalThis.__portableExportPhases.outputAssignmentMs=performance.now()-profile_outputAssignmentMs;';
  const report = 'report(`Save code created (${'+ byteCount +'} bytes).';
  const anchor = exported + report;
  assert.equal(source.split(anchor).length, 2, 'Cannot isolate baseline export status count.');
  return source.replace(anchor, exported + 'const profile_statusByteCountMs=performance.now();const profile_byteLabel=' + byteCount + ';globalThis.__portableExportPhases.statusByteCountMs=performance.now()-profile_statusByteCountMs;report(`Save code created (${profile_byteLabel} bytes).');
}

function localServer(profileSource) {
  return http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://127.0.0.1');
      const [, side, ...segments] = decodeURIComponent(url.pathname).split('/');
      const profile = side === 'baseline-phases';
      const checkout = profile ? 'baseline' : side;
      if (!Object.hasOwn(roots, checkout)) return response.writeHead(404).end();
      const relative = segments.join('/') || 'index.html';
      if (relative === 'fixture-seed.html') {
        return response.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' })
          .end('<!doctype html><title>Portable export benchmark setup</title>');
      }
      const root = roots[checkout], file = path.resolve(root, relative);
      const type = mime[path.extname(file)];
      if (!file.startsWith(root + path.sep) || !type) return response.writeHead(404).end();
      const data = profile && relative === 'src/main.js' ? profileSource : await fs.readFile(file);
      response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(data);
    } catch { response.writeHead(404).end(); }
  });
}

async function currentRun(page) {
  return page.evaluate(async () => {
    const { runEpoch, level, paused } = (await import('./src/main.js')).getRuntimeStats();
    return { runEpoch, level, paused };
  });
}

async function preparePage(browser, origin, side, fixture) {
  const context = await browser.newContext({ viewport, hasTouch: true, serviceWorkers: 'block' });
  try {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
    const page = await context.newPage();
    const errors = [], workers = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('worker', worker => workers.push(new URL(worker.url()).pathname));
    await page.addInitScript(() => {
      window.__portableExportPhases = {};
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
    await waitForAsync(page, async () => {
      const { autosave, preferences, slotLoads } = (await import('./src/main.js')).getRuntimeStats();
      return [autosave, preferences, slotLoads].every(queue => !queue.pending && !queue.inFlight && !queue.queuedResets);
    });
    const before = await currentRun(page);
    assert.equal(before.level, 9);
    return { context, page, errors, workers, before };
  } catch (error) {
    await context.close();
    throw error;
  }
}

async function sample(page, expectedCode, diagnostic = false) {
  await page.bringToFront();
  await waitForAsync(page, () => document.visibilityState === 'visible');
  const button = page.getByRole('button', { name: 'Create save code', exact: true });
  const measurement = await button.evaluate((trigger, diagnostic) => new Promise((resolve, reject) => {
    const output = document.querySelector('#portable-code');
    const status = document.querySelector('#portable-status');
    if (trigger.disabled) { reject(Error('Export control is unavailable before measurement.')); return; }
    output.value = '';
    if (diagnostic) window.__portableExportPhases = {};
    let start, completionMs, clickHandlerMs, frameRequest, settledFrames = 0;
    const frames = [0];
    const observer = new MutationObserver(checkCompletion);
    const deadline = setTimeout(() => fail('Timed out waiting for the export or its post-completion frame.'), 20000);

    function cleanUp() {
      clearTimeout(deadline);
      observer.disconnect();
      cancelAnimationFrame(frameRequest);
    }
    function fail(message) { cleanUp(); reject(Error(message)); }
    function checkCompletion() {
      if (status.classList.contains('error')) { fail('Portable export failed: ' + status.textContent); return; }
      if (output.value && status.textContent.startsWith('Save code created') && completionMs === undefined) completionMs = performance.now() - start;
    }
    function collectFrame() {
      frames.push(performance.now() - start);
      if (completionMs === undefined) { frameRequest = requestAnimationFrame(collectFrame); return; }
      const gaps = frames.slice(1).map((frame, index) => frame - frames[index]);
      cleanUp();
      resolve({
        completionMs, clickHandlerMs, longestFrameGapMs: Math.max(...gaps), firstFrameMs: frames[1],
        frameCountBeforeCompletion: frames.slice(1).filter(frame => frame < completionMs).length,
        ...(diagnostic ? { phases: window.__portableExportPhases } : {}),
      });
    }
    function startWhenSettled() {
      if (++settledFrames < 3) { frameRequest = requestAnimationFrame(startWhenSettled); return; }
      observer.observe(status, { childList: true, subtree: true, characterData: true, attributes: true });
      frameRequest = requestAnimationFrame(collectFrame);
      start = performance.now();
      trigger.click();
      clickHandlerMs = performance.now() - start;
      checkCompletion();
    }
    frameRequest = requestAnimationFrame(startWhenSettled);
  }), diagnostic);
  assert.equal(await page.locator('#portable-code').inputValue(), expectedCode, 'Manual export must return exact portable code.');
  return measurement;
}

function summarize(samples, fields) {
  return Object.fromEntries(fields.map(field => {
    const ordered = samples.map(row => row[field]).sort((a, b) => a - b);
    assert.ok(ordered.every(value => Number.isFinite(value) && value >= 0), field);
    return [field, ordered[Math.floor(ordered.length / 2)]];
  }));
}

async function measure(pages, expectedCode) {
  const rawPairs = [];
  let coldPair;
  for (let index = 0; index < 1 + warmupPairs + measuredPairs; index++) {
    const baselineFirst = baselineOnly || index % 2 === 0;
    const pair = { baselineFirst };
    const sides = baselineFirst ? Object.keys(pages) : Object.keys(pages).reverse();
    for (const side of sides) pair[side] = await sample(pages[side].page, expectedCode);
    if (index === 0) coldPair = pair;
    else if (index > warmupPairs) rawPairs.push(pair);
  }
  const medians = Object.fromEntries(Object.keys(pages).map(side => [side, summarize(rawPairs.map(pair => pair[side]), timingFields)]));
  return { coldPair, rawPairs, medians };
}

async function measurePhases(page, expectedCode) {
  const rawSamples = [];
  for (let index = 0; index < warmupPairs + measuredPairs; index++) {
    const { phases } = await sample(page, expectedCode, true);
    if (index >= warmupPairs) rawSamples.push(phases);
  }
  return { rawSamples, medians: summarize(rawSamples, phaseFields) };
}

async function copyCode(page, expectedCode) {
  await page.bringToFront();
  await page.evaluate(() => navigator.clipboard.writeText('portable-export-benchmark-before-copy'));
  await page.getByRole('button', { name: 'Copy save code', exact: true }).click();
  await waitForAsync(page, () => document.querySelector('#portable-status').textContent.startsWith('Save code copied.'));
  const code = await page.evaluate(() => navigator.clipboard.readText());
  assert.equal(code, expectedCode, 'Explicit Copy save code must place the full code on the test clipboard.');
  return { matched: true, sha256: hash(code), bytes: Buffer.byteLength(code) };
}

async function checkPage({ page, errors, before }) {
  assert.deepEqual(await currentRun(page), before, 'Export must preserve the current run.');
  assert.deepEqual(errors, []);
  assert.deepEqual(await page.evaluate(() => window.__benchmarkUnhandled), []);
}

async function run() {
  const sources = {}, modules = {};
  for (const [side, root] of Object.entries(roots)) {
    modules[side] = await load(root);
    sources[side] = modules[side].source;
    assert.equal(sources[side].name, 'slimewar');
  }
  if (!baselineOnly) {
    assert.notEqual(sources.baseline.main.sha256, sources.candidate.main.sha256);
    for (const module of ['engine', 'flood', 'validate']) assert.equal(sources.baseline[module].sha256, sources.candidate[module].sha256);
  }
  const profileSource = instrumentBaseline(await fs.readFile(sources.baseline.main.path, 'utf8'));
  const server = localServer(profileSource);
  let browser;
  try {
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] });
    const origin = 'http://127.0.0.1:' + server.address().port;
    const results = [];
    for (const raw of [false, true]) {
      const name = raw ? 'native-raw-extension' : 'native-compact';
      const fixture = campaign(modules.baseline.engine, raw);
      const code = modules.baseline.portable.encodePortableSave(fixture);
      const portable = modules.baseline.portable.decodePortableSave(code);
      assert.deepEqual(portable.state, { ...fixture, events: [] });
      if (!baselineOnly) {
        assert.deepEqual(campaign(modules.candidate.engine, raw), fixture);
        assert.equal(modules.candidate.portable.encodePortableSave(fixture), code);
        assert.deepEqual(modules.candidate.portable.decodePortableSave(code), portable);
      }
      const pages = {}, clipboard = {}, workers = {};
      let exportTiming, baselinePhases;
      try {
        for (const side of Object.keys(roots)) pages[side] = await preparePage(browser, origin, side, fixture);
        exportTiming = await measure(pages, code);
        for (const [side, pageInfo] of Object.entries(pages)) {
          clipboard[side] = await copyCode(pageInfo.page, code);
          workers[side] = pageInfo.workers;
          await checkPage(pageInfo);
        }
        assert.deepEqual(workers.baseline, []);
        const diagnosis = await preparePage(browser, origin, 'baseline-phases', fixture);
        try {
          baselinePhases = await measurePhases(diagnosis.page, code);
          await checkPage(diagnosis);
        } finally { await diagnosis.context.close(); }
      } finally { await Promise.allSettled(Object.values(pages).map(({ context }) => context.close())); }
      console.log(name, JSON.stringify({ export: exportTiming.medians, baselinePhases: baselinePhases.medians }));
      results.push({
        name, tileCount: fixture.tiles.length, codeBytes: Buffer.byteLength(code), codeSha256: hash(code),
        checksum: JSON.parse(code).checksum, summary: portable.summary, export: exportTiming, baselinePhases, clipboard,
        workers, identicalCodeBytes: true, completeStateMatched: true,
      });
    }
    for (const [side, root] of Object.entries(roots)) assert.deepEqual(await metadata(root), sources[side]);
    const report = {
      comparison: 'portable-browser-export', mode: baselineOnly ? 'baseline-only' : 'comparison',
      scope: 'Actual manual-slot export UI with a real IndexedDB read and exact portable code checking. A DOM click starts each measurement from an animation frame. The longest gap includes the first frame after the success status. Phase diagnostics use separate baseline pages with isolated source annotations. The clipboard control uses an actual Playwright click and Chromium clipboard readback outside timing. No performance threshold or physical input measurement.',
      browser: await browser.version(), node: process.version,
      host: { platform: process.platform, arch: process.arch, availableParallelism: availableParallelism() },
      viewport, sources, baselineInstrumentedMainSha256: hash(profileSource), warmupPairs, measuredPairs,
      identicalCodeBytes: true, completeStateMatched: true, clipboardMatched: true, results,
    };
    await fs.writeFile(output, JSON.stringify(report, null, 2) + '\n');
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
}

run().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
