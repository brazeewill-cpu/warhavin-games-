import test from 'node:test';
import assert from 'node:assert/strict';
import { createLevel, startWave, quoteResourceNodeUpgrade, upgradeResourceNode, getResourceIncome, validateState } from '../src/engine.js';
import { restoreState } from '../src/validate.js';

const generic = 'Select a node and earn an upgrade credit.';
const creditError = 'The upgrade credit counter is invalid. Reload a valid checkpoint.';
const limitError = 'This upgrade would exceed the maximum resource production.';
const levelError = 'This resource node cannot advance to another level.';
function unchanged(state, id) {
  const before = structuredClone(state), quote = quoteResourceNodeUpgrade(state, id);
  assert.deepEqual(state, before, 'quoting does not mutate any part of the battle');
  return quote;
}
function refused(state, id, reason) {
  const before = structuredClone(state), quote = unchanged(state, id), result = upgradeResourceNode(state, id);
  assert.equal(quote.ok, false); assert.equal(quote.reason, reason);
  assert.deepEqual(result, { ok:false, reason }); assert.deepEqual(state, before);
  return quote;
}

test('a zero-credit checkpoint previews the exact next output and aggregate without spending', () => {
  const state = createLevel(2), quote = unchanged(state, 1);
  assert.deepEqual(quote, { ok:false, id:1, creditCost:1, currentOutput:10, nextOutput:12,
    currentIncome:100, nextIncome:102, affordable:false, productionLimited:false, reason:generic });
  quote.currentOutput = 900; quote.nextIncome = -1;
  assert.equal(state.resourceNodes[0].output, 10); assert.equal(getResourceIncome(state), 100);
  assert.equal(state.defeatCredits, 0);
});

test('build and active-wave actions consume the same authoritative proposal and one credit', () => {
  for (const wave of [false, true]) {
    const state = createLevel(2); state.defeatCredits = 2;
    if (wave) assert.equal(startWave(state).ok, true);
    const quote = unchanged(state, 7), beforeBank = state.coins;
    assert.equal(quote.ok, true); assert.equal(quote.affordable, true); assert.equal('reason' in quote, false);
    const result = upgradeResourceNode(state, 7);
    assert.equal(result.ok, true); assert.equal(result.node.id, 7);
    assert.equal(result.node.output, quote.nextOutput); assert.equal(result.node.level, 2);
    assert.equal(getResourceIncome(state), quote.nextIncome); assert.equal(state.defeatCredits, 1);
    assert.equal(state.coins, beforeBank); assert.equal(validateState(state), true);
  }
});

test('quotes keep selected-node floating arithmetic and account for every other node', () => {
  const state = createLevel(2); state.defeatCredits = 1;
  state.resourceNodes[4].output = 12.5; state.resourceNodes[9].output = 2.25;
  const quote = unchanged(state, 5);
  assert.equal(quote.currentOutput, 12.5); assert.equal(quote.nextOutput, 15);
  assert.equal(quote.currentIncome, 94.75); assert.equal(quote.nextIncome, 97.25);
  assert.equal(upgradeResourceNode(state, 5).ok, true);
  assert.equal(state.resourceNodes[4].output, 15); assert.equal(getResourceIncome(state), 97.25);
});

test('an earlier quote cannot spend a credit after another action consumes it', () => {
  const state = createLevel(2); state.defeatCredits = 1;
  const earlier = unchanged(state, 1); assert.equal(earlier.ok, true);
  assert.equal(upgradeResourceNode(state, 2).ok, true);
  const refusedNow = refused(state, 1, generic);
  assert.equal(refusedNow.currentOutput, 10); assert.equal(refusedNow.nextOutput, 12);
  assert.equal(refusedNow.currentIncome, 102); assert.equal(refusedNow.nextIncome, 104);
  assert.equal(earlier.nextIncome, 102, 'the old quote is a copied observation');
});

test('legacy node levels without a valid successor remain readable and cannot spend an upgrade credit', () => {
  for (const level of [0, -1, 1.5, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER + 1]) {
    const saved = createLevel(2);
    saved.defeatCredits = 1;
    saved.resourceNodes[0].level = level;
    const state = restoreState(saved);
    assert.ok(state);
    const quote = refused(state, 1, levelError);
    assert.equal(quote.currentOutput, 10);
    assert.equal(quote.currentIncome, 100);
    assert.equal(quote.nextOutput, null);
    assert.equal(quote.nextIncome, null);
    assert.equal(quote.productionLimited, false);
  }
});

test('a node can take its last representable upgrade and keeps the next credit when exhausted', () => {
  const state = createLevel(2);
  state.defeatCredits = 2;
  state.resourceNodes[0].level = Number.MAX_SAFE_INTEGER - 1;
  const beforeBank = state.coins;
  const quote = unchanged(state, 1);
  assert.equal(quote.ok, true);
  assert.equal(quote.nextIncome, 102);
  const result = upgradeResourceNode(state, 1);
  assert.equal(result.ok, true);
  assert.equal(result.node.level, Number.MAX_SAFE_INTEGER);
  assert.equal(result.node.output, quote.nextOutput);
  assert.equal(state.coins, beforeBank);
  assert.equal(state.defeatCredits, 1);
  assert.equal(validateState(state), true);
  refused(state, 1, levelError);
});

test('missing and nonnumeric node identifiers remain unavailable without coercion', () => {
  const state = createLevel(2); state.defeatCredits = 1;
  for (const id of [999, '1', undefined, null, NaN, Infinity]) {
    const quote = refused(state, id, generic);
    assert.equal(quote.currentOutput, null); assert.equal(quote.nextOutput, null);
    assert.equal(quote.currentIncome, 100); assert.equal(quote.nextIncome, null);
    assert.equal(quote.affordable, true); assert.equal(quote.productionLimited, false);
    assert.equal(quote.id, id === 999 ? 999 : null);
  }
});

test('invalid credit counters retain diagnostic precedence before node access or phase checks', () => {
  for (const credit of [undefined, null, NaN, Infinity, -1, .5, Number.MAX_SAFE_INTEGER + 1]) {
    const state = createLevel(2); state.phase = 'lost'; state.defeatCredits = credit; state.resourceNodes = null;
    const quote = refused(state, 1, creditError);
    assert.equal(quote.currentOutput, null); assert.equal(quote.currentIncome, null);
    assert.equal(quote.affordable, false);
  }
});

test('phase and credit failures still precede a production limit while preserving the preview', () => {
  for (const config of [{phase:'won',credits:1},{phase:'lost',credits:1},{phase:'wave',credits:0}]) {
    const state = createLevel(2); state.phase = config.phase; state.defeatCredits = config.credits;
    state.resourceNodes[0].output = Number.MAX_VALUE;
    const quote = refused(state, 1, generic);
    assert.equal(quote.currentOutput, Number.MAX_VALUE); assert.equal(quote.nextOutput, null);
    assert.equal(quote.productionLimited, true);
  }
});

test('an unrepresentable next node output refuses atomically and serializes without Infinity', () => {
  const state = createLevel(2); state.defeatCredits = 1; state.resourceNodes[0].output = Number.MAX_VALUE;
  assert.equal(validateState(state), true);
  const quote = refused(state, 1, limitError);
  assert.equal(quote.currentIncome, Number.MAX_VALUE); assert.equal(quote.nextOutput, null);
  assert.equal(quote.nextIncome, null); assert.equal(quote.productionLimited, true);
  assert.deepEqual(JSON.parse(JSON.stringify(quote)), quote);
});

test('aggregate overflow refuses even when the selected next output remains finite', () => {
  const state = createLevel(2); state.defeatCredits = 1;
  for (const node of state.resourceNodes) node.output = Number.MAX_VALUE / 10;
  assert.equal(validateState(state), true); assert.ok(Number.isFinite(getResourceIncome(state)));
  const quote = refused(state, 1, limitError);
  assert.equal(quote.nextOutput, state.resourceNodes[0].output * 1.2);
  assert.equal(quote.nextIncome, null); assert.equal(quote.productionLimited, true);
});

test('an already overflowing imported aggregate is reported explicitly without capping game data', () => {
  const state = createLevel(2); state.defeatCredits = 1;
  for (const node of state.resourceNodes) node.output = Number.MAX_VALUE;
  state.resourceNodes[0].output = 0;
  assert.equal(validateState(state), true); assert.equal(getResourceIncome(state), Infinity);
  const quote = refused(state, 1, limitError);
  assert.equal(quote.currentIncome, null); assert.equal(quote.currentOutput, 0); assert.equal(quote.nextOutput, 0);
  assert.equal(quote.nextIncome, null); assert.deepEqual(JSON.parse(JSON.stringify(quote)), quote);
  assert.equal(getResourceIncome(state), Infinity);
});


test('a thousand denied upgrade actions do not traverse ten thousand resource nodes', () => {
  const state = createLevel(2);
  const nodes = Array.from({ length:10_000 }, (_, index) => ({ id:index + 1, level:1, output:10 }));
  let indexedReads = 0;
  state.resourceNodes = new Proxy(nodes, {
    get(target, key, receiver) {
      if (typeof key === 'string' && /^(0|[1-9][0-9]*)$/.test(key)) indexedReads++;
      return Reflect.get(target, key, receiver);
    },
  });
  state.nextResourceNodeId = 10_001;
  assert.equal(validateState(state), true);
  for (const [phase, credits] of [['build',0],['wave',0],['won',1],['lost',1]]) {
    state.phase = phase; state.defeatCredits = credits;
    const before = JSON.stringify(state); indexedReads = 0;
    for (let index = 0; index < 1000; index++) {
      assert.deepEqual(upgradeResourceNode(state, 9999), { ok:false, reason:generic });
    }
    assert.equal(indexedReads, 0, `${phase}/${credits}: rejected actions do not visit node entries`);
    assert.equal(JSON.stringify(state), before, 'the whole battle remains unchanged');
  }
  state.phase = 'build'; state.defeatCredits = 0;
  const before = JSON.stringify(state); indexedReads = 0;
  const preview = quoteResourceNodeUpgrade(state, 9999);
  assert.ok(indexedReads > 0, 'an explicit rich preview still inspects production');
  assert.equal(preview.ok, false); assert.equal(preview.currentOutput, 10); assert.equal(preview.nextOutput, 12);
  assert.equal(preview.currentIncome, 100_000); assert.equal(preview.nextIncome, 100_002);
  assert.equal(JSON.stringify(state), before);
});
