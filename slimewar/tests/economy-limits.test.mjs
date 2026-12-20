import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyTerrainEdit, craftBarrierCharge, createLevel, getResourceIncome, placeTower, purchasePaymentError,
  quoteBarrierCharge, quoteTerrainEdit, quoteTowerPlacement, quoteTowerUpgrade, startWave, tick,
  upgradeResourceNode, upgradeTower, validateState,
} from '../src/engine.js';
import { encodeState, decodeState } from '../src/storage.js';

// Resource nodes have no gameplay level cap. The finite JSON save format still
// needs an arithmetic boundary before a proposed output becomes unrepresentable.
test('continuous resource upgrades stop atomically at the finite arithmetic boundary', () => {
  const state=createLevel(1);state.defeatCredits=10_000;
  let accepted=0,previous;
  for(let i=0;i<10_000;i++){
    previous={node:{...state.resourceNodes[0]},credits:state.defeatCredits};
    const result=upgradeResourceNode(state,1);
    if(!result.ok){
      assert.deepEqual(state.resourceNodes[0],previous.node);
      assert.equal(state.defeatCredits,previous.credits);
      break;
    }
    accepted++;
  }
  assert.ok(accepted>3_000&&accepted<10_000,'upgrades remain uncapped until arithmetic would overflow');
  assert.ok(Number.isFinite(getResourceIncome(state)));
  assert.equal(validateState(state),true);
  assert.equal(upgradeResourceNode(state,1).ok,false);
  assert.deepEqual(state.resourceNodes[0],previous.node);
  assert.equal(state.defeatCredits,previous.credits);
});

test('resource upgrades reject aggregate income overflow even when one node stays finite',()=>{
  const state=createLevel(1);state.defeatCredits=1;
  for(const node of state.resourceNodes)node.output=Number.MAX_VALUE/10;
  assert.ok(Number.isFinite(getResourceIncome(state)));
  assert.ok(Number.isFinite(state.resourceNodes[0].output*1.2));
  const before=structuredClone(state.resourceNodes);
  assert.equal(upgradeResourceNode(state,1).ok,false);
  assert.deepEqual(state.resourceNodes,before);assert.equal(state.defeatCredits,1);
  assert.equal(validateState(state),true);
});

test('extreme finite production keeps the bank finite and recoverable',()=>{
  const state=createLevel(2);state.resourceNodes[0].output=Number.MAX_VALUE/2;
  Object.assign(state.cheats,{enabled:true,freezeFlood:true,invincible:true});
  assert.equal(validateState(state),true);startWave(state);tick(state,3);
  assert.equal(state.coins,Number.MAX_VALUE);
  assert.equal(validateState(state),true);
  const restored=decodeState(encodeState(state));tick(restored,.1);
  assert.equal(restored.coins,Number.MAX_VALUE);assert.equal(validateState(restored),true);
});

const precisionError = 'The reserve cannot represent this price exactly.';
function clearPurchaseField() {
  const state = createLevel(2);
  state.coins = 1_000;
  for (let x = 20; x <= 24; x++) {
    Object.assign(state.tiles[20 * state.width + x], { terrain: 'grass', slime: 0, elevation: 0 });
  }
  return state;
}

test('unrepresentable whole purchases leave a restored reserve and battle unchanged', () => {
  const initial = clearPurchaseField();
  for (const [type, x] of [['bolt', 20], ['foundry', 21], ['terraform', 22]]) {
    assert.equal(placeTower(initial, type, x, 20).ok, true);
  }
  initial.coins = Number.MAX_VALUE;
  const state = decodeState(encodeState(initial));
  assert.equal(validateState(state), true);
  const before = structuredClone(state);
  const [cannon, foundry, terraform] = state.towers;
  const positions = [{ x: 24, y: 20 }];

  const placement = quoteTowerPlacement(state, 'barracks', 23, 20);
  const upgrade = quoteTowerUpgrade(state, cannon.id);
  const charge = quoteBarrierCharge(state, foundry.id);
  for (const quote of [placement, upgrade, charge]) {
    assert.equal(quote.ok, false);
    assert.equal(quote.affordable, false);
    assert.equal(quote.reason, precisionError);
  }
  const terrain = quoteTerrainEdit(state, terraform.id, positions, 10);
  assert.equal(terrain.ok, true);
  assert.equal(terrain.affordable, false);

  const denied = { ok: false, reason: precisionError };
  assert.deepEqual(placeTower(state, 'barracks', 23, 20), denied);
  assert.deepEqual(upgradeTower(state, cannon.id), denied);
  assert.deepEqual(craftBarrierCharge(state, foundry.id), denied);
  assert.deepEqual(applyTerrainEdit(state, terraform.id, positions, 10, terrain.transactionId), denied);
  assert.deepEqual(state, before);
  assert.equal(validateState(state), true);
});

test('large reserves allow exact charges and reject rounded charges', () => {
  const state = clearPurchaseField();
  const reserve = 2 ** 55;
  state.coins = reserve;
  const before = structuredClone(state);
  const rounded = quoteTowerPlacement(state, 'bolt', 20, 20);
  assert.equal(rounded.reason, precisionError);
  assert.deepEqual(placeTower(state, 'bolt', 20, 20), { ok: false, reason: precisionError });
  assert.deepEqual(state, before);

  const exact = quoteTowerPlacement(state, 'barrier', 20, 20);
  assert.equal(purchasePaymentError(state, exact.cost), null);
  assert.equal(exact.ok, true);
  assert.equal(placeTower(state, 'barrier', 20, 20).ok, true);
  assert.equal(reserve - state.coins, exact.cost);
  assert.equal(validateState(decodeState(encodeState(state))), true);
});

function quietSupportState() {
  const state = clearPurchaseField();
  for (const node of state.resourceNodes) node.output = 0;
  Object.assign(state.cheats, { enabled: true, freezeFlood: true });
  return state;
}

function supportBattle() {
  const state = quietSupportState();
  for (const [type, x] of [['relay', 20], ['barrier', 21], ['medic', 22], ['bolt', 23]]) {
    assert.equal(placeTower(state, type, x, 20).ok, true);
  }
  Object.assign(state.towers[3], { hp: 50, cooldown: 1 });
  assert.equal(startWave(state).ok, true);
  return state;
}

test('a resumed battle cannot draw upkeep or repair from an unchanged finite reserve', () => {
  const initial = supportBattle();
  initial.coins = Number.MAX_VALUE;
  const state = decodeState(encodeState(initial));
  const [relay, barrier, , cannon] = state.towers;
  assert.equal(validateState(state), true);

  tick(state, 0);
  assert.deepEqual(state, initial);
  tick(state, .1);

  assert.equal(state.coins, initial.coins);
  assert.equal(relay.powered, false);
  assert.equal(barrier.powered, false);
  assert.equal(cannon.cooldown, .9);
  assert.equal(cannon.hp, 50);
  assert.equal(state.events.some(event => event.type === 'repair'), false);
  assert.deepEqual(decodeState(encodeState(state)), state);
});

test('large reserves still fund support when a fractional charge reduces the stored balance', () => {
  const state = supportBattle();
  const reserve = 2 ** 53;
  state.coins = reserve;
  const [relay, barrier, , cannon] = state.towers;

  tick(state, .1);

  assert.equal(reserve - state.coins, 9);
  assert.equal(relay.powered, true);
  assert.equal(barrier.powered, true);
  assert.equal(cannon.cooldown, 1 - .1 * 1.15);
  assert.equal(cannon.hp, 68);
  assert.deepEqual(state.events.filter(event => event.type === 'repair').map(event => event.amount), [18]);
});

test('the explicit unlimited-resources cheat still supplies defenses and repairs', () => {
  const state = supportBattle();
  state.coins = Number.MAX_VALUE;
  state.cheats.infiniteResources = true;
  const [relay, barrier, , cannon] = state.towers;

  tick(state, .1);

  assert.equal(state.coins, 1e9);
  assert.equal(relay.powered, true);
  assert.equal(barrier.powered, true);
  assert.equal(cannon.cooldown, 1 - .1 * 1.15);
  assert.equal(cannon.hp, 68);
});

test('a repair that cannot change stored health leaves all three pulse slots for other targets', () => {
  const state = quietSupportState();
  assert.equal(placeTower(state, 'medic', 22, 20).ok, true);
  for (const x of [21, 20, 23, 24]) {
    assert.equal(placeTower(state, 'bolt', x, 20).ok, true);
  }
  const unhealableHp = 2 ** 60;
  for (const tower of state.towers.slice(1)) tower.hp = 70;
  Object.assign(state.towers[1], { hp: unhealableHp, maxHp: 2 * unhealableHp });
  state.coins = 100;
  assert.equal(startWave(state).ok, true);
  const restored = decodeState(encodeState(state));
  assert.equal(validateState(restored), true);

  tick(restored, .1);

  assert.equal(restored.towers[1].hp, unhealableHp);
  assert.deepEqual(restored.towers.slice(2).map(tower => tower.hp), [88, 88, 88]);
  assert.ok(Math.abs(restored.coins - 78.4) < 1e-10);
  const repairs = restored.events.filter(event => event.type === 'repair');
  assert.deepEqual(repairs.map(event => [event.x, event.amount]), [[23, 18], [20, 18], [24, 18]]);
});

function singlePatient(hp, maxHp) {
  const state = quietSupportState();
  assert.equal(placeTower(state, 'medic', 22, 20).ok, true);
  const target = placeTower(state, 'bolt', 21, 20);
  assert.equal(target.ok, true);
  Object.assign(target.tower, { hp, maxHp });
  assert.equal(startWave(state).ok, true);
  return { state, patient: target.tower };
}

test('unlimited resources never records a repair that cannot change health', () => {
  const hp = 2 ** 60;
  const { state, patient } = singlePatient(hp, 2 * hp);
  state.cheats.infiniteResources = true;
  const reserve = state.coins;

  tick(state, .1);

  assert.equal(state.coins, reserve);
  assert.equal(patient.hp, hp);
  assert.equal(state.events.some(event => event.type === 'repair'), false);
});

test('a coarse health value cannot round an 18-point Mender pulse up to 32 points', () => {
  const hp = 2 ** 57;
  const { state, patient } = singlePatient(hp, hp + 128);
  const reserve = state.coins;
  assert.equal(validateState(state), true);

  tick(state, .1);

  assert.equal(patient.hp, hp);
  assert.equal(state.coins, reserve);
  assert.equal(state.events.some(event => event.type === 'repair'), false);
});

test('an underflowed repair price cannot fund a repair during ordinary play', () => {
  const hp = Number.MIN_VALUE;
  const { state } = singlePatient(hp, 2 * hp);
  const restored = decodeState(encodeState(state));
  const reserve = state.coins;
  assert.equal(validateState(restored), true);

  tick(restored, .1);

  assert.equal(restored.coins, reserve);
  assert.equal(restored.towers[1].hp, hp);
  assert.equal(restored.events.some(event => event.type === 'repair'), false);

  restored.cheats.infiniteResources = true;
  restored.towers[0].cooldown = 0;
  tick(restored, .1);
  assert.equal(restored.towers[1].hp, 2 * hp);
  assert.equal(restored.coins, 1e9);
  assert.deepEqual(restored.events.filter(event => event.type === 'repair').map(event => event.amount), [hp]);
});
