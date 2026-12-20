import test from 'node:test';
import assert from 'node:assert/strict';
import { FLOOD_WATER, advanceFloodWater, validateFloodWater } from '../src/flood.js';

const halfStep = FLOOD_WATER.fixedStep / 2;

function grid(occupied) {
  const width = 5, height = 3;
  return {
    width, height,
    flood: { x: 4, y: 2, hp: 1000, expansionPoints: 500 },
    tiles: Array.from({ length: width * height }, (_, index) => ({
      x: index % width, y: Math.floor(index / width),
      elevation: 0, slime: occupied.includes(index) ? 7 : 0,
    })),
  };
}

test('sub-step pruning preserves occupied sparse depths in both stored table shapes', () => {
  for (const prototype of [Object.prototype, null]) {
    const state = grid([0, 4, 7, 14]);
    state.tiles[2].slime = -1;
    const depths = Object.assign(Object.create(prototype), { 2: 9, 4: 0, 8: 0, 14: 30 });
    state.flood.depths = depths;
    const tilesBefore = structuredClone(state.tiles);

    assert.equal(validateFloodWater(state), true);
    advanceFloodWater(state, halfStep, 7);
    assert.equal(state.flood.depths, depths);
    assert.equal(Object.getPrototypeOf(depths), prototype);
    assert.deepEqual(Object.entries(depths), [['4', 0], ['14', 30]]);
    assert.deepEqual(state.flood.waterRemainder, { seconds: halfStep, points: 7 });
    assert.deepEqual(state.tiles, tilesBefore);
  }
});

test('dry depths are deleted in ascending numeric index order', () => {
  const state = grid([4]);
  const stored = Object.fromEntries([[11, 3], [2, 3], [10, 3], [4, 3], [8, 3]]);
  const deleted = [];
  state.flood.depths = new Proxy(stored, {
    deleteProperty(target, key) {
      deleted.push(key);
      return Reflect.deleteProperty(target, key);
    },
  });

  advanceFloodWater(state, halfStep);
  assert.deepEqual(deleted, ['2', '8', '10', '11']);
  assert.deepEqual(stored, { 4: 3 });
});

test('zero time and rejected production preserve stale depths and pending credit', () => {
  const state = grid([14]);
  const limit = Number.MAX_VALUE;
  const depths = { 2: limit * .1, 14: limit * .8 };
  const remainder = { seconds: .002, points: limit * .15 };
  Object.assign(state.flood, { depths, waterRemainder: remainder });
  const before = structuredClone(state);

  advanceFloodWater(state, 0);
  assert.deepEqual(state, before);
  assert.equal(state.flood.depths, depths);
  assert.equal(state.flood.waterRemainder, remainder);

  assert.throws(() => advanceFloodWater(state, halfStep, limit * .4), {
    name: 'RangeError', message: 'Flood volume would overflow.',
  });
  assert.deepEqual(state, before);
  assert.equal(state.flood.depths, depths);
  assert.equal(state.flood.waterRemainder, remainder);
});

test('depth and tile validation errors precede cleanup on each attempted step', () => {
  const state = grid([14]);
  state.flood.depths = { 2: 12, 14: 5, '06': 4 };
  state.tiles[14].elevation = Infinity;
  const invalidWater = structuredClone(state);

  assert.throws(() => advanceFloodWater(state, halfStep, 3), {
    name: 'TypeError', message: 'Flood water contains invalid depth or time data.',
  });
  assert.deepEqual(state, invalidWater);

  delete state.flood.depths['06'];
  const invalidTile = structuredClone(state);
  assert.throws(() => advanceFloodWater(state, halfStep, 3), {
    name: 'TypeError', message: 'Flood water needs finite, indexed tiles.',
  });
  assert.deepEqual(state, invalidTile);

  state.tiles[14].elevation = 0;
  advanceFloodWater(state, halfStep, 3);
  assert.deepEqual(state.flood.depths, { 14: 5 });
  assert.deepEqual(state.flood.waterRemainder, { seconds: halfStep, points: 3 });
});

test('a migrated legacy cell is pruned if it dries before the next step', () => {
  const state = grid([0, 14]);
  advanceFloodWater(state, halfStep, 5);
  assert.deepEqual(state.flood.depths, { 0: 100, 14: 100 });
  assert.deepEqual(state.flood.waterRemainder, { seconds: halfStep, points: 5 });

  state.tiles[0].slime = 0;
  advanceFloodWater(state, halfStep, 5);
  assert.deepEqual(state.flood, {
    x: 4, y: 2, hp: 1000, expansionPoints: 500,
    depths: { 14: 104 }, waterRemainder: { seconds: 0, points: 0 },
  });
});
