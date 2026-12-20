import test from 'node:test';
import assert from 'node:assert/strict';
import { createSaveStore, openSaveStore } from '../src/storage.js';

const key = 'expedition-records-v1';
const record = score => ({ id: 'endless-first-meadow', kind: 'endless', score, medal: 'bronze',
  elapsed: 121, kills: 0, homeHp: 900, completed: false, eligible: true, seed: 12 });
const corrupt = () => ({ version: 1, best: { [record(0).id]: record(100), unknown: { score: 0 } } });

function fixture(initial, atomic = true) {
  const data = new Map(initial === undefined ? [] : [[key, initial]]);
  let writes = 0, fail = false, tail = Promise.resolve();
  const adapter = {
    name: 'atomic-test', durable: true, atomicUpdates: atomic,
    get: async k => data.get(k) ?? null,
    set: async (k, value) => {
      if (fail) { fail = false; throw new Error('Disk full'); }
      writes++; data.set(k, structuredClone(value));
    },
    delete: async k => data.delete(k),
    update(k, updater) {
      const operation = tail.then(async () => {
        const result = updater(await adapter.get(k));
        if (result.changed) await adapter.set(k, result.value);
        return result;
      });
      tail = operation.catch(() => {});
      return operation;
    },
  };
  return { data, adapter, store: createSaveStore(adapter), get writes() { return writes; }, fail() { fail = true; } };
}

test('missing and null records inspect as healthy without inventing a repair', async () => {
  for (const value of [undefined, null]) {
    const f = fixture(value), inspection = await f.store.inspectExpeditionRecovery();
    assert.equal(inspection.status, 'healthy');
    assert.equal(inspection.revision, 'null');
    assert.equal(inspection.canRepair, false);
    assert.equal(inspection.archiveJSON, null);
    assert.deepEqual(inspection.records, { version: 1, best: {} });
    await assert.rejects(f.store.repairExpeditionRecords(inspection.revision), /do not need repair/);
    await assert.rejects(f.store.discardExpeditionArchive(inspection.revision), /no recovery archive/);
    assert.equal(f.writes, 0);
  }
});

test('repair salvages validated bests and atomically archives every original field without touching ten slots', async () => {
  const original = { ...corrupt(), extra: { notes: ['Keep all original information', '水'], number: -0 } };
  const f = fixture(original);
  for (const unrelated of ['auto', 'progress', 'settings', ...Array.from({ length: 10 }, (_, i) => 'slot:' + i)]) f.data.set(unrelated, { sentinel: unrelated });
  const untouched = structuredClone(new Map([...f.data].filter(([k]) => k !== key)));
  const inspection = await f.store.inspectExpeditionRecovery();
  assert.equal(inspection.status, 'corrupt');
  assert.equal(inspection.validCount, 1); assert.equal(inspection.invalidCount, 1);
  assert.equal(inspection.canRepair, true);
  assert.equal(f.writes, 0);
  assert.deepEqual(JSON.parse(inspection.rawJSON), original);
  assert.equal(Object.is(JSON.parse(inspection.rawJSON).extra.number, -0), true);
  inspection.records.best[record(0).id].score = 999;
  const saved = await f.store.repairExpeditionRecords(inspection.revision);
  assert.equal(saved.durable, true); assert.equal(saved.changed, true);
  assert.equal(saved.records.version, 1); assert.equal(saved.records.best[record(0).id].score, 100);
  const stored = f.data.get(key);
  assert.deepEqual(Object.keys(stored).sort(), ['archive', 'best', 'version']);
  assert.equal(stored.version, 2); assert.equal(stored.archive, inspection.rawJSON);
  assert.deepEqual(JSON.parse(stored.archive), original);
  assert.deepEqual(new Map([...f.data].filter(([k]) => k !== key)), untouched);
  assert.equal((await f.store.readExpeditionRecords()).version, 1);
  assert.equal((await f.store.inspectExpeditionRecovery()).status, 'archived');
});

test('extra v1 envelope fields are preserved in the archive even when every best is valid', async () => {
  const original = { version: 1, best: { [record(0).id]: record(100) }, future: 'preserve' };
  const f = fixture(original), inspection = await f.store.inspectExpeditionRecovery();
  assert.equal(inspection.status, 'corrupt'); assert.equal(inspection.invalidCount, 0);
  await f.store.repairExpeditionRecords(inspection.revision);
  assert.deepEqual(JSON.parse(f.data.get(key).archive), original);
});

test('repair with no valid entries retains an exact original archive and an empty active table', async () => {
  const original = { version: 1, best: 'broken' }, f = fixture(original);
  const inspection = await f.store.inspectExpeditionRecovery();
  assert.equal(inspection.validCount, 0); assert.equal(inspection.invalidCount, 1);
  await f.store.repairExpeditionRecords(inspection.revision);
  assert.deepEqual(await f.store.readExpeditionRecords(), { version: 1, best: {} });
  assert.deepEqual(JSON.parse(f.data.get(key).archive), original);
});

test('a repaired record read clears its current warning while preserving historical storage errors', async () => {
  const f = fixture(corrupt());
  assert.equal(f.store.lastExpeditionReadError, null);
  assert.deepEqual(await f.store.readExpeditionRecords(), { version: 1, best: {} });
  assert.match(f.store.lastExpeditionReadError, /corrupt/);
  const historical = f.store.lastError;
  await f.store.repairExpeditionRecords((await f.store.inspectExpeditionRecovery()).revision);
  assert.equal((await f.store.readExpeditionRecords()).best[record(0).id].score, 100);
  assert.equal(f.store.lastExpeditionReadError, null);
  assert.equal(f.store.lastError, historical);
});

test('adapter read failures produce a current record warning and a later healthy read clears it', async () => {
  const f = fixture({ version: 1, best: {} }), read = f.adapter.get;
  f.adapter.get = async () => { throw new Error('Record transport failed'); };
  assert.deepEqual(await f.store.readExpeditionRecords(), { version: 1, best: {} });
  assert.match(f.store.lastExpeditionReadError, /Record transport failed/);
  f.adapter.get = read;
  assert.deepEqual(await f.store.readExpeditionRecords(), { version: 1, best: {} });
  assert.equal(f.store.lastExpeditionReadError, null);
  assert.match(f.store.lastError, /Record transport failed/);
});

test('a failed repair preserves original storage and allows the same inspected repair to retry', async () => {
  const original = corrupt(), f = fixture(original), inspection = await f.store.inspectExpeditionRecovery();
  f.fail();
  await assert.rejects(f.store.repairExpeditionRecords(inspection.revision), /Disk full/);
  assert.deepEqual(f.data.get(key), original); assert.equal(f.writes, 0);
  await f.store.repairExpeditionRecords(inspection.revision);
  assert.equal(f.writes, 1); assert.equal(f.data.get(key).archive, inspection.rawJSON);
});

test('duplicate and cross-window repair confirmations commit exactly one archive', async () => {
  const f = fixture(corrupt()), other = createSaveStore(f.adapter);
  const inspection = await f.store.inspectExpeditionRecovery();
  const results = await Promise.allSettled([
    f.store.repairExpeditionRecords(inspection.revision), other.repairExpeditionRecords(inspection.revision),
  ]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.match(results.find(r => r.status === 'rejected').reason.message, /changed since inspection/);
  assert.equal(f.writes, 1);
  const archived = await other.inspectExpeditionRecovery();
  assert.equal(archived.canRepair, false);
  await assert.rejects(other.repairExpeditionRecords(archived.revision), /do not need repair/);
  assert.equal(f.writes, 1); assert.equal(f.data.get(key).archive, inspection.rawJSON);
});

test('a stale repair preview cannot replace a newer corrupt table or higher best', async () => {
  const f = fixture(corrupt()), inspection = await f.store.inspectExpeditionRecovery();
  const newer = corrupt(); newer.best[record(0).id] = record(200);
  f.data.set(key, newer);
  await assert.rejects(f.store.repairExpeditionRecords(inspection.revision), /changed since inspection/);
  assert.equal(f.data.get(key), newer); assert.equal(f.writes, 0);
});

test('repair followed by a concurrent normal result preserves archive and strongest best', async () => {
  const f = fixture(corrupt()), other = createSaveStore(f.adapter), inspection = await f.store.inspectExpeditionRecovery();
  await Promise.all([f.store.repairExpeditionRecords(inspection.revision), other.recordExpeditionResult(record(300))]);
  assert.equal(f.data.get(key).archive, inspection.rawJSON);
  assert.equal(f.data.get(key).best[record(0).id].score, 300);
  const before = f.writes;
  assert.equal((await other.recordExpeditionResult(record(200))).changed, false);
  assert.equal(f.writes, before); assert.equal(f.data.get(key).archive, inspection.rawJSON);
  await other.recordExpeditionResult(record(400));
  assert.equal(f.data.get(key).best[record(0).id].score, 400);
  assert.equal(f.data.get(key).archive, inspection.rawJSON);
});

test('archive discard rejects a stale best revision; failure preserves archive; explicit retry keeps current best', async () => {
  const f = fixture(corrupt()), other = createSaveStore(f.adapter), first = await f.store.inspectExpeditionRecovery();
  await f.store.repairExpeditionRecords(first.revision);
  const stale = await f.store.inspectExpeditionRecovery();
  await other.recordExpeditionResult(record(500));
  await assert.rejects(f.store.discardExpeditionArchive(stale.revision), /changed since inspection/);
  assert.equal(f.data.get(key).archive, first.rawJSON);
  const current = await f.store.inspectExpeditionRecovery(), original = structuredClone(f.data.get(key));
  assert.equal(current.canDiscardArchive, true); f.fail();
  await assert.rejects(f.store.discardExpeditionArchive(current.revision), /Disk full/);
  assert.deepEqual(f.data.get(key), original);
  const result = await f.store.discardExpeditionArchive(current.revision);
  assert.deepEqual(result.records, { version: 1, best: { [record(0).id]: record(500) } });
  assert.deepEqual(f.data.get(key), result.records);
  await assert.rejects(f.store.discardExpeditionArchive(current.revision), /changed since inspection/);
});

test('unknown formats and damaged v2 envelopes refuse recovery without nesting or replacing archives', async () => {
  for (const original of [
    { version: 3, best: { [record(0).id]: record(100) } }, { best: {} }, [],
    { version: 2, best: { invalid: {} }, archive: '{"version":1,"best":{}}' },
    { version: 2, best: {}, archive: 'broken' },
    { version: 2, best: {}, archive: '{}', extra: true },
  ]) {
    const f = fixture(original), inspection = await f.store.inspectExpeditionRecovery();
    assert.equal(inspection.status, 'unsupported'); assert.equal(inspection.canRepair, false);
    assert.equal(inspection.canDiscardArchive, false);
    await assert.rejects(f.store.repairExpeditionRecords(inspection.revision));
    await assert.rejects(f.store.discardExpeditionArchive(inspection.revision));
    await assert.rejects(f.store.recordExpeditionResult(record(200)));
    assert.equal(f.data.get(key), original); assert.equal(f.writes, 0);
  }
});

test('non-JSON, hidden, accessor, cyclic, deep and oversized data refuse loss-prone recovery', async () => {
  const cyclic = corrupt(); cyclic.self = cyclic;
  const hidden = corrupt(); Object.defineProperty(hidden, 'secret', { value: 1 });
  const accessor = corrupt(); Object.defineProperty(accessor, 'secret', { enumerable: true, get() { throw new Error('Getter must never run'); } });
  let deep = {}; for (let i = 0; i < 66; i++) deep = { child: deep };
  for (const original of [
    { ...corrupt(), invalid: Infinity }, { ...corrupt(), invalid: undefined }, { ...corrupt(), invalid: new Date() },
    { ...corrupt(), invalid: Array(1) }, { ...corrupt(), invalid: { [Symbol('secret')]: 1 } },
    cyclic, hidden, accessor, { ...corrupt(), deep }, { ...corrupt(), large: 'x'.repeat(1024 * 1024 + 1) },
  ]) {
    const f = fixture(original), inspection = await f.store.inspectExpeditionRecovery();
    assert.equal(inspection.status, 'unsupported'); assert.equal(inspection.canRepair, false);
    assert.equal(inspection.revision, null);
    await assert.rejects(f.store.repairExpeditionRecords(inspection.revision));
    assert.equal(f.data.get(key), original); assert.equal(f.writes, 0);
  }
});

test('UTF-8 archive budget accounts for multibyte text and escaped envelope storage', async () => {
  const oversized = fixture({ ...corrupt(), notes: '水'.repeat(90_000) });
  const denied = await oversized.store.inspectExpeditionRecovery();
  assert.equal(denied.status, 'corrupt'); assert.equal(denied.canRepair, false);
  assert.match(denied.reason, /256 KiB/);
  await assert.rejects(oversized.store.repairExpeditionRecords(denied.revision), /256 KiB/);
  assert.equal(oversized.writes, 0);
  // Quotes/backslashes inflate again when the JSON archive is placed in its envelope.
  const f = fixture({ ...corrupt(), notes: '\\"水'.repeat(30_000) });
  const inspection = await f.store.inspectExpeditionRecovery();
  assert.equal(inspection.canRepair, true);
  await f.store.repairExpeditionRecords(inspection.revision);
  await f.store.recordExpeditionResult(record(300));
  const archived = await f.store.inspectExpeditionRecovery();
  assert.equal(archived.status, 'archived'); assert.equal(archived.archiveJSON, inspection.rawJSON);
  assert.equal(archived.records.best[record(0).id].score, 300);
});

test('atomic capability is mandatory even when an adapter exposes an update function', async () => {
  const f = fixture(corrupt(), false), inspection = await f.store.inspectExpeditionRecovery();
  assert.equal(inspection.canRepair, false); assert.match(inspection.reason, /atomic/);
  await assert.rejects(f.store.repairExpeditionRecords(inspection.revision), /atomic/);
  assert.equal(f.writes, 0);
  f.adapter.atomicUpdates = true; // Capabilities are captured when the store is opened.
  await assert.rejects(f.store.repairExpeditionRecords(inspection.revision), /atomic/);
});

test('read failures and unavailable storage cannot masquerade as an empty healthy table', async () => {
  const f = fixture(corrupt()); f.adapter.get = async () => { throw new Error('Read failed'); };
  const inspection = await f.store.inspectExpeditionRecovery();
  assert.equal(inspection.status, 'unavailable'); assert.equal(inspection.revision, null);
  assert.equal(inspection.canRepair, false); assert.match(inspection.reason, /Read failed/);
  const unavailable = await openSaveStore({ indexedDB: undefined, localStorage: undefined });
  assert.equal((await unavailable.inspectExpeditionRecovery()).status, 'unavailable');
});

test('localStorage recovery requires Web Locks and handles failed writes without replacing originals', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const values = new Map(), prefix = 'slimewar-rebuild-v1:', original = JSON.stringify(corrupt());
  let failing = false, locks = 0;
  const local = { getItem: k => values.get(k) ?? null, removeItem: k => values.delete(k),
    setItem(k, value) { if (failing) throw new Error('Quota exceeded'); values.set(k, value); } };
  try {
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} });
    values.set(prefix + key, original);
    const unsafe = await openSaveStore({ indexedDB: undefined, localStorage: local });
    assert.equal((await unsafe.inspectExpeditionRecovery()).canRepair, false);
    await unsafe.close();
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: { request: async (_key, action) => { locks++; return action(); } } } });
    const store = await openSaveStore({ indexedDB: undefined, localStorage: local });
    const inspection = await store.inspectExpeditionRecovery();
    assert.equal(inspection.canRepair, true); failing = true;
    await assert.rejects(store.repairExpeditionRecords(inspection.revision), /Quota exceeded/);
    assert.equal(values.get(prefix + key), original); failing = false;
    await store.repairExpeditionRecords(inspection.revision);
    assert.equal(JSON.parse(values.get(prefix + key)).archive, inspection.rawJSON);
    assert.equal(locks, 2); await store.close();
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'navigator', descriptor);
    else delete globalThis.navigator;
  }
});
