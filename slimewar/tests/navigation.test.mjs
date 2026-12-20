import test from 'node:test';
import assert from 'node:assert/strict';
import { SOLDIER_MAX_STEP, soldierEdge, findSoldierStep } from '../src/navigation.js';
import { createLevel, placeTower, startWave, tick, quoteTerrainEdit, applyTerrainEdit, validateState } from '../src/engine.js';

const tile = (state, x, y) => state.tiles[y * state.width + x];
const copy = state => JSON.parse(JSON.stringify(state));
const grid = () => ({ width: 5, height: 5, tiles: Array.from({ length: 25 }, (_, i) => ({ x: i % 5, y: Math.floor(i / 5), terrain: 'grass', elevation: 0, slime: 0 })) });
function encounter() {
  const state = createLevel(2); state.coins = 100000;
  state.cheats.enabled = true; state.cheats.freezeFlood = true;
  for (const point of state.tiles) point.slime = 0;
  for (let y = 3; y <= 7; y++) for (let x = 3; x <= 9; x++) Object.assign(tile(state, x, y), { terrain: 'grass', elevation: 0 });
  const tower = placeTower(state, 'barracks', 5, 5).tower;
  const terraformer = placeTower(state, 'terraform', 3, 3).tower;
  Object.assign(tile(state, 8, 5), { slime: 10000, maxSlime: 10000 });
  const soldier = state.soldiers[0];
  startWave(state);
  return { state, tower, terraformer, soldier };
}

test('soldier edges accept exact ten-unit climbs and descents, including negative heights', () => {
  const state = grid(), from = { x: 1, y: 1 }, to = { x: 2, y: 1 };
  assert.equal(SOLDIER_MAX_STEP, 10);
  for (const [a, b, allowed] of [[0, 10, true], [10, 0, true], [-10, 0, true], [0, -10, true], [-1000, -990, true], [990, 1000, true], [0, 11, false], [11, 0, false], [-10, 10, false]]) {
    tile(state, from.x, from.y).elevation = a; tile(state, to.x, to.y).elevation = b;
    const result = soldierEdge(state, from, to);
    assert.equal(result.ok, allowed, `${a} to ${b}`); assert.equal(result.heightChange, b - a);
  }
});

test('invalid coordinates, non-neighbors, terrain and tuning reject without mutation', () => {
  const state = grid(), from = { x: 1, y: 1 }, to = { x: 2, y: 1 };
  const original = JSON.stringify(state);
  for (const [a, b, step] of [[from, { x: -1, y: 1 }, 10], [from, { x: 1.5, y: 1 }, 10], [from, { x: 2, y: 2 }, 10], [from, from, 10], [from, to, -1], [from, to, NaN]]) assert.equal(soldierEdge(state, a, b, step).ok, false);
  assert.equal(JSON.stringify(state), original);
  for (const terrain of ['water', 'rock']) {
    tile(state, to.x, to.y).terrain = terrain;
    const before = JSON.stringify(state); assert.equal(soldierEdge(state, from, to).ok, false); assert.equal(JSON.stringify(state), before);
  }
  tile(state, to.x, to.y).terrain = 'grass'; tile(state, to.x, to.y).elevation = Infinity;
  assert.equal(soldierEdge(state, from, to).ok, false);
});

test('routing preserves flat-ground direction and takes a reachable detour around a cliff', () => {
  const state = grid(), soldier = { cellX: 1, cellY: 2 }, tower = { x: 1, y: 2 };
  tile(state, 3, 2).slime = 20;
  assert.deepEqual(findSoldierStep(state, soldier, tower), { x: 2, y: 2 });
  tile(state, 2, 2).elevation = 20;
  assert.deepEqual(findSoldierStep(state, soldier, tower), { x: 1, y: 1 });
  tile(state, 1, 1).terrain = 'water';
  assert.deepEqual(findSoldierStep(state, soldier, tower), { x: 1, y: 3 });
});

test('isolated cliffs, map edges and patrol radius cannot produce an illegal route', () => {
  const state = grid(), soldier = { cellX: 0, cellY: 0 }, tower = { x: 0, y: 0 };
  tile(state, 2, 0).slime = 20;
  assert.deepEqual(findSoldierStep(state, soldier, tower), { x: 1, y: 0 });
  assert.equal(findSoldierStep(state, soldier, tower, { range: 1 }), null);
  tile(state, 1, 0).elevation = 20; tile(state, 0, 1).elevation = -20;
  assert.equal(findSoldierStep(state, soldier, tower), null);
  assert.equal(findSoldierStep(state, { cellX: -1, cellY: 0 }, tower), null);
});

test('actual terrain transactions reroute soldiers and restoring a ramp reopens the direct path', () => {
  const { state, tower, terraformer, soldier } = encounter();
  const selected = [{ x: 6, y: 5 }];
  assert.deepEqual(findSoldierStep(state, soldier, tower), selected[0]);
  const raise = quoteTerrainEdit(state, terraformer.id, selected, 20);
  assert.equal(applyTerrainEdit(state, terraformer.id, selected, 20, raise.transactionId).ok, true);
  assert.deepEqual(findSoldierStep(state, soldier, tower), { x: 5, y: 4 });
  tick(state, .1); assert.deepEqual(soldier.waypoint, { x: 5, y: 4 });
  const lower = quoteTerrainEdit(state, terraformer.id, selected, -10);
  assert.equal(applyTerrainEdit(state, terraformer.id, selected, -10, lower.transactionId).ok, true);
  assert.deepEqual(findSoldierStep(state, { cellX: 5, cellY: 5 }, tower), selected[0]);
});

test('an edit during movement retreats at normal speed instead of teleporting or crossing the cliff', () => {
  const { state, terraformer, soldier } = encounter();
  tick(state, .1); tick(state, .1);
  assert.ok(soldier.x > 5 && soldier.x < 6); assert.deepEqual(soldier.waypoint, { x: 6, y: 5 });
  const before = { x: soldier.x, y: soldier.y };
  const quote = quoteTerrainEdit(state, terraformer.id, [{ x: 6, y: 5 }], 20);
  assert.equal(applyTerrainEdit(state, terraformer.id, [{ x: 6, y: 5 }], 20, quote.transactionId).ok, true);
  assert.deepEqual({ x: soldier.x, y: soldier.y }, before, 'editing itself never moves the soldier');
  tick(state, .05);
  assert.ok(soldier.x < before.x && soldier.x > 5, 'retreat is continuous, not a snap');
  assert.ok(Math.abs(before.x - soldier.x - .05 * 1.85) < 1e-8);
  assert.equal(soldier.y, 5); assert.equal(soldier.cellX, 5); assert.deepEqual(soldier.waypoint, { x: 5, y: 5 });
  const restored = copy(state); assert.equal(validateState(restored), true);
  tick(state, .1); tick(restored, .1);
  assert.deepEqual(restored, state, 'a saved retreat resumes deterministically');
  assert.equal(soldier.x, 5); assert.equal(soldier.y, 5);
  assert.deepEqual(soldier.waypoint, { x: 5, y: 4 }, 'replan only after returning to the anchor');
});

test('old saved waypoints are revalidated before motion and a new water obstacle cannot be crossed', () => {
  const { state, soldier } = encounter();
  Object.assign(soldier, { x: 5.25, y: 5, cellX: 5, cellY: 5, waypoint: { x: 6, y: 5 } });
  tile(state, 6, 5).terrain = 'water';
  const restored = copy(state); assert.equal(validateState(restored), true);
  tick(restored, .05);
  const next = restored.soldiers[0];
  assert.ok(next.x < 5.25 && next.x > 5); assert.equal(next.y, 5);
  assert.deepEqual(next.waypoint, { x: 5, y: 5 });
});
