import test from 'node:test';
import assert from 'node:assert/strict';
import { createLevel, createExpedition, placeTower, startWave, tick, usePurge,
  addResourceNode, upgradeResourceNode, validateState } from '../src/engine.js';
import { restoreState } from '../src/validate.js';
import { encodeState, decodeState } from '../src/storage.js';

const MAX = Number.MAX_SAFE_INTEGER;
const counters = ['kills', 'cleared', 'resourceDefeats', 'defeatCredits'];
const bad = [undefined, null, -1, .5, Infinity, NaN, MAX + 1];
const positions = [[9,9],[10,9],[11,9],[9,10],[10,10],[11,10],[9,11],[10,11],[11,11],[10,8]];
function fixture() {
  const state = createLevel(2);
  for (let y = 7; y <= 13; y++) for (let x = 7; x <= 13; x++) {
    Object.assign(state.tiles[y * 200 + x], { terrain:'grass', elevation:0, slime:0, slow:0 });
    delete state.flood.depths[y * 200 + x];
  }
  startWave(state);
  assert.equal(validateState(state), true);
  return state;
}
function harvest(state, count) {
  for (const [x,y] of positions.slice(0, count)) {
    Object.assign(state.tiles[y * 200 + x], { slime:1, maxSlime:26, slow:0 });
    state.flood.depths[y * 200 + x] = 100;
  }
  state.purgeCooldown = 0;
  assert.equal(usePurge(state, 10, 10).ok, true);
}
function assertCounters(state, expected) {
  for (const key of counters) {
    assert.ok(Number.isSafeInteger(state[key]) && state[key] >= 0, key);
    if (Object.hasOwn(expected, key)) assert.equal(state[key], expected[key], key);
  }
  assert.equal(validateState(state), true);
  assert.deepEqual(decodeState(encodeState(state)), state);
}

test('restore rejects missing, negative, fractional and nonfinite defeat statistics in every mode', () => {
  for (const make of [() => createLevel(2), () => createExpedition('endless-first-meadow')]) {
    for (const key of counters) for (const value of bad) {
      const state = make();
      if (value === undefined) delete state[key]; else state[key] = value;
      assert.equal(validateState(state), false, `${state.mode} ${key}=${value}`);
      assert.equal(restoreState(state), null);
    }
  }
});

test('accepted campaign data cannot lose kill statistics and become unsavable after an ordinary hit', () => {
  const state = fixture(); state.phase = 'build'; state.coins = 1000;
  assert.equal(placeTower(state, 'bolt', 10, 10).ok, true);
  state.tiles[10 * 200 + 11].slime = 1; state.flood.depths[10 * 200 + 11] = 100;
  delete state.kills; delete state.cleared;
  assert.equal(restoreState(decodeState(encodeState(state))), null);
  state.kills = state.cleared = 0;
  const resumed = restoreState(decodeState(encodeState(state))); assert.ok(resumed);
  startWave(resumed); tick(resumed, .1);
  assertCounters(resumed, { kills:1, cleared:1, resourceDefeats:1, defeatCredits:0 });
});

test('direct damage paths reject invalid counters before changing any battle state', () => {
  for (const key of counters) for (const value of [undefined, -1, .5, MAX + 1]) {
    const state = fixture(); state[key] = value;
    const before = structuredClone(state);
    assert.throws(() => tick(state, .1), error => error.name === 'InvalidGameStateError');
    assert.deepEqual(state, before);
    assert.equal(usePurge(state, 10, 10).ok, false); assert.deepEqual(state, before);
  }
});

test('ordinary defeats award one credit per ten advancing resource defeats and never count an empty tile twice', () => {
  const state = fixture(); harvest(state, 10);
  assertCounters(state, { kills:10, cleared:10, resourceDefeats:10, defeatCredits:1 });
  state.purgeCooldown = 0; usePurge(state, 10, 10);
  assertCounters(state, { kills:10, cleared:10, resourceDefeats:10, defeatCredits:1 });
  harvest(state, 10);
  assertCounters(state, { kills:20, cleared:20, resourceDefeats:20, defeatCredits:2 });
});

test('several defeats at the safe-integer ceiling saturate totals monotonically without losing the last real credit', () => {
  const state = fixture(); state.kills = state.cleared = state.resourceDefeats = MAX - 2;
  harvest(state, 5);
  assertCounters(state, { kills:MAX, cleared:MAX, resourceDefeats:MAX, defeatCredits:1 });
  harvest(state, 10);
  assertCounters(state, { kills:MAX, cleared:MAX, resourceDefeats:MAX, defeatCredits:1 });
});

test('full credit counters saturate and an exhausted resource-defeat total cannot refill spent credits', () => {
  const state = fixture(); state.defeatCredits = MAX; state.resourceDefeats = 9;
  harvest(state, 2);
  assertCounters(state, { kills:2, cleared:2, resourceDefeats:11, defeatCredits:MAX });
  assert.equal(upgradeResourceNode(state, 1).ok, true);
  state.resourceDefeats = MAX;
  harvest(state, 10);
  assertCounters(state, { resourceDefeats:MAX, defeatCredits:MAX - 1 });
});

test('invalid direct credit counters cannot change resource nodes, money, history or credits', () => {
  for (const value of bad) for (const mutate of [addResourceNode, state => upgradeResourceNode(state, 1)]) {
    const state = fixture(); state.defeatCredits = value;
    const before = structuredClone(state), result = mutate(state);
    assert.equal(result.ok, false); assert.match(result.reason, /credit counter/);
    assert.deepEqual(state, before);
  }
});

test('fresh campaign, tutorial, replay and expedition states retain zero counters and exhausted safe totals remain resumable', () => {
  for (const state of [createLevel(1),createLevel(1,'tutorial'),createLevel(2,'replay'),createExpedition('endless-first-meadow')]) {
    assertCounters(state, { kills:0, cleared:0, resourceDefeats:0, defeatCredits:0 });
    for (const key of counters) state[key] = MAX;
    assert.ok(restoreState(decodeState(encodeState(state))));
  }
});
