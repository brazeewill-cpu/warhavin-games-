/** Actual-module comparison; no source rewriting. Setup and cloning are untimed.
 * node scripts/benchmark-idle-soldiers.mjs BASELINE_ENGINE [CANDIDATE_ENGINE] [REPORT]
 * Tile-read probes are separate from timing and do not claim device FPS.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const routingFingerprint = state => createHash('sha256').update(JSON.stringify(state)).digest('hex');
const tile = (state, x, y) => state.tiles[y * state.width + x];
function build(game, state, type, x, y) {
  const result = game.placeTower(state, type, x, y); assert.equal(result.ok, true, result.reason); return result.tower;
}
function wet(state, x, y, hp) {
  Object.assign(tile(state, x, y), { slime: hp, maxSlime: hp }); state.flood.depths[y * state.width + x] = 100;
}
export function createRoutingFixture(game, count = 50, mode = 'idle') {
  assert.ok(Number.isInteger(count) && count > 0 && count <= 1000);
  assert.ok(['idle', 'patrol', 'rally', 'mixed'].includes(mode));
  const state = game.createLevel(2, 'campaign', 24681357); state.coins = 1e9;
  for (const cell of state.tiles) Object.assign(cell, { terrain: 'grass', elevation: 0, slime: 0, slow: 0 });
  tile(state, state.core.x, state.core.y).elevation = 100;
  state.flood.depths = {}; state.flood.baseGeneration = 0;
  Object.assign(state.cheats, { enabled: true, freezeFlood: true, invincible: true, instantBuild: true });
  for (let index = 0; index < count; index++) {
    const tower = build(game, state, 'barracks', 40 + index % 50, 20 + Math.floor(index / 50));
    if (mode === 'rally' || mode === 'mixed' && index % 2 === 0)
      assert.equal(game.setBarracksRally(state, tower.id, { x: tower.x, y: tower.y + 2 }).ok, true);
  }
  if (mode === 'patrol') for (const tower of state.towers) wet(state, tower.x, tower.y + 3, 100);
  if (mode === 'mixed') {
    build(game, state, 'medic', 38, 20); build(game, state, 'relay', 39, 20); build(game, state, 'terraform', 38, 24);
    wet(state, 39, 21, 10); wet(state, 43, 21, 200); wet(state, 44, 23, 100);
    Object.assign(state.soldiers[0], { alive: false, deployed: true, hp: 0, respawnRemaining: .2 });
    Object.assign(state.soldiers[1], { alive: false, deployed: false, hp: 0, deploymentRemaining: .2 });
    state.soldiers[2].hp = 40;
  }
  assert.equal(game.startWave(state).ok, true); state.events = [];
  assert.equal(game.validateState(state), true); return state;
}

/** Deterministic continuity case, including mutations between synchronous steps. */
export function runRoutingSequence(game, mode = 'mixed') {
  const state = createRoutingFixture(game, 6, mode);
  for (let step = 0; step < 120; step++) {
    if (mode === 'mixed') {
      if (step === 2) {
        const works = state.towers.find(item => item.type === 'terraform');
        const points = [{ x: 40, y: 21 }, { x: 41, y: 21 }], quote = game.quoteTerrainEdit(state, works.id, points, 20);
        assert.equal(quote.ok, true); assert.equal(game.applyTerrainEdit(state, works.id, points, 20, quote.transactionId).ok, true);
      }
      if (step === 15) assert.equal(game.usePurge(state, 43, 21).ok, true);
      if (step === 25) state.soldiers[3].hp = 0;
      if (step === 35) { const old = state.towers.find(item => item.type === 'barracks'); assert.equal(game.sellTower(state, old.id).ok, true); build(game, state, 'barracks', old.x, old.y); }
      if (step === 60) assert.equal(game.upgradeTower(state, state.towers.find(item => item.type === 'barracks').id).ok, true);
      if (step === 70) { const tower = state.towers.find(item => item.type === 'barracks'); assert.equal(game.setBarracksRally(state, tower.id, { x: tower.x, y: tower.y - 1 }).ok, true); }
      if (step === 100) { state.cheats.freezeFlood = false; state.cheats.invincible = false; state.flood.baseGeneration = 60; }
    }
    game.tick(state, .1);
  }
  assert.equal(game.validateState(state), true); return state;
}

/** One soldier selects a route before another clears its destination. */
export function runClearedRouteSequence(game) {
  const state = createRoutingFixture(game, 1);
  wet(state, 42, 20, 10); wet(state, 40, 23, 100);
  Object.assign(state.soldiers[1], { x: 41, y: 20, cellX: 41, cellY: 20 });
  game.tick(state, .1); assert.equal(game.validateState(state), true); return state;
}

function tileReads(game, fixture) {
  const state = structuredClone(fixture), cells = state.tiles; let reads = 0;
  state.tiles = new Proxy(cells, { get(target, key, receiver) { if (typeof key === 'string' && /^\d+$/.test(key)) reads++; return Reflect.get(target, key, receiver); } });
  game.tick(state, .1); state.tiles = cells; return { reads, state };
}
const summary = values => { const sorted = [...values].sort((a, b) => a - b); return { medianMs: sorted[Math.floor(sorted.length / 2)], samplesMs: values }; };

async function main(args) {
  if (!args[0] || args.length > 3 || args.includes('--help')) {
    console.log('Usage: node scripts/benchmark-idle-soldiers.mjs BASELINE_ENGINE [CANDIDATE_ENGINE] [REPORT]'); process.exitCode = args.includes('--help') ? 0 : 1; return;
  }
  const baselinePath = path.resolve(args[0]), candidatePath = args[1] ? path.resolve(args[1]) : fileURLToPath(new URL('../src/engine.js', import.meta.url));
  const baseline = await import(pathToFileURL(baselinePath)), candidate = await import(pathToFileURL(candidatePath));
  const navigation = await import(pathToFileURL(path.join(path.dirname(candidatePath), 'navigation.js')));
  const results = [], samples = 7, warmups = 2;
  for (const count of [50, 200, 500]) {
    const fixture = createRoutingFixture(baseline, count);
    const baseProbe = tileReads(baseline, fixture), candidateProbe = tileReads(candidate, fixture);
    assert.deepEqual(candidateProbe.state, baseProbe.state, 'actual engine tile-read probe parity');
    const queries = navigation.createSoldierRouteCache(fixture);
    for (const soldier of fixture.soldiers) queries.patrol(soldier, fixture.towers.find(tower => tower.id === soldier.towerId));
    const runs = [{ name: 'baseline', game: baseline, state: structuredClone(fixture), times: [] }, { name: 'candidate', game: candidate, state: structuredClone(fixture), times: [] }];
    for (const run of runs) for (let index = 0; index < warmups; index++) run.game.tick(run.state, .1);
    for (let index = 0; index < samples; index++) for (const run of index % 2 ? [...runs].reverse() : runs) {
      const start = performance.now(); run.game.tick(run.state, .1); run.times.push(performance.now() - start);
    }
    assert.deepEqual(runs[1].state, runs[0].state, 'all timed ticks retain full-state parity');
    results.push({ barracks: count, soldiers: fixture.soldiers.length, matchingState: true, baseline: summary(runs[0].times), candidate: summary(runs[1].times), indexedTileReads: { baseline: baseProbe.reads, candidate: candidateProbe.reads }, isolatedRouteQueries: queries.getStats() });
  }
  const continuity = [];
  for (const mode of ['idle', 'patrol', 'rally', 'mixed']) {
    const old = runRoutingSequence(baseline, mode), fresh = runRoutingSequence(candidate, mode); assert.deepEqual(fresh, old, mode);
    continuity.push({ mode, tickSeconds: .1, ticks: 120, matchingState: true, fingerprint: routingFingerprint(fresh) });
  }
  const clearedOld = runClearedRouteSequence(baseline), clearedNew = runClearedRouteSequence(candidate);
  assert.deepEqual(clearedNew, clearedOld, 'a destination cleared by an earlier soldier invalidates cached routes');
  continuity.push({ mode: 'cleared-route', ticks: 1, matchingState: true, fingerprint: routingFingerprint(clearedNew) });
  const fingerprint = async filename => createHash('sha256').update(await readFile(filename)).digest('hex');
  const report = { node: process.version, baselineEngine: baselinePath, candidateEngine: candidatePath, baselineEngineSha256: await fingerprint(baselinePath), candidateEngineSha256: await fingerprint(candidatePath), candidateNavigationSha256: await fingerprint(path.join(path.dirname(candidatePath), 'navigation.js')), samples, warmups, setupIncluded: false, tickSeconds: .1, deviceExecution: false, note: 'Live idle armies on frozen all-grass level; timings exclude Proxy probes. Isolated route counters describe the identical quiet soldier requests, not engine-wide diagnostics.', results, continuity };
  const serialized = JSON.stringify(report, null, 2) + '\n'; if (args[2]) await writeFile(path.resolve(args[2]), serialized); process.stdout.write(serialized);
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main(process.argv.slice(2));
