import test from 'node:test';
import assert from 'node:assert/strict';
import { createLevel, placeTower, startWave, tick, validateState } from '../src/engine.js';
import { getFloodDepth, getFloodVolume, setFloodDepth } from '../src/flood.js';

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
  return tile;
}

function fixture(randomState = 25) {
  const state = createLevel(2);
  for (const tile of state.tiles) Object.assign(tile, { terrain: 'rock', slime: 0 });
  // Keep the isolated fronts below the coverage loss threshold.
  for (let x = 75; x < 125; x++) grass(state, x, 60);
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

function assertFunding(state, startRandomState, spentSteps, remaining) {
  assert.equal(state.flood.expansionPoints, remaining);
  assert.equal(state.randomState, (startRandomState + 2 * spentSteps * 0x9e3779b9) >>> 0);
}

test('a new bridge reaches negative and slowed dry cells within the same burst', () => {
  const state = fixture();
  wet(state, 30, 30, 100);
  const bridge = grass(state, 31, 30);
  const negative = grass(state, 32, 30);
  Object.assign(negative, { slime: -5, slow: .25 });
  const zero = grass(state, 33, 30);
  zero.slow = .1;
  assert.equal(validateState(state), true);
  launch(state, 1750);

  tick(state, .01);
  assert.deepEqual(spreads(state), [[31, 30], [32, 30], [33, 30]]);
  assert.deepEqual([bridge, negative, zero].map(tile => getFloodDepth(state, tile)), [5, 2.5, 2.5]);
  assert.ok([negative, zero].every(tile => tile.slime > 0 && tile.slow === 0));
  assert.equal(getFloodVolume(state), 200);
  assertFunding(state, 25, 3, 250);
});

test('newly reachable cells turn both corners without crossing a row boundary', () => {
  const state = fixture();
  wet(state, 0, 2, 80);
  wet(state, 197, 99, 80);
  const reachable = [[0, 1], [0, 0], [1, 0], [198, 99], [199, 99], [199, 98]];
  const acrossRows = [[199, 0], [0, 99]];
  for (const [x, y] of [...reachable, ...acrossRows]) grass(state, x, y);
  launch(state, 3850);

  tick(state, .01);
  assert.deepEqual(spreads(state), reachable);
  assert.ok(acrossRows.every(([x, y]) => tileAt(state, x, y).slime === 0));
  assert.equal(getFloodVolume(state), 260);
  assertFunding(state, 25, 6, 850);
});

test('refreshing a bridge skips occupied, non-grass and powered neighbors', () => {
  const state = fixture();
  const occupied = wet(state, 30, 29, 70);
  wet(state, 30, 30, 90);
  grass(state, 31, 30);
  const rock = tileAt(state, 31, 29);
  const water = tileAt(state, 31, 31);
  water.terrain = 'water';
  const blocked = grass(state, 32, 30);
  const barrier = placeTower(state, 'barrier', blocked.x, blocked.y);
  assert.equal(barrier.ok, true);
  wet(state, 80, 40, 80);
  grass(state, 79, 40);
  launch(state, 1750);

  tick(state, .01);
  assert.deepEqual(spreads(state), [[31, 30], [79, 40]]);
  assert.equal(barrier.tower.powered, true);
  assert.ok([rock, water, blocked].every(tile => tile.slime === 0));
  assert.equal(getFloodDepth(state, occupied), 70);
  assertFunding(state, 25, 2, 750);
});

test('donor depletion removes its stale choice while another donor keeps a shared choice reachable', () => {
  const state = fixture(14);
  const firstDonor = wet(state, 60, 40, 12);
  const secondDonor = wet(state, 60, 38, 9);
  const shared = grass(state, 60, 39, 5);
  const stale = grass(state, 59, 40, 5);
  grass(state, 61, 40, -20);
  grass(state, 62, 40, -20);
  wet(state, 91, 42, 80);
  grass(state, 90, 42);
  launch(state, 2650);

  tick(state, .01);
  assert.deepEqual(spreads(state), [[61, 40], [60, 39], [62, 40], [90, 42]]);
  assert.equal(stale.slime, 0);
  assert.equal(getFloodDepth(state, firstDonor), 2);
  assert.equal(getFloodDepth(state, secondDonor), 7);
  assert.equal(getFloodDepth(state, shared), 2);
  assertFunding(state, 14, 4, 650);
});
