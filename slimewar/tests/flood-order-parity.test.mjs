import test from 'node:test';
import assert from 'node:assert/strict';
import { createLevel, placeTower, startWave, tick, validateState } from '../src/engine.js';
import { setFloodDepth } from '../src/flood.js';
import { decodeState, encodeState } from '../src/storage.js';

const tileAt = (state, x, y) => state.tiles[y * state.width + x];
const spreads = state => state.events.filter(event => event.type === 'spread').map(({ x, y }) => [x, y]);

function open(state, x, y, elevation = 0) {
  const tile = tileAt(state, x, y);
  Object.assign(tile, { terrain: 'grass', elevation });
  return tile;
}

function wet(state, x, y, depth, health = 100) {
  const tile = open(state, x, y);
  tile.slime = tile.maxSlime = health;
  setFloodDepth(state, tile, depth);
}

function fixture(randomState) {
  const state = createLevel(2);
  for (const tile of state.tiles) Object.assign(tile, { terrain: 'rock', slime: 0 });
  // This open row keeps the isolated fixtures below the coverage loss threshold.
  for (let x = 75; x < 125; x++) open(state, x, 60);
  state.flood.depths = {};
  state.flood.baseGeneration = 0;
  wet(state, state.flood.x, state.flood.y, 100, state.flood.hp);
  state.randomState = randomState;
  return state;
}

function launch(state, bank) {
  state.flood.expansionPoints = bank;
  assert.equal(startWave(state).ok, true);
}

function assertFunding(state, remaining, startRandomState, fundedSpreads) {
  assert.equal(state.flood.expansionPoints, remaining);
  assert.equal(state.randomState, (startRandomState + 2 * fundedSpreads * 0x9e3779b9) >>> 0);
}

test('the near-home roll chooses from row-major equal-distance ties', () => {
  const state = fixture(15);
  wet(state, 15, 0, 80);
  open(state, 15, 1);
  // The donor above (6, 6) discovers it before the donor below (4, 6).
  for (const [x, y] of [[6, 5], [4, 7], [8, 9], [4, 11]]) wet(state, x, y, 80);
  for (const [x, y] of [[4, 6], [6, 6], [7, 9], [4, 10]]) open(state, x, y);
  launch(state, 525);

  tick(state, .01);
  assert.deepEqual(spreads(state), [[6, 6]]);
  assertFunding(state, 25, 15, 1);
});

test('lateral rolls see new targets before, between and after existing candidates', () => {
  const state = fixture(14);
  for (const [x, y] of [[10, 39], [100, 39], [59, 40]]) wet(state, x, y, 80);
  for (const [x, y] of [[10, 40], [60, 40], [100, 40], [60, 39], [61, 40], [60, 41]]) open(state, x, y);
  launch(state, 3250);

  tick(state, .01);
  assert.deepEqual(spreads(state), [[60, 40], [10, 40], [60, 39], [61, 40], [60, 41], [100, 40]]);
  assertFunding(state, 250, 14, 6);
});

test('losing donor head removes a stale choice without skipping paid spreads', () => {
  const state = fixture(14);
  wet(state, 60, 40, 12);
  const high = open(state, 60, 39, 5);
  open(state, 61, 40, -20);
  open(state, 62, 40, -20);
  const blocked = open(state, 61, 41, -20);
  const barrier = placeTower(state, 'barrier', blocked.x, blocked.y);
  assert.equal(barrier.ok, true);
  wet(state, 91, 42, 80);
  open(state, 90, 42);
  launch(state, 2150);

  tick(state, .01);
  assert.deepEqual(spreads(state), [[61, 40], [62, 40], [90, 42]]);
  assert.equal(high.slime, 0);
  assert.equal(blocked.slime, 0);
  assert.equal(barrier.tower.powered, true);
  assert.equal(state.flood.depths[40 * state.width + 60], 2);
  assertFunding(state, 650, 14, 3);
});

test('restoring a live campaign preserves seeded choices when new production funds the next burst', () => {
  const state = fixture(4);
  for (let y = 25; y <= 28; y++) for (let x = 54; x <= 57; x++) open(state, x, y);
  wet(state, 55, 26, 60);
  wet(state, 57, 27, 80);
  state.flood.baseGeneration = 10000;
  launch(state, 727);

  tick(state, .017);
  assert.deepEqual(spreads(state), [[54, 26]]);
  assertFunding(state, 397, 4, 1);
  const saved = encodeState(state);
  assert.equal(saved.encoding, 'tile-runs-v1');
  const restored = decodeState(JSON.parse(JSON.stringify(saved)));
  assert.equal(validateState(restored), true);

  for (const run of [state, restored]) {
    tick(run, .008);
    assertFunding(run, 477, 4, 1);
    tick(run, .092);
    assertFunding(run, 397, 4, 3);
  }
  // This sequence was recorded on the 0.23.0 solver at e157e38.
  assert.deepEqual(spreads(state), [[54, 26], [56, 27], [54, 25]]);
  assert.deepEqual(restored, state);
});
