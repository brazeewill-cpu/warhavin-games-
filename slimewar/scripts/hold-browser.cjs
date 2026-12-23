/** Play a real late campaign hold offline using only the local build and a
 * generated checkpoint. Browser frames are controlled, not wall-clock timings. */
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { createInterface } = require('node:readline');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');
const { waitForAsync } = require('./await-browser.cjs');

const root = path.resolve(__dirname, '..');
const output = path.join(root, 'release', 'hold-browser');

async function checkpoint() {
  const { contestedFlag } = await import('../tests/fixtures/flag-83.mjs');
  const { createFlagRecovery } = await import('../src/inspection.js');
  const game = await import('../src/engine.js');
  const { encodeState } = await import('../src/storage.js');
  const state = contestedFlag();
  const { zone, pulse } = createFlagRecovery(state);
  assert.equal(zone.floodTiles, 9);
  assert.ok(game.usePurge(state, pulse.x, pulse.y).ok);
  game.tick(state, 6);
  const { site } = createFlagRecovery(state);
  assert.ok(game.placeTower(state, 'bolt', site.x, site.y).ok);
  assert.equal(state.objective.holdTime, 0);
  assert.ok(game.validateState(state));
  return JSON.stringify(encodeState(state));
}

function controlledClock() {
  const frames = new Map();
  let now = 100, id = 0;
  window.requestAnimationFrame = callback => { frames.set(++id, callback); return id; };
  window.cancelAnimationFrame = key => frames.delete(key);
  window.advance = (count, ms) => {
    for (let i = 0; i < count; i++) {
      now += ms;
      if (!frames.size) throw Error('Game stopped delivering frames.');
      for (const key of Array.from(frames.keys())) {
        const callback = frames.get(key);
        frames.delete(key);
        if (callback) callback(now);
      }
    }
  };
}

async function play(browser, origin, encoded) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const advance = (count = 2, ms = 0) => page.evaluate(args => window.advance(...args), [count, ms]);
  const tap = async selector => { await page.locator(selector).tap(); await advance(); };
  const reload = async () => {
    const response = await page.reload({ waitUntil: 'domcontentloaded' });
    assert.ok(response.fromServiceWorker());
    await page.evaluate(async () => { await import('./src/main.js'); });
    await advance();
    assert.equal(await page.locator('#pause-button').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('body.large-text.high-contrast').count(), 1);
  };
  const check = async seconds => {
    const sample = await page.evaluate(() => {
      const label = document.querySelector('#objective-value');
      const text = label.getBoundingClientRect();
      const map = document.querySelector('#battlefield').getBoundingClientRect();
      const bar = document.querySelector('.battle-bar').getBoundingClientRect();
      return {
        source: document.querySelector('#flood-value').innerText,
        text: label.innerText, progress: document.querySelector('#objective-progress').value,
        visible: text.top >= 0 && text.left >= 0 && text.right <= innerWidth + 1 &&
          document.elementFromPoint(text.x + text.width / 2, text.y + text.height / 2) === label &&
          map.top >= bar.bottom && map.bottom <= innerHeight + 1,
      };
    });
    assert.ok(sample.visible, JSON.stringify(sample));
    assert.equal(sample.text, seconds + ' / 440 seconds · ' + (seconds ? 'Holding' : 'Ready'));
    assert.equal(sample.source, 'Source destroyed. No new expansion points. Flood can still contest the flag.');
    assert.ok(Math.abs(sample.progress - seconds / 440 * 100) < .0001);
  };

  await page.goto(origin);
  await page.getByRole('button', { name: 'Main campaign', exact: true }).waitFor();
  await page.evaluate(async payload => {
    await navigator.serviceWorker.ready;
    const { openSaveStore, decodeState } = await import('./src/storage.js');
    const store = await openSaveStore();
    try {
      if (!store.durable) throw Error('The offline test requires durable storage.');
      await store.writeSettings({ largeText: true, highContrast: true, quality: 240, audio: false });
      await store.saveAuto(decodeState(JSON.parse(payload)));
    } finally { await store.close(); }
  }, encoded);
  await context.addInitScript(controlledClock);
  await context.setOffline(true);
  await reload();
  await tap('#view-map');
  await check(0);
  await tap('#pause-button');
  await advance(50, 100);
  await tap('#pause-button');
  await waitForAsync(page, async () => {
    const { autosave } = (await import('./src/main.js')).getRuntimeStats();
    return !autosave.pending && !autosave.inFlight && !autosave.queuedResets;
  });
  await advance(30, 100);
  await check(5);
  await tap('#objective-help');
  await page.locator('#menu-title').filter({ hasText: 'Mission briefing' }).waitFor();
  assert.equal(await page.locator('#pause-button').getAttribute('aria-pressed'), 'true');
  await advance(15, 100);
  await tap('#menu-close');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'objective-help');
  await check(5);
  await reload();
  await tap('#view-map');
  await check(5);
  await tap('#speed-button');
  assert.equal(await page.locator('#speed-button').innerText(), '2× speed');
  await tap('#objective-help');
  await tap('#briefing-resume');
  assert.equal(await page.locator('#menu').isVisible(), false);
  assert.equal(await page.locator('#pause-button').getAttribute('aria-pressed'), 'false');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'battlefield');
  await check(5);
  const sizes = [[390,844],[568,320],[320,568],[844,390]];
  for (let i = 0; i < 44; i++) {
    const [width,height] = sizes[i % sizes.length];
    await page.setViewportSize({ width, height });
    await advance();
    await tap('#view-orders');
    await tap('#view-map');
    await check(5 + i * 10);
    if (i === 0) await page.screenshot({ path: path.join(output, 'source-down.png') });
    if (i === 43) await page.screenshot({ path: path.join(output, 'last-five-seconds.png') });
    await advance(i === 43 ? 25 : 50, 100);
  }
  const result = await waitForAsync(page, async () => {
    const run = (await import('./src/main.js')).getRuntimeStats();
    return run.phase === 'won' && run.completion.status === 'saved' &&
      run.campaignHistory.completed.includes(83) && run.debrief.report;
  });
  assert.equal(result.objective.holdTime, 440);
  assert.equal(result.home.hp, 1000);
  assert.equal(result.cheats.enabled, false);
  assert.equal(result.cheats.historyRecorded, false);
  assert.deepEqual(errors, []);
  return { level: 83, seed: 73491, hold: 440, offlineReload: true, sizes, samples: 44, sourceDown: true, cheats: false, recorded: true };
}

async function run() {
  const encoded = await checkpoint();
  await fs.mkdir(output, { recursive: true });
  const server = spawn(process.platform === 'win32' ? 'py' : 'python3',
    ['-B', 'scripts/play.py', '--directory', 'release/site', '--port', '0', '--no-browser'],
    { cwd: root, stdio: ['ignore','pipe','inherit'] });
  const lines = createInterface({ input: server.stdout });
  let browser;
  try {
    const started = await Promise.race([
      once(lines, 'line', { signal: AbortSignal.timeout(15000) }),
      once(server, 'exit').then(() => { throw Error('Launcher stopped during startup.'); }),
    ]);
    const origin = String(started[0]).trim();
    assert.match(origin, /^http:\/\/localhost:\d+\/$/);
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] });
    const detail = await play(browser, origin, encoded);
    const name = 'a recovered level 83 holds offline at both speeds across rotation and pause';
    const results = [{ name, status: 'PASS', detail, deviceExecution: false }];
    await fs.writeFile(path.join(output,'results.json'), JSON.stringify({ browser: browser.version(), results }, null, 2)+'\n');
    console.log('PASS', name);
  } finally {
    lines.close();
    server.kill();
    await browser?.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
