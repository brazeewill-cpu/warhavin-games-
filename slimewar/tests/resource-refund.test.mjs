import test from 'node:test';
import assert from 'node:assert/strict';
import { createLevel, placeTower, sellTower, validateState } from '../src/engine.js';
import { encodeState, decodeState } from '../src/storage.js';

function fixture(type = 'bolt') {
  const state = createLevel(1); state.coins = 10_000;
  for (const [x, y] of [[20, 20], [24, 20]]) Object.assign(state.tiles[y * state.width + x], { terrain:'grass', elevation:0, slime:0 });
  const placed = placeTower(state, type, 20, 20);
  assert.equal(placed.ok, true, placed.reason);
  state.events = [];
  return { state, tower:placed.tower };
}

function refusesUnchanged(state, id) {
  const before = structuredClone(state), result = sellTower(state, id);
  assert.equal(result.ok, false);
  assert.match(result.reason, /invalid|finite|resource|refund|recycl|safe/i);
  assert.deepEqual(state, before, 'a refused recycle must preserve bank, defenses, soldiers and events');
}

test('ordinary recycling refunds sixty percent and emits the existing sale event', () => {
  const {state, tower} = fixture(), bank = state.coins;
  const result = sellTower(state, tower.id);
  assert.deepEqual(result, {ok:true, refund:42});
  assert.equal(state.coins, bank + 42); assert.equal(state.towers.length, 0);
  assert.deepEqual(state.events, [{type:'sell', towerId:tower.id, x:20, y:20}]);
  assert.equal(validateState(state), true);
});

test('rounding applies only to the refund and preserves fractional bank points', () => {
  const {state, tower} = fixture(); state.coins = 12.25; tower.spent = 73;
  assert.deepEqual(sellTower(state, tower.id), {ok:true, refund:43});
  assert.equal(state.coins, 55.25); assert.equal(validateState(state), true);
});

test('a validated large refund saturates the bank without corrupting its save', () => {
  const {state, tower} = fixture(); state.coins = tower.spent = Number.MAX_VALUE;
  assert.equal(validateState(state), true);
  const result = sellTower(state, tower.id);
  assert.equal(result.ok, true); assert.ok(Number.isFinite(result.refund)); assert.ok(result.refund > Number.MAX_VALUE / 2);
  assert.equal(state.coins, Number.MAX_VALUE); assert.equal(state.towers.length, 0); assert.equal(validateState(state), true);
  const restored = decodeState(encodeState(state));
  assert.equal(restored.coins, Number.MAX_VALUE); assert.equal(restored.towers.length, 0); assert.equal(validateState(restored), true);
});

test('an already full finite bank still permits normal recycling', () => {
  const {state, tower} = fixture(); state.coins = Number.MAX_VALUE;
  assert.deepEqual(sellTower(state, tower.id), {ok:true, refund:42});
  assert.equal(state.coins, Number.MAX_VALUE); assert.equal(state.towers.length, 0); assert.equal(validateState(state), true);
});

test('recycling one barracks removes exactly its five soldiers and preserves the other squad', () => {
  const {state, tower} = fixture('barracks');
  const other = placeTower(state, 'barracks', 24, 20); assert.equal(other.ok, true, other.reason);
  const preserved = structuredClone(state.soldiers.filter(soldier => soldier.towerId === other.tower.id));
  const bank = state.coins;
  assert.equal(state.soldiers.length, 10);
  assert.deepEqual(sellTower(state, tower.id), {ok:true, refund:96});
  assert.equal(state.coins, bank + 96); assert.deepEqual(state.soldiers, preserved);
  assert.deepEqual(state.towers.map(item => item.id), [other.tower.id]); assert.equal(validateState(state), true);
});

test('nonfinite negative and nonnumeric direct banks reject before any mutation', () => {
  for (const value of [NaN, Infinity, -Infinity, -1, -Number.MIN_VALUE, undefined, null, '100']) {
    const {state, tower} = fixture('barracks'); state.coins = value;
    refusesUnchanged(state, tower.id);
  }
});

test('nonfinite negative and nonnumeric direct spending histories reject before any mutation', () => {
  for (const value of [NaN, Infinity, -Infinity, -1, -Number.MIN_VALUE, undefined, null, '70']) {
    const {state, tower} = fixture('barracks'); tower.spent = value;
    refusesUnchanged(state, tower.id);
  }
});

test('phase and missing-defense diagnostics retain precedence over invalid arithmetic', () => {
  const {state, tower} = fixture(); state.coins = NaN; tower.spent = Infinity; state.phase = 'won';
  let before = structuredClone(state);
  assert.deepEqual(sellTower(state, tower.id), {ok:false, reason:'This level has ended.'}); assert.deepEqual(state, before);
  state.phase = 'build'; before = structuredClone(state);
  assert.deepEqual(sellTower(state, 999), {ok:false, reason:'Select a defense.'}); assert.deepEqual(state, before);
});

test('zero bank and a zero recorded construction cost remain supported', () => {
  const {state, tower} = fixture(); state.coins = 0; tower.spent = 0;
  assert.deepEqual(sellTower(state, tower.id), {ok:true, refund:0});
  assert.equal(state.coins, 0); assert.equal(state.towers.length, 0); assert.equal(validateState(state), true);
});
