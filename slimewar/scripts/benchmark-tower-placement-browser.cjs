/** Profile legal canvas builds on real campaign boards and verify durable state. */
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
  console.error('Usage: node scripts/benchmark-tower-placement-browser.cjs [--baseline-only] BASELINE_ROOT [CANDIDATE_ROOT] OUTPUT_JSON');
  process.exit(2);
}
const roots = baselineOnly ? { baseline: path.resolve(args[1]) } : {
  baseline: path.resolve(args[0]), candidate: path.resolve(args[1]),
};
if (!baselineOnly) assert.notEqual(roots.baseline, roots.candidate);
const output = path.resolve(args[2]);
const viewport = { width: 390, height: 844 };
const seed = 24681357;
const warmupPairs = 2;
const measuredPairs = 7;
const sourceNames = ['main', 'engine', 'input', 'checkpoints', 'storage', 'view', 'paint'];
const timingFields = ['dispatchMs', 'maxTapMs', 'firstFrameMs', 'renderedMs', 'checkpointSettledMs', 'longestFrameGapMs'];
const phaseNames = ['quote', 'placement', 'coverage', 'checkpointSnapshot', 'checkpointEncode', 'canvasDraw', 'renderUI'];
const phases = phaseNames.flatMap(name => [name + 'Calls', name + 'Ms']);
const contentTypes = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.webmanifest': 'application/manifest+json',
};
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

async function metadata(root) {
  const packageJson = await fs.readFile(path.join(root, 'package.json'), 'utf8');
  const { name, version } = JSON.parse(packageJson);
  const modules = await Promise.all(sourceNames.map(async name => {
    const filename = path.join(root, 'src', name + '.js');
    return [name, { path: filename, sha256: hash(await fs.readFile(filename)) }];
  }));
  return { root, name, version, packageJsonSha256: hash(packageJson), ...Object.fromEntries(modules) };
}

function withoutTimestamp(state) {
  const { checkpointAt, ...stable } = state;
  return stable;
}

function scenario(engine, storage, fortified) {
  const initial = engine.createLevel(2, 'campaign', seed);
  initial.coins = fortified ? 1_000_000 : 100;
  assert.equal(initial.tiles.length, 20_000);
  const type = fortified ? 'barracks' : 'bolt';
  if (fortified) {
    // Establish a large legal roster away from the measured camera region.
    for (let index = 20 * initial.width; initial.towers.length < 512; index++) {
      const tile = initial.tiles[index];
      assert.ok(tile, 'The map must support all seeded towers.');
      const kind = initial.towers.length % 2 === 0 ? 'barracks' : 'barrier';
      engine.placeTower(initial, kind, tile.x, tile.y);
    }
    assert.equal(initial.soldiers.length, 256 * (engine.BARRACKS_CAPACITY ?? 5));
  }
  initial.events = [];
  assert.ok(engine.validateState(initial));
  const actionCount = fortified ? 64 : 1;
  const targets = [];
  for (let y = 5; y <= 12 && targets.length < actionCount; y++) {
    for (let x = 2; x <= 11 && targets.length < actionCount; x++) {
      if (engine.quoteTowerPlacement(initial, type, x, y).ok) targets.push({ x, y });
    }
  }
  assert.equal(targets.length, actionCount);
  const final = structuredClone(initial);
  for (const { x, y } of targets) assert.ok(engine.placeTower(final, type, x, y).ok);
  assert.ok(engine.validateState(final));
  final.session = { speed: 1, paused: false };
  final.events = [];
  const expected = withoutTimestamp(storage.decodeState(storage.encodeState(final)));
  return { initial, expected, type, targets };
}

// The timed A/B pages receive unchanged application files. These separate
// diagnostic pages measure phase calls with a few performance.now() reads.
function annotate(source, anchor, replacement) {
  assert.equal(source.split(anchor).length, 2, 'Could not isolate source statement: ' + anchor);
  return source.replace(anchor, replacement);
}
function around(source, declaration, fn, parameters, phase) {
  const privateName = 'benchmarkUninstrumented_' + fn;
  const wrapper = `${declaration}{const at=performance.now();try{return ${privateName}(${parameters});}finally{globalThis.__recordPlacementPhase?.('${phase}',at);}}\n`;
  return annotate(source, declaration, wrapper + declaration.replace('export ', '').replace(fn, privateName));
}
function timeStatement(source, statement, phase) {
  return annotate(source, statement, `const benchmark_${phase}At=performance.now();${statement}globalThis.__recordPlacementPhase?.('${phase}',benchmark_${phase}At);`);
}
async function instrumentedSources(source) {
  let [main, engine, storage] = await Promise.all(['main', 'engine', 'storage'].map(name => fs.readFile(source[name].path, 'utf8')));
  engine = around(engine, 'export function quoteTowerPlacement(state, type, x, y) ', 'quoteTowerPlacement', 'state,type,x,y', 'quote');
  engine = around(engine, 'export function placeTower(state, type, x, y) ', 'placeTower', 'state,type,x,y', 'placement');
  engine = around(engine, 'export function getCoverage(state) ', 'getCoverage', 'state', 'coverage');
  main = around(main, 'function checkpointSnapshot(source=state)', 'checkpointSnapshot', 'source', 'checkpointSnapshot');
  main = around(main, 'function renderUI()', 'renderUI', '', 'renderUI');
  main = timeStatement(main, 'renderer.draw(state,view);', 'canvasDraw');
  storage = timeStatement(storage, 'const snapshot = encodeState(state);', 'checkpointEncode');
  return { 'src/main.js': main, 'src/engine.js': engine, 'src/storage.js': storage };
}

function localServer(instrumented) {
  return http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://127.0.0.1');
      const [, side, ...segments] = decodeURIComponent(url.pathname).split('/');
      const diagnostic = side.endsWith('-phases');
      const owner = diagnostic ? side.slice(0, -7) : side;
      if (!Object.hasOwn(roots, owner)) return response.writeHead(404).end();
      const relative = segments.join('/') || 'index.html';
      if (relative === 'fixture-seed.html') {
        return response.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' })
          .end('<!doctype html><title>Tower benchmark setup</title>');
      }
      const root = roots[owner], file = path.resolve(root, relative);
      const type = contentTypes[path.extname(file)];
      if (!file.startsWith(root + path.sep) || !type) return response.writeHead(404).end();
      const data = diagnostic && Object.hasOwn(instrumented[owner], relative) ? instrumented[owner][relative] : await fs.readFile(file);
      response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(data);
    } catch { response.writeHead(404).end(); }
  });
}

async function prepare(page, baseUrl, fixture, diagnostic) {
  await page.addInitScript(() => {
    window.__placementUnhandled = [];
    window.addEventListener('unhandledrejection', event => window.__placementUnhandled.push(String(event.reason)));
  });
  if (diagnostic) await page.addInitScript(() => {
    window.__recordPlacementPhase = (phase, started) => {
      const data = window.__placementPhaseData;
      if (!data) return;
      data[phase + 'Calls'] = (data[phase + 'Calls'] || 0) + 1;
      data[phase + 'Ms'] = (data[phase + 'Ms'] || 0) + performance.now() - started;
    };
  });
  await page.goto(baseUrl + 'fixture-seed.html');
  await page.evaluate(async state => {
    const store = await (await import('./src/storage.js')).openSaveStore();
    try {
      await store.writeSettings({ quality: 360, audio: false, announcements: false, planBuild: false });
      await store.saveAuto(state);
    } finally { await store.close(); }
  }, fixture.initial);
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await page.locator('#pause-button').click();
  await page.locator(`.tower-card[data-type="${fixture.type}"]`).click();
  const controls = page.locator('#view-settings');
  await controls.locator('summary').click();
  await page.locator('#jump-column').fill('7');
  await page.locator('#jump-row').fill('9');
  await page.locator('#jump-button').click();
  await controls.locator('summary').click();
  await page.locator('#battlefield').scrollIntoViewIfNeeded();
  await waitForAsync(page, async () => {
    const { level, paused, phase, faulted, planning, autosave, render } = (await import('./src/main.js')).getRuntimeStats();
    return level === 2 && !paused && phase === 'build' && !faulted && !planning.enabled && !autosave.pending && !autosave.inFlight && !render.pending;
  });
}

async function measure(page, fixture, diagnostic) {
  return page.evaluate(async ({ targets, coins, diagnostic, phases }) => {
    const { getRuntimeStats, getViewStats } = await import('./src/main.js');
    const canvas = document.querySelector('#battlefield');
    const resources = document.querySelector('#resources-value');
    const expectedCoins = Math.floor(coins).toLocaleString();
    return new Promise((resolve, reject) => {
      let frameId, start, before, rasterBuildsBefore, dispatchMs, maxTapMs, renderedMs, checkpointSettledMs;
      const frames = [0];
      const deadline = setTimeout(() => fail('Timed out waiting for canvas paint or autosave completion.'), 12000);
      function cleanUp() {
        clearTimeout(deadline);
        cancelAnimationFrame(frameId);
        window.__placementPhaseData = null;
      }
      function fail(message) { cleanUp(); reject(new Error(message)); }
      function observeFrame() {
        const now = performance.now() - start;
        frames.push(now);
        const after = getRuntimeStats();
        if (after.faulted || after.autosave.failed > before.autosave.failed) { fail('Gameplay or autosave failed after placement.'); return; }
        if (renderedMs === undefined && after.render.draws > before.render.draws && resources.textContent === expectedCoins) renderedMs = now;
        const settled = !after.autosave.pending && !after.autosave.inFlight && after.autosave.completed > before.autosave.completed;
        if (settled && renderedMs !== undefined && checkpointSettledMs !== undefined) {
          const deltas = (key, fields) => Object.fromEntries(fields.map(field => [field, after[key][field] - before[key][field]]));
          const result = {
            dispatchMs, maxTapMs, firstFrameMs: frames[1], renderedMs, checkpointSettledMs,
            longestFrameGapMs: Math.max(...frames.slice(1).map((frame, index) => frame - frames[index])),
            counters: {
              pointer: deltas('pointer', ['events', 'taps', 'rejected']),
              ui: deltas('ui', ['renders']), render: { ...deltas('render', ['draws']), rasterBuilds: getViewStats().rasterBuilds - rasterBuildsBefore },
              autosave: deltas('autosave', ['requests', 'coalesced', 'captures', 'completed', 'failed']),
              maxPending: after.autosave.maxPending, maxInFlight: after.autosave.maxInFlight,
            },
            ...(diagnostic ? { phases: window.__placementPhaseData } : {}),
          };
          cleanUp(); resolve(result); return;
        }
        if (settled && checkpointSettledMs === undefined) checkpointSettledMs = now;
        frameId = requestAnimationFrame(observeFrame);
      }
      function dispatch() {
        before = getRuntimeStats();
        rasterBuildsBefore = getViewStats().rasterBuilds;
        const { camera } = before, rect = canvas.getBoundingClientRect();
        const points = targets.map(({ x, y }) => ({
          x: rect.left + (x + .5 - camera.x) * camera.zoom + rect.width / 2,
          y: rect.top + (y + .5 - camera.y) * camera.zoom + rect.height / 2,
        }));
        if (camera.zoom < 8 || points.some(({ x, y }) => x <= rect.left || x >= rect.right || y <= rect.top || y >= rect.bottom || x <= 0 || x >= innerWidth || y <= 0 || y >= innerHeight)) {
          fail('A target lies outside the visible canvas: ' + JSON.stringify({ rect, camera, points })); return;
        }
        if (diagnostic) window.__placementPhaseData = Object.fromEntries(phases.map(phase => [phase, 0]));
        frameId = requestAnimationFrame(observeFrame);
        maxTapMs = 0;
        start = performance.now();
        for (const { x, y } of points) {
          const tapStart = performance.now();
          const contact = { bubbles: true, pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0, clientX: x, clientY: y };
          canvas.dispatchEvent(new PointerEvent('pointerdown', { ...contact, buttons: 1 }));
          canvas.dispatchEvent(new PointerEvent('pointerup', { ...contact, buttons: 0 }));
          maxTapMs = Math.max(maxTapMs, performance.now() - tapStart);
        }
        dispatchMs = performance.now() - start;
      }
      frameId = requestAnimationFrame(() => { frameId = requestAnimationFrame(dispatch); });
    });
  }, { targets: fixture.targets, coins: fixture.expected.coins, diagnostic, phases });
}

async function runTrial(browser, origin, side, fixture, diagnostic = false) {
  const context = await browser.newContext({ viewport, hasTouch: true, serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await prepare(page, origin + '/' + side + '/', fixture, diagnostic);
    const row = await measure(page, fixture, diagnostic);
    const actual = await page.evaluate(async () => {
      const store = await (await import('./src/storage.js')).openSaveStore();
      try { return await store.loadAuto(); } finally { await store.close(); }
    });
    assert.ok(Number.isSafeInteger(actual?.checkpointAt), 'Read back a timestamped automatic checkpoint.');
    assert.deepEqual(withoutTimestamp(actual), fixture.expected, 'Durable checkpoint must include every accepted purchase and exact state.');
    const actions = fixture.targets.length;
    assert.equal(row.counters.pointer.events, actions * 2);
    assert.equal(row.counters.pointer.taps, actions);
    assert.equal(row.counters.pointer.rejected, 0);
    assert.equal(row.counters.autosave.requests, actions);
    assert.equal(row.counters.autosave.captures, 1);
    assert.equal(row.counters.autosave.completed, 1);
    assert.equal(row.counters.autosave.coalesced, actions - 1);
    assert.equal(row.counters.maxPending, 1);
    assert.equal(row.counters.maxInFlight, 1);
    assert.equal(row.counters.render.rasterBuilds, 0, 'Direct placement trials remain in detail mode.');
    assert.ok(row.counters.ui.renders > 0 && row.counters.render.draws > 0);
    assert.deepEqual(errors, []);
    assert.deepEqual(await page.evaluate(() => window.__placementUnhandled), []);
    if (diagnostic) {
      assert.equal(row.phases.quoteCalls, actions);
      assert.equal(row.phases.placementCalls, actions);
      assert.equal(row.phases.checkpointSnapshotCalls, 1);
      assert.equal(row.phases.checkpointEncodeCalls, 1);
    }
    return { ...row, completeStateMatched: true };
  } finally { await context.close(); }
}

function medians(rows, fields) {
  return Object.fromEntries(fields.map(field => {
    const ordered = rows.map(row => row[field]).sort((a, b) => a - b);
    assert.ok(ordered.every(value => Number.isFinite(value) && value >= 0), field);
    return [field, ordered[Math.floor(ordered.length / 2)]];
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
    assert.notDeepEqual(sourceNames.map(name => sources.baseline[name].sha256), sourceNames.map(name => sources.candidate[name].sha256));
  }
  const instrumented = Object.fromEntries(await Promise.all(Object.entries(sources).map(async ([side, source]) => [side, await instrumentedSources(source)])));
  const server = localServer(instrumented);
  let browser;
  try {
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] });
    const origin = `http://127.0.0.1:${server.address().port}`;
    const results = [];
    for (const fortified of [false, true]) {
      const name = fortified ? 'fortified-placement-burst' : 'first-direct-placement';
      const fixture = scenario(modules.baseline.engine, modules.baseline.storage, fortified);
      if (!baselineOnly) assert.deepEqual(scenario(modules.candidate.engine, modules.candidate.storage, fortified), fixture);
      const rawPairs = [];
      let coldPair;
      for (let index = 0; index < 1 + warmupPairs + measuredPairs; index++) {
        const baselineFirst = baselineOnly || index % 2 === 0;
        const pair = { baselineFirst };
        for (const side of baselineFirst ? Object.keys(roots) : Object.keys(roots).reverse()) {
          pair[side] = await runTrial(browser, origin, side, fixture);
        }
        if (index === 0) coldPair = pair;
        else if (index > warmupPairs) rawPairs.push(pair);
      }
      const timing = Object.fromEntries(Object.keys(roots).map(side => [side, medians(rawPairs.map(pair => pair[side]), timingFields)]));
      const diagnostics = {};
      for (const side of Object.keys(roots)) {
        const rawSamples = [];
        for (let index = 0; index < warmupPairs + measuredPairs; index++) {
          const row = await runTrial(browser, origin, side + '-phases', fixture, true);
          if (index >= warmupPairs) rawSamples.push(row.phases);
        }
        diagnostics[side + 'Phases'] = { rawSamples, medians: medians(rawSamples, phases) };
      }
      const measure = { coldPair, rawPairs, medians: timing };
      results.push({
        name, tileCount: fixture.initial.tiles.length, actionCount: fixture.targets.length, towerType: fixture.type,
        seededTowers: fixture.initial.towers.length, seededSoldiers: fixture.initial.soldiers.length,
        expectedTowers: fixture.expected.towers.length, expectedSoldiers: fixture.expected.soldiers.length, expectedCoins: fixture.expected.coins,
        coordinateSha256: hash(JSON.stringify(fixture.targets)), expectedNormalizedStateSha256: hash(JSON.stringify(fixture.expected)),
        measure, ...diagnostics, completeStateMatched: true,
      });
      console.log(name, JSON.stringify({ measure: timing, ...Object.fromEntries(Object.entries(diagnostics).map(([key, value]) => [key, value.medians])) }));
    }
    for (const [side, root] of Object.entries(roots)) assert.deepEqual(await metadata(root), sources[side]);
    const report = {
      comparison: 'tower-placement-browser', mode: baselineOnly ? 'baseline-only' : 'comparison',
      scope: 'Actual canvas listeners consume synthetic touch pointer pairs from one browser task. Each sample starts from a fresh local checkpoint on a visible mobile-sized Chromium page. Frame timings observe the presented resource total, canvas draw and automatic save completion through the following animation frame. Checkpoint timing includes the existing debounce. State parity compares the full durable checkpoint except its wall-clock timestamp. Separate source diagnostics include nested quote time within placement time. No device input timing or timing threshold.',
      browser: await browser.version(), node: process.version, viewport,
      host: { platform: process.platform, arch: process.arch, availableParallelism: availableParallelism() },
      sources, instrumentedSha256: Object.fromEntries(Object.entries(instrumented).map(([side, files]) => [side,
        Object.fromEntries(Object.entries(files).map(([file, contents]) => [file, hash(contents)])),
      ])),
      warmupPairs, measuredPairs, completeStateMatched: true, results,
    };
    await fs.writeFile(output, JSON.stringify(report, null, 2) + '\n');
  } finally {
    await browser?.close();
    await new Promise(resolve => server.close(resolve));
  }
}

run().catch(error => { console.error(error.stack || error); process.exitCode = 1; });
