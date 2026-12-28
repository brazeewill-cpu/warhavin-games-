import test from 'node:test';
import assert from 'node:assert/strict';
import { createLevel, placeTower, startWave, tick, upgradeTower, sellTower, validateState } from '../src/engine.js';

const cell = (state, x, y) => state.tiles[y * state.width + x];
const slots = (state, tower) => state.soldiers.filter(soldier => soldier.towerId === tower.id);
function encounter() {
  const state = createLevel(2); state.coins = 1_000_000;
  Object.assign(state.cheats, { enabled: true, freezeFlood: true, invincible: true });
  for (let y = 19; y <= 21; y++) for (let x = 19; x <= 43; x++) Object.assign(cell(state, x, y), { terrain: 'grass', elevation: 0 });
  const a = placeTower(state, 'barracks', 20, 20).tower;
  assert.equal(placeTower(state, 'foundry', 30, 20).ok, true);
  const b = placeTower(state, 'barracks', 40, 20).tower;
  // IDs are identifiers, not array offsets. Existing games naturally get gaps
  // after recycling towers; explicit larger gaps make that contract clear.
  for (const [tower, id] of [[a, 101], [b, 7001]]) {
    for (const soldier of slots(state, tower)) soldier.towerId = id;
    tower.id = id;
  }
  state.nextTowerId = 7002;
  assert.equal(startWave(state).ok, true);
  assert.equal(validateState(state), true);
  return { state, a, b };
}

test('soldiers keep their parents across reordered sparse tower IDs and mixed lifecycle states', () => {
  const { state, a, b } = encounter();
  for (const tower of [a, b]) {
    const group = slots(state, tower);
    Object.assign(group[0], { attackCooldown: 1 });
    Object.assign(group[1], { deploymentRemaining: .05 });
    Object.assign(group[2], { hp: 0, alive: false, deployed: true, respawnRemaining: .05 });
    Object.assign(group[3], { hp: 0, alive: false, deployed: true, respawnRemaining: 1 });
    Object.assign(group[4], { hp: 100, alive: true, deployed: true, deploymentRemaining: 0, waypoint: { x: tower.x + 1, y: tower.y } });
  }
  const reordered = structuredClone(state); reordered.towers.reverse();
  tick(state, .1); tick(reordered, .1);
  assert.deepEqual(reordered.soldiers, state.soldiers, 'array ordering cannot change a soldier parent');
  for (const tower of [a, b]) {
    const group = slots(state, tower);
    for (const index of [1, 2]) {
      assert.equal(group[index].alive, true); assert.equal(group[index].hp, 100);
      assert.deepEqual([group[index].x, group[index].y], [tower.x, tower.y]);
    }
    assert.equal(group[3].alive, false); assert.equal(group[3].respawnRemaining, .9);
    assert.ok(Math.abs(group[4].x - tower.x - .185) < 1e-10);
    assert.equal(group[4].y, tower.y);
  }
  assert.equal(validateState(state), true);
});

test('a current barracks upgrade changes its soldiers attack intervals on the next step', () => {
  const { state, b } = encounter();
  for (const soldier of state.soldiers) Object.assign(soldier, { hp: 0, alive: false, deployed: true, respawnRemaining: 100 });
  const soldier = slots(state, b)[0];
  Object.assign(soldier, { hp: 100, alive: true, x: 41, y: 20, cellX: 41, cellY: 20, attackCooldown: 0 });
  Object.assign(cell(state, 42, 20), { slime: 10000, maxSlime: 10000 });
  tick(state, .1);
  assert.equal(soldier.attackCooldown, 1.2); assert.equal(cell(state, 42, 20).slime, 9986);
  assert.equal(upgradeTower(state, b.id).ok, true);
  soldier.attackCooldown = 0;
  tick(state, .1);
  assert.equal(soldier.attackCooldown, 1); assert.equal(cell(state, 42, 20).slime, 9972);
});

test('selling and rebuilding a barracks cannot leave soldiers bound to an old parent object', () => {
  const { state, b } = encounter();
  tick(state, .1);
  assert.equal(sellTower(state, b.id).ok, true);
  assert.equal(state.soldiers.some(soldier => soldier.towerId === b.id), false);
  const replacement = placeTower(state, 'barracks', b.x, b.y).tower;
  assert.notEqual(replacement.id, b.id);
  const soldier = slots(state, replacement)[1]; soldier.deploymentRemaining = .05;
  tick(state, .1);
  assert.equal(soldier.alive, true);
  assert.deepEqual([soldier.x, soldier.y], [replacement.x, replacement.y]);
  assert.equal(slots(state, replacement).length, 25);
  assert.equal(validateState(state), true);
});

test('defensive duplicate-ID lookup preserves the first matching parent behavior', () => {
  const { state, a, b } = encounter();
  const group = slots(state, b);
  b.id = a.id;
  for (const soldier of group) soldier.towerId = a.id;
  const soldier = group[2];
  Object.assign(soldier, { hp: 0, alive: false, deployed: true, respawnRemaining: .05 });
  tick(state, .1);
  assert.equal(soldier.alive, true);
  assert.deepEqual([soldier.x, soldier.y], [a.x, a.y], 'a malformed duplicate must not silently switch first-match behavior');
});

test('a live wave indexes soldier parents and checks tower losses without extra tower scans', () => {
  const { state } = encounter();
  state.cheats.enabled = false;
  const towers = state.towers;
  let reads = 0;
  state.towers = new Proxy(towers, {
    get(items, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key)) reads++;
      return Reflect.get(items, key, receiver);
    },
  });
  const tracked = state.towers, soldiers = state.soldiers;
  tick(state, .1);
  assert.equal(state.towers, tracked);
  assert.equal(state.soldiers, soldiers);
  assert.equal(reads, towers.length * 3, 'support, combat and contact');
});

test('losing a barracks and another defense together removes exactly the affected squad', () => {
  const { state, a, b } = encounter();
  const foundry = state.towers.find(item => item.type === 'foundry');
  state.cheats.enabled = false;
  for (const tower of [a, foundry]) {
    tower.hp = .1;
    Object.assign(cell(state, tower.x, tower.y), { slime: 1000, maxSlime: 1000 });
    state.flood.depths[tower.y * state.width + tower.x] = 100;
  }
  const survivors = slots(state, b);
  tick(state, .1);
  assert.deepEqual(state.towers, [b]);
  assert.deepEqual(state.soldiers, survivors);
  assert.equal(state.soldiers.length, 25);
  assert.equal(validateState(state), true);
});

test('frozen and invincible waves still retire defeated parents and their soldiers', () => {
  for (const freezeFlood of [false, true]) {
    const { state, a, b } = encounter();
    state.cheats.freezeFlood = freezeFlood;
    a.hp = 0;
    tick(state, .1);
    assert.equal(state.towers.length, 2);
    assert.equal(state.towers.includes(a), false);
    assert.equal(state.soldiers.length, 25);
    assert.equal(slots(state, b).length, 25);
    assert.equal(validateState(state), true);
  }
});
