import test from 'node:test';
import assert from 'node:assert/strict';
import { FLOOD_WATER, advanceFloodWater, getFloodVolume } from '../src/flood.js';

const { fixedStep, flowRate } = FLOOD_WATER;
const transferFraction = -Math.expm1(-flowRate * fixedStep);

function grid(width, beds, depths) {
  return {
    width, height: beds.length / width,
    flood: { x: 0, y: 0, hp: 0, expansionPoints: 500, ...(depths === undefined ? {} : { depths }) },
    tiles: beds.map((elevation, index) => ({
      x: index % width, y: Math.floor(index / width), elevation: elevation ?? 0,
      slime: elevation === null ? 0 : 7,
    })),
  };
}

test('an eastward transfer can reverse the following south transfer', () => {
  const state = grid(2, [0, 0, 0, null], { 0: 50, 1: 2, 2: 49 });
  const eastAmount = 24 * transferFraction;
  const afterEast = 50 - eastAmount;
  const northAmount = (49 - afterEast) / 2 * transferFraction;
  assert.ok(afterEast < 49);

  advanceFloodWater(state, fixedStep);
  assert.deepEqual(state.flood.depths, {
    0: afterEast + northAmount, 1: 2 + eastAmount, 2: 49 - northAmount,
  });
  assert.deepEqual(state.flood.waterRemainder, { seconds: 0, points: 0 });
});

test('extreme beds cap each transfer at the donor depth and skip stale dry depths', () => {
  const high = Number.MAX_VALUE;
  const state = grid(5, [high, -high, null, -high, high], { 0: 4, 1: 2, 2: 700, 4: 3 });
  const before = getFloodVolume(state);

  advanceFloodWater(state, fixedStep);
  assert.deepEqual(state.flood.depths, { 0: 0, 1: 6, 3: 3, 4: 0 });
  assert.equal(before, 9);
  assert.equal(getFloodVolume(state), before);
});

test('equal heads and empty uphill donors leave sparse entries alone', () => {
  const state = grid(6, [10, 30, null, 100, 0, 2], { 0: 20, 4: 2, 5: 0 });
  state.flood.waterRemainder = { seconds: 0, points: 0 };
  const before = structuredClone(state);

  advanceFloodWater(state, fixedStep);
  assert.deepEqual(state, before);
});

test('a migrated legacy remainder survives JSON restore and feeds the next transfer', () => {
  const state = grid(2, [0, 0]);
  const quarterStep = fixedStep / 4;
  Object.assign(state.flood, {
    x: 1, hp: 1000, waterRemainder: { seconds: fixedStep / 2, points: 3 },
  });

  advanceFloodWater(state, quarterStep, 2);
  assert.deepEqual(state.flood.depths, { 0: 100, 1: 100 });
  assert.deepEqual(state.flood.waterRemainder, { seconds: fixedStep / 2 + quarterStep, points: 5 });
  const restored = JSON.parse(JSON.stringify(state));
  advanceFloodWater(state, quarterStep, 5);
  advanceFloodWater(restored, quarterStep, 5);

  const westAmount = 2 * transferFraction;
  assert.deepEqual(state.flood, {
    x: 1, y: 0, hp: 1000, expansionPoints: 500,
    depths: { 0: 100 + westAmount, 1: 104 - westAmount }, waterRemainder: { seconds: 0, points: 0 },
  });
  assert.deepEqual(restored, state);
});
