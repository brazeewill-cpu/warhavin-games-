import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createBattleDebrief } from '../src/debrief.js';
import { createLevel, createExpedition, endExpedition, getCoverage, getResourceIncome, placeTower, startWave, tick } from '../src/engine.js';
import { createCustomExpedition, ENDLESS_EXPEDITIONS } from '../src/expeditions.js';
import { decodeState } from '../src/storage.js';
import { restoreState } from '../src/validate.js';

const fixture = () => ({
  mode: 'campaign', level: 1, mission: { title: 'First Watch' }, phase: 'won', elapsed: 32.25, wave: 2, seed: 0,
  core: { hp: 913.5, maxHp: 1000 }, flood: { hp: 300, maxHp: 1000 },
  tiles: [{ terrain: 'grass', slime: 1 }, { terrain: 'grass', slime: 0 }, { terrain: 'water', slime: 2 }, { terrain: 'rock', slime: 3 }],
  towers: [{ hp: 100, maxHp: 100 }, { hp: 25, maxHp: 500 }, { hp: 0, maxHp: 150 }, { hp: -1, maxHp: 100 }],
  soldiers: [{ alive: true, deployed: true }, { alive: false, deployed: false }, { alive: false, deployed: true }],
  coins: 254.5, resourceNodes: [{ output: 12 }, { output: 0 }, { output: 2.5 }], defeatCredits: 4, kills: 23, cleared: 6,
  objective: { type: 'capture', holdTime: 30, holdRequired: 30, captured: true, contested: false },
  cheats: { enabled: false, invincible: false, infiniteResources: false, freezeFlood: false, instantBuild: false },
});
const quiet = state => {
  for (const tile of state.tiles) tile.slime = 0;
  state.cheats.enabled = state.cheats.freezeFlood = true;
  state.coins = 1000;
  return state;
};
function freeze(value) {
  if (!value || typeof value !== 'object') return value;
  for (const child of Object.values(value)) freeze(child);
  return Object.freeze(value);
}

test('active and absent runs have no debrief and do not inspect map or army', () => {
  assert.equal(createBattleDebrief(null), null); assert.equal(createBattleDebrief(undefined), null);
  for (const phase of ['build', 'wave', 'paused', undefined]) {
    const state = { phase };
    for (const key of ['tiles', 'towers', 'soldiers', 'resourceNodes']) Object.defineProperty(state, key, { get() { throw Error('Active runs must not be scanned'); } });
    assert.equal(createBattleDebrief(state), null);
  }
});

test('terminal reports copy current facts and use the authoritative coverage and gross income', () => {
  const state = fixture(), before = structuredClone(state), report = createBattleDebrief(freeze(state));
  assert.equal(report.mode, 'campaign'); assert.equal(report.level, 1); assert.equal(report.title, 'First Watch');
  assert.equal(report.outcome, 'won'); assert.equal(report.outcomeLabel, 'Victory'); assert.equal(report.elapsed, 32.25); assert.equal(report.wave, 2);
  assert.deepEqual(report.home, { hp: 913.5, maxHp: 1000 }); assert.deepEqual(report.source, { hp: 300, maxHp: 1000 });
  assert.equal(report.coverage, getCoverage(state)); assert.equal(report.coverage, 50);
  assert.deepEqual(report.defenses, { alive: 2, damaged: 1 }); assert.deepEqual(report.soldiers, { alive: 1, deploying: 1, respawning: 1 });
  assert.deepEqual(report.resources, { bank: 254.5, nodes: 3, income: getResourceIncome(state), incomeCapped: false, credits: 4 });
  assert.deepEqual(report.defeats, { kills: 23, cleared: 6 });
  assert.deepEqual(report.objective, { type: 'capture', holdTime: 30, holdRequired: 30, captured: true, contested: false, endless: false });
  assert.deepEqual(state, before);
});

test('a real source victory reports its recorded condition and final remaining source health', () => {
  const state = quiet(createLevel(2)); state.flood.hp = 1;
  assert.ok(placeTower(state, 'bolt', 10, 0).ok); startWave(state); tick(state, .1);
  assert.equal(state.phase, 'won'); assert.equal(state.winReason, 'source');
  const before = structuredClone(state), report = createBattleDebrief(state);
  assert.equal(report.cause, 'The Flood central node was destroyed.'); assert.equal(report.source.hp, 0);
  assert.equal(report.objective.type, 'destroy'); assert.deepEqual(state, before);
});

test('a real capture victory retains the completed fixed hold without inferring source destruction', () => {
  const state = quiet(createLevel(1)); assert.ok(placeTower(state, 'bolt', 5, 5).ok);
  startWave(state); tick(state, 30); assert.equal(state.winReason, 'capture');
  const report = createBattleDebrief(state);
  assert.equal(report.cause, 'The neutral node was held for the required time.');
  assert.deepEqual(report.objective, { type: 'capture', holdTime: 30, holdRequired: 30, captured: true, contested: false, endless: false });
  assert.equal(report.source.hp, 1000);
});

test('a real timed survival victory reports survival rather than capture', () => {
  const state = quiet(createExpedition(createCustomExpedition({ durationSeconds: 30 })));
  startWave(state); tick(state, 30); assert.equal(state.winReason, 'survival');
  const report = createBattleDebrief(state);
  assert.equal(report.cause, 'The survival objective was completed.'); assert.equal(report.objective.type, 'survive');
  assert.equal(report.objective.holdTime, 30); assert.equal(report.objective.endless, false);
});

test('unknown victory reasons and OPENROAD-style wins never fabricate a completion condition', () => {
  for (const winReason of [undefined, null, '', 'OPENROAD', 'toString', 'constructor', '<img src=x onerror=alert(1)>']) {
    const state = fixture(); state.winReason = winReason; state.flood.hp = 0; state.usedCheats = true;
    const report = createBattleDebrief(state);
    assert.equal(report.cause, 'Victory recorded; the completion condition was not recorded.');
    assert.equal(report.causeTruncated, false); assert.equal(report.cheats.historyRecorded, true);
  }
});

test('actual home and coverage defeats retain their recorded loss reasons', () => {
  for (const condition of ['home', 'coverage']) {
    const state = createLevel(2); startWave(state);
    if (condition === 'home') state.core.hp = 0;
    else for (const tile of state.tiles) if (tile.terrain === 'grass') tile.slime = 1;
    tick(state, .1); assert.equal(state.phase, 'lost');
    const report = createBattleDebrief(state);
    assert.equal(report.outcomeLabel, 'Defeat'); assert.equal(report.cause, state.lossReason);
  }
});

test('missing legacy loss reasons remain explicitly unknown even when current conditions suggest a cause', () => {
  for (const lossReason of [undefined, null, '', '   ', { text: 'untrusted object' }]) {
    const state = fixture(); state.phase = 'lost'; state.lossReason = lossReason; state.core.hp = 0;
    const report = createBattleDebrief(state);
    assert.equal(report.cause, 'Defeat recorded; the cause was not recorded.'); assert.equal(report.outcomeLabel, 'Defeat');
  }
});

test('explicit expedition retirement is an ended expedition and retains the endless objective', () => {
  const state = createExpedition(ENDLESS_EXPEDITIONS[0]); assert.ok(endExpedition(state).ok);
  const report = createBattleDebrief(state);
  assert.equal(report.outcome, 'lost'); assert.equal(report.outcomeLabel, 'Expedition ended');
  assert.equal(report.cause, 'The commander ended this expedition.'); assert.equal(report.objective.endless, true);
  assert.equal(report.title, state.expedition.title);
  state.mode = 'campaign'; assert.equal(createBattleDebrief(state).outcomeLabel, 'Defeat');
});

test('genuine 0.4 saves retain legacy facts without inventing mission metadata or an unknown win condition', async () => {
  const legacy = JSON.parse(await readFile(new URL('./fixtures/legacy-0.4.json', import.meta.url), 'utf8'));
  const state = restoreState(decodeState(legacy.snapshot)); assert.ok(state); state.phase = 'won';
  const before = structuredClone(state), report = createBattleDebrief(state);
  assert.equal(report.title, 'Level 42'); assert.equal(report.seed, 73491);
  assert.equal(report.cause, 'Victory recorded; the completion condition was not recorded.');
  assert.equal(report.resources.bank, legacy.expected.coins); assert.equal(report.elapsed, legacy.expected.elapsed);
  assert.equal(report.defenses.alive, legacy.expected.towers);
  assert.equal(report.soldiers.alive + report.soldiers.deploying + report.soldiers.respawning, legacy.expected.soldiers);
  assert.equal(report.cheats.historyRecorded, false); assert.deepEqual(state, before); assert.equal(state.mission, undefined);
});

test('zero and maximum uint32 seeds are known while missing, coerced and invalid legacy seeds remain unknown', () => {
  for (const seed of [0, 42, 73491, 0xffffffff]) {
    const state = fixture(); state.seed = seed; assert.equal(createBattleDebrief(state).seed, seed);
  }
  for (const seed of [undefined, null, '', '42', NaN, Infinity, -Infinity, -1, .5, 0x100000000, {}]) {
    const state = fixture(); state.seed = seed; assert.equal(createBattleDebrief(state).seed, null);
  }
});

test('cheat history and current enabled effects are separate observations with no invented clean-run claim', () => {
  for (const usedCheats of [undefined, false, true]) for (const enabled of [false, true]) {
    const state = fixture(); state.usedCheats = usedCheats;
    state.cheats = { enabled, invincible: true, infiniteResources: true, freezeFlood: true, instantBuild: true, '<img>': true };
    const report = createBattleDebrief(state);
    assert.equal(report.cheats.historyRecorded, usedCheats === true); assert.equal(report.cheats.enabled, enabled);
    assert.deepEqual(report.cheats.effects, enabled ? ['Invincible defenders', 'Unlimited resources', 'Frozen Flood', 'Instant initial soldier deployment'] : []);
    assert.doesNotMatch(JSON.stringify(report.cheats), /clean|no cheats|score|eligible/i);
  }
});

test('cheat effects require their actual enabled flags rather than any truthy value or history', () => {
  const state = fixture(); state.usedCheats = true;
  state.cheats = { enabled: true, invincible: false, infiniteResources: true, freezeFlood: 'true', instantBuild: 1 };
  assert.deepEqual(createBattleDebrief(state).cheats.effects, ['Unlimited resources']);
  state.cheats.enabled = false; assert.deepEqual(createBattleDebrief(state).cheats.effects, []);
});

test('reports have independent nested objects and cannot mutate or retain the underlying battle', () => {
  const state = fixture(), before = structuredClone(state), first = createBattleDebrief(state), second = createBattleDebrief(state);
  first.home.hp = 0; first.source.hp = 0; first.defenses.alive = 100; first.soldiers.alive = 100;
  first.resources.bank = 0; first.defeats.kills = 0; first.objective.holdTime = 0; first.cheats.effects.push('invented');
  assert.deepEqual(state, before); assert.deepEqual(second, createBattleDebrief(state));
  state.coins = 999; state.core.hp = 1; state.objective.holdTime = 2;
  assert.equal(second.resources.bank, 254.5); assert.equal(second.home.hp, 913.5); assert.equal(second.objective.holdTime, 30);
});

test('overflowing positive income is a finite lower bound and unsupported nonfinite income stays unknown', () => {
  for (const [outputs, income, incomeCapped] of [
    [[Number.MAX_VALUE], Number.MAX_VALUE, false],
    [[Number.MAX_VALUE, Number.MAX_VALUE], Number.MAX_VALUE, true],
    [[NaN], null, false], [[-Infinity], null, false],
  ]) {
    const state = fixture(); state.resourceNodes = outputs.map(output => ({ output })); const before = structuredClone(state);
    const report = createBattleDebrief(state);
    assert.equal(report.resources.income, income); assert.equal(report.resources.incomeCapped, incomeCapped);
    assert.deepEqual(state, before); assert.doesNotMatch(JSON.stringify(report), /Infinity|NaN/);
  }
});

test('bounded plain text preserves short facts and marks truncated titles and stored reasons', () => {
  const state = fixture(); state.phase = 'lost';
  state.mission.title = '<img src=x onerror=alert(1)>'; state.lossReason = '<script>bad()</script>';
  let report = createBattleDebrief(state);
  assert.equal(report.title, state.mission.title); assert.equal(report.cause, state.lossReason);
  assert.equal(report.titleTruncated, false); assert.equal(report.causeTruncated, false);
  state.mission.title = 'a'.repeat(5000); state.lossReason = 'b'.repeat(5000); report = createBattleDebrief(state);
  assert.equal(report.title.length, 200); assert.equal(report.cause.length, 200);
  assert.equal(report.titleTruncated, true); assert.equal(report.causeTruncated, true);
  assert.ok(report.title.endsWith('…')); assert.ok(report.cause.endsWith('…'));
});

test('a large army and economy still produce a fixed-size report without rows or invented historical statistics', () => {
  const state = fixture(); state.phase = 'lost'; state.mission.title = '\u0000'.repeat(5000); state.lossReason = '\u0000'.repeat(5000);
  state.towers = Array.from({ length: 50_000 }, (_, i) => ({ hp: i % 2 ? 50 : 100, maxHp: 100 }));
  state.soldiers = Array.from({ length: 90_000 }, (_, i) => ({ alive: i % 3 === 0, deployed: i % 3 !== 1 }));
  state.resourceNodes = Array.from({ length: 10_000 }, () => ({ output: 10 }));
  state.tiles = Array.from({ length: 20_000 }, (_, i) => ({ terrain: 'grass', slime: i % 2 }));
  const report = createBattleDebrief(state);
  assert.deepEqual(report.defenses, { alive: 50_000, damaged: 25_000 });
  assert.deepEqual(report.soldiers, { alive: 30_000, deploying: 30_000, respawning: 30_000 });
  assert.equal(report.resources.nodes, 10_000); assert.equal(report.resources.income, 100_000); assert.equal(report.coverage, 50);
  const json = JSON.stringify(report); assert.ok(Buffer.byteLength(json) < 4000);
  assert.doesNotMatch(json, /peak|spent|destroyedDefenses|deadDefenses|generatedIncome|score|history\s*:/i);
  assert.equal(Object.hasOwn(report, 'towers'), false); assert.equal(Array.isArray(report.soldiers), false);
});
