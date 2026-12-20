import test from 'node:test';
import assert from 'node:assert/strict';
import { addResourceNode, quoteResourceNodeUpgrade, upgradeResourceNode } from '../src/engine.js';
import { createSupplyReport, projectDraftNodeAddition, projectDraftNodeUpgrade } from '../src/supply.js';

function fixture() {
  return {
    phase: 'build', coins: 100, defeatCredits: 0,
    resourceNodes: Array.from({ length: 10 }, (_, index) => ({ id: index + 1, level: 1, output: 10 })),
    towers: [], cheats: { enabled: false, infiniteResources: false },
  };
}
const tower = (type, hp = 100, powered = true) => ({ type, hp, powered });

// These observations describe rates per active second, not a promise about the
// bank after variable repairs, construction, gameplay pauses or numeric limits.
test('fresh supply reports actual bank, nodes and the initial gross rate without mutation', () => {
  const state = fixture(), before = structuredClone(state), report = createSupplyReport(state, 1);
  assert.equal(report.bank, 100); assert.equal(report.nodes, 10); assert.equal(report.credits, 0);
  assert.equal(report.income, 100); assert.equal(report.incomeCapped, false); assert.equal(report.incomeKnown, true);
  assert.equal(report.fixedUpkeep, 0); assert.equal(report.netBeforeRepairs, 100); assert.equal(report.netCapped, false); assert.equal(report.netKnown, true);
  assert.deepEqual(report.selectedNode, { id: 1, level: 1, output: 10 });
  assert.deepEqual(state, before);
});

test('only living barriers and relays impose fixed demand; wards and construction types do not', () => {
  const state = fixture();
  state.towers = ['barrier', 'relay', 'ward', 'bolt', 'foundry', 'terraform', 'barracks', 'medic'].map(type => tower(type));
  const report = createSupplyReport(state, 1);
  assert.equal(report.barriers, 1); assert.equal(report.relays, 1); assert.equal(report.medics, 1);
  assert.equal(report.fixedUpkeep, 22); assert.equal(report.netBeforeRepairs, 78);
});

test('dead support contributes no fixed demand, outages or unknown status while damaged living support still does', () => {
  const state = fixture();state.towers = [tower('barrier', 0, false), tower('relay', 0, undefined), tower('medic', 0), tower('barrier', 1, false), tower('relay', 1, false)];
  const report = createSupplyReport(state, 1);
  assert.equal(report.barriers, 1); assert.equal(report.relays, 1); assert.equal(report.medics, 0);
  assert.equal(report.fixedUpkeep, 22); assert.equal(report.outages, 2); assert.equal(report.unknownSupply, 0);
});

test('strict stored false flags are outages; missing legacy flags remain explicitly unknown', () => {
  const state = fixture();state.towers = [tower('barrier', 100, false), tower('relay', 100, false), { type: 'barrier', hp: 100 }, tower('relay', 100, null), tower('barrier', 100, true)];
  const report = createSupplyReport(state, 1);
  assert.equal(report.barrierOutages, 1); assert.equal(report.relayOutages, 1); assert.equal(report.outages, 2); assert.equal(report.unknownSupply, 2);
  assert.equal(report.fixedUpkeep, 54); assert.match(report.lastSupplyCheck, /construction or the last active update/);
});

test('negative, balanced and positive production subtract the full fixed demand', () => {
  for (const [output, expected] of [[10, -12], [22, 0], [23, 1]]) {
    const state = fixture();state.resourceNodes = [{ id: 1, level: 1, output }];state.towers = [tower('barrier'), tower('relay')];
    const report = createSupplyReport(state, 1);assert.equal(report.netBeforeRepairs, expected);assert.equal(report.netCapped, false);
  }
});

test('a staged defense compares the exact next node output without spending a credit', () => {
  const state = fixture();
  state.towers = Array.from({ length: 8 }, () => tower('relay'));
  const before = structuredClone(state);
  const report = createSupplyReport(state, 1);
  assert.equal(report.quote.affordable, false);
  assert.deepEqual(projectDraftNodeUpgrade(report, 10), { before: -6, after: -4 });
  assert.deepEqual(state, before);
  state.defeatCredits = 1;
  assert.equal(upgradeResourceNode(state, 1).ok, true);
  assert.equal(createSupplyReport(state, 1).netBeforeRepairs - 10, -4);
  assert.equal(state.defeatCredits, 0);
  assert.equal(state.coins, before.coins);
});

test('a staged defense reports unavailable upgrade balances for invalid demand or production', () => {
  const state = fixture();
  const report = createSupplyReport(state, 1);
  for (const upkeep of [0, -1, NaN, Infinity]) assert.equal(projectDraftNodeUpgrade(report, upkeep), null);
  assert.equal(projectDraftNodeUpgrade({ ...report, fixedUpkeep: Number.MAX_VALUE }, Number.MAX_VALUE), null);
  assert.equal(projectDraftNodeUpgrade(createSupplyReport(state, 11), 10), null);
  state.resourceNodes[0].level = Number.MAX_SAFE_INTEGER;
  assert.equal(projectDraftNodeUpgrade(createSupplyReport(state, 1), 10), null);
  state.resourceNodes[0].output = Number.MAX_VALUE;
  state.resourceNodes[1].output = Number.MAX_VALUE;
  assert.equal(projectDraftNodeUpgrade(createSupplyReport(state, 2), 10), null);
});

test('a staged defense compares adding a node and using the selected upgrade without spending', () => {
  const state = fixture();
  state.towers = Array.from({ length: 8 }, () => tower('relay'));
  state.nextResourceNodeId = 11;
  const before = structuredClone(state);
  const report = createSupplyReport(state, 1);
  assert.deepEqual(projectDraftNodeUpgrade(report, 10), { before: -6, after: -4 });
  assert.deepEqual(projectDraftNodeAddition(report, 10), { before: -6, after: 4 });
  assert.deepEqual(projectDraftNodeAddition(createSupplyReport(state, 99), 10), { before: -6, after: 4 });
  assert.deepEqual(state, before);
  state.defeatCredits = 1;
  assert.equal(addResourceNode(state).ok, true);
  assert.equal(createSupplyReport(state, 1).netBeforeRepairs - 10, 4);
  assert.equal(state.coins, before.coins);
  assert.equal(state.defeatCredits, 0);
});

test('extra-node forecasts stay unavailable for capped or unknown production', () => {
  const state = fixture();
  state.resourceNodes[0].output = state.resourceNodes[1].output = Number.MAX_VALUE;
  assert.equal(projectDraftNodeAddition(createSupplyReport(state, 1), 10), null);
  state.resourceNodes[0].output = NaN;
  assert.equal(projectDraftNodeAddition(createSupplyReport(state, 1), 10), null);
});

test('outages do not remove the points needed to supply those defenses', () => {
  const state = fixture();state.towers = [tower('barrier', 100, false), tower('relay', 100, false)];
  const report = createSupplyReport(state, 1);
  assert.equal(report.outages, 2); assert.equal(report.fixedUpkeep, 22); assert.equal(report.netBeforeRepairs, 78);
});

test('mender demand remains variable instead of inventing a fixed drain or runout forecast', () => {
  const state = fixture();state.towers = Array.from({ length: 20 }, () => tower('medic', 50));
  const report = createSupplyReport(state, 1);
  assert.equal(report.medics, 20); assert.equal(report.fixedUpkeep, 0); assert.equal(report.netBeforeRepairs, 100);
  assert.match(report.repairNote, /0\.4 points per HP actually restored/);
  assert.equal(Object.hasOwn(report, 'runoutSeconds'), false);
});

test('build and wave snapshots retain the same rates rather than simulating elapsed time', () => {
  const state = fixture(), build = createSupplyReport(state, 1);state.phase = 'wave';
  const defending = createSupplyReport(state, 1);
  assert.equal(defending.income, build.income); assert.equal(defending.fixedUpkeep, build.fixedUpkeep); assert.equal(defending.bank, build.bank);
  assert.equal(state.coins, 100);
});

test('an overflowing positive aggregate is a finite copied lower bound, not Infinity or a changed bank', () => {
  const state = fixture();state.resourceNodes = [{ id: 1, level: 1, output: Number.MAX_VALUE }, { id: 2, level: 1, output: Number.MAX_VALUE }];state.towers = [tower('relay')];
  const before = structuredClone(state), report = createSupplyReport(state, 1);
  assert.equal(report.incomeKnown, true); assert.equal(report.incomeCapped, true); assert.equal(report.income, Number.MAX_VALUE);
  assert.equal(report.netKnown, true); assert.equal(report.netCapped, true); assert.equal(report.netBeforeRepairs, Number.MAX_VALUE - 12);
  assert.equal(report.quote.ok, false); assert.equal(report.quote.productionLimited, true);
  assert.deepEqual(state, before); assert.ok(!JSON.stringify(report).includes('Infinity'));
});

test('an exact finite maximum is distinct from an aggregate that exceeds it', () => {
  const state = fixture();state.resourceNodes = [{ id: 1, level: 1, output: Number.MAX_VALUE }];
  const report = createSupplyReport(state, 1);
  assert.equal(report.income, Number.MAX_VALUE); assert.equal(report.incomeCapped, false); assert.equal(report.netCapped, false); assert.equal(report.netKnown, true);
});

test('unsupported nonfinite income is unknown rather than a false positive lower bound', () => {
  for (const output of [NaN, -Infinity]) {
    const state = fixture();state.resourceNodes = [{ id: 1, level: 1, output }];
    const report = createSupplyReport(state, 1);
    assert.equal(report.incomeKnown, false); assert.equal(report.income, null); assert.equal(report.incomeCapped, false);
    assert.equal(report.netKnown, false); assert.equal(report.netBeforeRepairs, null); assert.equal(report.netCapped, false);
  }
});

test('zero-credit selected-node previews match the authoritative quote without claiming affordability', () => {
  const state = fixture(), report = createSupplyReport(state, 3);
  assert.deepEqual(report.quote, quoteResourceNodeUpgrade(state, 3));
  assert.equal(report.quote.ok, false); assert.equal(report.quote.affordable, false);
  assert.equal(report.quote.currentOutput, 10); assert.equal(report.quote.nextOutput, 12); assert.equal(report.quote.nextIncome, 102); assert.equal(report.quote.creditCost, 1);
});

test('a credited quote previews the exact upgrade and the next report observes that result', () => {
  const state = fixture();state.defeatCredits = 1;const report = createSupplyReport(state, 4), before = structuredClone(state);
  assert.deepEqual(report.quote, quoteResourceNodeUpgrade(state, 4));assert.equal(report.quote.ok, true);assert.deepEqual(state, before);
  const upgraded = upgradeResourceNode(state, 4);assert.equal(upgraded.ok, true);assert.equal(upgraded.node.output, report.quote.nextOutput);
  const after = createSupplyReport(state, 4);assert.equal(after.income, report.quote.nextIncome);assert.equal(after.selectedNode.output, 12);assert.equal(after.credits, 0);
});

test('missing selections stay unavailable and all returned objects are independent copies', () => {
  const state = fixture(), before = structuredClone(state), first = createSupplyReport(state, 1), second = createSupplyReport(state, 1), missing = createSupplyReport(state, 999);
  assert.equal(missing.selectedNode, null);assert.equal(missing.quote.ok, false);
  first.selectedNode.output = 0;first.quote.nextOutput = 0;first.quote.ok = true;
  assert.notEqual(first.selectedNode, second.selectedNode);assert.notEqual(first.quote, second.quote);
  assert.equal(second.selectedNode.output, 10);assert.equal(second.quote.nextOutput, 12);assert.deepEqual(state, before);
});

test('large reports remain bounded and never read the battlefield or soldier collection', () => {
  const state = fixture();state.resourceNodes = Array.from({ length: 10_000 }, (_, i) => ({ id: i + 1, level: 1, output: 10 }));
  state.towers = Array.from({ length: 10_000 }, (_, i) => tower(i % 2 ? 'barrier' : 'relay', 100, i % 3 ? true : false));
  Object.defineProperty(state, 'tiles', { get() { throw Error('Supply reports must not read map tiles'); } });
  Object.defineProperty(state, 'soldiers', { get() { throw Error('Supply reports must not read soldiers'); } });
  const report = createSupplyReport(state, 10_000);
  assert.equal(report.nodes, 10_000);assert.equal(report.fixedUpkeep, 110_000);assert.equal(report.netBeforeRepairs, -10_000);
  assert.equal(report.selectedNode.id, 10_000);assert.ok(JSON.stringify(report).length < 2000);assert.equal(Object.values(report).some(Array.isArray), false);
});

test('unlimited resources is reported only while the actual cheat mode is enabled', () => {
  for (const enabled of [false, true]) for (const infiniteResources of [false, true]) {
    const state = fixture();state.cheats = { enabled, infiniteResources };const before = structuredClone(state), report = createSupplyReport(state, 1);
    assert.equal(report.unlimitedResources, enabled && infiniteResources);assert.equal(report.income, 100);assert.equal(report.fixedUpkeep, 0);assert.deepEqual(state, before);
  }
});
