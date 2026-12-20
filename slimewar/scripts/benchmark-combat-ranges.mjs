// Compare seeded battle states and paired tick times against a prior engine.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import * as current from '../src/engine.js';

const [path, mode] = process.argv.slice(2);
assert.ok(path, 'Supply a baseline engine.js path.');
const baseline = await import(pathToFileURL(path));

function fixture(kind) {
  const state = baseline.createLevel(kind === 'late campaign' ? 98 : 2, 'campaign', 24681357);
  if (kind === 'dense combat') {
    state.coins = 1e9;
    for (const tile of state.tiles) Object.assign(tile, { terrain: 'grass', elevation: 0, slime: 0, slow: 0 });
    state.tiles[state.core.y * state.width + state.core.x].elevation = 100;
    state.flood.depths = {};
    state.flood.baseGeneration = 0;
    const source = state.tiles[state.flood.y * state.width + state.flood.x];
    source.slime = source.maxSlime = state.flood.hp;
    state.flood.depths[state.flood.y * state.width + state.flood.x] = 100;
    Object.assign(state.cheats, { enabled: true, instantBuild: true });
    const towers = ['barracks', 'barracks', 'bolt', 'frost', 'mortar', 'arc'];
    for (let i = 0; i < 240; i++) {
      const x = 40 + i % 30 * 4, y = 20 + Math.floor(i / 30) * 4;
      assert.ok(baseline.placeTower(state, towers[i % towers.length], x, y).ok);
      for (const [dx, dy] of [[-1, 0], [-1, 1], [0, 1], [1, 1]]) {
        const index = (y + dy) * state.width + x + dx;
        state.tiles[index].slime = state.tiles[index].maxSlime = 1_000_000;
        state.flood.depths[index] = 100;
      }
    }
  }
  assert.ok(baseline.startWave(state).ok && baseline.validateState(state));
  return state;
}

const ticks = 40;
function advance(engine, state) {
  const start = performance.now();
  let coverage;
  for (let i = 0; i < ticks; i++) coverage = engine.tick(state, .1);
  return { msPerTick: (performance.now() - start) / ticks, coverage };
}
const median = values => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];
const results = [];
for (const name of ['dense combat', 'late campaign', 'opening']) {
  const state = fixture(name);
  if (mode === '--profile') {
    for (let round = 0; round < (name === 'dense combat' ? 75 : 25); round++) {
      advance(baseline, structuredClone(state));
    }
    continue;
  }
  const before = [], after = [];
  let finalHash;
  for (let round = 0; round < 21; round++) {
    const a = structuredClone(state), b = structuredClone(state);
    const [previous, next] = round % 2 === 0
      ? [advance(baseline, a), advance(current, b)]
      : [advance(current, b), advance(baseline, a)].reverse();
    assert.deepEqual(b, a);
    assert.equal(next.coverage, previous.coverage);
    assert.equal(b.phase, 'wave');
    if (round >= 6) {
      before.push(previous.msPerTick);
      after.push(next.msPerTick);
    }
    finalHash ??= createHash('sha256').update(JSON.stringify(b)).digest('hex');
  }
  results.push({
    name, level: state.level, towers: state.towers.length, soldiers: state.soldiers.length,
    baselineMedianMs: median(before), candidateMedianMs: median(after),
    fasterPairs: after.filter((ms, i) => ms < before[i]).length,
    finalHash,
  });
}
if (mode !== '--profile') console.log(JSON.stringify({ node: process.version, ticksPerRound: ticks, pairedRounds: 15, results }, null, 2));
