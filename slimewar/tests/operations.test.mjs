import test from 'node:test';
import assert from 'node:assert/strict';
import { createOperationScope } from '../src/operations.js';

function deferred() { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }

test('a confirmation claims synchronously and rapid duplicate activations execute once', async () => {
  const scope = createOperationScope(), token = scope.capture(), pending = deferred();
  let calls = 0;
  const first = token.runOnce('confirm', () => { calls++; return pending.promise; });
  const duplicates = Array.from({ length: 1000 }, () => scope.capture().runOnce('confirm', () => { calls++; }));
  assert.equal(calls, 1);
  assert.ok((await Promise.all(duplicates)).every(result => result.status === 'duplicate'));
  pending.resolve(42); assert.deepEqual(await first, { status: 'completed', value: 42 });
  assert.equal((await token.runOnce('confirm', () => { calls++; })).status, 'duplicate');
  assert.equal(calls, 1); assert.equal(scope.getStats().pending, 0);
});

test('invalidated view tokens cannot dispatch an operation', async () => {
  const scope = createOperationScope(), old = scope.capture(); let called = false;
  scope.invalidate(); assert.equal(old.isCurrent(), false);
  assert.deepEqual(await old.runOnce('load', () => { called = true; }), { status: 'stale' });
  assert.equal(called, false);
  assert.deepEqual(await scope.capture().runOnce('load', () => 1), { status: 'completed', value: 1 });
});

test('a delayed old read cannot replace a newer view when its completion checks currency', async () => {
  const scope = createOperationScope(), read = deferred(); let state = 'initial';
  const old = scope.capture().runOnce('load', async ({ isCurrent }) => {
    const loaded = await read.promise;
    if (isCurrent()) state = loaded;
  });
  scope.invalidate();
  await scope.capture().runOnce('load', () => { state = 'new run'; });
  read.resolve('obsolete save'); assert.deepEqual(await old, { status: 'stale' });
  assert.equal(state, 'new run'); assert.equal(scope.getStats().pending, 0);
});

test('stale errors settle as cancellation and cannot surface in a newer view', async () => {
  const scope = createOperationScope(), pending = deferred();
  const operation = scope.capture().runOnce('delete', () => pending.promise);
  scope.invalidate(); pending.reject(new Error('Old failure'));
  assert.deepEqual(await operation, { status: 'stale' });
  assert.equal(scope.getStats().failed, 0);
});

test('synchronous and asynchronous failures reject while current and require a fresh confirmation to retry', async () => {
  const scope = createOperationScope(), view = scope.capture();
  let promise;
  assert.doesNotThrow(() => { promise = view.runOnce('confirm', () => { throw new Error('Immediate failure'); }); });
  await assert.rejects(promise, /Immediate failure/);
  assert.equal((await view.runOnce('confirm', () => 2)).status, 'duplicate');
  scope.invalidate(); await assert.rejects(scope.capture().runOnce('confirm', async () => { throw new Error('Delayed failure'); }), /Delayed failure/);
  scope.invalidate(); assert.equal((await scope.capture().runOnce('confirm', () => 3)).value, 3);
  assert.equal(scope.getStats().failed, 2); assert.equal(scope.getStats().pending, 0);
});

test('reentrant callbacks cannot reuse a confirmation and separate scopes remain independent', async () => {
  const scope = createOperationScope(), view = scope.capture(), other = createOperationScope(); let nested;
  const result = await view.runOnce('confirm', () => { nested = view.runOnce('confirm', () => assert.fail('Reentrant operation executed')); return 'done'; });
  assert.equal((await nested).status, 'duplicate'); assert.equal(result.value, 'done');
  assert.equal((await other.capture().runOnce('confirm', () => 'independent')).value, 'independent');
});

test('invalidation bounds retained current-view keys and invalid requests do not consume capacity', async () => {
  assert.throws(() => createOperationScope({ maxKeys: 0 }), RangeError);
  const scope = createOperationScope({ maxKeys: 2 }), view = scope.capture();
  await assert.rejects(view.runOnce('', () => {}), TypeError);
  await assert.rejects(view.runOnce('bad action', null), TypeError);
  await view.runOnce('a', () => {}); await view.runOnce('b', () => {});
  await assert.rejects(view.runOnce('c', () => {}), RangeError);
  assert.equal(scope.getStats().activeKeys, 2);
  for (let i = 0; i < 1000; i++) { scope.invalidate(); await scope.capture().runOnce('confirm', () => i); }
  assert.equal(scope.getStats().activeKeys, 1); assert.equal(scope.getStats().pending, 0);
});
