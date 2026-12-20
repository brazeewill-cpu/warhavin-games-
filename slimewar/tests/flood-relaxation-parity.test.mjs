import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { FLOOD_WATER, advanceFloodWater, getFloodVolume, setFloodDepth, validateFloodWater } from '../src/flood.js';
import { createLevel, placeTower, startWave, tick, validateState } from '../src/engine.js';
import { decodeState, encodeState } from '../src/storage.js';

const { fixedStep } = FLOOD_WATER;
const cell = (state, x, y) => state.tiles[y * state.width + x];

function smallGrid(width, height, depths, elevations = []) {
  return {
    width, height,
    flood: {
      x: 0, y: 0, hp: depths[0] > 0 ? 7 : 0, expansionPoints: 500,
      depths: Object.fromEntries(depths.flatMap((depth, index) => depth > 0 ? [[index, depth]] : [])),
    },
    tiles: depths.map((depth, index) => ({
      x: index % width, y: Math.floor(index / width), terrain: 'grass',
      elevation: elevations[index] ?? 0, slime: depth > 0 ? 7 : 0, slow: 0,
    })),
  };
}

// Captured from 0.17.0 at 72bc5b1. Each hash includes the entire fixture after
// every checked solver call or simulation tick, including floating-point depths.
function history() {
  const hash = createHash('sha256');
  return {
    sample: state => hash.update(JSON.stringify(state)).update('\n'),
    digest: () => hash.digest('hex'),
  };
}

test('water received from the east changes the following southward transfer in the same step', () => {
  const state = smallGrid(2, 2, [30, 60, 5, 0], [2, -4, -2, 0]);
  const trace = history();
  advanceFloodWater(state, fixedStep);
  trace.sample(state);

  const fraction = -Math.expm1(-FLOOD_WATER.flowRate * fixedStep);
  const afterEast = 30 + (56 - 32) / 2 * fraction;
  const southAmount = (2 + afterEast - (-2) - 5) / 2 * fraction;
  assert.equal(state.flood.depths[2], 5 + southAmount);
  assert.equal(state.flood.depths[0], afterEast - southAmount);
  assert.equal(state.flood.depths[1], 60 - (56 - 32) / 2 * fraction);
  assert.equal(state.flood.depths[3], undefined);
  assert.equal(trace.digest(), '39c7c3d32d5dad7d1faebcf8fcb45b6be6dc6c222d05333b6cb480c73ae66332');
});

test('right and bottom boundary cells never wrap into the next row or leave the grid', () => {
  const state = smallGrid(3, 2, [0, 0, 70, 200, 0, 8], [0, 0, 10, -35, 0, 0]);
  const trace = history();
  for (const seconds of [fixedStep * 2, .075, .025]) {
    advanceFloodWater(state, seconds);
    trace.sample(state);
  }
  assert.equal(state.flood.depths[3], 200, 'row start remains isolated from the previous row end');
  assert.ok(state.flood.depths[2] < 70 && state.flood.depths[5] > 8, 'the vertical boundary pair still exchanges water');
  assert.deepEqual(Object.keys(state.flood.depths), ['2', '3', '5']);
  assert.equal(trace.digest(), '1f08d07dc468ebe26157e7aece6b2b2bb311444d3eabfef2a51f2ebde52dc409');
});

test('dry stale depth is pruned while an occupied zero-depth cell can receive water', () => {
  const state = smallGrid(4, 1, [20, 0, 0, 12]);
  state.flood.depths[1] = 700;
  state.tiles[2].slime = 7;
  const trace = history();
  advanceFloodWater(state, .019);
  trace.sample(state);
  assert.equal(state.flood.depths[1], undefined, 'stale depth is removed even before a complete flow step');
  assert.equal(state.flood.depths[2], undefined);
  assert.equal(state.flood.waterRemainder.seconds, .019);
  assert.equal(getFloodVolume(state), 32);

  advanceFloodWater(state, .021);
  trace.sample(state);
  assert.equal(state.flood.depths[0], 20, 'the dry gap keeps the first cell isolated');
  assert.ok(state.flood.depths[2] > 0 && state.flood.depths[3] < 12);
  assert.ok(Math.abs(getFloodVolume(state) - 32) < 1e-12);
  assert.equal(trace.digest(), '5f48fd73c82fc1b24cb0f2260d7e4ce47b2b9342b303ca64e5293ceb5e6edda6');
});

test('legacy depths initialize across uneven terrain and retain credited fractional time', () => {
  const state = smallGrid(2, 2, [1, 1, 1, 1], [-200, 10, -90, 75]);
  delete state.flood.depths;
  assert.ok(validateFloodWater(state));
  const trace = history();
  advanceFloodWater(state, .013, 2);
  trace.sample(state);
  assert.deepEqual(state.flood.depths, { 0: 100, 1: 100, 2: 100, 3: 100 });
  assert.deepEqual(state.flood.waterRemainder, { seconds: .013, points: 2 });

  for (const [seconds, points] of [[.041, 4], [.025, 1], [.086, 5]]) {
    advanceFloodWater(state, seconds, points);
    trace.sample(state);
  }
  assert.ok(state.flood.depths[0] > 100 && state.flood.depths[3] < 100);
  assert.ok(state.flood.waterRemainder.seconds > 0);
  assert.equal(state.flood.expansionPoints, 500);
  assert.equal(trace.digest(), '902793242a85bc4aad16ec9d8291910be961b8d5219d97aed52f2ffbc9ee6f0a');
});

test('compact save restoration continues the same full battle after fractional flow and terrain contact', () => {
  const state = createLevel(2);
  for (const tile of state.tiles) Object.assign(tile, { terrain: 'grass', slime: 0 });
  state.flood.depths = {};
  assert.equal(placeTower(state, 'barrier', 5, 9).ok, true);
  const { x, y, hp } = state.flood;
  for (const [column, row, health, elevation, depth] of [
    [x, y, hp, 3, 100], [x + 1, y, 80, -9, 110], [x, y + 1, 90, 8, 40],
    [6, 8, 95, 0, 105], [7, 8, 80, -5, 99], [6, 9, 91, 50, 70],
  ]) {
    const tile = cell(state, column, row);
    Object.assign(tile, { slime: health, maxSlime: health, elevation });
    setFloodDepth(state, tile, depth);
  }
  assert.equal(startWave(state).ok, true);
  assert.ok(validateState(state));
  const trace = history();
  tick(state, .05);
  trace.sample(state);
  assert.ok(state.flood.waterRemainder.seconds > 0 && state.flood.waterRemainder.points > 0);

  const encoded = encodeState(state);
  assert.equal(encoded.encoding, 'tile-runs-v1');
  const restored = decodeState(encoded);
  assert.deepEqual(restored, state);
  for (const seconds of [.017, .083, .2, .045]) {
    tick(state, seconds);
    tick(restored, seconds);
    assert.ok(validateState(restored));
    assert.deepEqual(restored, state);
    trace.sample(state);
  }
  assert.equal(state.phase, 'wave');
  assert.ok(state.core.hp < 1000 && state.towers[0].hp < 500);
  assert.equal(trace.digest(), '96692976e14a74734a2175bd39e0bdaa3772fe8330575297e25e70b6a2a2f4d2');
});
