import test from 'node:test';
import assert from 'node:assert/strict';
import { createLevel, placeTower, craftBarrierCharge, deployBarrierCharge, validateState, getResourceIncome } from '../src/engine.js';
import { createDefenseReport, filterDefenseRoster } from '../src/intelligence.js';

function fixture() {
  const state = createLevel(2); state.coins = 100_000;
  for (let x = 20; x <= 30; x++) Object.assign(state.tiles[20 * 200 + x], { terrain: 'grass', slime: 0, slow: 0, elevation: 0 });
  const built = {};
  for (const [index, type] of ['bolt', 'barrier', 'barracks', 'relay', 'medic', 'foundry', 'terraform'].entries()) {
    const result = placeTower(state, type, 20 + index, 20); assert.equal(result.ok, true, result.reason); built[type] = result.tower;
  }
  assert.equal(craftBarrierCharge(state, built.foundry.id).ok, true);
  const ward = deployBarrierCharge(state, built.foundry.id, 28, 20); assert.equal(ward.ok, true); built.ward = ward.tower;
  built.bolt.hp = 50; built.medic.hp = 100; built.barrier.powered = false; built.relay.powered = true;
  built.barracks.rallyTarget = { x: 23, y: 21 };
  const soldiers = state.soldiers;
  Object.assign(soldiers[1], { alive: true, deployed: true, deploymentRemaining: 0 });
  Object.assign(soldiers[2], { alive: false, deployed: true, hp: 0, respawnRemaining: 73 });
  Object.assign(soldiers[3], { alive: false, deployed: false, deploymentRemaining: 15 });
  Object.assign(soldiers[4], { alive: false, deployed: false, deploymentRemaining: 20 });
  assert.equal(validateState(state), true);
  return { state, built };
}

const ids = page => page.rows.map(row => row.id);

test('a new 20,000-tile campaign reports an empty roster and its actual supply/growth clocks', () => {
  const state = createLevel(1), before = structuredClone(state), report = createDefenseReport(state);
  assert.equal(state.tiles.length, 20_000);
  assert.deepEqual(report.summary, { towerCount: 0, damagedCount: 0, unpoweredCount: 0, income: 100, incomeCapped: false,
    fixedUpkeep: 0, netBeforeRepairs: 100, soldiersAlive: 0, soldiersWaiting: 0, nextGrowthIn: 15, nextGrowthIncrement: .1 });
  assert.deepEqual(filterDefenseRoster(report), { rows: [], total: 0, page: 0, pages: 1, pageSize: 64 });
  assert.deepEqual(state, before);
});

test('mixed defenses report full fixed demand, real damage, wards and individual squad timers', () => {
  const { state, built } = fixture(), report = createDefenseReport(state);
  assert.deepEqual(report.summary, { towerCount: 8, damagedCount: 2, unpoweredCount: 1, income: 100, incomeCapped: false,
    fixedUpkeep: 22, netBeforeRepairs: 78, soldiersAlive: 2, soldiersWaiting: 23, nextGrowthIn: 15, nextGrowthIncrement: .1 });
  const barracks = report.rows.find(row => row.id === built.barracks.id);
  assert.deepEqual(barracks.squad, { alive: 2, deploying: 22, respawning: 1, nextDeployment: 15, nextRespawn: 73 });
  assert.deepEqual(barracks.rally, { x: 23, y: 21 });
  const ward = report.rows.find(row => row.type === 'ward'); assert.equal(ward.name, 'Anti-Flood ward'); assert.equal(ward.upkeep, 0);
  assert.equal(report.rows.find(row => row.type === 'relay').upkeep, 12);
  assert.equal(report.rows.find(row => row.type === 'barrier').upkeep, 10);
});

test('report snapshots and filtered page objects cannot mutate live defenses, soldiers or captured rows', () => {
  const { state, built } = fixture(), before = structuredClone(state), report = createDefenseReport(state);
  const page = filterDefenseRoster(report, { type: 'barracks' });
  page.rows[0].hp = 0; page.rows[0].squad.alive = 500; page.rows[0].rally.x = 199;
  const row = report.rows.find(row => row.id === built.barracks.id);
  assert.equal(row.hp, built.barracks.hp); assert.equal(row.squad.alive, 2); assert.equal(row.rally.x, 23);
  row.rally.x = 198; row.squad.alive = 700; report.summary.income = -1;
  assert.deepEqual(state, before);
  built.barracks.rallyTarget.x = 22; state.soldiers[0].alive = false;
  assert.equal(row.rally.x, 198); assert.equal(row.squad.alive, 700);
});

test('squad snapshots distinguish deployment from respawn and omit absent next timers', () => {
  const { state } = fixture();
  for (const soldier of state.soldiers) Object.assign(soldier, { alive: true, deployed: true });
  let row = createDefenseReport(state).rows.find(row => row.type === 'barracks');
  assert.deepEqual(row.squad, { alive: 25, deploying: 0, respawning: 0, nextDeployment: null, nextRespawn: null });
  Object.assign(state.soldiers[0], { alive: false, deployed: true, respawnRemaining: 31 });
  Object.assign(state.soldiers[1], { alive: false, deployed: true, respawnRemaining: 8 });
  row = createDefenseReport(state).rows.find(row => row.type === 'barracks');
  assert.equal(row.squad.nextRespawn, 8); assert.equal(row.squad.nextDeployment, null);
});

test('reports count only living structures for damage, no-supply and fixed upkeep', () => {
  const { state, built } = fixture();
  built.barrier.hp = 0; built.relay.hp = 0; built.relay.powered = false; built.medic.hp = 0;
  const report = createDefenseReport(state);
  assert.equal(report.summary.towerCount, 8); assert.equal(report.summary.damagedCount, 1);
  assert.equal(report.summary.fixedUpkeep, 0); assert.equal(report.summary.unpoweredCount, 0);
  assert.equal(report.rows.find(row => row.type === 'barrier').upkeep, 0);
  assert.equal(filterDefenseRoster(report, { status: 'damaged' }).rows[0].type, 'bolt');
});

test('orphaned soldiers never create phantom barracks or inflate the reported squad', () => {
  const { state } = fixture(); state.soldiers.push({ ...state.soldiers[0], id: 99999, towerId: 99999 });
  const report = createDefenseReport(state);
  assert.equal(report.summary.soldiersAlive, 2); assert.equal(report.summary.soldiersWaiting, 23);
  assert.equal(report.rows.filter(row => row.squad).length, 1);
});

test('type/status/query filters combine without changing the captured roster', () => {
  const { state, built } = fixture(), report = createDefenseReport(state), before = structuredClone(report);
  assert.deepEqual(ids(filterDefenseRoster(report, { status: 'damaged' })), [built.bolt.id, built.medic.id]);
  assert.deepEqual(ids(filterDefenseRoster(report, { status: 'unpowered' })), [built.barrier.id]);
  assert.deepEqual(ids(filterDefenseRoster(report, { status: 'squads' })), [built.barracks.id]);
  assert.equal(filterDefenseRoster(report, { type: 'relay', status: 'damaged' }).total, 0);
  for (const query of ['  GROVE  ', 'barracks', `#${built.barracks.id}`, '23,21', 'column 23', 'row 21']) {
    assert.ok(ids(filterDefenseRoster(report, { query })).includes(built.barracks.id), query);
  }
  assert.deepEqual(ids(filterDefenseRoster(report, { type: 'medic', query: 'MENDER' })), [built.medic.id]);
  assert.equal(filterDefenseRoster(report, { query: 'a'.repeat(64) + 'Grove' }).total, 0);
  assert.deepEqual(report, before);
});

test('health ordering uses health ratio and deterministic position/ID ties', () => {
  const { state, built } = fixture(); built.medic.hp = built.medic.maxHp / 2;
  const report = createDefenseReport(state), first = filterDefenseRoster(report, { sort: 'health' }).rows;
  assert.deepEqual(first.slice(0, 2).map(row => row.id), [built.bolt.id, built.medic.id]);
  const tied = { summary: {}, rows: [
    { ...first[0], id: 4, x: 5, y: 5 }, { ...first[0], id: 3, x: 5, y: 5 },
    { ...first[0], id: 5, x: 4, y: 5 }, { ...first[0], id: 6, x: 7, y: 4 },
  ] };
  assert.deepEqual(ids(filterDefenseRoster(tied, { sort: 'health' })), [6, 5, 3, 4]);
});

test('type order follows displayed names with stable positional ties', () => {
  const { state } = fixture(), report = createDefenseReport(state);
  const names = filterDefenseRoster(report, { sort: 'type' }).rows.map(row => row.name);
  assert.deepEqual(names, [...names].sort());
  const tied = { rows: [ { ...report.rows[0], x: 3, y: 2 }, { ...report.rows[0], id: 99, x: 2, y: 2 } ] };
  assert.deepEqual(ids(filterDefenseRoster(tied, { sort: 'type' })), [99, report.rows[0].id]);
});

test('a 20,000-defense roster returns only 64 independent rows and clamps every requested page', () => {
  const state = createLevel(2);
  state.towers = Array.from({ length: 20_000 }, (_, index) => ({ id: index + 1, type: index % 2 ? 'barrier' : 'bolt',
    x: index % 200, y: Math.floor(index / 200), level: 1, hp: 100, maxHp: 100, cooldown: 0, spent: 100, powered: true }));
  const report = createDefenseReport(state), first = filterDefenseRoster(report);
  assert.equal(report.summary.towerCount, 20_000); assert.equal(report.summary.fixedUpkeep, 100_000);
  assert.equal(first.total, 20_000); assert.equal(first.rows.length, 64); assert.equal(first.pages, 313);
  assert.deepEqual(ids(first), Array.from({ length: 64 }, (_, index) => index + 1));
  const next = filterDefenseRoster(report, { page: 1 }); assert.equal(next.rows[0].id, 65);
  const last = filterDefenseRoster(report, { page: 9999 }); assert.equal(last.page, 312); assert.equal(last.rows.length, 32); assert.equal(last.rows.at(-1).id, 20_000);
  assert.equal(filterDefenseRoster(report, { page: -1 }).page, 0);
  assert.equal(filterDefenseRoster(report, { page: Infinity }).page, 0);
  assert.equal(filterDefenseRoster(report, { page: 2.9 }).page, 2);
  const barriers = filterDefenseRoster(report, { type: 'barrier', page: 9999 }); assert.equal(barriers.total, 10_000); assert.ok(barriers.rows.length <= 64);
  assert.deepEqual(ids(filterDefenseRoster(report, { query: '#20000' })), [20_000]);
  assert.equal(report.rows[0].id, 1);
});

test('unknown filters normalize safely and empty searches keep a single empty page', () => {
  const { state } = fixture(), report = createDefenseReport(state);
  assert.deepEqual(filterDefenseRoster(report, { type: 'constructor', status: 'bogus', sort: 'bogus' }), filterDefenseRoster(report));
  assert.deepEqual(filterDefenseRoster(report, { query: 'not a defense', page: 99 }), { rows: [], total: 0, page: 0, pages: 1, pageSize: 64 });
});

test('ordinary and extreme finite economies remain exact; overflowing aggregates are explicitly capped only in the report', () => {
  const state = createLevel(2); state.resourceNodes[0].output = 12;
  assert.equal(createDefenseReport(state).summary.income, 102);
  state.resourceNodes[0].output = Number.MAX_VALUE / 2;
  let report = createDefenseReport(state);
  assert.equal(report.summary.income, getResourceIncome(state)); assert.equal(report.summary.incomeCapped, false);
  for (const node of state.resourceNodes) node.output = Number.MAX_VALUE;
  const before = structuredClone(state.resourceNodes); report = createDefenseReport(state);
  assert.equal(report.summary.income, Number.MAX_VALUE); assert.equal(report.summary.netBeforeRepairs, Number.MAX_VALUE);
  assert.equal(report.summary.incomeCapped, true); assert.deepEqual(state.resourceNodes, before);
});

test('growth countdown and increment follow current schedule without advancing simulation', () => {
  const state = createLevel(2); state.elapsed = 14.75;
  let report = createDefenseReport(state); assert.equal(report.summary.nextGrowthIn, .25); assert.equal(report.summary.nextGrowthIncrement, .1);
  state.elapsed = 31; state.flood.nextGrowthAt = 45; state.flood.growthStep = 2;
  report = createDefenseReport(state); assert.equal(report.summary.nextGrowthIn, 14); assert.equal(report.summary.nextGrowthIncrement, .3);
  state.elapsed = 46; assert.equal(createDefenseReport(state).summary.nextGrowthIn, 0); assert.equal(state.flood.nextGrowthAt, 45);
});
