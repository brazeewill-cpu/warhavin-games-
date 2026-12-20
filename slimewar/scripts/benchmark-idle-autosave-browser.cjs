/** Count real app and IndexedDB checkpoint work on a controlled animation clock. */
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
  console.error('Usage: node scripts/benchmark-idle-autosave-browser.cjs [--baseline-only] BASELINE_ROOT [CANDIDATE_ROOT] OUTPUT_JSON');
  process.exit(2);
}
const roots = baselineOnly ? { baseline: path.resolve(args[1]) } : {
  baseline: path.resolve(args[0]), candidate: path.resolve(args[1]),
};
if (!baselineOnly) assert.notEqual(roots.baseline, roots.candidate);
const output = path.resolve(args[2]);
const viewport = { width: 390, height: 844 };
const frameStepMs = 100;
const framesPerWindow = 51;
const windows = 4;
const logicalMilliseconds = frameStepMs * framesPerWindow * windows;
const measuredPairs = 3;
const seed = 24681357;
const placements = [
  ['bolt', 5, 5], ['frost', 6, 5], ['mortar', 7, 5], ['barracks', 4, 6],
  ['barrier', 5, 6], ['arc', 6, 6], ['barracks', 7, 6], ['medic', 5, 7],
  ['relay', 6, 7], ['barrier', 7, 7],
];
const sourceNames = ['main', 'engine', 'storage', 'checkpoints', 'flood'];
const counterFields = ['requests', 'coalesced', 'captures', 'writes', 'completed', 'failed', 'canceled'];
const phaseFields = ['validationCalls', 'validationMs', 'encodeCalls', 'encodeMs', 'commitCalls', 'commitMs', 'receiptCalls', 'receiptMs'];
const contentTypes = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.webmanifest': 'application/manifest+json',
};
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

async function metadata(root) {
  const manifest = await fs.readFile(path.join(root, 'package.json'), 'utf8');
  const { name, version } = JSON.parse(manifest);
  const modules = await Promise.all(sourceNames.map(async name => {
    const filename = path.join(root, 'src', name + '.js');
    return [name, { path: filename, sha256: hash(await fs.readFile(filename)) }];
  }));
  return { root, name, version, packageJsonSha256: hash(manifest), ...Object.fromEntries(modules) };
}

function stateHash(state) {
  const { checkpointAt, ...persistent } = state;
  return hash(JSON.stringify(persistent));
}

function scenario(engine, storage, name) {
  const initial = engine.createLevel(2, 'campaign', seed);
  initial.coins = 2500;
  for (const [type, x, y] of placements) assert.ok(engine.placeTower(initial, type, x, y).ok, type);
  if (name !== 'unchanged-build') assert.ok(engine.startWave(initial).ok);
  initial.events = [];
  assert.ok(engine.validateState(initial));
  assert.equal(initial.tiles.length, 20_000);
  const paused = name === 'paused-wave';
  const simulation = structuredClone(initial);
  simulation.session = { speed: 1, paused };
  const expected = () => {
    assert.ok(engine.validateState(simulation));
    const normalized = storage.decodeState(storage.encodeState(simulation));
    return { elapsed: normalized.elapsed, coins: normalized.coins, phase: normalized.phase, stateSha256: stateHash(normalized) };
  };
  const before = expected();
  const boundaries = [];
  for (let index = 0; index < windows; index++) {
    if (name === 'active-wave') {
      for (let frame = 0; frame < framesPerWindow; frame++) {
        engine.tick(simulation, frameStepMs / 1000);
        simulation.events = [];
      }
      assert.equal(simulation.phase, 'wave');
    }
    boundaries.push(expected());
  }
  return { initial, paused, before, boundaries };
}

// These probes annotate exact production statements only in the loopback
// pages. The queue, validation, codec and IndexedDB adapter remain operative.
function annotate(source, anchor, replacement) {
  assert.equal(source.split(anchor).length, 2, 'Could not isolate checkout statement: ' + anchor);
  return source.replace(anchor, replacement);
}
async function instrumentedSources(source) {
  let [main, storage] = await Promise.all(['main', 'storage'].map(name => fs.readFile(source[name].path, 'utf8')));
  const validation = 'game.validateState(source)';
  main = annotate(main, validation, `(()=>{const at=performance.now();try{return ${validation};}finally{globalThis.__recordCheckpointPhase?.('validation',at);}})()`);
  const encoding = 'const snapshot = encodeState(state);';
  storage = annotate(storage, encoding, `const benchmarkEncodeAt = performance.now();${encoding}globalThis.__recordCheckpointPhase?.('encode',benchmarkEncodeAt);`);
  const persist = 'await adapter.set(key, record);';
  const commit = storage.includes('async hasAutoReceipt(receipt)')
    ? persist + '\n      return { ok: true, durable: true, savedAt: record.savedAt, ...(receipt === undefined ? {} : { receipt }) };'
    : persist + ' return { ok: true, durable: true, savedAt: record.savedAt };';
  storage = annotate(storage, commit, commit.replace(persist,
    `const benchmarkCommitAt = performance.now();${persist}if(key==='auto')globalThis.__recordCheckpointPhase?.('commit',benchmarkCommitAt);`));
  const receipt = "const record = await read('auto');";
  if (storage.includes('async hasAutoReceipt(receipt)')) {
    storage = annotate(storage, receipt, `const benchmarkReceiptAt=performance.now();${receipt}globalThis.__recordCheckpointPhase?.('receipt',benchmarkReceiptAt);`);
  }
  return { 'src/main.js': main, 'src/storage.js': storage };
}

function localServer(instrumented) {
  return http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://127.0.0.1');
      const [, side, ...segments] = decodeURIComponent(url.pathname).split('/');
      if (!Object.hasOwn(roots, side)) return response.writeHead(404).end();
      const relative = segments.join('/') || 'index.html';
      if (relative === 'fixture-seed.html') {
        return response.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' })
          .end('<!doctype html><title>Idle checkpoint benchmark setup</title>');
      }
      const root = roots[side], file = path.resolve(root, relative);
      const type = contentTypes[path.extname(file)];
      if (!file.startsWith(root + path.sep) || !type) return response.writeHead(404).end();
      const data = Object.hasOwn(instrumented[side], relative) ? instrumented[side][relative] : await fs.readFile(file);
      response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(data);
    } catch { response.writeHead(404).end(); }
  });
}

async function prepare(page, baseUrl, fixture) {
  await page.addInitScript(() => {
    const callbacks = new Map();
    let nextId = 0, clock = 0;
    window.requestAnimationFrame = callback => { const id = ++nextId; callbacks.set(id, callback); return id; };
    window.cancelAnimationFrame = id => callbacks.delete(id);
    window.__deliverCheckpointFrames = (count, stepMs) => {
      let deliveries = 0;
      for (let frame = 0; frame < count; frame++) {
        clock += stepMs;
        const pending = [...callbacks.keys()];
        if (!pending.length) throw new Error('The game frame pump did not schedule its next callback.');
        for (const id of pending) {
          const callback = callbacks.get(id);
          callbacks.delete(id);
          if (callback) { callback(clock); deliveries++; }
        }
      }
      return deliveries;
    };
    window.__checkpointUnhandled = [];
    window.addEventListener('unhandledrejection', event => window.__checkpointUnhandled.push(String(event.reason)));
    window.__recordCheckpointPhase = (name, start) => {
      const phases = window.__checkpointPhases;
      if (!phases) return;
      phases[name + 'Calls']++;
      phases[name + 'Ms'] += performance.now() - start;
    };
  });
  await page.goto(baseUrl + 'fixture-seed.html');
  await page.evaluate(async state => {
    const store = await (await import('./src/storage.js')).openSaveStore();
    try {
      if (store.backend !== 'indexedDB') throw new Error('The fixture must use IndexedDB.');
      await store.writeSettings({ quality: 360, audio: false, announcements: false, reducedMotion: true });
      await store.saveAuto(state);
    } finally { await store.close(); }
  }, fixture.initial);
  await page.goto(baseUrl, { waitUntil: 'load' });
  await page.evaluate(async stepMs => {
    const { getRuntimeStats } = await import('./src/main.js');
    const start = getRuntimeStats();
    if (document.hidden || !start.paused || start.faulted || start.level !== 2) throw new Error('A visible saved run must start paused.');
    // Initialize the app's previous frame timestamp while the run is paused.
    window.__deliverCheckpointFrames(1, stepMs);
  }, frameStepMs);
  await settle(page);
  if (!fixture.paused) {
    await page.locator('#pause-button').evaluate(button => button.click());
    await settle(page);
  }
}

function settle(page) {
  return waitForAsync(page, async () => {
    const { autosave, faulted } = (await import('./src/main.js')).getRuntimeStats();
    if (faulted || autosave.failed) throw new Error('Unexpected game or checkpoint fault.');
    return !autosave.pending && !autosave.inFlight && !autosave.queuedResets;
  }, { interval: 4 });
}

async function durableState(page) {
  return page.evaluate(async () => {
    const store = await (await import('./src/storage.js')).openSaveStore();
    try {
      if (store.backend !== 'indexedDB') throw new Error('A checkpoint read must use IndexedDB.');
      const { checkpointAt, ...state } = await store.loadAuto();
      const content = new TextEncoder().encode(JSON.stringify(state));
      const digest = await crypto.subtle.digest('SHA-256', content);
      const stateSha256 = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
      const { elapsed, coins, phase } = state;
      return { elapsed, coins, phase, stateSha256, checkpointAt, normalizedStateBytes: content.byteLength };
    } finally { await store.close(); }
  });
}

function verifyState(actual, expected) {
  const { checkpointAt, normalizedStateBytes, ...state } = actual;
  assert.ok(Number.isSafeInteger(checkpointAt) && checkpointAt > 0);
  assert.ok(Number.isInteger(normalizedStateBytes) && normalizedStateBytes > 0);
  assert.deepEqual(state, expected, 'Read-back state must match the deterministic fixture excluding the checkpoint timestamp.');
}

async function runTrial(browser, origin, side, fixture, writeWindows) {
  const context = await browser.newContext({ viewport, hasTouch: true, serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await prepare(page, origin + '/' + side + '/', fixture);
    const initial = await durableState(page);
    verifyState(initial, fixture.before);
    const measurements = [];
    let previous = initial;
    for (let index = 0; index < windows; index++) {
      const before = await page.evaluate(async ({ frameStepMs, framesPerWindow, phaseFields }) => {
        const snapshot = (await import('./src/main.js')).getRuntimeStats();
        window.__checkpointPhases = Object.fromEntries(phaseFields.map(key => [key, 0]));
        const deliveries = window.__deliverCheckpointFrames(framesPerWindow, frameStepMs);
        return { autosave: snapshot.autosave, deliveries };
      }, { frameStepMs, framesPerWindow, phaseFields });
      assert.ok(before.deliveries >= framesPerWindow);
      if (!writeWindows) await page.waitForFunction(() => window.__checkpointPhases.receiptCalls === 1, null, { polling: 10 });
      await settle(page);
      const row = await page.evaluate(async fields => {
        const { autosave, elapsed, resources, phase, paused } = (await import('./src/main.js')).getRuntimeStats();
        const counters = Object.fromEntries(fields.map(key => [key, autosave[key]]));
        const phases = window.__checkpointPhases;
        window.__checkpointPhases = null;
        return { counters, phases, elapsed, resources, phase, paused };
      }, counterFields);
      for (const field of counterFields) row.counters[field] -= before.autosave[field];
      const expectedWrites = writeWindows ? 1 : 0;
      for (const field of ['requests', 'captures', 'writes', 'completed']) assert.equal(row.counters[field], expectedWrites, side + ' ' + field);
      for (const field of ['coalesced', 'failed', 'canceled']) assert.equal(row.counters[field], 0, side + ' ' + field);
      for (const phase of ['validation', 'encode', 'commit']) assert.equal(row.phases[phase + 'Calls'], expectedWrites);
      assert.equal(row.phases.receiptCalls, expectedWrites ? 0 : 1);
      assert.equal(row.elapsed, fixture.boundaries[index].elapsed);
      assert.equal(row.resources, fixture.boundaries[index].coins);
      assert.equal(row.phase, fixture.boundaries[index].phase);
      assert.equal(row.paused, fixture.paused);
      const durable = await durableState(page);
      verifyState(durable, fixture.boundaries[index]);
      if (expectedWrites) assert.ok(durable.checkpointAt > previous.checkpointAt, 'A committed checkpoint moves its durable timestamp forward.');
      else assert.equal(durable.checkpointAt, previous.checkpointAt, 'An unchanged run must retain its existing checkpoint.');
      previous = durable;
      measurements.push({ window: index + 1, deliveredFrames: framesPerWindow, deliveredCallbacks: before.deliveries, logicalMilliseconds: (index + 1) * frameStepMs * framesPerWindow, ...row, durable });
    }
    const total = (key, fields) => Object.fromEntries(fields.map(field => [field, measurements.reduce((sum, row) => sum + row[key][field], 0)]));
    assert.deepEqual(errors, []);
    assert.deepEqual(await page.evaluate(() => window.__checkpointUnhandled), []);
    return { initial, counters: total('counters', counterFields), phases: total('phases', phaseFields), windows: measurements, completeStateMatched: true };
  } finally { await context.close(); }
}

function medians(rows, key, fields) {
  return Object.fromEntries(fields.map(field => {
    const values = rows.map(row => row[key][field]).toSorted((a, b) => a - b);
    assert.ok(values.every(value => Number.isFinite(value) && value >= 0), field);
    return [field, values[Math.floor(values.length / 2)]];
  }));
}

async function run() {
  const sources = {}, modules = {};
  for (const [side, root] of Object.entries(roots)) {
    const source = sources[side] = await metadata(root);
    assert.equal(source.name, 'slimewar');
    const [engine, storage] = await Promise.all([import(pathToFileURL(source.engine.path)), import(pathToFileURL(source.storage.path))]);
    modules[side] = { engine, storage };
  }
  if (!baselineOnly) {
    assert.notEqual(sources.baseline.main.sha256, sources.candidate.main.sha256);
    assert.notEqual(sources.baseline.storage.sha256, sources.candidate.storage.sha256);
    for (const name of ['engine', 'checkpoints', 'flood']) assert.equal(sources.baseline[name].sha256, sources.candidate[name].sha256);
  }
  const instrumented = Object.fromEntries(await Promise.all(Object.entries(sources).map(async ([side, source]) => [side, await instrumentedSources(source)])));
  const server = localServer(instrumented);
  let browser;
  try {
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] });
    const origin = 'http://127.0.0.1:' + server.address().port;
    const results = [];
    for (const name of ['unchanged-build', 'paused-wave', 'active-wave']) {
      const fixture = scenario(modules.baseline.engine, modules.baseline.storage, name);
      if (!baselineOnly) assert.deepEqual(scenario(modules.candidate.engine, modules.candidate.storage, name), fixture);
      const rawPairs = [];
      for (let index = 0; index < measuredPairs; index++) {
        const baselineFirst = baselineOnly || index % 2 === 0;
        const pair = { baselineFirst };
        for (const side of baselineFirst ? Object.keys(roots) : Object.keys(roots).reverse()) {
          pair[side] = await runTrial(browser, origin, side, fixture, side === 'baseline' || name === 'active-wave');
        }
        rawPairs.push(pair);
      }
      const timing = Object.fromEntries(Object.keys(roots).map(side => {
        const rows = rawPairs.map(pair => pair[side]);
        return [side, { counters: medians(rows, 'counters', counterFields), phases: medians(rows, 'phases', phaseFields) }];
      }));
      results.push({
        name, seed, tileCount: fixture.initial.tiles.length, towerCount: fixture.initial.towers.length,
        initialPhase: fixture.initial.phase, initiallyPaused: fixture.paused, expectedInitial: fixture.before,
        expectedWindows: fixture.boundaries, rawPairs, medians: timing, completeStateMatched: true,
      });
      console.log(name, JSON.stringify(timing));
    }
    for (const [side, root] of Object.entries(roots)) assert.deepEqual(await metadata(root), sources[side]);
    const report = {
      comparison: 'idle-autosave-browser', mode: baselineOnly ? 'baseline-only' : 'comparison',
      scope: 'The app receives controlled animation-frame timestamps in 100 ms steps. Each logical window ends after 51 delivered frames. Actual browser timers, game updates, checkpoint validation, encoding and IndexedDB commits stay in use, and the queue settles before the next window. Phase times are observed wall-clock times for source annotations, with no device latency claim or timing threshold. Full durable state hashes match a deterministic reference at each window, excluding wall-clock checkpoint timestamps.',
      browser: await browser.version(), node: process.version, viewport,
      host: { platform: process.platform, arch: process.arch, availableParallelism: availableParallelism() },
      sources, instrumentedSha256: Object.fromEntries(Object.entries(instrumented).map(([side, files]) => [side,
        Object.fromEntries(Object.entries(files).map(([file, contents]) => [file, hash(contents)])),
      ])),
      clock: { frameStepMs, framesPerWindow, windows, logicalMilliseconds, realTimers: true },
      measuredPairs, completeStateMatched: true, results,
    };
    await fs.writeFile(output, JSON.stringify(report, null, 2) + '\n');
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
}

run().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
