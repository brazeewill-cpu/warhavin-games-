import test from 'node:test';
import assert from 'node:assert/strict';
import { createSaveStore, decodeState, encodeState } from '../src/storage.js';

const width = 200, height = 100, tileCount = width * height;
const tileError = { name: 'TypeError', message: 'A saved tile has invalid coordinates or values.' };

function level() {
  return {
    width, height, level: 3, phase: 'wave', elapsed: 12.25, coins: 25,
    objective: { type: 'capture', holdRequired: 40, holdTime: 12.25 },
    towers: [{ id: 5, type: 'terraform', history: [{ transaction: '5:2' }] }],
    tiles: Array.from({ length: tileCount }, (_, index) => ({
      x: index % width, y: Math.floor(index / width), terrain: 'grass', elevation: 19,
      slime: 0, maxSlime: 26, slow: 0,
    })),
  };
}

test('a late tile extension preserves raw data and does not skip validation before saving', async () => {
  const records = new Map();
  const store = createSaveStore({
    name: 'test-adapter', durable: true,
    get: async key => records.get(key),
    set: async (key, value) => { records.set(key, value); },
  });
  const state = level();
  await store.saveAuto(state);
  const committed = records.get('auto');

  state.tiles[tileCount - 3].future = { notes: ['keep this field'] };
  state.tiles[tileCount - 1].maxSlime = Infinity;
  assert.throws(() => encodeState(state), tileError);
  await assert.rejects(store.saveAuto(state), tileError);
  assert.equal(records.get('auto'), committed);
  assert.equal(Object.hasOwn((await store.loadAuto()).tiles[tileCount - 3], 'future'), false);

  state.tiles[tileCount - 1].maxSlime = 26;
  const expected = structuredClone(state);
  const pending = store.saveAuto(state);
  state.tiles[tileCount - 3].future.notes.push('changed after save');
  await pending;
  assert.equal(records.get('auto').snapshot.encoding, 'raw-v1');
  assert.deepEqual(await store.loadAuto(), expected);
});

test('a dense packed board merges across row boundaries and detaches saved and restored metadata', () => {
  const state = level();
  for (let index = 0; index < tileCount; index++) {
    // All neighboring tiles differ except index 199 and 200 across the first row boundary.
    state.tiles[index].slime = (index < width ? index : index - 1) % 2;
  }
  const expected = structuredClone(state);
  const packed = encodeState(state);
  assert.equal(packed.encoding, 'tile-runs-v1');
  assert.equal(Object.hasOwn(packed.state, 'tiles'), false);
  const expectedRuns = Array.from({ length: tileCount - 1 }, (_, run) => [
    run === width - 1 ? 2 : 1, 'grass', 19, run % 2, 26, 0,
  ]);
  assert.deepEqual(packed.runs, expectedRuns);
  state.towers[0].history[0].transaction = 'future';
  state.tiles[width].slime = 42;

  const restored = decodeState(packed);
  assert.deepEqual(restored, expected);
  restored.towers[0].history[0].transaction = 'changed after load';
  restored.tiles[width].slow = 15;
  assert.equal(packed.state.towers[0].history[0].transaction, '5:2');
  assert.deepEqual(packed.runs, expectedRuns);
});

test('malformed run shapes, scalar values and counts retain their exact rejection errors', () => {
  const metadata = { width, height };
  const goodRun = [tileCount, 'grass', 0, 0, 26, 0];
  const cases = [
    ['missing field', goodRun.slice(0, -1)],
    ['extra field', [...goodRun, 0]],
    ['zero length', [0, ...goodRun.slice(1)]],
    ['fractional length', [1.5, ...goodRun.slice(1)]],
    ['unsafe integer length', [Number.MAX_SAFE_INTEGER + 1, ...goodRun.slice(1)]],
    ['terrain', [tileCount, 'sand', 0, 0, 26, 0]],
    ['elevation type', [tileCount, 'grass', '0', 0, 26, 0]],
    ['elevation boundary', [tileCount, 'grass', 1001, 0, 26, 0]],
    ['slime', [tileCount, 'grass', 0, -1, 26, 0]],
    ['max slime', [tileCount, 'grass', 0, 0, NaN, 0]],
    ['slow', [tileCount, 'grass', 0, 0, 26, Infinity]],
  ];
  const sparse = [...goodRun];
  delete sparse[5];
  cases.push(['sparse field', sparse]);
  for (const [label, run] of cases) {
    const snapshot = { encoding: 'tile-runs-v1', state: metadata, runs: [run] };
    assert.throws(() => decodeState(snapshot), {
      name: 'TypeError', message: 'A saved tile run is invalid.',
    }, label);
  }
  for (const [length, message] of [
    [tileCount + 1, 'Saved tile runs exceed the level.'],
    [tileCount - 1, 'Saved tile runs do not fill the level.'],
  ]) {
    const runs = [[length, ...goodRun.slice(1)]];
    assert.throws(() => decodeState({ encoding: 'tile-runs-v1', state: metadata, runs }), {
      name: 'RangeError', message,
    });
  }
});

test('bare legacy and raw-v1 saves restore all fields and validate late coordinates', () => {
  const state = level();
  state.tiles[tileCount - 1].future = { flags: ['original'] };
  const snapshots = [state, { encoding: 'raw-v1', state }];
  for (const snapshot of snapshots) {
    const restored = decodeState(snapshot);
    assert.deepEqual(restored, state);
    restored.tiles[tileCount - 1].future.flags[0] = 'changed';
    restored.towers[0].history[0].transaction = 'changed';
    assert.deepEqual(state.tiles[tileCount - 1].future.flags, ['original']);
    assert.equal(state.towers[0].history[0].transaction, '5:2');
  }
  state.tiles[tileCount - 1].x = 200;
  for (const snapshot of snapshots) assert.throws(() => decodeState(snapshot), tileError);
});
