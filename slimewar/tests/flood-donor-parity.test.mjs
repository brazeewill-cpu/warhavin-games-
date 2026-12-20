import test from 'node:test';
import assert from 'node:assert/strict';
import { canFloodEnter, seedFloodCell, validateFloodWater } from '../src/flood.js';

const targetIndex = 4;
const west = 3, east = 5, north = 1, south = 7;

function board(targetElevation = 0) {
  const state = {
    width: 3,
    height: 3,
    flood: { x: 0, y: 0, hp: 1000, depths: {} },
    tiles: Array.from({ length: 9 }, (_, index) => ({
      x: index % 3, y: Math.floor(index / 3), terrain: 'grass', elevation: 0, slime: 0, slow: 0,
    })),
  };
  state.tiles[targetIndex].elevation = targetElevation;
  return state;
}

function occupy(state, index, elevation, depth, extra = {}) {
  const tile = Object.assign(state.tiles[index], { elevation, slime: 7 }, extra);
  state.flood.depths[index] = depth;
  return tile;
}

test('equal surfaces retain west, east, north, south priority regardless of bed or depth', () => {
  const donors = [
    { index: west, elevation: 25, depth: 5, transfer: 5, remaining: 0 },
    { index: east, elevation: 18, depth: 12, transfer: 10, remaining: 2 },
    { index: north, elevation: 10, depth: 20, transfer: 10, remaining: 10 },
    { index: south, elevation: 0, depth: 30, transfer: 10, remaining: 20 },
  ];
  for (const [rank, expected] of donors.entries()) {
    const state = board();
    for (const { index, elevation, depth } of donors.slice(rank)) occupy(state, index, elevation, depth);
    const target = state.tiles[targetIndex], chosen = state.tiles[expected.index];
    const after = structuredClone(state);
    if (expected.remaining === 0) delete after.flood.depths[expected.index];
    else after.flood.depths[expected.index] = expected.remaining;
    after.flood.depths[targetIndex] = expected.transfer;
    assert.ok(validateFloodWater(state));
    assert.deepEqual(seedFloodCell(state, target), {
      depth: expected.transfer, donor: { x: chosen.x, y: chosen.y },
    });
    assert.deepEqual(state, after);
  }
});

test('the exact head threshold stays blocked and a just higher surface keeps its rounded transfer', () => {
  const state = board(64), target = state.tiles[targetIndex];
  const donor = occupy(state, west, 64, 2e-9);
  const before = structuredClone(state);
  assert.equal(canFloodEnter(state, donor, target), false);
  assert.equal(seedFloodCell(state, target), null);
  assert.deepEqual(state, before);

  state.flood.depths[west] = 2.00002e-9;
  assert.equal(canFloodEnter(state, donor, target), true);
  // At elevation 64, the rounded surface gives a slightly different head
  // than subtracting the beds first. Preserve the original transfer and debit.
  assert.deepEqual(seedFloodCell(state, target), {
    depth: 1.0000107408814074e-9, donor: { x: 0, y: 1 },
  });
  assert.deepEqual(state.flood.depths, {
    [west]: 1.0000092591185925e-9,
    [targetIndex]: 1.0000107408814074e-9,
  });
});

test('slowed, barely wet and diagonal donors yield to the highest eligible surface', () => {
  const state = board(-20), target = state.tiles[targetIndex];
  const slowed = occupy(state, west, 120, 80, { slow: 2 });
  const smaller = occupy(state, east, -6, 4);
  const tooShallow = occupy(state, north, 200, 1e-9);
  const chosen = occupy(state, south, -8, 12, { terrain: 'rock' });
  const diagonal = occupy(state, 0, 500, 80);
  state.flood.depths[targetIndex] = 42; // Stale sparse depth on a clear target.
  assert.ok(validateFloodWater(state));
  for (const invalid of [slowed, tooShallow, diagonal]) assert.equal(canFloodEnter(state, invalid, target), false);
  assert.equal(canFloodEnter(state, smaller, target), true);
  assert.equal(canFloodEnter(state, chosen, target), true);

  target.terrain = 'water';
  const blocked = structuredClone(state);
  assert.equal(canFloodEnter(state, chosen, target), false);
  assert.equal(seedFloodCell(state, target), null);
  assert.deepEqual(state, blocked);

  target.terrain = 'grass';
  const after = structuredClone(state);
  after.flood.depths[south] = 2;
  after.flood.depths[targetIndex] = 10;
  assert.deepEqual(seedFloodCell(state, target), { depth: 10, donor: { x: 1, y: 2 } });
  assert.deepEqual(state, after);
});

test('a restored legacy board initializes implicit depths only after finding a valid seed', () => {
  const saved = board(-95);
  occupy(saved, west, -120, 8);
  occupy(saved, north, -90, 35);
  occupy(saved, 8, -50, 50);
  delete saved.flood.depths;
  const state = JSON.parse(JSON.stringify(saved)), target = state.tiles[targetIndex];
  assert.ok(validateFloodWater(state));

  target.terrain = 'rock';
  const blocked = structuredClone(state);
  assert.equal(seedFloodCell(state, target), null);
  assert.deepEqual(state, blocked);

  target.terrain = 'grass';
  const donor = state.tiles[north];
  assert.equal(canFloodEnter(state, donor, target), true);
  assert.equal(Object.hasOwn(state.flood, 'depths'), false, 'checking eligibility preserves the legacy save shape');
  const after = structuredClone(state);
  after.flood.depths = { [north]: 90, [west]: 100, [targetIndex]: 10, 8: 100 };
  after.flood.waterRemainder = { seconds: 0, points: 0 };
  assert.deepEqual(seedFloodCell(state, target), { depth: 10, donor: { x: 1, y: 0 } });
  assert.deepEqual(state, after);
});
