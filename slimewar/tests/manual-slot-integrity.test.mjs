import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createSaveStore, encodeState, openSaveStore } from '../src/storage.js';
import { createLevel, validateState } from '../src/engine.js';
import { restoreState } from '../src/validate.js';

const game = (level = 7, seed = 0) => createLevel(level, 'campaign', seed);
function deferred() {
  let resolve;
  const promise = new Promise(yes => { resolve = yes; });
  return { promise, resolve };
}
function fixture(atomic = false) {
  const values = new Map(), reads = new Map();
  const control = { writeFailures: 0, beforeSet: null };
  const stats = { sets: 0, updates: 0 };
  let tail = Promise.resolve();
  const adapter = {
    name: 'controlled-durable-store', durable: true,
    async get(key) {
      if (reads.get(key)) { reads.set(key, reads.get(key) - 1);throw Error('Injected temporary read failure'); }
      return structuredClone(values.get(key) ?? null);
    },
    async set(key, value) {
      if (control.writeFailures) { control.writeFailures--;throw Error('QuotaExceededError'); }
      if (control.beforeSet) await control.beforeSet(key, value);
      stats.sets++;values.set(key, structuredClone(value));
    },
    async delete(key) { values.delete(key); },
  };
  if (atomic) {
    adapter.atomicUpdates = true;
    adapter.update = (key, updater) => {
      stats.updates++;
      const result = tail.then(async () => {
        const outcome = updater(await adapter.get(key));
        if (outcome.changed) await adapter.set(key, outcome.value);
        return outcome;
      });
      tail = result.catch(() => {});
      return result;
    };
  }
  return { values, reads, control, stats, adapter, store: createSaveStore(adapter) };
}
const raw = f => JSON.stringify([...f.values]);

test('ten genuinely missing slots remain empty with no invented metadata or recovery claim', async () => {
  const f = fixture(), rows = await f.store.listSlots();
  assert.equal(rows.length, 10);
  rows.forEach((row, index) => {
    assert.deepEqual(row, { index, exists: false, status: 'empty', canRecover: false,
      savedAt: null, level: null, phase: null, elapsed: 0, objectiveType: null, reason: null });
  });
  assert.equal(await f.store.recoverSlot(9), null);assert.equal(f.stats.sets, 0);
});

test('saved summaries retain established display fields and describe recovery as an available attempt', async () => {
  const f = fixture(), state = game();await f.store.saveSlot(0, state);
  const before = raw(f), row = (await f.store.listSlots())[0];
  assert.equal(row.status, 'saved');assert.equal(row.exists, true);assert.equal(row.canRecover, true);
  assert.equal(row.level, state.level);assert.equal(row.phase, state.phase);
  assert.equal(row.elapsed, state.elapsed);assert.equal(row.objectiveType, state.objective.type);
  assert.equal(row.savedAt, f.values.get('slot:0').savedAt);assert.equal(row.reason, null);
  assert.equal(raw(f), before);
});

test('damaged v1 display metadata stays occupied and exposes only an explicit snapshot recovery attempt', async () => {
  const f = fixture();await f.store.saveSlot(0, game());
  f.values.get('slot:0').metadata.phase = 'future-phase';
  const before = raw(f), row = (await f.store.listSlots())[0];
  assert.equal(row.status, 'damaged');assert.equal(row.exists, true);assert.equal(row.canRecover, true);
  assert.equal(row.level, null);assert.equal(row.phase, null);assert.equal(row.savedAt, null);
  assert.match(row.reason, /damaged/);assert.equal(raw(f), before);
  f.values.set('slot:1', { version: 1 });
  const missingSnapshot = (await f.store.listSlots())[1];
  assert.equal(missingSnapshot.status, 'damaged');assert.equal(missingSnapshot.canRecover, false);
});

test('unsupported and malformed nonnull records are occupied rather than empty and never treated as recoverable v1 saves', async () => {
  const f = fixture();
  for (const [index, value] of [false, 0, 'broken', {}, { version: 2, snapshot: encodeState(game()) }].entries()) f.values.set('slot:' + index, value);
  const before = raw(f), rows = await f.store.listSlots();
  for (let index = 0;index < 5;index++) {
    assert.equal(rows[index].exists, true);assert.equal(rows[index].status, 'unsupported');
    assert.equal(rows[index].canRecover, false);assert.equal(rows[index].level, null);
    assert.equal(await f.store.recoverSlot(index), null);
  }
  assert.equal(raw(f), before);
});

test('a failed read is unavailable with bounded copy and a later inspection finds the untouched checkpoint', async () => {
  const f = fixture();await f.store.saveSlot(0, game());const before = raw(f);
  f.reads.set('slot:0', 1);
  const rows = await f.store.listSlots();
  assert.equal(rows[0].status, 'unavailable');assert.equal(rows[0].exists, null);
  assert.equal(rows[0].canRecover, false);assert.ok(rows[0].reason.length < 150);
  assert.equal(rows[1].status, 'empty');assert.match(f.store.lastError, /read failure/);
  assert.equal(raw(f), before);assert.equal((await f.store.listSlots())[0].status, 'saved');
});

test('unavailable persistence never advertises ten empty writable slots or recoverable snapshots', async () => {
  let gets = 0;
  const store = createSaveStore({ name: 'unavailable', durable: false, get: async () => { gets++;return null; } });
  const rows = await store.listSlots();
  assert.ok(rows.every(row => row.status === 'unavailable' && row.exists === null && !row.canRecover));
  assert.equal(await store.recoverSlot(0), null);assert.equal(gets, 0);
  await assert.rejects(store.saveSlotIfEmpty(0, game()), /cannot be saved/);
});

test('explicit recovery ignores damaged v1 labels while ordinary loading stays strict and original bytes stay intact', async () => {
  const f = fixture(), state = game();await f.store.saveSlot(0, state);
  Object.assign(f.values.get('slot:0'), { savedAt: 'damaged date', metadata: { level: 1000 } });
  const before = raw(f);assert.equal(await f.store.loadSlot(0), null);
  const recovered = await f.store.recoverSlot(0);assert.deepEqual(recovered, state);assert.ok(restoreState(recovered));
  recovered.tiles[0].elevation = 444;recovered.resourceNodes[0].production = 123;
  assert.deepEqual(await f.store.recoverSlot(0), state);assert.equal(raw(f), before);
});

test('a failed or unsupported snapshot recovery preserves the complete damaged record', async () => {
  const f = fixture();await f.store.saveSlot(0, game());
  f.values.get('slot:0').metadata = null;f.values.get('slot:0').snapshot.runs[0][0] = 20001;
  const before = raw(f);assert.equal((await f.store.listSlots())[0].canRecover, true);
  assert.equal(await f.store.recoverSlot(0), null);assert.match(f.store.lastError, /exceed/);
  assert.equal(raw(f), before);
  f.values.get('slot:0').snapshot.encoding = 'future-encoding';const future = raw(f);
  assert.equal(await f.store.recoverSlot(0), null);assert.match(f.store.lastError, /unsupported/);
  assert.equal(raw(f), future);
});

test('recovery returns transport data for the ordinary game validation boundary instead of adopting or repairing it', async () => {
  const f = fixture();await f.store.saveSlot(0, game());
  f.values.get('slot:0').metadata = null;f.values.get('slot:0').snapshot.state.kills = -1;
  const before = raw(f), recovered = await f.store.recoverSlot(0);
  assert.equal(recovered.kills, -1);assert.equal(validateState(recovered), false);
  assert.equal(restoreState(recovered), null);assert.equal(raw(f), before);
});

test('slot inspection and recovery wait for the existing per-key write without changing another slot', async () => {
  const f = fixture(), started = deferred(), release = deferred();
  f.control.beforeSet = async key => { if (key === 'slot:0') { started.resolve();await release.promise; } };
  const state = game(), writing = f.store.saveSlot(0, state);await started.promise;
  let listed = false, recovered = false;
  const rows = f.store.listSlots().then(value => { listed = true;return value; });
  const read = f.store.recoverSlot(0).then(value => { recovered = true;return value; });
  await new Promise(resolve => setImmediate(resolve));assert.equal(listed, false);assert.equal(recovered, false);
  release.resolve();await writing;assert.equal((await rows)[0].status, 'saved');
  assert.equal((await rows)[1].status, 'empty');assert.deepEqual(await read, state);
});

test('a guarded empty save uses the established format and refuses every occupied record without changing it', async () => {
  const f = fixture(), state = game(), result = await f.store.saveSlotIfEmpty(0, state);
  assert.equal(result.ok, true);assert.equal(result.durable, true);
  assert.deepEqual(Object.keys(f.values.get('slot:0')).sort(), ['metadata', 'savedAt', 'snapshot', 'version']);
  assert.deepEqual(await f.store.loadSlot(0), state);
  for (const occupied of [f.values.get('slot:0'), { version: 1 }, { version: 2 }, false, 0]) {
    f.values.set('slot:0', structuredClone(occupied));const before = raw(f);
    await assert.rejects(f.store.saveSlotIfEmpty(0, game(1, 42)), /no longer empty/);
    assert.equal(raw(f), before);
  }
});

test('an empty inspection cannot authorize overwriting a checkpoint another store has since saved', async () => {
  const f = fixture(), other = createSaveStore(f.adapter);
  assert.equal((await f.store.listSlots())[0].status, 'empty');
  await other.saveSlot(0, game());const before = raw(f);
  await assert.rejects(f.store.saveSlotIfEmpty(0, game(1, 42)), /no longer empty/);
  assert.equal(raw(f), before);assert.equal((await other.loadSlot(0)).seed, 0);
});

test('concurrent stores sharing an atomic updater commit exactly one whole empty-slot save', async () => {
  const f = fixture(true), other = createSaveStore(f.adapter);
  const states = Array.from({ length: 12 }, (_, index) => game(1, index));
  const results = await Promise.allSettled(states.map((state, index) => (index % 2 ? f.store : other).saveSlotIfEmpty(0, state)));
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter(result => result.status === 'rejected').length, 11);
  assert.equal(f.stats.sets, 1);assert.equal(f.stats.updates, 12);
  const saved = await f.store.loadSlot(0);assert.ok(validateState(saved));
  assert.deepEqual(saved, states[saved.seed]);
});

test('guarded writes respect an older delayed write and resume after queued deletion', async () => {
  const f = fixture(), started = deferred(), release = deferred();
  f.control.beforeSet = async () => { started.resolve();await release.promise; };
  const first = f.store.saveSlot(0, game());await started.promise;
  const refused = assert.rejects(f.store.saveSlotIfEmpty(0, game(1, 42)), /no longer empty/);
  release.resolve();await first;await refused;assert.equal((await f.store.loadSlot(0)).seed, 0);
  await f.store.deleteSlot(0);await f.store.saveSlotIfEmpty(0, game(1, 42));
  assert.equal((await f.store.loadSlot(0)).seed, 42);
});

test('conditional-save read failures reject before mutation on both atomic and older adapters and permit retry', async () => {
  for (const atomic of [false, true]) {
    const f = fixture(atomic);await f.store.saveSlot(1, game());const before = raw(f);
    f.reads.set('slot:0', 1);
    await assert.rejects(f.store.saveSlotIfEmpty(0, game(1, 42)), /read failure/);
    assert.equal(raw(f), before);assert.equal(f.stats.sets, 1);
    await f.store.saveSlotIfEmpty(0, game(1, 42));assert.equal((await f.store.loadSlot(0)).seed, 42);
  }
});

test('conditional-save quota failures preserve other checkpoints and do not poison either write queue', async () => {
  for (const atomic of [false, true]) {
    const f = fixture(atomic);await f.store.saveSlot(1, game());const before = raw(f);
    f.control.writeFailures = 1;
    await assert.rejects(f.store.saveSlotIfEmpty(0, game(1, 42)), /QuotaExceededError/);
    assert.equal(raw(f), before);assert.equal((await f.store.listSlots())[0].status, 'empty');
    await f.store.saveSlotIfEmpty(0, game(1, 42));assert.equal((await f.store.loadSlot(0)).seed, 42);
    assert.equal((await f.store.loadSlot(1)).seed, 0);
  }
});

test('the actual localStorage fallback without Web Locks guards occupied slots and preserves malformed JSON on failed inspection or insertion', async () => {
  const navigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} });
  const values = new Map(), local = {
    getItem: key => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  };
  let store;
  try {
    store = await openSaveStore({ indexedDB: undefined, localStorage: local });
    assert.equal(store.backend, 'localStorage');
    const state = game();await store.saveSlotIfEmpty(0, state);
    const key = 'slimewar-rebuild-v1:slot:0', original = values.get(key);
    assert.deepEqual(await store.loadSlot(0), state);
    await assert.rejects(store.saveSlotIfEmpty(0, game(1, 42)), /no longer empty/);
    assert.equal(values.get(key), original);
    values.set(key, '{ damaged JSON');
    assert.equal((await store.listSlots())[0].status, 'unavailable');
    await assert.rejects(store.saveSlotIfEmpty(0, game(1, 42)), SyntaxError);
    assert.equal(values.get(key), '{ damaged JSON');
    values.set(key, original);assert.equal((await store.listSlots())[0].status, 'saved');
  } finally {
    await store?.close();
    if (navigator) Object.defineProperty(globalThis, 'navigator', navigator);
    else delete globalThis.navigator;
  }
});

test('conditional saves capture the complete run synchronously before any queued read or write sees later mutations', async () => {
  const f = fixture(true), state = game(), expected = structuredClone(state);
  const writing = f.store.saveSlotIfEmpty(0, state);
  state.coins = 999;state.tiles[0].elevation = 333;state.resourceNodes[0].production = 123;
  await writing;assert.deepEqual(await f.store.loadSlot(0), expected);
});

test('new slot operations reject after closing and never pretend that closed storage is empty', async () => {
  const f = fixture();await f.store.close();
  await assert.rejects(f.store.listSlots(), /closed/);
  await assert.rejects(f.store.recoverSlot(0), /closed/);
  await assert.rejects(f.store.saveSlotIfEmpty(0, game()), /closed/);
  assert.equal(f.stats.sets, 0);
});

test('listing saved slot metadata never decodes or traverses the ten whole snapshots', async () => {
  const f = fixture();await f.store.saveSlot(0, game());
  const record = f.values.get('slot:0');let reads = 0;
  const snapshot = new Proxy({}, { get() { reads++;throw Error('Whole snapshot access is forbidden during listing'); } });
  const store = createSaveStore({ durable: true, name: 'metadata-only', get: async () => ({ ...record, snapshot }) });
  const rows = await store.listSlots();assert.equal(rows.length, 10);
  assert.ok(rows.every(row => row.status === 'saved' && row.canRecover));assert.equal(reads, 0);
});

test('explicit recovery preserves the genuine 0.4 battlefield despite damaged display metadata', async () => {
  const legacy = JSON.parse(await readFile(new URL('./fixtures/legacy-0.4.json', import.meta.url), 'utf8'));
  const f = fixture();f.values.set('slot:0', { version: 1, savedAt: 'damaged', metadata: null, snapshot: legacy.snapshot });
  const before = raw(f), recovered = restoreState(await f.store.recoverSlot(0));
  assert.ok(recovered);assert.equal(recovered.mission, undefined);
  assert.deepEqual(recovered.core, legacy.expected.home);assert.equal(recovered.coins, legacy.expected.coins);
  assert.equal(recovered.towers.length, legacy.expected.towers);assert.equal(recovered.soldiers.length, legacy.expected.soldiers);
  assert.equal(raw(f), before);
});
