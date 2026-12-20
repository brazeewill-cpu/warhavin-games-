import test from 'node:test';
import assert from 'node:assert/strict';
import { createRenderGate } from '../src/paint.js';

const options = (signature = [1, 'default', null], extra = {}) => ({ signature, ...extra });

test('first paint is required and equal copied signatures settle without redrawing', () => {
  const gate = createRenderGate(), state = {}, signature = [state, 0, 'default'];
  assert.equal(gate.needsDraw(options(signature)), true);
  assert.equal(gate.getStats().draws, 0, 'a decision is not a completed paint');
  gate.commit(options(signature));
  assert.equal(gate.needsDraw(options([state, 0, 'default'])), false);
  signature[1] = 99;
  assert.equal(gate.needsDraw(options([state, 0, 'default'])), false, 'callers cannot mutate the committed array');
  assert.equal(gate.needsDraw(options(signature)), true);
  assert.equal(gate.needsDraw(options([{}, 0, 'default'])), true, 'run identity matters');
  assert.equal(gate.getStats().draws, 1);
});

test('invalidations coalesce into one retained pending paint', () => {
  const gate = createRenderGate(); gate.commit(options());
  assert.equal(gate.invalidate(), true);
  for (let index = 0; index < 9999; index++) assert.equal(gate.invalidate(), false);
  assert.equal(gate.getStats().invalidations, 10000);
  assert.equal(gate.getStats().pending, 1); assert.equal(gate.getStats().maxPending, 1);
  assert.equal(gate.needsDraw(options()), true);
  gate.commit(options());
  assert.equal(gate.getStats().pending, 0); assert.equal(gate.needsDraw(options()), false);
});

test('hidden checks preserve dirty work and the last actually painted signature', () => {
  const gate = createRenderGate(); gate.commit(options([1]));
  for (let index = 0; index < 1000; index++) assert.equal(gate.needsDraw(options([2], { hidden:true, active:true, effects:true })), false);
  assert.equal(gate.getStats().draws, 1);
  assert.equal(gate.needsDraw(options([2])), true, 'hidden observations do not claim to paint the changed world');
  gate.invalidate();assert.equal(gate.needsDraw(options([1], {hidden:true})), false);
  assert.equal(gate.getStats().pending, 1);
  assert.equal(gate.needsDraw(options([1])), true);
  gate.commit(options([1]));assert.equal(gate.needsDraw(options([1])), false);
});

test('active simulation and live effects continue painting with unchanged signatures', () => {
  const gate = createRenderGate();gate.commit(options());
  for (let index = 0; index < 60; index++) {
    assert.equal(gate.needsDraw(options(undefined, {active:true})), true);gate.commit(options());
  }
  assert.equal(gate.needsDraw(options()), false);
  assert.equal(gate.needsDraw(options(undefined, {effects:true})), true);
  gate.commit(options(undefined, {effects:true}));
  assert.equal(gate.needsDraw(options(undefined, {effects:true})), true);
});

test('the last visible effect requires exactly one clearing paint, even across hiding', () => {
  const gate = createRenderGate();gate.commit(options(undefined, {effects:true}));
  assert.equal(gate.needsDraw(options(undefined, {hidden:true})), false);
  assert.equal(gate.getStats().hadEffects, true);
  assert.equal(gate.needsDraw(options()), true);
  assert.equal(gate.needsDraw(options()), true, 'checking twice cannot consume the clearing paint');
  gate.commit(options());
  assert.equal(gate.getStats().hadEffects, false);assert.equal(gate.needsDraw(options()), false);
});

test('a thrown or abandoned paint decision does not lose the redraw', () => {
  const gate = createRenderGate();gate.commit(options([1]));gate.invalidate();
  assert.equal(gate.needsDraw(options([2])), true);
  assert.throws(() => { throw new Error('Injected Canvas failure'); }, /Canvas failure/);
  assert.equal(gate.getStats().draws, 1);assert.equal(gate.getStats().pending, 1);
  assert.equal(gate.needsDraw(options([2])), true);
  gate.commit(options([2]));assert.equal(gate.needsDraw(options([2])), false);
});

test('diagnostics are independent and malformed signatures cannot change committed state', () => {
  const gate = createRenderGate();gate.commit(options([1]));const before=gate.getStats();
  for (const signature of [null, {}, 'world', Array(129).fill(0)]) {
    assert.throws(() => gate.needsDraw({signature}), /at most 128/);
    assert.throws(() => gate.commit({signature}), /at most 128/);
  }
  assert.deepEqual(gate.getStats(), before);
  const stats=gate.getStats();stats.draws=999;stats.pending=999;stats.hadEffects=true;
  assert.deepEqual(gate.getStats(), before);
  assert.equal(gate.needsDraw(options([1])), false);
});

test('primitive equality handles absent fields and NaN without persistent dirtiness', () => {
  const gate=createRenderGate();gate.commit(options([undefined, null, NaN, -0]));
  assert.equal(gate.needsDraw(options([undefined, null, NaN, -0])), false);
  assert.equal(gate.needsDraw(options([undefined, null, NaN, 0])), true);
  assert.equal(gate.needsDraw(options([undefined, null, NaN])), true);
  gate.commit(options(Array(1)));
  assert.equal(gate.needsDraw(options([undefined])), false);
  assert.equal(gate.needsDraw(options([1])), true, 'a previously absent field must not hide a new value');
});
