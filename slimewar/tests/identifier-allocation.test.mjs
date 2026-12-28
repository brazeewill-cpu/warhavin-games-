import test from 'node:test';
import assert from 'node:assert/strict';
import { createLevel, placeTower, deployBarrierCharge, addResourceNode, sellTower, validateState } from '../src/engine.js';
import { restoreState } from '../src/validate.js';

const maximum = Number.MAX_SAFE_INTEGER;
function fixture() {
  const state = createLevel(2); state.coins = 10000;
  for (let x = 20; x < 30; x++) Object.assign(state.tiles[20 * state.width + x], { terrain: 'grass', slime: 0, elevation: 0 });
  assert.equal(placeTower(state, 'barracks', 20, 20).ok, true);
  assert.equal(placeTower(state, 'foundry', 21, 20).ok, true);
  state.towers[1].charges = 2;
  assert.equal(validateState(state), true);
  return state;
}
function unchanged(state, action, pattern = /identifier history/) {
  const before = structuredClone(state), result = action();
  assert.equal(result.ok, false); assert.match(result.reason, pattern); assert.deepEqual(state, before);
}

test('restore rejects unsafe, nonpositive and nonfresh allocation counters', () => {
  for (const key of ['nextTowerId', 'nextSoldierId', 'nextResourceNodeId']) {
    for (const invalid of [0, -1, 1.5, Number.MAX_VALUE, Infinity, 1]) {
      const state = fixture(); state[key] = invalid;
      assert.equal(validateState(state), false, `${key}=${invalid}`);
      assert.equal(restoreState(state), null);
    }
  }
});

test('restore rejects duplicate or unsafe tower, soldier and resource node identities', () => {
  for (const key of ['towers', 'soldiers', 'resourceNodes']) {
    for (const invalid of [0, -1, 1.5, Number.MAX_VALUE]) {
      const state = fixture(); state[key][0].id = invalid;
      assert.equal(validateState(state), false, `${key} id ${invalid}`);
      assert.equal(restoreState(state), null);
    }
    const state = fixture(); state[key][1].id = state[key][0].id;
    assert.equal(validateState(state), false, `${key} duplicate`);
    assert.equal(restoreState(state), null);
  }
});

test('a reused barracks ID is refused before spending and cannot remove another squad', () => {
  const state = fixture(); state.nextTowerId = state.towers[0].id;
  unchanged(state, () => placeTower(state, 'barracks', 22, 20));
  assert.equal(state.towers.filter(t => t.type === 'barracks').length, 1);
  state.nextTowerId = 3;
  assert.equal(placeTower(state, 'barracks', 22, 20).ok, true);
  const second = state.towers.at(-1).id;
  assert.equal(sellTower(state, 1).ok, true);
  assert.equal(state.soldiers.length, 25);
  assert.ok(state.soldiers.every(soldier => soldier.towerId === second));
  assert.equal(validateState(state), true);
});

test('all construction allocation failures leave bank, counters, events and squads unchanged', () => {
  for (const invalid of [1.5, Number.MAX_VALUE, maximum, 1]) {
    const state = fixture(); state.nextTowerId = invalid;
    unchanged(state, () => placeTower(state, 'bolt', 22, 20));
  }
  for (const invalid of [1.5, Number.MAX_VALUE, maximum, maximum - 4, maximum - 24, 1]) {
    const state = fixture(); state.nextSoldierId = invalid;
    unchanged(state, () => placeTower(state, 'barracks', 22, 20));
  }
});

test('ward allocation failures preserve stored charges and resource node failures preserve credits', () => {
  for (const invalid of [1.5, Number.MAX_VALUE, maximum, 1]) {
    const state = fixture(); state.nextTowerId = invalid;
    unchanged(state, () => deployBarrierCharge(state, 2, 22, 20));
  }
  for (const invalid of [1.5, Number.MAX_VALUE, maximum, 10]) {
    const state = fixture(); state.defeatCredits = 1; state.nextResourceNodeId = invalid;
    unchanged(state, () => addResourceNode(state));
  }
});

test('representable exhausted counters remain valid saves and refuse every new allocation', () => {
  const state = fixture(); state.defeatCredits = 2;
  state.nextTowerId = state.nextSoldierId = state.nextResourceNodeId = maximum;
  assert.equal(validateState(state), true); assert.ok(restoreState(state));
  unchanged(state, () => placeTower(state, 'bolt', 22, 20));
  unchanged(state, () => placeTower(state, 'barracks', 22, 20));
  unchanged(state, () => deployBarrierCharge(state, 2, 22, 20));
  unchanged(state, () => addResourceNode(state));
  assert.equal(validateState(state), true);
});

test('the final safe allocation keeps counters fresh and never emits an unsafe identifier', () => {
  const state = fixture(); state.nextTowerId = maximum - 1; state.nextSoldierId = maximum - 25;
  assert.equal(placeTower(state, 'barracks', 22, 20).ok, true);
  assert.equal(state.towers.at(-1).id, maximum - 1);
  assert.equal(state.nextTowerId, maximum); assert.equal(state.nextSoldierId, maximum);
  assert.deepEqual(state.soldiers.slice(-25).map(soldier => soldier.id), Array.from({ length: 25 }, (_, i) => maximum - 25 + i));
  assert.equal(validateState(state), true);
  unchanged(state, () => placeTower(state, 'barracks', 23, 20));
  state.nextResourceNodeId = maximum - 1; state.defeatCredits = 1;
  assert.equal(addResourceNode(state).ok, true);
  assert.equal(state.resourceNodes.at(-1).id, maximum - 1); assert.equal(state.nextResourceNodeId, maximum);
  assert.equal(validateState(state), true);
});

test('sparse identities after recycling and partial squads remain valid', () => {
  const state = fixture(); state.towers[0].id = 101;
  for (const soldier of state.soldiers) soldier.towerId = 101;
  state.nextTowerId = 102; state.soldiers.splice(2);
  assert.equal(validateState(state), true); assert.ok(restoreState(state));
  assert.equal(placeTower(state, 'bolt', 22, 20).ok, true);
  assert.equal(state.towers.at(-1).id, 102); assert.equal(validateState(state), true);
});
