import test from 'node:test';
import assert from 'node:assert/strict';
import { FLOOD_WATER, advanceFloodWater, initializeFloodWater } from '../src/flood.js';

function grid(width, height) {
  return {
    width, height,
    flood: { x: width - 1, y: height - 1, hp: 1000, expansionPoints: 500 },
    tiles: Array.from({ length: height }, (_, y) =>
      Array.from({ length: width }, (_, x) => ({ x, y, terrain: 'grass', elevation: 0, slime: 0, slow: 0 }))).flat(),
  };
}

test('grid validation accepts single cells, rows, columns, and odd widths through the final tile', () => {
  for (const [width, height] of [[1, 1], [1, 4], [7, 1], [3, 5]]) {
    const state = grid(width, height);
    const finalIndex = state.tiles.length - 1;
    state.tiles[finalIndex].slime = 7;
    const original = structuredClone(state);
    assert.equal(advanceFloodWater(state, 0), undefined);
    assert.deepEqual(state, original);

    assert.deepEqual(initializeFloodWater(state), { [finalIndex]: 100 });
    advanceFloodWater(state, FLOOD_WATER.fixedStep, 5);
    assert.deepEqual(state.flood, {
      ...original.flood, depths: { [finalIndex]: 102 }, waterRemainder: { seconds: 0, points: 0 },
    });
    assert.deepEqual(state.tiles, original.tiles);
  }
});

test('positive water steps return current occupied indices in grid order', () => {
  const state = grid(3, 2);
  for (const index of [1, 4, 5]) state.tiles[index].slime = 7;
  state.flood.depths = { 5: 55, 2: 77, 1: 12 };

  assert.deepEqual(advanceFloodWater(state, .009), [1, 4, 5]);
  assert.deepEqual(state.flood.depths, { 1: 12, 5: 55 });

  state.tiles[0].slime = 7;
  state.tiles[1].slime = 0;
  assert.deepEqual(advanceFloodWater(state, .009), [0, 4, 5]);
});

test('an odd-width legacy grid restores exact Flood depths and fractional production', () => {
  const state = grid(5, 3);
  for (const [index, elevation] of [[3, 0], [4, 12], [5, -20], [9, 4], [14, -8]]) {
    Object.assign(state.tiles[index], { elevation, slime: 7 });
  }
  state.flood.waterRemainder = { seconds: .01, points: 3 };
  advanceFloodWater(state, .009, 2);
  assert.deepEqual(state.flood.depths, { 3: 100, 4: 100, 5: 100, 9: 100, 14: 100 });
  assert.deepEqual(state.flood.waterRemainder, { seconds: .019, points: 5 });

  const restored = JSON.parse(JSON.stringify(state));
  advanceFloodWater(state, .046, 6);
  advanceFloodWater(restored, .046, 6);
  assert.deepEqual(restored, state);
  // Checkpoint captured at 34ef78b, including credits carried into the next step.
  assert.deepEqual(state.flood, {
    x: 4, y: 2, hp: 1000, expansionPoints: 500,
    depths: { 3: 100.74896008574231, 4: 98.79847829126574, 5: 100, 9: 99.8161857561789, 14: 102.89278612322332 },
    waterRemainder: { seconds: .03166666666666667, points: 5.3589743589743595 },
  });
});

const gridError = 'Flood water needs a complete tile grid.';
const sourceError = 'Flood water needs a finite source inside the grid.';
const tileError = 'Flood water needs finite, indexed tiles.';

test('malformed geometry and cells throw without changing legacy state', () => {
  for (const [label, corrupt, message] of [
    ['unsafe width', state => { state.width = Number.MAX_SAFE_INTEGER + 1; }, gridError],
    ['zero height', state => { state.height = 0; }, gridError],
    ['incomplete tile array', state => state.tiles.pop(), gridError],
    ['source outside grid', state => { state.flood.x = state.width; }, sourceError],
    ['fractional source row', state => { state.flood.y = .5; }, sourceError],
    ['nonfinite source health', state => { state.flood.hp = Infinity; }, sourceError],
    ['tile hole', state => { delete state.tiles[6]; }, tileError],
    ['wrong column at row start', state => { state.tiles[5].x = 4; }, tileError],
    ['wrong row in final cell', state => { state.tiles[14].y = 1; }, tileError],
    ['nonfinite elevation', state => { state.tiles[14].elevation = NaN; }, tileError],
    ['nonfinite tile health', state => { state.tiles[14].slime = Infinity; }, tileError],
  ]) {
    const state = grid(5, 3);
    state.tiles[0].slime = state.tiles[14].slime = 7;
    corrupt(state);
    const original = structuredClone(state);
    assert.throws(() => initializeFloodWater(state), { name: 'TypeError', message }, label);
    assert.deepEqual(state, original, label);
    assert.throws(() => advanceFloodWater(state, .05, 10), { name: 'TypeError', message }, label);
    assert.deepEqual(state, original, label);
  }
});

test('zero-time validation preserves grid, source, water, and tile error precedence', () => {
  const state = grid(3, 2);
  for (const [corrupt, message] of [
    [state => { delete state.tiles[5]; }, tileError],
    [state => { state.flood.waterRemainder = { seconds: 0, points: 1 }; }, 'Flood water contains invalid depth or time data.'],
    [state => { state.flood.y = -1; }, sourceError],
    [state => { state.height = 0; }, gridError],
  ]) {
    corrupt(state);
    const original = structuredClone(state);
    assert.throws(() => advanceFloodWater(state, 0), { name: 'TypeError', message });
    assert.deepEqual(state, original);
  }
});
