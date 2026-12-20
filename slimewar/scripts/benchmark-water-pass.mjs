// Compare a live water step with the 0.86.0 engine. Keep proxies out of timed runs.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import * as candidate from '../src/engine.js';
import { setFloodDepth } from '../src/flood.js';

if (process.argv.length !== 3) {
  console.error('Usage: node scripts/benchmark-water-pass.mjs BASELINE_ENGINE');
  process.exit(2);
}
const baseline = await import(pathToFileURL(process.argv[2]));
assert.notEqual(baseline, candidate, 'Supply the earlier engine.');
const level = 2, seed = 73491, seconds = .1;
const rounds = 21, warmups = 12, ticksPerRound = 32;

function fixture(name, setup, savedPass, timed = false) {
  const state = baseline.createLevel(level, 'campaign', seed);
  setup(state);
  assert.ok(baseline.startWave(state).ok && baseline.validateState(state) && candidate.validateState(state));
  assert.equal(state.tiles.length, 20_000);
  return { name, state, savedPass, timed };
}
const slowEvery = stride => state => {
  for (let i = 0; i < state.tiles.length; i += stride) state.tiles[i].slow = 3.8;
};
const fixtures = [
  fixture('dense timers', slowEvery(1), false, true),
  fixture('live opening', () => {}, true, true),
  fixture('freeze', s => Object.assign(s.cheats, { enabled: true, freezeFlood: true }), false, true),
  fixture('thaw with expansion pending', s => {
    s.flood.expansionPoints = 500;
    s.tiles[s.flood.y * s.width + s.flood.x].slow = .05;
  }, true),
  fixture('slow dry ground', s => {
    for (const tile of s.tiles) if (!tile.slime) tile.slow = .125;
  }, false),
  fixture('one spread', s => { s.flood.expansionPoints = 500; }, true),
  fixture('dense', s => {
    Object.assign(s.cheats, { enabled: true, invincible: true });
    let added = 0;
    for (const tile of s.tiles) {
      if (tile.slime || tile.terrain !== 'grass') continue;
      tile.slime = tile.maxSlime;
      setFloodDepth(s, tile, 100);
      if (++added === 10_000) break;
    }
  }, true),
  fixture('sparse timers', slowEvery(256), true, true),
];

function time(engine, state) {
  const begin = performance.now();
  for (let i = 0; i < ticksPerRound; i++) engine.tick(state, seconds);
  return (performance.now() - begin) / ticksPerRound;
}

function compareTiming(initial) {
  const before = [], after = [];
  for (let i = 0; i < warmups + rounds; i++) {
    const a = structuredClone(initial), b = structuredClone(initial);
    const [msA, msB] = i % 2 === 0
      ? [time(baseline, a), time(candidate, b)]
      : [time(candidate, b), time(baseline, a)].reverse();
    assert.deepEqual(a, b);
    assert.equal(b.phase, 'wave');
    assert.ok(baseline.validateState(a) && candidate.validateState(b));
    if (i >= warmups) { before.push(msA); after.push(msB); }
  }
  const median = times => times.toSorted((a, b) => a - b)[Math.floor(times.length / 2)];
  return {
    baselineMedianMs: median(before), candidateMedianMs: median(after),
    fasterPairs: after.filter((ms, i) => ms < before[i]).length,
  };
}

function probe(engine, initial, expected, percent) {
  const state = structuredClone(initial), tiles = state.tiles;
  let reads = 0, next = 0, sweeps = 0;
  state.tiles = new Proxy(tiles, {
    get(target, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key)) {
        reads++;
        const index = Number(key);
        next = index === next ? next + 1 : index === 0 ? 1 : 0;
        if (next === target.length) { sweeps++; next = 0; }
      }
      return Reflect.get(target, key, receiver);
    },
  });
  assert.equal(engine.tick(state, seconds), percent);
  state.tiles = tiles;
  assert.deepEqual(state, expected);
  return { reads, sweeps };
}

// Run all timing pairs before a proxy can affect the optimizer's view of state.tiles.
const timings = fixtures.map(f => f.timed ? compareTiming(f.state) : undefined);
const samples = fixtures.map(({ name, state, savedPass }, i) => {
  const expected = structuredClone(state);
  const percent = baseline.tick(expected, seconds);
  assert.equal(percent, baseline.getCoverage(expected));
  const before = probe(baseline, state, expected, percent);
  const after = probe(candidate, state, expected, percent);
  const tiles = state.tiles.length;
  assert.equal(before.sweeps, state.cheats.freezeFlood ? 1 : 2, name);
  assert.equal(after.sweeps, before.sweeps - Number(savedPass), name);
  assert.equal(before.reads - after.reads, savedPass ? tiles : 0, name);
  const slowed = state.tiles.filter(t => t.slow > 0).length;
  const occupied = state.tiles.filter(t => t.terrain === 'grass' && t.slime > 0).length;
  return { name, tiles, slowed, occupied, percent, before, after, timing: timings[i] };
});

console.log(JSON.stringify({
  level, seed, seconds, node: process.version, rounds, warmups, ticksPerRound, samples,
  scope: 'Indexed reads and contiguous full traversals in one step. Median milliseconds per tick from alternating uninstrumented pairs, excluding setup and full-state checks. Host timings vary. No device measurement.',
}, null, 2));
