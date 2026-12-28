import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TOWER_TYPES, createLevel, placeTower, upgradeTower, sellTower, getUpgradeCost,
  craftBarrierCharge, deployBarrierCharge, quoteTerrainEdit, applyTerrainEdit,
  addResourceNode, upgradeResourceNode, validateState,
} from '../src/engine.js';
import { encodeState, decodeState } from '../src/storage.js';

const cell = (state, x, y) => state.tiles[y * state.width + x];
const restore = state => decodeState(JSON.parse(JSON.stringify(encodeState(state))));
const slot = index => ({ x: 20 + index % 16 * 2, y: 20 + Math.floor(index / 16) * 2 });

function invariants(state) {
  assert.equal(state.tiles.length, 20_000);
  assert.ok(validateState(state));
  assert.ok(Number.isFinite(state.coins) && state.coins >= 0);
  assert.equal(new Set(state.towers.map(t => t.id)).size, state.towers.length);
  assert.equal(new Set(state.soldiers.map(s => s.id)).size, state.soldiers.length);
  assert.equal(new Set(state.towers.map(t => `${t.x},${t.y}`)).size, state.towers.length);
  for (const tower of state.towers) {
    assert.ok(tower.hp > 0 && tower.hp <= tower.maxHp);
    assert.ok(tower.id < state.nextTowerId);
    if (tower.type === 'foundry') assert.ok(Number.isInteger(tower.charges) && tower.charges >= 0 && tower.charges <= 100);
    assert.equal(state.soldiers.filter(s => s.towerId === tower.id).length, tower.type === 'barracks' ? 25 : 0);
  }
  for (const soldier of state.soldiers) {
    assert.equal(soldier.hp, 100); assert.equal(soldier.maxHp, 100);
    assert.ok(soldier.id < state.nextSoldierId);
    assert.ok(state.towers.some(t => t.id === soldier.towerId && t.type === 'barracks'));
  }
}

test('2,000 synchronous build/recycle commands keep exact spending and bounded transient events', () => {
  const state = createLevel(2); state.coins = 1_000_000;
  for (let i = 0; i < 1000; i++) {
    const built = placeTower(state, 'bolt', 20, 20); assert.equal(built.ok, true);
    assert.equal(placeTower(state, 'bolt', 20, 20).ok, false, 'duplicate placement is rejected');
    assert.equal(sellTower(state, built.tower.id).ok, true);
    assert.equal(sellTower(state, built.tower.id).ok, false, 'duplicate sale cannot refund twice');
  }
  assert.equal(state.coins, 972_000); assert.equal(state.nextTowerId, 1001);
  assert.equal(state.towers.length, 0); assert.equal(state.soldiers.length, 0);
  assert.ok(state.events.length <= 300, 'command bursts must use the existing 300-event transient budget before the next frame');
  invariants(state);
});

test('rapid foundry and upgrade commands cannot overspend, exceed caps or consume a charge twice', () => {
  const state = createLevel(2); state.coins = 5180;
  const foundry = placeTower(state, 'foundry', 20, 20).tower;
  for (let i = 0; i < 1000; i++) craftBarrierCharge(state, foundry.id, 1);
  assert.equal(foundry.charges, 100); assert.equal(state.coins, 0);
  const point = slot(1);
  for (let i = 0; i < 1000; i++) deployBarrierCharge(state, foundry.id, point.x, point.y);
  assert.equal(foundry.charges, 99); assert.equal(state.towers.length, 2); assert.equal(state.coins, 0);
  state.coins = 10000;
  const bolt = placeTower(state, 'bolt', 24, 22).tower;
  for (let i = 0; i < 1000; i++) upgradeTower(state, bolt.id);
  assert.equal(bolt.level, 11); assert.equal(state.coins, 10000 - bolt.spent);
  invariants(state);
});

test('1,000 terrain-confirmation retries across compact restoration charge once and reject stale signatures', () => {
  let state = createLevel(2); state.coins = 10000;
  const tower = placeTower(state, 'terraform', 20, 20).tower;
  const points = [{ x: 80, y: 50 }, { x: 81, y: 50 }];
  const quote = quoteTerrainEdit(state, tower.id, points, 10);
  assert.equal(applyTerrainEdit(state, tower.id, points, 10, quote.transactionId).ok, true);
  const balance = state.coins;
  for (let i = 0; i < 1000; i++) {
    if (i === 500) state = restore(state);
    const result = applyTerrainEdit(state, tower.id, points, 10, quote.transactionId);
    assert.equal(result.ok, true); assert.equal(result.replayed, true);
    assert.equal(state.coins, balance);
  }
  assert.equal(cell(state, 80, 50).elevation, 10); assert.equal(cell(state, 81, 50).elevation, 10);
  assert.equal(applyTerrainEdit(state, tower.id, points, -10, quote.transactionId).ok, false);
  const next = quoteTerrainEdit(state, tower.id, points, -10);
  assert.equal(applyTerrainEdit(state, tower.id, points, -10, next.transactionId).ok, true);
  for (let i = 0; i < 1000; i++) assert.equal(applyTerrainEdit(state, tower.id, points, 10, quote.transactionId).ok, false);
  assert.equal(state.coins, balance - 60); invariants(state);
});

function saturatedTerrain() {
  const state = createLevel(2); state.coins = 10000;
  const tower = placeTower(state, 'terraform', 20, 20).tower;
  state.events = Array.from({ length: 300 }, (_, index) => ({ type: 'shot', x: index % 200, y: 0 }));
  const points = [{ x: 80, y: 50 }], quote = quoteTerrainEdit(state, tower.id, points, 10);
  return { state, tower, points, quote };
}

test('terrain edits at effect capacity replace the buffer without mutating existing event references', () => {
  const { state, tower, points, quote } = saturatedTerrain(), previous = state.events, references = [...previous];
  assert.equal(applyTerrainEdit(state, tower.id, points, 10, quote.transactionId).ok, true);
  assert.notEqual(state.events, previous); assert.equal(state.events.length, 300);
  assert.equal(state.events[0], references[1]); assert.equal(state.events.at(-1).type, 'terrain');
  assert.equal(previous.length, 300); assert.ok(previous.every((event, index) => event === references[index]));
  assert.equal(cell(state, 80, 50).elevation, 10); assert.equal(state.coins, 10000 - 180 - 30);
});

test('capacity replacement failures preserve terrain, points and all earlier effect identities', () => {
  for (const fault of ['read-only replacement', 'failed buffer copy']) {
    const { state, tower, points, quote } = saturatedTerrain(), previous = state.events, references = [...previous];
    if (fault === 'read-only replacement') Object.defineProperty(state, 'events', { value: previous, writable: false });
    else Object.defineProperty(previous, 'slice', { value: () => { throw new Error('simulated allocation failure'); } });
    const before = JSON.stringify(state);
    assert.equal(applyTerrainEdit(state, tower.id, points, 10, quote.transactionId).ok, false, fault);
    assert.equal(JSON.stringify(state), before); assert.equal(state.events, previous);
    assert.ok(previous.every((event, index) => event === references[index]));
  }
});

test('1,000 multi-tile edits retain compact notifications and the full latest transaction/replay result', () => {
  const state = createLevel(2); state.coins = 10000000;
  const tower = placeTower(state, 'terraform', 20, 20).tower;
  const points = Array.from({ length: 256 }, (_, i) => ({ x: 80 + i % 32, y: 40 + Math.floor(i / 32) }));
  state.events = [];
  let last;
  for (let i = 0; i < 1000; i++) {
    const delta = i % 2 ? -10 : 10, quote = quoteTerrainEdit(state, tower.id, points, delta);
    const result = applyTerrainEdit(state, tower.id, points, delta, quote.transactionId);
    assert.equal(result.ok, true); assert.deepEqual(result.changes, quote.changes);
    last = { delta, result, transactionId: quote.transactionId };
  }
  assert.equal(state.coins, 10000000 - 180 - 1000 * 256 * 30);
  assert.equal(state.events.length, 300);
  for (const event of state.events) {
    assert.deepEqual(Object.keys(event).sort(), ['count', 'towerId', 'type', 'x', 'y']);
    assert.deepEqual(event, { type: 'terrain', towerId: tower.id, x: 80, y: 40, count: 256 });
  }
  assert.deepEqual(tower.lastTerrainEdit.result.changes, last.result.changes);
  assert.equal(tower.lastTerrainEdit.result.changes.length, 256);
  const replay = applyTerrainEdit(state, tower.id, points, last.delta, last.transactionId);
  assert.equal(replay.replayed, true); assert.deepEqual(replay.changes, last.result.changes);
  assert.equal(state.events.length, 300); assert.ok(points.every(p => cell(state, p.x, p.y).elevation === 0));
  invariants(state);
});

test('malformed rapid commands reject without changing valid state', () => {
  const state = createLevel(2); state.coins = 10000;
  const foundry = placeTower(state, 'foundry', 20, 20).tower;
  const terrain = placeTower(state, 'terraform', 22, 20).tower;
  const before = JSON.stringify(state);
  const commands = [
    () => placeTower(state, null, 24, 20), () => placeTower(state, '__proto__', 24, 20),
    () => placeTower(state, 'constructor', 24, 20), () => placeTower(state, 'ward', 24, 20),
    ...[NaN, Infinity, -1, 200, '24', 24.5, null, undefined].map(x => () => placeTower(state, 'bolt', x, 20)),
    ...[0, -1, 1.5, NaN, Infinity, 101, '1', null].map(count => () => craftBarrierCharge(state, foundry.id, count)),
    () => deployBarrierCharge(state, foundry.id, NaN, 20), () => upgradeTower(state, NaN),
    () => sellTower(state, undefined), () => quoteTerrainEdit(state, terrain.id, null, 10),
    () => quoteTerrainEdit(state, terrain.id, [{ x: 80, y: 50 }, { x: 80, y: 50 }], 10),
    () => quoteTerrainEdit(state, terrain.id, [{ x: 80, y: 50 }], 9),
    () => applyTerrainEdit(state, terrain.id, [{ x: 80, y: 50 }], 10, 'unreviewed'),
  ];
  for (const command of commands) { assert.equal(command().ok, false); assert.equal(JSON.stringify(state), before); }
  invariants(state);
});

function plan(count) {
  let seed = 0x6d2b79f5;
  const random = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed >>> 0; };
  return Array.from({ length: count }, () => ({ op: random() % 10, choice: random(), amount: random() }));
}
function workload(commands, recoverAt = -1) {
  let state = createLevel(2); state.coins = 200000; state.defeatCredits = 5000;
  let lastEdit = null; const allocations = new Set(); const successes = new Array(10).fill(0);
  const types = ['bolt', 'frost', 'mortar', 'barracks', 'barrier', 'foundry', 'terraform'];
  for (let i = 0; i < commands.length; i++) {
    if (i === recoverAt) state = restore(state);
    const command = commands[i], point = slot(command.choice % 64), before = state.coins;
    const tower = state.towers.length ? state.towers[command.choice % state.towers.length] : null;
    const foundries = state.towers.filter(t => t.type === 'foundry');
    const foundry = foundries[command.choice % Math.max(1, foundries.length)];
    const terraformers = state.towers.filter(t => t.type === 'terraform');
    const terraformer = terraformers[command.choice % Math.max(1, terraformers.length)];
    let result, change = 0, allocated = false;
    switch (command.op) {
      case 0: case 9: {
        const type = types[command.amount % types.length];
        result = placeTower(state, type, point.x, point.y); change = -TOWER_TYPES[type].cost; allocated = true; break;
      }
      case 1: change = -(getUpgradeCost(tower) ?? 0); result = upgradeTower(state, tower?.id); break;
      case 2: result = sellTower(state, tower?.id); change = result.refund ?? 0; break;
      case 3: result = craftBarrierCharge(state, foundry?.id, command.amount % 4 === 0 ? 10 : 1); change = -(result.cost ?? 0); break;
      case 4: result = deployBarrierCharge(state, foundry?.id, point.x, point.y); allocated = true; break;
      case 5: {
        const points = [{ x: 80 + command.choice % 20, y: 50 }], delta = command.amount % 2 ? 10 : -10;
        const quote = quoteTerrainEdit(state, terraformer?.id, points, delta);
        result = quote.ok ? applyTerrainEdit(state, terraformer.id, points, delta, quote.transactionId) : quote;
        if (result.ok) { change = -result.cost; lastEdit = { id: terraformer.id, points, delta, transactionId: quote.transactionId }; }
        break;
      }
      case 6: result = upgradeResourceNode(state, state.resourceNodes[command.choice % state.resourceNodes.length].id); break;
      case 7: result = addResourceNode(state); break;
      case 8: result = lastEdit ? applyTerrainEdit(state, lastEdit.id, lastEdit.points, lastEdit.delta, lastEdit.transactionId) : { ok: false }; break;
    }
    if (result.ok) {
      successes[command.op]++;
      if (allocated) { assert.equal(allocations.has(result.tower.id), false, 'tower IDs are never reused'); allocations.add(result.tower.id); }
    }
    assert.equal(state.coins, before + (result.ok ? change : 0), `economic ledger at command ${i}`);
    if ((i + 1) % 128 === 0) invariants(state);
  }
  invariants(state);
  return { state, successes };
}

test('10,000 seeded mixed commands retain exact economics and deterministic state through halfway recovery', () => {
  const commands = plan(10000), uninterrupted = workload(commands), recovered = workload(commands, 5000);
  assert.deepEqual(recovered, uninterrupted);
  assert.ok(uninterrupted.successes.every(count => count > 0), 'all command families must be exercised successfully');
  assert.ok(uninterrupted.state.events.length <= 300, 'a command burst must not retain an unbounded effects backlog');
});
