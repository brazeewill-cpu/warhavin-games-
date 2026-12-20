import test from 'node:test';
import assert from 'node:assert/strict';
import { createLevel, startWave, tick, validateState } from '../src/engine.js';
import { getFloodDepth, setFloodDepth } from '../src/flood.js';
import { decodeState, encodeState } from '../src/storage.js';

const tileAt = (state, x, y) => state.tiles[y * state.width + x];
const spreads = state => state.events.filter(event => event.type === 'spread').map(({ x, y }) => [x, y]);

function grass(state, x, y, elevation = 0) {
  const tile = tileAt(state, x, y);
  Object.assign(tile, { terrain: 'grass', elevation });
  return tile;
}

function wet(state, x, y, depth, health = 100) {
  const tile = grass(state, x, y);
  tile.slime = tile.maxSlime = health;
  setFloodDepth(state, tile, depth);
}

function fixture(level = 2, randomState = 25) {
  const state = createLevel(level);
  for (const tile of state.tiles) Object.assign(tile, { terrain: 'rock', slime: 0 });
  // Keep the isolated front below the coverage loss threshold.
  for (let x = 75; x < 125; x++) grass(state, x, 60);
  state.flood.depths = {};
  state.flood.baseGeneration = 0;
  wet(state, state.flood.x, state.flood.y, 100, state.flood.hp);
  grass(state, state.core.x, state.core.y, 100);
  Object.assign(state.cheats, { enabled: true, invincible: true });
  state.randomState = randomState;
  return state;
}

function separatedCandidates(state) {
  for (const x of [18, 43, 99, 140]) {
    wet(state, x, 31, 80);
    grass(state, x, 30);
  }
}

function launch(state) {
  state.flood.expansionPoints = 1125;
  assert.equal(startWave(state).ok, true);
}

function assertFunding(state, startRandomState, fundedSpreads) {
  assert.equal(state.flood.expansionPoints, 125);
  assert.equal(state.randomState, (startRandomState + 2 * fundedSpreads * 0x9e3779b9) >>> 0);
}

test('two campaigns rank identical frontier coordinates against their own home', () => {
  const early = fixture(2);
  const later = fixture(32);
  for (const state of [early, later]) {
    separatedCandidates(state);
    launch(state);
    tick(state, .01);
    assertFunding(state, 25, 2);
  }
  assert.deepEqual(spreads(early), [[18, 30], [43, 30]]);
  assert.deepEqual(spreads(later), [[140, 30], [99, 30]]);
});

test('a new burst ranks surviving candidates using the current validated home coordinates', () => {
  const state = fixture();
  separatedCandidates(state);
  grass(state, 143, 31, 100);
  launch(state);
  tick(state, .01);
  const first = [[18, 30], [43, 30]];
  assert.deepEqual(spreads(state), first);

  const saved = encodeState(state);
  assert.equal(saved.encoding, 'tile-runs-v1');
  const restored = decodeState(JSON.parse(JSON.stringify(saved)));
  assert.deepEqual(restored, state);
  // Running states and imported checkpoints each carry their own home coordinates.
  Object.assign(state.core, { x: 143, y: 31 });
  for (const run of [state, restored]) {
    assert.equal(validateState(run), true);
    run.flood.expansionPoints += 1000;
    tick(run, .01);
    assertFunding(run, 25, 4);
  }
  assert.deepEqual(spreads(state), [...first, [140, 30], [99, 30]]);
  assert.deepEqual(spreads(restored), [...first, [99, 30], [140, 30]]);
});

test('a newly reachable distance-zero tile wins after a near-home tie', () => {
  const state = fixture();
  const { x, y } = state.core;
  const home = grass(state, x, y);
  const west = grass(state, x - 1, y);
  grass(state, x + 1, y);
  wet(state, x - 2, y, 80);
  wet(state, x + 2, y, 80);
  launch(state);

  tick(state, .01);
  assert.deepEqual(spreads(state), [[x + 1, y], [x, y]]);
  assert.equal(getFloodDepth(state, home), 5);
  assert.equal(west.slime, 0);
  assertFunding(state, 25, 2);
});

test('a lateral-only burst uses row-major ranks without measuring home distances', context => {
  const state = fixture(2, 108);
  separatedCandidates(state);
  launch(state);
  const hypot = context.mock.method(Math, 'hypot');

  tick(state, .01);
  assert.deepEqual(spreads(state), [[99, 30], [18, 30]]);
  assert.equal(hypot.mock.callCount(), 0);
  assertFunding(state, 108, 2);
});
