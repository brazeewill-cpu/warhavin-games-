import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FLOOD_WATER, advanceFloodWater, getFloodDepth, getFloodVolume, initializeFloodWater, validateFloodWater,
} from '../src/flood.js';

function grid(occupied = []) {
  const width = 5, height = 2;
  return {
    width, height,
    flood: { x: width - 1, y: height - 1, hp: 1000, expansionPoints: 500 },
    tiles: Array.from({ length: width * height }, (_, index) => ({
      x: index % width, y: Math.floor(index / width), elevation: 0,
      slime: occupied.includes(index) ? 7 : 0,
    })),
  };
}

test('a dry legacy grid has no implicit volume even while the source node has health', () => {
  const state = grid();
  state.tiles[9].slime = -1;
  const before = structuredClone(state);
  assert.equal(getFloodVolume(state), 0);
  advanceFloodWater(state, 0);
  assert.deepEqual(state, before);

  advanceFloodWater(state, FLOOD_WATER.fixedStep, 25);
  assert.deepEqual(state.flood, {
    ...before.flood, depths: {}, waterRemainder: { seconds: 0, points: 0 },
  });
  assert.deepEqual(state.tiles, before.tiles);
});

test('stored dry volume is validated before stale depths are excluded from production', () => {
  const state = grid([0, 2, 9]);
  const halfMax = Number.MAX_VALUE / 2;
  state.flood.depths = { 0: halfMax, 1: halfMax, 9: 0 };
  const malformed = structuredClone(state);
  malformed.flood.depths[3] = halfMax;
  const before = structuredClone(malformed);
  assert.equal(validateFloodWater(malformed), false);
  assert.throws(() => advanceFloodWater(malformed, .01), {
    name: 'TypeError', message: 'Flood water contains invalid depth or time data.',
  });
  assert.deepEqual(malformed, before);

  assert.equal(validateFloodWater(state), true);
  assert.equal(getFloodVolume(state), halfMax);
  assert.equal(getFloodDepth(state, state.tiles[1]), 0);
  assert.equal(getFloodDepth(state, state.tiles[2]), 0);
  assert.equal(getFloodDepth(state, state.tiles[9]), 0);

  // Counting the dry cell would overflow when adding this step's pending production.
  advanceFloodWater(state, .01, Number.MAX_VALUE);
  assert.deepEqual(state.flood.depths, { 0: halfMax, 9: 0 });
  assert.deepEqual(state.flood.waterRemainder, { seconds: .01, points: Number.MAX_VALUE });
  assert.equal(getFloodVolume(state), halfMax);
});

test('both occupied depths count toward the production overflow limit before any mutation', () => {
  const state = grid([5, 9]);
  const depth = Number.MAX_VALUE * .45;
  state.flood.depths = { 5: depth, 9: depth };
  const points = Number.MAX_VALUE * .2;
  advanceFloodWater(state, .01, points);
  assert.deepEqual(state.flood.waterRemainder, { seconds: .01, points });
  const before = structuredClone(state);

  // Each entry alone fits with the accumulated points. Their combined volume exceeds the limit.
  assert.throws(() => advanceFloodWater(state, .01, Number.MAX_VALUE * .3), {
    name: 'RangeError', message: 'Flood volume would overflow.',
  });
  assert.deepEqual(state, before);
});

test('initialization preserves null-prototype depth tables and rejects unsupported table shapes', () => {
  const state = grid([0, 9]);
  const valid = Object.create(null);
  state.flood.depths = valid;
  assert.equal(validateFloodWater(state), true);
  assert.equal(initializeFloodWater(state), valid);
  advanceFloodWater(state, FLOOD_WATER.fixedStep, 5);
  assert.equal(state.flood.depths, valid);
  assert.equal(Object.getPrototypeOf(valid), null);
  assert.deepEqual(Object.entries(valid), [['9', 2]]);

  for (const depths of [null, [4], Object.create({ 9: 4 })]) {
    const malformed = grid([9]);
    malformed.flood.depths = depths;
    assert.equal(validateFloodWater(malformed), false);
    assert.throws(() => initializeFloodWater(malformed), {
      name: 'TypeError', message: 'Flood water contains invalid depth or time data.',
    });
    assert.equal(malformed.flood.depths, depths);
    assert.equal(Object.hasOwn(malformed.flood, 'waterRemainder'), false);
  }
});
