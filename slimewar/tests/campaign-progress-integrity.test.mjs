import test from 'node:test';
import assert from 'node:assert/strict';
import { createSaveStore, openSaveStore } from '../src/storage.js';
import { createLevel } from '../src/engine.js';

const KEY = 'progress', PREFIX = 'slimewar-rebuild-v1:';
function deferred() {
  let resolve;
  return { promise: new Promise(yes => { resolve = yes; }), resolve: value => resolve(value) };
}
function fixture({ atomic = false, direct = false } = {}) {
  const values = new Map(), control = { readFailures: 0, writeFailures: 0, beforeSet: null };
  const stats = { gets: 0, sets: 0, updates: 0 };
  let tail = Promise.resolve();
  const adapter = {
    name: 'controlled-campaign-store', durable: true,
    async get(key) {
      stats.gets++;
      if (key === KEY && control.readFailures) { control.readFailures--;throw Error('Injected campaign read failure'); }
      const value = values.get(key) ?? null;
      return direct ? value : structuredClone(value);
    },
    async set(key, value) {
      if (key === KEY && control.writeFailures) { control.writeFailures--;throw Error('QuotaExceededError'); }
      if (control.beforeSet) await control.beforeSet(key, value);
      stats.sets++;values.set(key, structuredClone(value));
    },
    async delete(key) { values.delete(key); },
  };
  if (atomic) {
    adapter.atomicUpdates = true;
    adapter.update = (key, update) => {
      stats.updates++;
      const result = tail.then(async () => {
        const outcome = update(await adapter.get(key));
        if (outcome.changed) await adapter.set(key, outcome.value);
        return outcome;
      });
      tail = result.catch(() => {});
      return result;
    };
  }
  return { values, control, stats, adapter, store: createSaveStore(adapter) };
}
const bytes = f => JSON.stringify([...f.values]);
async function withNavigator(value, action) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value });
  try { return await action(); }
  finally { if (previous) Object.defineProperty(globalThis, 'navigator', previous);else delete globalThis.navigator; }
}
function localFixture() {
  const values = new Map();
  return { values, getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)), removeItem: key => values.delete(key) };
}

test('a successful missing read is explicitly missing and does not create a record', async () => {
  const f = fixture();
  assert.deepEqual(await f.store.readCampaignProgress(), { status: 'missing', progress: { completed: [] }, reason: null });
  f.values.set(KEY, null);
  assert.equal((await f.store.readCampaignProgress()).status, 'missing');
  assert.equal(f.stats.sets, 0);
});

test('ready history is normalized as a copied view while extra JSON fields and original bytes stay intact', async () => {
  const f = fixture({ direct: true });
  const original = { completed: [9, 2, 9, 1], note: { owner: 'kept', flags: [true, null, 2.5] } };
  f.values.set(KEY, original);const before = bytes(f);
  const result = await f.store.readCampaignProgress();
  assert.equal(result.status, 'ready');assert.equal(result.reason, null);
  assert.deepEqual(result.progress, { ...original, completed: [1, 2, 9] });
  result.progress.completed.push(4);result.progress.note.owner = 'changed';
  assert.equal(bytes(f), before);assert.equal(f.stats.sets, 0);
});

test('malformed history remains corrupt and cannot be replaced by a completion', async () => {
  const f = fixture({ direct: true });
  for (const value of [false, 0, 'history', [], {}, { completed: null }, { completed: [0] }, { completed: [101] },
    { completed: [1.5] }, { completed: ['1'] }, { completed: [NaN] }, { completed: [1, , 3] }]) {
    f.values.set(KEY, value);const before = bytes(f);
    const result = await f.store.readCampaignProgress();
    assert.equal(result.status, 'corrupt');assert.equal(result.progress, null);assert.ok(result.reason.length < 150);
    await assert.rejects(f.store.completeCampaignLevel(4), /corrupt/);
    assert.equal(bytes(f), before);assert.equal(f.stats.sets, 0);
  }
});

test('every explicit version marker remains unsupported and preserves the unknown record', async () => {
  const f = fixture({ direct: true });
  for (const version of [1, 2, 99, null, 'future', undefined]) {
    const original = { version, completed: [1, 2], extra: { future: true } };f.values.set(KEY, original);
    const result = await f.store.readCampaignProgress();
    assert.equal(result.status, 'unsupported');assert.equal(result.progress, null);
    await assert.rejects(f.store.completeCampaignLevel(3), /unsupported/);
    assert.equal(f.values.get(KEY), original);assert.equal(f.stats.sets, 0);
  }
});

test('unsupported extra fields are rejected rather than silently omitted from a merge', async () => {
  const f = fixture({ direct: true }), cyclic = {};cyclic.self = cyclic;
  const sparse = [1, , 3];sparse.extra = 'would be lost';
  const values = [undefined, NaN, Infinity, () => {}, Symbol('unknown'), new Date(), cyclic, sparse];
  for (const extra of values) {
    const original = { completed: [1], extra };f.values.set(KEY, original);
    assert.equal((await f.store.readCampaignProgress()).status, 'corrupt');
    await assert.rejects(f.store.completeCampaignLevel(2), /corrupt/);
    assert.equal(f.values.get(KEY), original);assert.equal(f.stats.sets, 0);
  }
});

test('hidden symbols and accessors cannot be dropped or evaluated during strict inspection', async () => {
  const f = fixture({ direct: true });let getterReads = 0;
  for (const decorate of [value => { value[Symbol('kept')] = 1; },
    value => Object.defineProperty(value, 'hidden', { value: 'kept' }),
    value => Object.defineProperty(value, 'getter', { enumerable: true, get() { getterReads++;return 'kept'; } })]) {
    const original = { completed: [1] };decorate(original);f.values.set(KEY, original);
    assert.equal((await f.store.readCampaignProgress()).status, 'corrupt');
    await assert.rejects(f.store.completeCampaignLevel(2), /corrupt/);
    assert.equal(f.values.get(KEY), original);
  }
  assert.equal(getterReads, 0);assert.equal(f.stats.sets, 0);
});

test('a temporary read error is unavailable rather than empty and a later read recovers untouched history', async () => {
  const f = fixture();f.values.set(KEY, { completed: [1, 2, 3] });const before = bytes(f);
  f.control.readFailures = 1;
  const result = await f.store.readCampaignProgress();
  assert.equal(result.status, 'unavailable');assert.equal(result.progress, null);assert.match(result.reason, /preserved/);
  assert.match(f.store.lastError, /read failure/);
  assert.deepEqual((await f.store.readCampaignProgress()).progress, { completed: [1, 2, 3] });
  assert.equal(bytes(f), before);
});

test('unavailable persistence never certifies empty history or durable completion', async () => {
  let gets = 0;
  const store = createSaveStore({ name: 'volatile', durable: false, get: async () => { gets++;return null; } });
  const result = await store.readCampaignProgress();
  assert.equal(result.status, 'unavailable');assert.equal(result.progress, null);assert.equal(gets, 0);
  await assert.rejects(store.completeCampaignLevel(1), /cannot be saved/);assert.equal(gets, 0);
});

test('a completion creates only the established unversioned history and returns a durable acknowledgment', async () => {
  const f = fixture();
  assert.deepEqual(await f.store.completeCampaignLevel(4), { ok: true, durable: true, changed: true,
    progress: { completed: [4] }, atomic: false });
  assert.deepEqual(f.values.get(KEY), { completed: [4] });assert.equal(f.stats.sets, 1);
});

test('a failed startup read cannot supply the merge base or erase earlier completions', async () => {
  const f = fixture({ atomic: true });f.values.set(KEY, { completed: [1, 2, 3], note: 'preserved' });
  f.control.readFailures = 1;assert.equal((await f.store.readCampaignProgress()).progress, null);
  const result = await f.store.completeCampaignLevel(4);
  assert.equal(result.atomic, true);assert.deepEqual(result.progress, { completed: [1, 2, 3, 4], note: 'preserved' });
  assert.deepEqual(f.values.get(KEY), result.progress);
});

test('latest stored history wins over an earlier copied view and retains all extra supported JSON', async () => {
  const f = fixture({ atomic: true, direct: true });f.values.set(KEY, { completed: [1], note: { flags: [true] } });
  const stale = await f.store.readCampaignProgress();
  const latest = { completed: [1, 3, 8], note: { flags: [true, false], name: 'updated' }, optional: null };
  f.values.set(KEY, latest);const before = JSON.stringify(latest), result = await f.store.completeCampaignLevel(4);
  assert.deepEqual(result.progress, { ...latest, completed: [1, 3, 4, 8] });
  assert.deepEqual(stale.progress.completed, [1]);assert.equal(JSON.stringify(latest), before);
  result.progress.note.flags.push(null);result.progress.completed.push(100);
  assert.deepEqual(f.values.get(KEY), { ...latest, completed: [1, 3, 4, 8] });
});

test('an already recorded completion is durable and copied without rewriting duplicates or field order', async () => {
  const f = fixture({ atomic: true, direct: true });f.values.set(KEY, { note: ['kept'], completed: [4, 2, 4] });
  const before = bytes(f), result = await f.store.completeCampaignLevel(4);
  assert.equal(result.changed, false);assert.equal(result.durable, true);
  assert.deepEqual(result.progress, { note: ['kept'], completed: [2, 4] });
  result.progress.note.push('changed');assert.equal(bytes(f), before);assert.equal(f.stats.sets, 0);
});

test('invalid completion arguments reject before any storage I/O', async () => {
  const f = fixture({ atomic: true });
  for (const level of [0, 101, -1, 1.5, '1', null, undefined, NaN, Infinity]) await assert.rejects(f.store.completeCampaignLevel(level), /whole campaign level/);
  assert.deepEqual(f.stats, { gets: 0, sets: 0, updates: 0 });
});

test('twenty concurrent stores with an atomic updater retain every independently completed level', async () => {
  const f = fixture({ atomic: true });f.values.set(KEY, { completed: [80], note: 'kept' });
  const stores = Array.from({ length: 20 }, () => createSaveStore(f.adapter));
  const results = await Promise.all(stores.map((store, index) => store.completeCampaignLevel(index + 1)));
  assert.ok(results.every((result, index) => result.atomic && result.progress.completed.includes(index + 1)));
  assert.deepEqual(f.values.get(KEY), { completed: [...Array.from({ length: 20 }, (_, i) => i + 1), 80], note: 'kept' });
  assert.equal(f.stats.sets, 20);
});

test('duplicate concurrent completions write once and each return confirmed authoritative history', async () => {
  const f = fixture({ atomic: true });const stores = [f.store, createSaveStore(f.adapter)];
  const results = await Promise.all(Array.from({ length: 20 }, (_, i) => stores[i % 2].completeCampaignLevel(7)));
  assert.equal(results.filter(result => result.changed).length, 1);assert.equal(f.stats.sets, 1);
  assert.ok(results.every(result => result.ok && result.durable));assert.deepEqual(f.values.get(KEY), { completed: [7] });
});

test('an atomic latest-read failure refuses the write and a subsequent completion can retry', async () => {
  const f = fixture({ atomic: true });f.values.set(KEY, { completed: [1, 2] });const before = bytes(f);
  f.control.readFailures = 1;await assert.rejects(f.store.completeCampaignLevel(3), /read failure/);
  assert.equal(bytes(f), before);assert.equal(f.stats.sets, 0);
  assert.deepEqual((await f.store.completeCampaignLevel(3)).progress.completed, [1, 2, 3]);
});

test('a quota failure cannot mutate a directly returned record and later retry preserves its fields', async () => {
  const f = fixture({ atomic: true, direct: true });const original = { completed: [2], note: { kept: true } };
  f.values.set(KEY, original);const before = bytes(f);f.control.writeFailures = 1;
  await assert.rejects(f.store.completeCampaignLevel(3), /QuotaExceeded/);
  assert.equal(bytes(f), before);assert.deepEqual(original, { completed: [2], note: { kept: true } });
  assert.deepEqual((await f.store.completeCampaignLevel(3)).progress, { completed: [2, 3], note: { kept: true } });
});

test('non-atomic fallback still refuses a failed read and reports its limited capability honestly', async () => {
  const f = fixture();f.values.set(KEY, { completed: [1] });const before = bytes(f);f.control.readFailures = 1;
  await assert.rejects(f.store.completeCampaignLevel(2), /read failure/);assert.equal(bytes(f), before);
  const result = await f.store.completeCampaignLevel(2);assert.equal(result.atomic, false);assert.deepEqual(result.progress.completed, [1, 2]);
});

test('one-store fallback queues preserve every completion even while an older write waits', async () => {
  const f = fixture(), started = deferred(), release = deferred();
  f.control.beforeSet = async key => { if (key === KEY && !f.stats.sets) { started.resolve();await release.promise; } };
  const first = f.store.completeCampaignLevel(1);await started.promise;
  const others = Array.from({ length: 19 }, (_, i) => f.store.completeCampaignLevel(i + 2));
  assert.equal(f.stats.sets, 0);release.resolve();await Promise.all([first, ...others]);
  assert.deepEqual(f.values.get(KEY).completed, Array.from({ length: 20 }, (_, i) => i + 1));
});

test('strict reads wait for pending completion and queued write failure does not poison later inspection', async () => {
  const f = fixture(), started = deferred(), release = deferred();
  f.control.beforeSet = async key => { if (key === KEY) { started.resolve();await release.promise; } };
  const write = f.store.completeCampaignLevel(1);await started.promise;let done = false;
  const reading = f.store.readCampaignProgress().then(value => { done = true;return value; });
  await new Promise(resolve => setImmediate(resolve));assert.equal(done, false);
  release.resolve();await write;assert.deepEqual((await reading).progress.completed, [1]);
  f.control.writeFailures = 1;await assert.rejects(f.store.completeCampaignLevel(2), /QuotaExceeded/);
  assert.deepEqual((await f.store.readCampaignProgress()).progress.completed, [1]);
});

test('closing drains accepted completion work and rejects new strict reads and completions', async () => {
  const f = fixture(), started = deferred(), release = deferred();
  f.control.beforeSet = async () => { started.resolve();await release.promise; };
  const write = f.store.completeCampaignLevel(1);await started.promise;const closing = f.store.close();
  await assert.rejects(f.store.readCampaignProgress(), /closed/);await assert.rejects(f.store.completeCampaignLevel(2), /closed/);
  release.resolve();await write;await closing;assert.deepEqual(f.values.get(KEY), { completed: [1] });
});

test('actual localStorage fallback without Web Locks preserves malformed JSON and merges valid history', async () => {
  await withNavigator({}, async () => {
    const local = localFixture(), store = await openSaveStore({ indexedDB: undefined, localStorage: local });
    const malformed = '{broken campaign data';local.values.set(PREFIX + KEY, malformed);
    assert.equal((await store.readCampaignProgress()).status, 'unavailable');
    await assert.rejects(store.completeCampaignLevel(2));assert.equal(local.values.get(PREFIX + KEY), malformed);
    local.values.set(PREFIX + KEY, JSON.stringify({ completed: [3, 1], note: 'kept' }));
    const result = await store.completeCampaignLevel(2);assert.equal(result.atomic, false);
    assert.deepEqual(JSON.parse(local.values.get(PREFIX + KEY)), { completed: [1, 2, 3], note: 'kept' });await store.close();
  });
});

test('actual localStorage adapter uses cooperating Web Locks for independent completion merges', async () => {
  const tails = new Map(), names = [];
  const locks = { request(name, action) {
    names.push(name);const result = (tails.get(name) || Promise.resolve()).catch(() => {}).then(action);
    tails.set(name, result);return result;
  } };
  await withNavigator({ locks }, async () => {
    const local = localFixture(), options = { indexedDB: undefined, localStorage: local };
    const stores = [await openSaveStore(options), await openSaveStore(options)];
    const results = await Promise.all(Array.from({ length: 20 }, (_, i) => stores[i % 2].completeCampaignLevel(i + 1)));
    assert.ok(results.every(result => result.atomic));assert.equal(names.length, 20);
    assert.ok(names.every(name => name === PREFIX + KEY));
    assert.deepEqual(JSON.parse(local.values.get(PREFIX + KEY)).completed, Array.from({ length: 20 }, (_, i) => i + 1));
    await Promise.all(stores.map(store => store.close()));
  });
});

test('legacy explicit progress writes retain their deliberate replacement semantics', async () => {
  const f = fixture();await f.store.writeProgress({ completed: [1, 2, 3] });
  await f.store.writeProgress({ completed: [4] });assert.deepEqual(await f.store.readProgress(), { completed: [4] });
  assert.deepEqual((await f.store.readCampaignProgress()).progress, { completed: [4] });
});

test('completion leaves whole automatic and manual checkpoints, preferences and other records unchanged', async () => {
  const f = fixture({ atomic: true });await f.store.saveAuto(createLevel(4));await f.store.saveSlot(0, createLevel(7));
  await f.store.writeSettings({ audio: false, volume: 27 });f.values.set('expedition-records-v1', { version: 1, best: {} });
  const before = JSON.stringify([...f.values].filter(([key]) => key !== KEY));
  await f.store.completeCampaignLevel(4);
  assert.equal(JSON.stringify([...f.values].filter(([key]) => key !== KEY)), before);
});

test('large duplicate histories normalize without adding an arbitrary local-record size cap', async () => {
  const f = fixture();f.values.set(KEY, { completed: Array.from({ length: 10_000 }, (_, i) => i % 100 + 1), note: 'kept' });
  const before = bytes(f), result = await f.store.completeCampaignLevel(100);
  assert.equal(result.changed, false);assert.equal(result.progress.completed.length, 100);
  assert.equal(bytes(f), before);assert.equal(f.stats.sets, 0);
});
