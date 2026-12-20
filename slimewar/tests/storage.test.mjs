import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeState, decodeState, openSaveStore, createSaveStore } from '../src/storage.js';

function level() {
  return { width: 200, height: 100, level: 1, phase: 'wave', elapsed: 1.25, coins: 100,
    objective: { type: 'capture', holdRequired: 30, holdTime: 1.25 },
    towers: [{ id: 1, type: 'terraform', terrainRevision: 2, history: { id: '1:2' } }],
    tiles: Array.from({ length: 20000 }, (_, index) => ({ x: index % 200, y: Math.floor(index / 200), terrain: 'grass', elevation: index === 1605 ? 100 : 0, slime: 0, maxSlime: 26, slow: 0 })) };
}
function localStorageFixture() {
  const values = new Map();
  return { values, getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)), removeItem: key => values.delete(key) };
}
function adapterFixture() {
  const values = new Map();
  return { values, name: 'test-adapter', durable: true, get: async key => values.get(key) ?? null, set: async (key, value) => { values.set(key, value); }, delete: async key => values.delete(key), close() {} };
}

test('tile runs preserve all twenty thousand coordinates, finite numeric values and metadata losslessly', () => {
  const state = level();
  Object.assign(state.tiles[0], { terrain: 'water', elevation: -1000, slime: 1.125, maxSlime: 50.75, slow: 2.25 });
  Object.assign(state.tiles[19999], { terrain: 'rock', elevation: 1000 });
  const before = JSON.stringify(state), encoded = encodeState(state);
  assert.equal(encoded.encoding, 'tile-runs-v1');
  assert.ok(JSON.stringify(encoded).length < before.length / 100);
  assert.deepEqual(decodeState(JSON.parse(JSON.stringify(encoded))), state);
  assert.equal(JSON.stringify(state), before);
});

test('unknown tile fields use raw transport and remain intact rather than being dropped', () => {
  const state = level(); state.tiles[14].future = { source: 'kept', amount: 2 };
  const encoded = encodeState(state);
  assert.equal(encoded.encoding, 'raw-v1');
  const decoded = decodeState(encoded); assert.deepEqual(decoded, state);
  decoded.tiles[14].future.amount = 5; assert.equal(state.tiles[14].future.amount, 2);
});

test('malformed dimensions, runs, coordinate order and unsupported data are rejected', () => {
  const good = encodeState(level());
  for (const mutate of [s => { s.encoding = 'unknown'; }, s => { s.state.width = 100000; }, s => { s.runs[0][0] = 20001; }, s => { s.runs[0][0] = 0; }, s => { s.runs.pop(); }, s => { s.runs[0][2] = -1001; }, s => { s.runs[0][3] = Infinity; }, s => { s.runs[0].push('extra'); }, s => { s.state.tiles = []; }]) {
    const bad = structuredClone(good); mutate(bad); assert.throws(() => decodeState(bad));
  }
  const bad = level(); bad.tiles[19999].x = 1; assert.throws(() => encodeState(bad));
  const invalidMetadata = level(); invalidMetadata.coins = Infinity; assert.throws(() => encodeState(invalidMetadata));
});

test('local fallback saves ten slots and a separate automatic checkpoint without changing preferences or progress', async () => {
  const local = localStorageFixture(); const store = await openSaveStore({ indexedDB: undefined, localStorage: local });
  assert.equal(store.backend, 'localStorage'); assert.equal(store.durable, true);
  const state = level(); await store.saveAuto(state);
  for (let index = 0; index < 10; index++) { state.level = index + 1; state.coins = 100 + index; await store.saveSlot(index, state); }
  await store.writeSettings({ audio: false, quality: 720 }); await store.writeProgress({ completed: [1, 2] });
  assert.equal((await store.listSlots()).length, 10);
  assert.equal((await store.listSlots()).filter(slot => slot.exists).length, 10);
  assert.equal((await store.loadSlot(9)).coins, 109); assert.equal((await store.loadAuto()).coins, 100);
  assert.deepEqual(await store.readProgress(), { completed: [1, 2] }); assert.deepEqual(await store.readSettings(), { audio: false, quality: 720 });
  await store.deleteSlot(0); assert.equal(await store.loadSlot(0), null); assert.notEqual(await store.loadAuto(), null);
  await store.clearAuto(); assert.equal(await store.loadAuto(), null); assert.notEqual(await store.loadSlot(9), null);
  await store.close(); await assert.rejects(store.loadAuto(), /closed/);
});

test('save inputs are snapshotted before asynchronous operations can observe later mutations', async () => {
  const adapter = adapterFixture(); const store = createSaveStore(adapter); const state = level();
  const pending = store.saveAuto(state);
  state.coins = 999; state.tiles[19999].elevation = -1000; state.towers[0].history.id = 'changed';
  await pending;
  const saved = await store.loadAuto();
  assert.equal(saved.coins, 100); assert.equal(saved.tiles[19999].elevation, 0); assert.equal(saved.towers[0].history.id, '1:2');
});

test('per-key queue commits newer autosaves after older delayed writes, including deletion', async () => {
  const adapter = adapterFixture(); let release, began;
  const gate = new Promise(resolve => { release = resolve; }); const started = new Promise(resolve => { began = resolve; });
  const writes = []; const originalSet = adapter.set;
  adapter.set = async (key, value) => {
    writes.push(value.snapshot.state.coins);
    if (writes.length === 1) { began(); await gate; }
    await originalSet(key, value);
  };
  const store = createSaveStore(adapter), state = level(); state.coins = 1;
  const first = store.saveAuto(state); await started;
  state.coins = 2; const second = store.saveAuto(state);
  assert.deepEqual(writes, [1]); release(); await Promise.all([first, second]);
  assert.deepEqual(writes, [1, 2]); assert.equal((await store.loadAuto()).coins, 2);
  const third = store.saveAuto(state), removed = store.clearAuto(); await Promise.all([third, removed]);
  assert.equal(await store.loadAuto(), null);
});

test('slot snapshots wait for a pending write and reject damaged save metadata', async () => {
  const adapter = adapterFixture(), store = createSaveStore(adapter), state = level();
  await store.saveSlot(0, state);
  const gate = Promise.withResolvers(), started = Promise.withResolvers();
  const originalSet = adapter.set, originalGet = adapter.get;
  let reads = 0;
  adapter.set = async (key, value) => {
    started.resolve();
    await gate.promise;
    await originalSet(key, value);
  };
  adapter.get = async key => { reads++; return originalGet(key); };
  state.coins = 200;
  const write = store.saveSlot(0, state);
  await started.promise;
  const snapshot = store.loadSlotSnapshot(0);
  try {
    await Promise.resolve();
    assert.equal(reads, 0);
  } finally { gate.resolve(); }
  await write;
  assert.deepEqual(decodeState(await snapshot), state);
  adapter.values.get('slot:0').metadata.level = 0;
  assert.equal(await store.loadSlotSnapshot(0), null);
  assert.match(store.lastError, /metadata is corrupt/);
});

test('only the current automatic record confirms its durable receipt', async () => {
  const adapter = adapterFixture();
  const first = createSaveStore(adapter), second = createSaveStore(adapter), state = level();
  const saved = await first.saveAuto(state), manual = await first.saveSlot(0, state);
  assert.equal(typeof saved.receipt, 'string');
  assert.equal(manual.receipt, undefined);
  assert.equal(await first.hasAutoReceipt(saved.receipt), true);

  const replacement = await second.saveAuto(state);
  adapter.values.get('auto').savedAt = saved.savedAt;
  assert.notEqual(replacement.receipt, saved.receipt);
  assert.equal(await first.hasAutoReceipt(saved.receipt), false);
  assert.equal(await first.hasAutoReceipt(replacement.receipt), true);

  delete adapter.values.get('auto').receipt;
  assert.equal(await first.hasAutoReceipt(replacement.receipt), false);
  assert.deepEqual(await first.loadAuto(), state);
  await first.clearAuto();
  assert.equal(await first.hasAutoReceipt(replacement.receipt), false);
  assert.deepEqual(await first.loadSlot(0), state);
});

test('quota failures reject, retain the prior committed save, and do not poison later writes', async () => {
  const local = localStorageFixture(); const store = await openSaveStore({ indexedDB: undefined, localStorage: local });
  const state = level(); await store.saveAuto(state);
  const originalSet = local.setItem; local.setItem = () => { throw new Error('QuotaExceededError'); };
  state.coins = 200; await assert.rejects(store.saveAuto(state), /QuotaExceededError/);
  assert.match(store.lastError, /QuotaExceededError/); assert.equal((await store.loadAuto()).coins, 100);
  local.setItem = originalSet; await store.saveAuto(state); assert.equal((await store.loadAuto()).coins, 200);
});

test('corrupt save and settings records report a problem without crashing read flows', async () => {
  const adapter = adapterFixture(), store = createSaveStore(adapter); await store.saveAuto(level());
  adapter.values.get('auto').snapshot.runs[0][0] = 20001;
  assert.equal(await store.loadAuto(), null); assert.match(store.lastError, /exceed|fill/);
  adapter.values.set('settings', 'invalid'); adapter.values.set('progress', { completed: [1000] });
  assert.deepEqual(await store.readSettings(), {}); assert.deepEqual(await store.readProgress(), { completed: [] });
  adapter.values.set('slot:0', { version: 1 });
  const damaged = (await store.listSlots())[0];
  assert.equal(damaged.exists, true);
  assert.equal(damaged.status, 'damaged');
  assert.equal(damaged.canRecover, false);
});

test('slot limits and invalid preference data fail before writing any record', async () => {
  const adapter = adapterFixture(), store = createSaveStore(adapter);
  for (const index of [-1, 10, 1.5, '1']) {
    await assert.rejects(store.saveSlot(index, level()), /save slot/);
    await assert.rejects(store.saveSlotIfEmpty(index, level()), /save slot/);
    await assert.rejects(store.loadSlot(index), /save slot/);
    await assert.rejects(store.recoverSlot(index), /save slot/);
    await assert.rejects(store.deleteSlot(index), /save slot/);
  }
  await assert.rejects(store.writeSettings(null), /object/);
  await assert.rejects(store.writeProgress({ completed: [-1] }), /invalid/);
  assert.equal(adapter.values.size, 0);
});

test('unavailable persistence never reports that a volatile memory save was durable', async () => {
  const store = await openSaveStore({ indexedDB: undefined, localStorage: undefined });
  assert.equal(store.durable, false); assert.equal(store.status, 'unavailable');
  await assert.rejects(store.saveAuto(level()), /cannot be saved/);
  assert.equal(await store.loadAuto(), null); assert.ok(store.lastError);
});

test('a blocked IndexedDB open falls back to working compact local storage and closes late success', async () => {
  let request, closed = false;
  const indexedDB = { open() { request = {}; queueMicrotask(() => request.onblocked()); return request; } };
  const store = await openSaveStore({ indexedDB, localStorage: localStorageFixture() });
  assert.equal(store.backend, 'localStorage'); assert.match(store.lastError, /blocked/);
  request.result = { close() { closed = true; } }; request.onsuccess(); assert.equal(closed, true);
  await store.saveAuto(level()); assert.notEqual(await store.loadAuto(), null);
});
