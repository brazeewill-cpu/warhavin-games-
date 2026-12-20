/** Terminal campaign reports and continuation in real Chromium/IndexedDB.
 * Fixtures use the ordinary engine and storage boundary. A test-only transport
 * wrapper can hold storage acknowledgments; the app has no mutable test API.
 */
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { chromium } = require('playwright');
const { waitForAsync } = require('./await-browser.cjs');
const root = path.resolve(process.env.SLIMEWAR_ROOT || path.join(__dirname, '..'));
const output = path.resolve(process.env.RESULTS_BROWSER_OUTPUT || path.join(root, 'release', 'results-browser'));
const mime = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.svg':'image/svg+xml', '.png':'image/png', '.json':'application/json', '.webmanifest':'application/manifest+json' };
const storageWrapper = `
export { actualOpenSaveStore as __testOpenSaveStore };
export async function openSaveStore(options) {
  const target = await actualOpenSaveStore(options);
  return new Proxy(target, { get(store, key) {
    const io = globalThis.__resultsIo;
    if (!io) return Reflect.get(store, key);
    if (key === 'writeProgress' || key === 'completeCampaignLevel') return async value => {
      io.progressCalls++;io.progressActive++;io.progressPeak=Math.max(io.progressPeak,io.progressActive);
      try {
        if (io.failProgress > 0) { io.failProgress--;io.progressFailures++;throw Error('Injected one-time campaign progress failure'); }
        const result = await store[key](value);
        if (io.holdProgress) await new Promise(resolve => { io.releaseProgress = () => { io.holdProgress=false;resolve(); }; });
        return result;
      } finally { io.progressActive--; }
    };
    if (key === 'clearAuto') return async () => {
      io.clearCalls++;io.clearActive++;
      try {
        const result = await store.clearAuto();
        if (io.holdClear) await new Promise(resolve => { io.releaseClear = () => { io.holdClear=false;resolve(); }; });
        return result;
      } finally { io.clearActive--; }
    };
    return Reflect.get(store, key);
  }});
}
`;

async function run() {
  const server = http.createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      if (pathname === '/fixture-seed.html') return response.writeHead(200, {'Content-Type':'text/html'}).end('<!doctype html><title>Result fixture setup</title>');
      const bundled = pathname.startsWith('/bundled/'), base = bundled ? path.join(root, 'release', 'site') : root;
      const relative = bundled ? pathname.slice('/bundled'.length) : pathname;
      const filename = path.resolve(base, '.' + (relative === '/' ? '/index.html' : relative));
      if (!filename.startsWith(base + path.sep)) return response.writeHead(403).end();
      response.setHeader('Content-Type', mime[path.extname(filename)] || 'application/octet-stream');
      response.setHeader('Cache-Control', 'no-store');response.end(await fs.readFile(filename));
    } catch { response.writeHead(404).end(); }
  });
  let browser;
  const results = [];
  try {
    await new Promise((resolve, reject) => { server.once('error', reject);server.listen(0, '127.0.0.1', resolve); });
    browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium', headless:true, args:['--no-sandbox']});
    const origin = `http://127.0.0.1:${server.address().port}`;
    await fs.mkdir(output, {recursive:true});
    const frame = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const stats = page => page.evaluate(async () => (await import('./src/main.js')).getRuntimeStats());
    const idle = page => waitForAsync(page, async () => {
      const r = (await import('./src/main.js')).getRuntimeStats();
      return ['autosave', 'preferences', 'slotLoads'].every(key => !r[key]?.pending && !r[key]?.inFlight && !r[key]?.queuedResets);
    });
    const storage = page => page.evaluate(async () => {
      const module = await import('./src/storage.js'), store = await (module.__testOpenSaveStore || module.openSaveStore)();
      try { return {progress:await store.readProgress(), settings:await store.readSettings(), otherSlot:await store.loadSlot(0), terminalSlot:await store.loadSlot(2), auto:await store.loadAuto()}; }
      finally { await store.close(); }
    });
    const profile = async page => { const {progress, settings, otherSlot} = await storage(page);return {progress, settings, otherSlot}; };
    async function menu(page, name) {
      if (!await page.locator('#menu').evaluate(element => element.open)) await page.locator('#menu-button').click();
      await page.locator('#menu-content').getByRole('button', {name, exact:true}).click();await frame(page);
    }
    async function mainMenu(page) {
      // After offline navigation, startup may still be opening the main dialog.
      await stats(page);
      if (!await page.locator('#menu').evaluate(element => element.open)) await page.locator('#menu-button').click();
      else if (!await page.locator('#menu-content').getByRole('button', {name:'Main campaign', exact:true}).count()) {
        const button = page.locator('#menu-content').getByRole('button', {name:'Main menu', exact:true});
        if (await button.count()) await button.click();else await page.locator('#menu-back').click();
      }
      await page.locator('#menu-content').getByRole('button', {name:'Main campaign', exact:true}).waitFor();
    }
    async function report(page, status = 'saved') {
      await waitForAsync(page, async () => {
        const r = (await import('./src/main.js')).getRuntimeStats();
        return !!r.debrief?.available && !!r.debrief.report && r.completion.status === document.documentElement.dataset.resultsExpectedStatus
          && !!document.querySelector('#battle-debrief') && !!document.querySelector('#debrief-metrics dt');
      });
      const r = await stats(page);
      assert.equal(r.completion.status, status);assert.equal(r.debrief.available, true);
      assert.equal(await page.locator('#battle-debrief').getAttribute('aria-label'), 'Battle debrief');
      for (const id of ['debrief-outcome', 'debrief-objective', 'debrief-seed', 'debrief-cheats']) assert.ok((await page.locator('#' + id).textContent()).trim(), `${id} is readable`);
      const rows = await page.locator('#debrief-metrics').evaluate(list => ({terms:list.querySelectorAll('dt').length, values:list.querySelectorAll('dd').length, text:list.textContent}));
      assert.ok(rows.terms >= 8 && rows.terms <= 16, 'the debrief has a bounded fixed summary');assert.equal(rows.values, rows.terms);
      return r.debrief.report;
    }
    async function debrief(page, status = 'saved') {
      await page.evaluate(status => { document.documentElement.dataset.resultsExpectedStatus = status; }, status);
      return report(page, status);
    }
    async function seed(page, config = {}) {
      await idle(page);
      await page.goto(origin + '/fixture-seed.html');
      const fixture = await page.evaluate(async config => {
        const game = await import('/src/engine.js'), water = await import('/src/flood.js'), module = await import('/src/storage.js');
        const level = config.level ?? 1, mode = config.mode || 'campaign', chosenSeed = config.seed ?? 42;
        const state = game.createLevel(level, mode, chosenSeed);
        state.coins = 10000;
        for (let y = 19;y <= 22;y++) for (let x = 19;x <= 24;x++) {
          const tile = state.tiles[y * state.width + x];Object.assign(tile, {terrain:'grass', elevation:0, slime:0, slow:0});water.clearFloodDepth(state, tile);
        }
        for (const [type, x] of [['bolt', 20], ['barracks', 21]]) { const result = game.placeTower(state, type, x, 20);if (!result.ok) throw Error(result.reason); }
        state.core.hp = config.homeHp ?? 740;state.coins = 1234.5;state.elapsed = 93.25;state.wave = 4;state.kills = 17;state.cleared = 23;
        if (config.coverage) for (const tile of state.tiles) if (tile.terrain === 'grass') { tile.slime = tile.maxSlime;water.setFloodDepth(state, tile, 100); }
        state.phase = config.phase || 'won';state.session = {speed:1, paused:true};
        if (state.phase === 'won') {
          const reason = config.reason || (state.objective.type === 'capture' ? 'capture' : 'source');state.winReason = reason;
          if (reason === 'capture') { state.objective.holdTime = state.objective.holdRequired;state.objective.captured = true; }
          if (reason === 'source') { state.flood.hp = 0;const tile = state.tiles[state.flood.y * state.width + state.flood.x];tile.slime = 0;water.clearFloodDepth(state, tile); }
        } else {
          state.lossReason = config.reason || 'The home base fell.';if (!config.coverage && !config.generic) state.core.hp = 0;
        }
        if (config.cheated) { state.usedCheats = true;state.cheats.enabled = true;state.cheats.infiniteResources = true; }
        if (config.legacy) { delete state.seed;delete state.mission;state.tiles.at(-1).terrain = 'rock';state.tiles.at(-1).elevation = 30; }
        state.events = [];if (!game.validateState(state)) throw Error('Invalid result fixture');
        const store = await (module.__testOpenSaveStore || module.openSaveStore)();
        let portableCode = null;
        try {
          await store.writeSettings({quality:360, audio:false, volume:27, announcements:false, highContrast:true, planBuild:true});
          await store.writeProgress({completed:config.completed || []});await store.saveSlot(0, game.createLevel(7, 'campaign', 123));await store.saveSlot(2, state);
          if (config.portable) { portableCode = (await import('/src/portable.js')).encodePortableSave(state);await store.saveAuto(game.createLevel(1)); }
          else await store.saveAuto(state.phase === 'lost' ? game.createLevel(level, mode, chosenSeed) : state);
        } finally { await store.close(); }
        localStorage.removeItem('slimewar-emergency');localStorage.setItem('results-io-config', JSON.stringify(config.io || {}));
        return {level, mode, seed:config.legacy ? null : chosenSeed, phase:state.phase, objective:{...state.objective}, homeHp:state.core.hp, coins:state.coins, elapsed:state.elapsed, wave:state.wave, kills:state.kills, cleared:state.cleared, portableCode};
      }, config);
      await page.goto(origin + (config.offline ? '/bundled/' : '/'), {waitUntil:'networkidle'});await frame(page);
      // Campaign/tutorial losses use the established manual-load path. Ordinary
      // startup deliberately does not resume their lost automatic checkpoints.
      if (config.phase === 'lost') await loadTerminalSlot(page);
      return fixture;
    }
    async function fresh(page, level, mode, seedValue) {
      await waitForAsync(page, async () => {
        const r = (await import('./src/main.js')).getRuntimeStats();return r.phase === 'build' && !r.autosave.pending && !r.autosave.inFlight && !r.autosave.queuedResets;
      });
      const actual = (await storage(page)).auto;assert.ok(actual);assert.equal(actual.level, level);assert.equal(actual.mode, mode);assert.equal(actual.seed, seedValue);
      const match = await page.evaluate(async ({level, mode, seedValue}) => {
        const module = await import('./src/storage.js'), store = await (module.__testOpenSaveStore || module.openSaveStore)();
        try { const state = await store.loadAuto(), expected = (await import('./src/engine.js')).createLevel(level, mode, seedValue);
          return {terrain:JSON.stringify(state.tiles) === JSON.stringify(expected.tiles), randomState:state.randomState === expected.randomState, empty:state.towers.length === 0 && state.soldiers.length === 0 && state.elapsed === 0 && state.coins === 100};
        } finally { await store.close(); }
      }, {level, mode, seedValue});
      assert.deepEqual(match, {terrain:true, randomState:true, empty:true});return actual;
    }
    async function loadTerminalSlot(page) {
      await mainMenu(page);await menu(page, 'Save & load · 10 slots');
      await page.locator('.save-list article').nth(2).getByRole('button', {name:'Load', exact:true}).waitFor();
      await page.locator('.save-list article').nth(2).getByRole('button', {name:'Load', exact:true}).click();
      await page.locator('#menu-content').getByRole('button', {name:'Confirm', exact:true}).click();await frame(page);
      return debrief(page);
    }
    async function scenario(name, action, options = {}) {
      const viewport = options.viewport || {width:1280, height:900};
      const context = await browser.newContext({viewport, hasTouch:viewport.width < 500, serviceWorkers:options.offline ? 'allow' : 'block'});
      const errors = [];let page;
      try {
        await context.addInitScript(() => {
          window.__resultsUnhandled = [];window.addEventListener('unhandledrejection', event => window.__resultsUnhandled.push(String(event.reason)));
          const config = JSON.parse(localStorage.getItem('results-io-config') || '{}');
          window.__resultsIo = {progressCalls:0, progressActive:0, progressPeak:0, progressFailures:0, clearCalls:0, clearActive:0, failProgress:0, holdProgress:false, holdClear:false, ...config};
        });
        if (options.io) await context.route('**/src/storage.js', async route => {
          const source = await fs.readFile(path.join(root, 'src', 'storage.js'), 'utf8');
          assert.ok(source.includes('export async function openSaveStore('));
          await route.fulfill({status:200, contentType:'text/javascript', body:source.replace('export async function openSaveStore(', 'async function actualOpenSaveStore(') + storageWrapper});
        });
        page = await context.newPage();page.setDefaultTimeout(25000);page.on('pageerror', error => errors.push(error.message));
        await page.goto(origin + (options.offline ? '/bundled/' : '/'), {waitUntil:'networkidle'});
        await page.locator('#menu-content').getByRole('button', {name:'Main campaign', exact:true}).waitFor();
        const detail = await action(page, context);
        assert.deepEqual(errors, [], 'no uncaught browser errors');assert.deepEqual(await page.evaluate(() => window.__resultsUnhandled), [], 'no rejected browser operations');
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no horizontal page overflow');
        results.push({name, status:'PASS', detail, deviceExecution:false});console.log(`PASS ${name}`);
      } catch (error) {
        console.error('FAILED SCENARIO', name, JSON.stringify(await page?.evaluate(async () => ({runtime:(await import('./src/main.js')).getRuntimeStats(), menu:document.querySelector('#menu-content')?.textContent, notice:document.querySelector('#notification')?.textContent, io:window.__resultsIo})).catch(() => null), null, 2));throw error;
      } finally { await context.close(); }
    }

    await scenario('mobile campaign victory presents actual read-only debrief and continues the first gap', async page => {
      const fixture = await seed(page);const expected = await debrief(page), before = await profile(page), runtime = await stats(page);
      assert.equal(expected.level, 1);assert.equal(expected.mode, 'campaign');assert.equal(expected.outcome, 'won');assert.equal(expected.elapsed, 93.25);assert.equal(expected.wave, 4);
      assert.deepEqual(expected.home, {hp:740, maxHp:1000});assert.deepEqual(expected.source, {hp:1000, maxHp:1000});
      assert.equal(expected.resources.bank, 1234.5);assert.equal(expected.resources.nodes, 10);assert.equal(expected.resources.income, 100);assert.equal(expected.defeats.kills, 17);assert.equal(expected.defeats.cleared, 23);assert.equal(expected.defenses.alive, 2);
      assert.match(await page.locator('#debrief-outcome').textContent(), /capture|held|secured/i);
      assert.match(await page.locator('#debrief-objective').textContent(), /30/);
      const metrics = await page.locator('#debrief-metrics').textContent();for (const number of ['740', '1,234', '17']) assert.ok(metrics.includes(number), `actual ${number} appears`);
      assert.match(await page.locator('#debrief-seed').textContent(), /42/);assert.match(await page.locator('#debrief-cheats').textContent(), /no|none|without/i);
      const copied = await page.evaluate(async () => { const main = await import('./src/main.js'), first = main.getRuntimeStats().debrief.report;first.level = -1;first.objective = null;first.resources.bank = 0;first.home.hp = 0;first.cheats.effects.push('modified diagnostic copy');return main.getRuntimeStats().debrief.report; });assert.deepEqual(copied, expected);
      await mainMenu(page);await menu(page, 'Battle report');assert.deepEqual(await debrief(page), expected);assert.equal((await stats(page)).debrief.captures, runtime.debrief.captures);assert.deepEqual(await profile(page), before);
      await mainMenu(page);await menu(page, 'Cheat codes');
      await page.locator('#menu-content').getByRole('checkbox', {name:'Enable cheats', exact:true}).check();
      await page.locator('#menu-content').getByRole('checkbox', {name:'Invincible defenders', exact:true}).check();
      await mainMenu(page);await menu(page, 'Battle report');const changed = await debrief(page), changedStats = await stats(page);
      assert.equal(changed.cheats.enabled, true);assert.equal(changed.cheats.historyRecorded, false, 'turning effects on does not invent recorded cheat history');
      assert.deepEqual(changed.cheats.effects, ['Invincible defenders']);assert.deepEqual({...changed, cheats:expected.cheats}, expected);
      assert.equal(changedStats.debrief.captures, runtime.debrief.captures + 1, 'the first report after terminal cheat toggles captures their current values');
      assert.match(await page.locator('#debrief-cheats').textContent(), /Invincible defenders/);
      await mainMenu(page);await menu(page, 'Battle report');assert.deepEqual(await debrief(page), changed);assert.equal((await stats(page)).debrief.captures, changedStats.debrief.captures);
      assert.deepEqual(await profile(page), before);
      await page.locator('#battle-debrief').scrollIntoViewIfNeeded();await page.screenshot({path:path.join(output, 'mobile-battle-debrief-390x844.png'), fullPage:true});
      await page.locator('#result-continue-campaign').focus();await page.keyboard.press('Space');await fresh(page, 2, 'campaign', 73491);
      return {level:fixture.level, actualMetrics:true, copiedDiagnostics:true, readOnly:true, reportReused:true, terminalCheatCacheRefreshed:true, toggleDoesNotInventHistory:true, nativeSpaceContinuation:true, nextLevel:2};
    }, {viewport:{width:390, height:844}});

    await scenario('an imported completed level seventy-one continues level one without opening seventy-two', async page => {
      const fixture = await seed(page, {level:71, completed:[71], portable:true});await mainMenu(page);await menu(page, 'Backup & restore');
      await page.locator('#portable-input').fill(fixture.portableCode);await page.getByRole('button', {name:'Preview save code', exact:true}).click();
      await page.getByRole('button', {name:'Load this checkpoint', exact:true}).click();await debrief(page);
      const epoch = (await stats(page)).runEpoch;assert.match(await page.locator('#result-continue-campaign').textContent(), /Next campaign level/);
      await page.locator('#result-continue-campaign').click();await fresh(page, 1, 'campaign', 73491);assert.equal((await stats(page)).runEpoch, epoch + 1);
      assert.deepEqual((await storage(page)).progress, {completed:[71]});return {portableImport:true, completed:[71], nextLevel:1, level72Started:false};
    });

    await scenario('replay results separate campaign continuation from ordered completed-level replay', async page => {
      const completed = Array.from({length:20}, (_, i) => i + 1);await seed(page, {mode:'replay', completed});await debrief(page);
      assert.match(await page.locator('#result-continue-campaign').textContent(), /Continue campaign/);assert.equal(await page.locator('#result-replay-next').count(), 1);
      await page.locator('#result-continue-campaign').click();await fresh(page, 21, 'campaign', 73491);
      await seed(page, {mode:'replay', completed});await debrief(page);await page.locator('#result-replay-next').click();await fresh(page, 2, 'replay', 73491);
      await seed(page, {level:2, mode:'replay', completed:[1,2,4]});await debrief(page);await page.locator('#result-replay-next').click();await fresh(page, 4, 'replay', 73491);
      assert.deepEqual((await storage(page)).progress, {completed:[1,2,4]});return {campaignContinuation:21, nextReplay:2, sparseReplay:4, modesPreserved:true};
    });

    await scenario('a fully completed campaign offers the atlas and never restarts level one hundred implicitly', async page => {
      const completed = Array.from({length:100}, (_, i) => i + 1);await seed(page, {level:100, completed});await debrief(page);
      assert.equal(await page.locator('#result-continue-campaign').count(), 0);assert.equal(await page.locator('#campaign-complete').count(), 1);assert.match(await page.locator('#campaign-complete').textContent(), /100|complete/i);
      const epoch = (await stats(page)).runEpoch;await page.locator('#result-atlas').click();await page.locator('#atlas-missions').waitFor();assert.equal((await stats(page)).runEpoch, epoch);
      await mainMenu(page);await menu(page, 'Main campaign');await page.locator('#atlas-missions').waitFor();assert.equal((await stats(page)).runEpoch, epoch);assert.equal((await stats(page)).phase, 'won');
      assert.deepEqual((await storage(page)).progress, {completed});return {completed:100, resultContinuationAbsent:true, atlasAvailable:true, mainCampaignOpensAtlas:true, runUnchanged:true};
    });

    await scenario('campaign tutorial and replay retries retain known zero and nonzero seeds while legacy regeneration is explicit', async page => {
      const checked = [];
      for (const mode of ['campaign', 'tutorial', 'replay']) for (const seedValue of [0,42]) {
        await seed(page, {level:71, mode, seed:seedValue, completed:mode === 'tutorial' ? [] : [71]});await debrief(page);
        if (mode === 'tutorial') { assert.equal(await page.locator('#result-continue-campaign').count(), 0);assert.equal(await page.locator('#result-replay-next').count(), 0); }
        await page.locator('#result-retry').click();await fresh(page, 71, mode, seedValue);
        await mainMenu(page);await menu(page, 'Restart this level');await page.getByRole('button', {name:'Confirm restart', exact:true}).click();await fresh(page, 71, mode, seedValue);
        checked.push({mode, seed:seedValue, resultRetry:true, menuRestart:true});
      }
      await seed(page, {level:71, legacy:true, completed:[71]});await debrief(page);assert.match(await page.locator('#debrief-seed').textContent(), /unknown|unavailable|legacy/i);
      await mainMenu(page);await menu(page, 'Restart this level');assert.match(await page.locator('#menu-content').textContent(), /current|regenerat|new.*layout|fresh map/i);
      await page.getByRole('button', {name:'Confirm restart', exact:true}).click();await fresh(page, 71, 'campaign', 73491);
      return {knownSeeds:checked, legacyFallbackSeed:73491, legacyEditedMapNotMisrepresented:true};
    });

    await scenario('pending progress protects the cached debrief and stale result actions cannot replace a newer run', async page => {
      await seed(page, {io:{holdProgress:true, holdClear:true}});const pending = await debrief(page, 'saving'), first = await stats(page);
      await waitForAsync(page, () => window.__resultsIo.progressActive === 1 && typeof window.__resultsIo.releaseProgress === 'function');
      assert.equal(await page.locator('#result-continue-campaign').count(), 0);await mainMenu(page);await menu(page, 'Main campaign');
      assert.equal((await stats(page)).runEpoch, first.runEpoch);assert.deepEqual(await debrief(page, 'saving'), pending);assert.equal((await stats(page)).debrief.captures, first.debrief.captures);
      await page.evaluate(() => window.__resultsIo.releaseProgress());await debrief(page);await waitForAsync(page, () => window.__resultsIo.clearActive === 1 && typeof window.__resultsIo.releaseClear === 'function');
      await page.locator('#result-retry').focus();await page.keyboard.down('Space');await page.locator('#result-atlas').evaluate(button => button.click());await page.keyboard.up('Space');await frame(page);assert.equal((await stats(page)).runEpoch, first.runEpoch, 'held native action does not transfer to a different menu');
      await mainMenu(page);await menu(page, 'Battle report');await debrief(page);await page.locator('#result-retry').evaluate(button => { window.__oldResultRetry = button; });
      await page.locator('#result-continue-campaign').click();assert.equal((await stats(page)).runEpoch, first.runEpoch + 1);
      await page.evaluate(() => { for (let i = 0;i < 100;i++) window.__oldResultRetry.click();window.__resultsIo.releaseClear(); });await fresh(page, 2, 'campaign', 73491);
      assert.equal((await stats(page)).runEpoch, first.runEpoch + 1);assert.equal((await stats(page)).debrief.available, false);
      await seed(page, {io:{failProgress:1, holdProgress:true}});await debrief(page, 'failed');const failed = await stats(page);
      assert.equal(await page.locator('#result-retry').count(), 0);assert.equal((await storage(page)).auto.phase, 'won');
      await page.getByRole('button', {name:'Retry saving progress', exact:true}).evaluate(button => { for (let i = 0;i < 100;i++) button.click(); });
      await waitForAsync(page, () => window.__resultsIo.progressCalls === 2 && typeof window.__resultsIo.releaseProgress === 'function');
      assert.equal((await stats(page)).runEpoch, failed.runEpoch);assert.equal((await stats(page)).debrief.captures, failed.debrief.captures);
      await page.evaluate(() => window.__resultsIo.releaseProgress());await debrief(page);await idle(page);
      const io = await page.evaluate(() => ({calls:window.__resultsIo.progressCalls, peak:window.__resultsIo.progressPeak, failures:window.__resultsIo.progressFailures}));assert.deepEqual(io, {calls:2, peak:1, failures:1});
      return {slowAcknowledgmentGuard:true, debriefReused:true, heldSpaceCanceled:true, staleRetryActivations:100, oldCleanupFenced:true, retryActivations:100, ...io};
    }, {io:true});

    await scenario('loss source and generic cheat outcomes remain bounded and terminal manual loading preserves the facts', async page => {
      const outcomes = [];
      for (const config of [
        {phase:'lost', reason:'The home base fell.'},
        {phase:'lost', coverage:true, reason:'The Flood consumed 80% of the meadow.'},
        {level:2, mode:'tutorial', reason:'source'},
        {mode:'tutorial', reason:'unrecognized '.repeat(500), cheated:true},
      ]) {
        await seed(page, config);const item = await debrief(page), r = await stats(page), before = await profile(page), copy = await storage(page);
        assert.equal(r.phase, config.phase || 'won');assert.equal(r.paused, true);assert.equal(r.resources, 1234.5);assert.equal(r.elapsed, 93.25);
        assert.ok((await page.locator('#debrief-outcome').textContent()).length < 1000, 'arbitrary saved reasons do not expand report content');
        if (config.phase === 'lost') assert.match(await page.locator('#debrief-outcome').textContent(), config.coverage ? /80|consum|coverage/i : /home|base|fell/i);
        if (config.reason === 'source') assert.match(await page.locator('#debrief-outcome').textContent(), /source|core|destroy/i);
        if (config.cheated) assert.match(await page.locator('#debrief-cheats').textContent(), /cheat|assist|used/i);
        if (config.mode === 'tutorial') { assert.deepEqual(before.progress, {completed:[]});assert.equal(await page.locator('#result-continue-campaign').count(), 0); }
        assert.deepEqual(await loadTerminalSlot(page), item);assert.deepEqual(await profile(page), before);assert.deepEqual((await storage(page)).terminalSlot, copy.terminalSlot);
        outcomes.push({phase:r.phase, source:config.reason === 'source', coverage:!!config.coverage, cheated:!!config.cheated});
      }
      return {outcomes, boundedReason:true, tutorialUnlocks:0, exactTerminalSlotRetained:true, readOnlyFacts:true};
    });

    await scenario('bundled debrief can reopen and load a terminal slot offline without changing the profile', async (page, context) => {
      await seed(page, {level:2, mode:'tutorial', offline:true, completed:[1,3]});const expected = await debrief(page), before = await profile(page);
      await mainMenu(page);await menu(page, 'Battle report');assert.deepEqual(await debrief(page), expected);
      await page.evaluate(async () => { await navigator.serviceWorker.ready; });
      await waitForAsync(page, async () => { const urls = (await Promise.all((await caches.keys()).map(async key => (await (await caches.open(key)).keys()).map(request => request.url)))).flat();return !!navigator.serviceWorker.controller && urls.some(url => url.endsWith('/src/debrief.js')); });
      await context.setOffline(true);await page.reload({waitUntil:'domcontentloaded'});await page.locator('#menu-button').waitFor();
      assert.deepEqual(await loadTerminalSlot(page), expected);await mainMenu(page);await menu(page, 'Battle report');assert.deepEqual(await debrief(page), expected);
      assert.deepEqual(await profile(page), before);assert.equal((await stats(page)).paused, true);assert.equal((await stats(page)).mode, 'tutorial');
      return {offlineAsset:true, terminalManualSlot:3, menuReportReopened:true, reportFactsRetained:true, paused:true, profileAndOtherSlotPreserved:true};
    }, {offline:true});

    assert.equal(results.length, 8);await fs.writeFile(path.join(output, 'results.json'), JSON.stringify({browser:await browser.version(), root, results}, null, 2) + '\n');
  } finally { await browser?.close();await new Promise(resolve => server.close(resolve)); }
}
run().catch(error => { console.error(error.stack || error);process.exitCode = 1; });
