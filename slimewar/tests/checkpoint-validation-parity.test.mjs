import test from 'node:test';
import assert from 'node:assert/strict';
import { createLevel, validateState } from '../src/engine.js';
import { decodeState, encodeState } from '../src/storage.js';
import { restoreState, validState } from '../src/validate.js';

test('checkpoint validation rejects missing tile slots without changing the save', () => {
  const state = createLevel(3);
  const { width } = state;
  const count = state.tiles.length;
  for (const index of [0, width - 1, width, count - 1]) {
    const tiles = state.tiles.slice();
    delete tiles[index];
    const sparse = { ...state, tiles };
    const original = structuredClone(sparse);
    assert.equal(tiles.length, count);
    assert.equal(Object.hasOwn(tiles, index), false);
    assert.equal(validateState(sparse), false, `engine rejects missing tile ${index}`);
    assert.equal(validState(sparse), false, `restore boundary rejects missing tile ${index}`);
    assert.equal(restoreState(sparse), null);
    assert.deepEqual(sparse, original);
  }
});

test('compact checkpoint restore keeps positioned row boundaries and saved metadata', () => {
  const state = createLevel(17);
  const rowEnd = state.tiles[state.width - 1];
  const rowStart = state.tiles[state.width];
  const finalTile = state.tiles.at(-1);
  Object.assign(rowEnd, { terrain: 'water', elevation: -1000, slime: 0, maxSlime: 0, slow: .25 });
  Object.assign(rowStart, { terrain: 'rock', elevation: 1000, slime: 12.25, maxSlime: 50.75, slow: .125 });
  finalTile.elevation = 12.5;
  state.session = { speed: 2, paused: true };
  state.checkpointAt = 1795046400000;
  state.events = [{ type: 'shot', x: rowStart.x, y: rowStart.y }];
  const original = structuredClone(state);

  const snapshot = encodeState(state);
  assert.equal(snapshot.encoding, 'tile-runs-v1');
  const decoded = decodeState(JSON.parse(JSON.stringify(snapshot)));
  assert.deepEqual(decoded, original);
  assert.equal(validateState(decoded), true);
  assert.deepEqual(restoreState(decoded), { ...original, events: [] });
  assert.deepEqual(decoded, original, 'restore clears transient events only from its result');
  assert.deepEqual(state, original);
});

test('validation keeps previously accepted finite signed tile fields as saved', () => {
  const state = createLevel(2);
  Object.assign(state.tiles.at(-1), { elevation: -999.75, slime: -12.5, maxSlime: -50.75, slow: -0 });
  state.tiles[state.width].slow = -1.25;
  const original = structuredClone(state);

  assert.equal(validateState(state), true);
  assert.equal(validState(state), true);
  assert.deepEqual(restoreState(state), original);
  assert.deepEqual(state, original);
});

test('dense validation rejects wrong coordinates, terrain and nonfinite fields without mutation', () => {
  const state = createLevel(2), rowStart = state.width, finalIndex = state.tiles.length - 1;
  for (const [index, patch] of [
    [rowStart - 1, { x: 0 }],
    [rowStart, { y: 0 }],
    [finalIndex, { x: '199' }],
    [finalIndex, { terrain: 'sand' }],
    [finalIndex, { elevation: 1000.25 }],
    [finalIndex, { elevation: -1000.25 }],
    [finalIndex, { elevation: NaN }],
    [finalIndex, { slime: Infinity }],
    [finalIndex, { maxSlime: -Infinity }],
    [finalIndex, { slow: '0' }],
  ]) {
    const tiles = state.tiles.slice();
    tiles[index] = { ...tiles[index], ...patch };
    const invalid = { ...state, tiles }, original = structuredClone(invalid);
    const field = Object.keys(patch)[0];
    assert.equal(validateState(invalid), false, `${field} at index ${index}`);
    assert.equal(restoreState(invalid), null);
    assert.deepEqual(invalid, original);
  }
});
