import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyTerrainEdit, craftBarrierCharge, createLevel, deployBarrierCharge, getPulseCooldown, placeTower,
  quoteTerrainEdit, quoteTowerUpgrade, sellTower, setBarracksRally, setTargetPriority, startWave, tick, upgradeTower, usePurge,
} from '../src/engine.js';
import { createTrainingReport } from '../src/training.js';
import { decodeState, encodeState } from '../src/storage.js';
import { restoreState } from '../src/validate.js';

const fixture = level => createLevel(level ?? 1, 'tutorial');
const byId = (report, id) => report.goals.find(goal => goal.id === id);
const optionalById = (state, id, pulseTarget) => createTrainingReport(state, pulseTarget).optionalGoals.find(goal => goal.id === id);
const tower = (state, extra = {}) => ({ id: 1, type: 'bolt', hp: 100, x: state.core.x + 1, y: state.core.y, ...extra });

function compactRestore(state) {
  const snapshot = encodeState(state);
  assert.equal(snapshot.encoding, 'tile-runs-v1');
  const restored = restoreState(decodeState(snapshot));
  assert.ok(restored);
  assert.deepEqual(restored.events, []);
  return restored;
}

test('guidance is absent outside tutorial mode', () => {
  for (const mode of ['campaign', 'replay', 'expedition', undefined]) assert.equal(createTrainingReport({ mode }), null);
  assert.equal(createTrainingReport(null), null);
});

test('a fresh tutorial reports five optional goals and recommends affordable construction', () => {
  const report = createTrainingReport(fixture());
  assert.equal(report.total, 5); assert.equal(report.completed, 0); assert.equal(report.terminal, false);
  assert.equal(report.recommendedId, 'build');
  assert.deepEqual(report.goals.map(goal => [goal.id, goal.status]), [['build', 'ready'], ['start', 'ready'], ['income', 'blocked'], ['occupy', 'ready'], ['hold', 'blocked']]);
  assert.match(byId(report, 'build').copy, /70 resource points/);
  assert.match(byId(report, 'build').copy, /1,000 HP/);
  assert.match(byId(report, 'income').copy, /ten resource nodes producing 10 points/);
  assert.match(byId(report, 'income').copy, /Ten Flood defeats.*\+20%/);
  assert.match(byId(report, 'hold').copy, /30 seconds.*5 seconds per level/);
});

test('living construction completes only the current construction observation', () => {
  const state = fixture(); state.towers.push(tower(state));
  let report = createTrainingReport(state);
  assert.equal(byId(report, 'build').status, 'complete'); assert.equal(report.recommendedId, 'start');
  state.towers[0].hp = 0; report = createTrainingReport(state);
  assert.equal(byId(report, 'build').status, 'ready');
});

test('starting a wave enables the income lesson without inventing five elapsed seconds', () => {
  const state = fixture(); state.towers.push(tower(state)); assert.equal(startWave(state).ok, true);
  const report = createTrainingReport(state);
  assert.equal(byId(report, 'start').status, 'complete'); assert.equal(byId(report, 'income').status, 'ready');
  assert.equal(report.recommendedId, 'income'); assert.match(byId(report, 'income').detail, /0 \/ 5 active seconds/);
});

test('five active seconds and actual upgraded node income survive reconstruction while paused', () => {
  const state = fixture(); startWave(state); state.elapsed = 5; state.session = { paused: true, speed: 2 };
  state.resourceNodes[0].output = 12; state.resourceNodes.push({ id: 11, level: 1, output: 10 });
  const report = createTrainingReport(JSON.parse(JSON.stringify(state)));
  assert.equal(byId(report, 'income').status, 'complete');
  assert.match(byId(report, 'income').detail, /11 current nodes produce 112 gross/);
  assert.match(byId(report, 'income').detail, /upkeep can reduce/);
  assert.match(byId(report, 'income').detail, /Pausing, menus and backgrounding stop/);
});

test('every living defense type can establish friendly presence at the actual neutral node', () => {
  for (const type of ['bolt', 'foundry', 'barrier', 'ward', 'relay', 'medic', 'terraform', 'barracks']) {
    const state = fixture(); state.neutral = { x: 77, y: 42 };
    state.towers.push(tower(state, { type, x: 78.5, y: 42 }));
    const goal = byId(createTrainingReport(state), 'occupy');
    assert.equal(goal.status, 'complete', type); assert.match(goal.detail, /column 78, row 43/);
    state.towers[0].x = 78.50001;
    assert.equal(byId(createTrainingReport(state), 'occupy').status, 'ready', type);
  }
});

test('alive soldiers use the engine flag and distance without an invented tower or health requirement', () => {
  const state = fixture(); state.soldiers.push({ alive: true, hp: 0, x: state.neutral.x + 1, y: state.neutral.y + 1 });
  assert.equal(byId(createTrainingReport(state), 'occupy').status, 'complete');
  state.soldiers[0].alive = false;
  assert.equal(byId(createTrainingReport(state), 'occupy').status, 'ready');
  state.towers.push(tower(state, { hp: 0, ...state.neutral }));
  assert.equal(byId(createTrainingReport(state), 'occupy').status, 'ready');
});

test('friendly presence and uncontested holding are separate observations', () => {
  const state = fixture(); startWave(state); state.towers.push(tower(state, { ...state.neutral }));
  state.objective.contested = true; state.objective.holdTime = 4.5;
  let report = createTrainingReport(state);
  assert.equal(byId(report, 'occupy').status, 'complete'); assert.equal(byId(report, 'hold').status, 'blocked');
  assert.match(byId(report, 'occupy').detail, /last active check/);
  assert.match(byId(report, 'hold').detail, /4.5 \/ 30 active seconds/);
  assert.match(byId(report, 'hold').detail, /resets on the next active check/);
  state.objective.contested = false; report = createTrainingReport(state);
  assert.equal(byId(report, 'hold').status, 'ready'); assert.match(byId(report, 'hold').detail, /Pause and menus freeze/);
});

test('losing a friendly does not fabricate remembered occupation or preserved hold progress', () => {
  const state = fixture(); startWave(state); state.objective.holdTime = 12;
  const report = createTrainingReport(state);
  assert.equal(byId(report, 'occupy').status, 'ready');
  assert.match(byId(report, 'hold').detail, /Without a friendly.*resets on the next active check/);
  assert.equal(byId(report, 'hold').status, 'blocked');
});

test('legacy source tutorials explain their actual objective without a synthetic capture condition', () => {
  const state = fixture(2); delete state.mission; startWave(state); state.elapsed = 5;
  state.towers.push(tower(state)); const report = createTrainingReport(state);
  assert.equal(byId(report, 'occupy').status, 'blocked');
  assert.equal(byId(report, 'occupy').target, 'objective');
  assert.match(byId(report, 'occupy').detail, /source objective and has no neutral flag/);
  assert.match(byId(report, 'hold').copy, /1,000-HP Flood source/);
  assert.equal(byId(report, 'hold').status, 'ready'); assert.equal(report.recommendedId, 'hold');
});

test('old capture checkpoints use their stored hold requirement rather than a fresh catalog value', () => {
  const state = fixture(3); delete state.mission; state.objective.holdRequired = 47;
  const report = createTrainingReport(state);
  assert.match(byId(report, 'hold').copy, /47 active seconds/);
  assert.match(byId(report, 'hold').detail, /0 \/ 47 active seconds/);
});

test('a won checkpoint completes only the outcome and observations actually supported by current state', () => {
  const state = fixture(); state.phase = 'won';
  const report = createTrainingReport(state);
  assert.equal(report.terminal, true); assert.equal(report.completed, 1);
  assert.equal(byId(report, 'hold').status, 'complete');
  for (const id of ['build', 'start', 'income', 'occupy']) {
    assert.equal(byId(report, id).status, 'blocked'); assert.equal(byId(report, id).target, 'reference');
  }
  assert.match(report.summary, /^Practice won\./);
  assert.match(byId(report, 'hold').detail, /Practice objective complete/);
  assert.doesNotMatch(byId(report, 'hold').detail, /records a completed/);
});

test('capture and source victories explain the recorded outcome without extra action claims', () => {
  const state = fixture(); state.phase = 'won'; state.winReason = 'capture';
  assert.match(byId(createTrainingReport(state), 'hold').detail, /held the neutral flag continuously for 30 active seconds/);
  const source = fixture(2); source.phase = 'won'; source.winReason = 'source';
  assert.match(byId(createTrainingReport(source), 'hold').detail, /defeated the Flood source/);
});

test('lost tutorials retain supported observations and recommend reference/restart guidance', () => {
  const state = fixture(); startWave(state); state.phase = 'lost'; state.elapsed = 7;
  const report = createTrainingReport(state);
  assert.equal(report.terminal, true); assert.equal(byId(report, 'start').status, 'complete');
  assert.equal(byId(report, 'income').status, 'complete'); assert.equal(byId(report, 'hold').status, 'blocked');
  assert.match(report.summary, /Restart the tutorial.*campaign progress is separate/);
  assert.equal(byId(report, report.recommendedId).target, 'reference');
});

test('all five observations can be complete without creating an extra recommendation', () => {
  const state = fixture(); startWave(state); state.elapsed = 30;
  state.towers.push(tower(state, { ...state.neutral })); state.phase = 'won'; state.winReason = 'capture'; state.objective.holdTime = 30;
  const report = createTrainingReport(state);
  assert.equal(report.completed, 5); assert.equal(report.recommendedId, null);
});

test('optional construction lessons preserve the five core goals and their recommendation', () => {
  const state = fixture(), report = createTrainingReport(state);
  assert.equal(report.total, 5);
  assert.equal(report.completed, 0);
  assert.equal(report.recommendedId, 'build');
  const optional = Object.fromEntries(report.optionalGoals.map(({ id, status, target, buildType }) => [id, [status, target, buildType]]));
  assert.deepEqual(optional, {
    'craft-charge': ['blocked', 'build', 'foundry'],
    'deploy-ward': ['blocked', 'build', 'foundry'],
    'edit-terrain': ['blocked', 'build', 'terraform'],
    'rally-barracks': ['blocked', 'build', 'barracks'],
    'upgrade-barracks': ['blocked', 'build', 'barracks'],
    'set-target-priority': ['blocked', 'build', 'bolt'],
    'cast-pulse': ['blocked', 'start', undefined],
  });

  state.phase = 'lost';
  const ended = createTrainingReport(state);
  assert.equal(ended.total, 5);
  assert.equal(ended.recommendedId, 'build');
  for (const goal of ended.optionalGoals) {
    assert.equal(goal.status, 'blocked');
    assert.equal(goal.target, 'reference');
  }
});

test('craft and deployment guidance follows live charges and wards across a compact restore', () => {
  const state = createLevel(1, 'tutorial', 4);
  assert.ok(startWave(state).ok);
  tick(state, .8);
  const placed = placeTower(state, 'foundry', 5, 3);
  assert.ok(placed.ok);
  const { id } = placed.tower;
  const craft = optionalById(state, 'craft-charge');
  assert.equal(state.coins, 0);
  assert.equal(craft.status, 'blocked');
  assert.equal(craft.target, 'defense');
  assert.equal(craft.towerId, id);
  assert.equal(optionalById(state, 'deploy-ward').status, 'blocked');

  for (let cycle = 0; cycle < 10; cycle++) {
    for (const frame of [.014, .019, .017]) tick(state, frame);
  }
  assert.ok(state.coins < 50 && 50 - state.coins < 1e-8);
  assert.equal(optionalById(state, 'craft-charge').status, 'ready');
  assert.equal(craftBarrierCharge(state, id).charges, 1);
  assert.equal(optionalById(state, 'craft-charge').status, 'complete');
  assert.equal(optionalById(state, 'deploy-ward').status, 'ready');
  assert.equal(optionalById(state, 'deploy-ward').towerId, id);

  const deployed = deployBarrierCharge(state, id, 7, 3);
  assert.ok(deployed.ok);
  assert.equal(deployed.tower.hp, 500);
  assert.equal(placed.tower.charges, 0);
  const restored = compactRestore(state);
  assert.equal(restored.coins, 0);
  assert.equal(optionalById(restored, 'craft-charge').status, 'complete');
  assert.equal(optionalById(restored, 'deploy-ward').status, 'complete');

  assert.ok(sellTower(restored, id).ok);
  assert.equal(optionalById(restored, 'craft-charge').status, 'complete');
  assert.equal(optionalById(restored, 'deploy-ward').status, 'complete');
  assert.ok(sellTower(restored, deployed.tower.id).ok);
  assert.equal(optionalById(restored, 'craft-charge').status, 'blocked');
  assert.equal(optionalById(restored, 'craft-charge').buildType, 'foundry');
  assert.equal(optionalById(restored, 'deploy-ward').status, 'blocked');
});

test('terrain guidance allows reviewing an unfunded edit and recognizes its saved commit', () => {
  const state = createLevel(1, 'tutorial', 4);
  assert.ok(startWave(state).ok);
  tick(state, .8);
  const placed = placeTower(state, 'terraform', 6, 3);
  assert.ok(placed.ok);
  const { id } = placed.tower;
  const positions = [{ x: 11, y: 10 }];
  const underfunded = quoteTerrainEdit(state, id, positions, 10);
  assert.equal(underfunded.ok, true);
  assert.equal(underfunded.affordable, false);
  assert.equal(underfunded.cost, 30);
  const before = optionalById(state, 'edit-terrain');
  assert.equal(before.status, 'ready');
  assert.equal(before.target, 'defense');
  assert.equal(before.towerId, id);
  assert.equal(applyTerrainEdit(state, id, positions, 10, underfunded.transactionId).ok, false);
  assert.equal(placed.tower.terrainRevision, 0);
  assert.equal(optionalById(state, 'edit-terrain').status, 'ready');

  tick(state, .3);
  const confirmed = applyTerrainEdit(state, id, positions, 10, underfunded.transactionId);
  assert.ok(confirmed.ok);
  assert.equal(state.coins, 0);
  const restored = compactRestore(state);
  assert.equal(restored.tiles[10 * restored.width + 11].elevation, underfunded.changes[0].after);
  const edited = restored.towers.find(tower => tower.id === id);
  assert.equal(edited.terrainRevision, 1);
  assert.equal(optionalById(restored, 'edit-terrain').status, 'complete');
  edited.hp = 0;
  assert.equal(optionalById(restored, 'edit-terrain').status, 'blocked');
  assert.equal(optionalById(restored, 'edit-terrain').buildType, 'terraform');
});

test('rally practice follows a supported order through compact restore and clearing', () => {
  const state = createLevel(1, 'tutorial', 4);
  assert.ok(startWave(state).ok);
  tick(state, .6);
  const placed = placeTower(state, 'barracks', 5, 3);
  assert.ok(placed.ok);
  const { id } = placed.tower;
  const rally = optionalById(state, 'rally-barracks');
  assert.equal(rally.status, 'ready');
  assert.equal(rally.target, 'defense');
  assert.equal(rally.towerId, id);
  assert.equal(setBarracksRally(state, id, { x: 10, y: 3 }).ok, false);
  assert.equal(optionalById(state, 'rally-barracks').status, 'ready');

  const point = { x: 6, y: 3 };
  assert.ok(setBarracksRally(state, id, point).ok);
  assert.equal(optionalById(state, 'rally-barracks').status, 'complete');
  const restored = compactRestore(state);
  assert.deepEqual(restored.towers[0].rallyTarget, point);
  const reportOnly = { ...restored };
  Object.defineProperty(reportOnly, 'tiles', { get() { throw Error('Saved rally guidance must not read terrain.'); } });
  assert.equal(optionalById(reportOnly, 'rally-barracks').status, 'complete');
  assert.equal(optionalById(restored, 'rally-barracks').towerId, id);
  assert.match(optionalById(restored, 'rally-barracks').detail, /column 7, row 4/);

  assert.ok(setBarracksRally(restored, id, null).ok);
  assert.equal(optionalById(restored, 'rally-barracks').status, 'ready');
  assert.ok(setBarracksRally(restored, id, point).ok);
  restored.towers[0].hp = 0;
  const lostEvidence = optionalById(restored, 'rally-barracks');
  assert.equal(lostEvidence.status, 'blocked');
  assert.equal(lostEvidence.buildType, 'barracks');
});

test('barracks upgrade practice follows whole prices and preserves all five soldiers', () => {
  const state = createLevel(1, 'tutorial', 4);
  assert.ok(startWave(state).ok);
  tick(state, .6);
  const placed = placeTower(state, 'barracks', 5, 3);
  assert.ok(placed.ok);
  const { id } = placed.tower;
  for (let frame = 0; frame < 104; frame++) tick(state, .016);
  const shortQuote = quoteTowerUpgrade(state, id);
  assert.equal(shortQuote.cost, 168);
  assert.equal(shortQuote.affordable, false);
  const shortLesson = optionalById(state, 'upgrade-barracks');
  assert.equal(shortLesson.status, 'blocked');
  assert.equal(shortLesson.target, 'defense');
  assert.equal(shortLesson.towerId, id);
  assert.match(shortLesson.detail, /168 points/);
  assert.match(shortLesson.detail, /1\.20s → 1\.00s/);
  assert.match(shortLesson.copy, /five soldiers keep a 100-HP maximum and independent 100-second respawn timers/);
  assert.equal(optionalById({ ...state, phase: 'lost' }, 'upgrade-barracks').target, 'reference');

  tick(state, .016);
  assert.ok(state.coins < 168 && 168 - state.coins < 1e-8);
  const restored = compactRestore(state);
  const beforeQuote = structuredClone(restored);
  assert.equal(optionalById(restored, 'upgrade-barracks').status, 'ready');
  assert.deepEqual(restored, beforeQuote);
  const firstQuote = quoteTowerUpgrade(restored, id);
  assert.deepEqual([firstQuote.currentAttackInterval, firstQuote.nextAttackInterval], [1.2, 1]);
  const first = upgradeTower(restored, id);
  assert.ok(first.ok);
  assert.equal(restored.coins, 0);
  assert.equal(first.tower.level, 2);
  assert.equal(first.tower.maxHp, 185);
  assert.deepEqual(restored.soldiers, beforeQuote.soldiers);
  assert.equal(optionalById(restored, 'upgrade-barracks').status, 'complete');

  for (let frame = 0; frame < 140; frame++) tick(restored, .016);
  const squad = structuredClone(restored.soldiers);
  const secondQuote = quoteTowerUpgrade(restored, id);
  assert.equal(secondQuote.cost, 224);
  assert.deepEqual([secondQuote.currentAttackInterval.toFixed(2), secondQuote.nextAttackInterval.toFixed(2)], ['1.00', '0.80']);
  const second = upgradeTower(restored, id);
  assert.ok(second.ok);
  assert.equal(second.tower.level, 3);
  assert.equal(second.tower.maxHp, 220);
  const saved = compactRestore(restored);
  assert.deepEqual(saved.soldiers, squad);
  assert.deepEqual(saved.soldiers.map(soldier => soldier.maxHp), [100, 100, 100, 100, 100]);
  assert.equal(optionalById(saved, 'upgrade-barracks').status, 'complete');
  assert.ok(sellTower(saved, id).ok);
  assert.equal(optionalById(saved, 'upgrade-barracks').status, 'blocked');
  assert.equal(optionalById(saved, 'upgrade-barracks').buildType, 'barracks');
});

test('targeting practice prefers a changed priority and reconstructs its check from a compact save', () => {
  const state = createLevel(1, 'tutorial', 4);
  assert.ok(startWave(state).ok);
  tick(state, 1);
  const first = placeTower(state, 'bolt', 5, 3), second = placeTower(state, 'frost', 6, 3);
  assert.ok(first.ok);
  assert.ok(second.ok);
  const untouched = optionalById(state, 'set-target-priority');
  assert.equal(untouched.status, 'ready');
  assert.equal(untouched.target, 'defense');
  assert.equal(untouched.towerId, first.tower.id);

  const before = structuredClone(state);
  assert.ok(setTargetPriority(state, second.tower.id, 'source').ok);
  before.towers[1].targetPriority = 'source';
  assert.deepEqual(state, before, 'an order changes only the selected tower priority');
  const restored = compactRestore(state);
  assert.equal(restored.towers[1].targetPriority, 'source');
  const reportOnly = { ...restored };
  Object.defineProperty(reportOnly, 'tiles', { get() { throw Error('Saved targeting guidance must not read the map.'); } });
  const completed = optionalById(reportOnly, 'set-target-priority');
  assert.equal(completed.status, 'complete');
  assert.equal(completed.target, 'defense');
  assert.equal(completed.towerId, second.tower.id, 'guide focus prefers the changed tower');

  assert.ok(setTargetPriority(restored, second.tower.id, 'home').ok);
  const reset = optionalById(restored, 'set-target-priority');
  assert.equal(reset.status, 'ready');
  assert.equal(reset.towerId, first.tower.id);
});

test('targeting practice follows the four living attack tower types and ends with reference guidance', () => {
  const state = createLevel(1, 'tutorial', 4);
  assert.ok(startWave(state).ok);
  tick(state, 6);
  const barrier = placeTower(state, 'barrier', 4, 3);
  assert.ok(barrier.ok);
  assert.equal(setTargetPriority(state, barrier.tower.id, 'strongest').ok, false);

  for (const [type, x, priority] of [['bolt', 5, 'strongest'], ['frost', 6, 'weakest'], ['mortar', 7, 'source'], ['arc', 8, 'strongest']]) {
    const placed = placeTower(state, type, x, 3);
    assert.ok(placed.ok, type);
    const { id } = placed.tower;
    const ready = optionalById(state, 'set-target-priority');
    assert.equal(ready.status, 'ready', type);
    assert.equal(ready.towerId, id, type);
    assert.equal(setTargetPriority(state, id, 'unsupported').ok, false);
    assert.equal(optionalById(state, 'set-target-priority').status, 'ready');
    assert.ok(setTargetPriority(state, id, priority).ok);
    assert.equal(optionalById(state, 'set-target-priority').status, 'complete', type);
    placed.tower.hp = 0;
    const blocked = optionalById(state, 'set-target-priority');
    assert.equal(blocked.status, 'blocked', type);
    assert.equal(blocked.target, 'build');
    assert.equal(blocked.buildType, 'bolt');
  }

  const ended = optionalById({ ...state, phase: 'lost' }, 'set-target-priority');
  assert.equal(ended.status, 'blocked');
  assert.equal(ended.target, 'reference');
});

test('pulse practice copies an optional Flood patch hint without reading the map', () => {
  const state = createLevel(1, 'tutorial', 4), hint = { x: 9, y: 0 };
  const preparing = optionalById(state, 'cast-pulse', hint);
  assert.equal(preparing.status, 'blocked');
  assert.equal(preparing.target, 'start');
  assert.match(preparing.detail, /Start defending/);
  assert.equal(preparing.point, undefined);
  assert.ok(startWave(state).ok);
  Object.defineProperty(state, 'tiles', { get() { throw Error('The report must not scan for pulse targets.'); } });

  const ready = optionalById(state, 'cast-pulse', hint);
  assert.equal(ready.status, 'ready');
  assert.equal(ready.target, 'pulse-patch');
  assert.deepEqual(ready.point, hint);
  assert.match(ready.detail, /column 10, row 1/);
  ready.point.x = 0;
  assert.deepEqual(hint, { x: 9, y: 0 });
  for (const invalid of [null, state.flood, { x: state.width, y: 0 }, { x: 9, y: .5 }]) {
    const fallback = optionalById(state, 'cast-pulse', invalid);
    assert.equal(fallback.status, 'ready');
    assert.equal(fallback.target, 'pulse-control');
    assert.equal(fallback.point, undefined);
  }
  state.phase = 'lost';
  assert.equal(optionalById(state, 'cast-pulse', hint).target, 'reference');
  assert.equal(createTrainingReport({ mode: 'campaign' }, hint), null);
});

test('a real pulse cast restores its cooldown and practice reopens at the recharge boundary', () => {
  const state = createLevel(1, 'tutorial', 4), patch = { x: 9, y: 0 };
  assert.ok(startWave(state).ok);
  const index = patch.y * state.width + patch.x;
  const coreBefore = state.flood.hp, coreGoalsBefore = createTrainingReport(state).goals;
  assert.ok(state.tiles[index].slime > 0);
  assert.ok(usePurge(state, patch.x, patch.y).ok);
  assert.equal(state.tiles[index].slime, 0);
  assert.equal(state.flood.hp, coreBefore);
  const restored = compactRestore(state);
  const report = createTrainingReport(restored);
  const cooling = report.optionalGoals.find(goal => goal.id === 'cast-pulse');
  assert.deepEqual(report.goals, coreGoalsBefore);
  assert.equal(report.total, 5);
  assert.equal(getPulseCooldown(restored), 25);
  assert.equal(cooling.status, 'complete');
  assert.equal(cooling.target, 'pulse-control');
  assert.match(cooling.detail, /25 active seconds remaining/);

  tick(restored, 24.9);
  assert.equal(getPulseCooldown(restored), .1);
  assert.match(optionalById(restored, 'cast-pulse').detail, /1 active second remaining/);
  tick(restored, .1);
  assert.equal(getPulseCooldown(restored), 0);
  assert.equal(restored.wave, 2);
  const charged = optionalById(restored, 'cast-pulse');
  assert.equal(charged.status, 'ready');
  assert.equal(charged.target, 'pulse-control');
});

test('the report is copied, never mutates its input and does not read the map tiles', () => {
  const state = fixture(); state.towers.push(tower(state));
  const before = structuredClone(state), first = createTrainingReport(state);
  assert.deepEqual(state, before);
  first.goals[0].title = 'Changed'; first.goals[0].status = 'blocked'; first.goals.length = 0;
  first.optionalGoals.find(goal => goal.id === 'craft-charge').buildType = 'barracks'; first.optionalGoals.length = 0;
  const second = createTrainingReport(state);
  assert.equal(second.goals.length, 5); assert.equal(second.goals[0].title, 'Build a living defense');
  assert.equal(second.goals[0].status, 'complete'); assert.deepEqual(state, before);
  assert.equal(second.optionalGoals.length, 7); assert.equal(second.optionalGoals.find(goal => goal.id === 'craft-charge').buildType, 'foundry');
  Object.defineProperty(state, 'tiles', { get() { throw Error('Tutorial guidance must not scan the map.'); } });
  Object.defineProperty(state, 'events', { get() { throw Error('Tutorial guidance must not read transient events.'); } });
  assert.equal(createTrainingReport(state).total, 5);
});
