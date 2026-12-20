// Compare one HUD reading per pair of 100 ms steps in the level 83 hold.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import * as game from '../src/engine.js';
import { createFlagRecovery } from '../src/inspection.js';
import { decodeState, encodeState } from '../src/storage.js';
import { restoreState } from '../src/validate.js';
import { contestedFlag } from '../tests/fixtures/flag-83.mjs';

if (process.argv.length !== 3) {
  console.error('Usage: node scripts/benchmark-live-coverage.mjs BASELINE_ENGINE');
  process.exit(2);
}
const baseline = await import(pathToFileURL(process.argv[2]));
assert.notEqual(baseline, game, 'Supply the earlier engine.');
const hash = state => createHash('sha256').update(JSON.stringify(encodeState(state))).digest('hex');
const checkpoint = contestedFlag();
const initial = hash(checkpoint);
assert.equal(initial, '9a12473066fd18e3c02e3476b918d81aa94f02a6f644c6ace5379769fd5ae6e3');

function startHold(engine) {
  const state = restoreState(decodeState(JSON.parse(JSON.stringify(encodeState(checkpoint)))));
  const { pulse } = createFlagRecovery(state);
  assert.ok(engine.usePurge(state, pulse.x, pulse.y).ok);
  for (let i = 0; i < 60; i++) engine.tick(state, .1);
  const { site } = createFlagRecovery(state);
  assert.ok(engine.placeTower(state, 'bolt', site.x, site.y).ok);
  assert.equal(state.flood.hp, 0);
  return state;
}

function advance(engine, state) {
  engine.tick(state, .1);
  return engine.tick(state, .1);
}

const reference = startHold(baseline), current = startHold(game);
const atStart = hash(reference);
assert.equal(atStart, '91fe67f5b6236a5aa77887eb31ae37d9eeb7b020ab83ce4c8a690ec16f4dec39');
assert.deepEqual(current, reference);
const probeState = structuredClone(current);
const samples = 2200;
const readings = [];
let fallbackQueries = 0;
for (let i = 0; i < samples; i++) {
  advance(baseline, reference);
  const expected = baseline.getCoverage(reference);
  const coverage = advance(game, current);
  if (coverage == null) fallbackQueries++;
  const value = coverage ?? game.getCoverage(current);
  assert.equal(value, expected, `coverage at sample ${i + 1}`);
  readings.push(value);
}
assert.equal(fallbackQueries, 0);
assert.deepEqual(current, reference);
assert.equal(current.phase, 'won');
assert.equal(current.core.hp, 1000);
assert.equal(current.objective.holdTime, 440);
const atVictory = hash(current);
assert.equal(atVictory, '457f653d4b7e81b51601b3547e07f23de6e87eb6a02c7879395b6edfc37d3d7b');

// Count indexed reads on one paired update separately from the full replay.
function probe(engine, reuseCount) {
  const state = structuredClone(probeState);
  let reads = 0;
  state.tiles = new Proxy(state.tiles, {
    get(target, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key)) reads++;
      return Reflect.get(target, key, receiver);
    },
  });
  const coverage = advance(engine, state);
  const simulationReads = reads;
  const value = reuseCount ? coverage ?? engine.getCoverage(state) : engine.getCoverage(state);
  assert.equal(value, readings[0]);
  const hudReads = reads - simulationReads;
  return { simulationReads, hudReads, modeledHudReads: samples * hudReads };
}
const before = probe(baseline, false), after = probe(game, true);
assert.ok(after.simulationReads <= before.simulationReads, 'No additional simulation reads.');
assert.equal(before.hudReads, current.tiles.length);
assert.equal(after.hudReads, 0);
const changes = values => values.slice(1).filter((value, i) => value !== values[i]).length;
const label = value => value > 0 && value < 1 ? value.toFixed(2) : String(Math.round(value));
console.log(JSON.stringify({
  level: 83, seed: 73491, initial, atStart, atVictory, hold: current.objective.holdTime, won: true,
  samples, fallbackQueries, changes: changes(readings), displayedChanges: changes(readings.map(label)),
  firstPercent: readings[0], lastPercent: readings.at(-1), baseline: before, candidate: after,
  method: 'One instrumented pair of 100 ms steps and one HUD query. Modeled HUD reads use a fixed 200 ms interval across the hold. Device timing and render cadence vary.',
}, null, 2));
