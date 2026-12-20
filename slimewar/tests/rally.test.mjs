import test from 'node:test';
import assert from 'node:assert/strict';
import { createLevel, placeTower, previewBarracksRally, setBarracksRally } from '../src/engine.js';
import { canSoldierRally, findSoldierRallyStep, findSoldierStep, soldierEdge } from '../src/navigation.js';
import { decodeState, encodeState } from '../src/storage.js';
import { restoreState } from '../src/validate.js';

const grid = () => ({ width: 9, height: 9, tiles: Array.from({ length: 81 }, (_, i) => ({
  x: i % 9, y: Math.floor(i / 9), terrain: 'grass', elevation: 0, slime: 0,
})) });
const tile = (state, x, y) => state.tiles[y * state.width + x];
const squad = target => ({ soldier: { cellX: 4, cellY: 4, x: 4, y: 4 }, tower: { x: 4, y: 4, rallyTarget: target } });

function barracksFixture() {
  const state = createLevel(1, 'tutorial', 4);
  state.coins = 160;
  const { ok, tower } = placeTower(state, 'barracks', 5, 3);
  assert.equal(ok, true);
  for (let y = 0; y <= 7; y++) {
    for (let x = 1; x <= 9; x++) Object.assign(tile(state, x, y), { terrain: 'grass', elevation: 0 });
  }
  return { state, tower };
}

test('rally path follows orthogonal grass and waits at its destination without mutation', () => {
  const state = grid(), { soldier, tower } = squad({ x: 7, y: 4 });
  const before = JSON.stringify({ state, soldier, tower });
  assert.equal(canSoldierRally(state, tower, tower.rallyTarget), true);
  assert.deepEqual(findSoldierRallyStep(state, soldier, tower), { x: 5, y: 4 });
  assert.equal(JSON.stringify({ state, soldier, tower }), before);
  const points = [];
  for (let step = 0; step < 8; step++) {
    const next = findSoldierRallyStep(state, soldier, tower);
    if (!next) break;
    assert.equal(soldierEdge(state, { x: soldier.cellX, y: soldier.cellY }, next).ok, true);
    points.push(next); soldier.cellX = next.x; soldier.cellY = next.y;
  }
  assert.deepEqual(points, [{ x: 5, y: 4 }, { x: 6, y: 4 }, { x: 7, y: 4 }]);
  assert.equal(findSoldierRallyStep(state, soldier, tower), null);
  assert.equal(canSoldierRally(state, tower, { x: tower.x, y: tower.y }), true);
});

test('a rally detours around cliffs and water, then uses a reopened ten-unit ramp', () => {
  const state = grid(), { soldier, tower } = squad({ x: 6, y: 4 });
  tile(state, 5, 4).elevation = 20;
  assert.deepEqual(findSoldierRallyStep(state, soldier, tower), { x: 4, y: 3 });
  tile(state, 4, 3).terrain = 'water';
  assert.deepEqual(findSoldierRallyStep(state, soldier, tower), { x: 4, y: 5 });
  tile(state, 5, 4).elevation = 10;
  assert.deepEqual(findSoldierRallyStep(state, soldier, tower), { x: 5, y: 4 });
  tile(state, 5, 4).elevation = -10;
  assert.deepEqual(findSoldierRallyStep(state, soldier, tower), { x: 5, y: 4 });
});

test('isolated terrain, unreachable heights and blocked patrol detours produce no step', () => {
  const state = grid(), { soldier, tower } = squad({ x: 6, y: 4 });
  tile(state, 6, 4).elevation = 20;
  assert.equal(canSoldierRally(state, tower, tower.rallyTarget), false);
  assert.equal(findSoldierRallyStep(state, soldier, tower), null);
  tile(state, 6, 4).elevation = 0;
  for (const [x, y] of [[3, 4], [5, 4], [4, 3], [4, 5]]) tile(state, x, y).terrain = 'rock';
  assert.equal(canSoldierRally(state, tower, tower.rallyTarget), false);
  assert.equal(findSoldierRallyStep(state, soldier, tower), null);
  const edge = grid(), edgeTower = { x: 0, y: 0, rallyTarget: { x: 4, y: 0 } };
  tile(edge, 3, 0).terrain = 'water'; tile(edge, 3, 1).terrain = 'rock';
  assert.equal(canSoldierRally(edge, edgeTower, edgeTower.rallyTarget), false, 'the only detour would leave the four-tile patrol disk');
});

test('invalid, off-grid, non-grass and out-of-range rally targets are rejected purely', () => {
  const state = grid(), { soldier, tower } = squad(null);
  for (const target of [undefined, null, {}, { x: -1, y: 4 }, { x: 9, y: 4 }, { x: 4.5, y: 4 }, { x: NaN, y: 4 }, { x: 8, y: 5 }]) {
    tower.rallyTarget = target;
    assert.equal(canSoldierRally(state, tower, target), false);
    assert.equal(findSoldierRallyStep(state, soldier, tower), null);
  }
  for (const terrain of ['rock', 'water']) {
    tower.rallyTarget = { x: 5, y: 4 }; tile(state, 5, 4).terrain = terrain;
    const before = JSON.stringify(state);
    assert.equal(canSoldierRally(state, tower, tower.rallyTarget), false);
    assert.equal(findSoldierRallyStep(state, soldier, tower), null);
    assert.equal(JSON.stringify(state), before);
  }
  tower.rallyTarget = { x: 4, y: 4 };
  assert.equal(findSoldierRallyStep(state, { cellX: -1, cellY: 4 }, tower), null);
});

test('rally routing ignores unrelated Flood but legacy pursuit retains its existing behavior', () => {
  const state = grid(), { soldier, tower } = squad({ x: 6, y: 4 });
  tile(state, 2, 4).slime = 20;
  assert.deepEqual(findSoldierStep(state, soldier, tower), { x: 3, y: 4 });
  assert.deepEqual(findSoldierRallyStep(state, soldier, tower), { x: 5, y: 4 });
  delete tower.rallyTarget;
  assert.equal(findSoldierRallyStep(state, soldier, tower), null);
  assert.deepEqual(findSoldierStep(state, soldier, tower), { x: 3, y: 4 });
});

test('Barracks preview gives the saved order and live first step the same detour', () => {
  const { state, tower } = barracksFixture();
  const point = { x: 7, y: 3 };
  tile(state, 6, 3).elevation = 20;
  const before = structuredClone(state);
  const expected = {
    ok: true, ...point, reason: null,
    path: [{ x: 5, y: 3 }, { x: 5, y: 2 }, { x: 6, y: 2 }, { x: 7, y: 2 }, point],
  };
  const preview = previewBarracksRally(state, tower.id, point);
  assert.deepEqual(preview, expected);
  assert.deepEqual(state, before);
  preview.path[0].x = 0;
  preview.path.at(-1).y = 0;
  assert.deepEqual(previewBarracksRally(state, tower.id, point), expected);

  assert.equal(setBarracksRally(state, tower.id, point).ok, true);
  const soldier = state.soldiers.find(soldier => soldier.towerId === tower.id);
  assert.ok(soldier);
  assert.deepEqual(findSoldierRallyStep(state, soldier, tower), expected.path[1]);
  const restored = restoreState(decodeState(encodeState(state)));
  assert.ok(restored);
  assert.deepEqual(restored.towers[0].rallyTarget, point);
  assert.deepEqual(previewBarracksRally(restored, tower.id, point), expected);
  tile(restored, 5, 2).terrain = 'water';
  assert.deepEqual(previewBarracksRally(restored, tower.id, point).path[1], { x: 5, y: 4 });
});

test('Barracks preview distinguishes invalid points, terrain, and unavailable towers', () => {
  const { state, tower } = barracksFixture();
  const point = { x: 6, y: 3 };
  assert.equal(previewBarracksRally(null, tower.id, point), null);
  assert.equal(previewBarracksRally(state, tower.id + 1, point), null);
  assert.equal(previewBarracksRally({ ...state, phase: 'won' }, tower.id, point), null);
  assert.equal(previewBarracksRally({ ...state, towers: [{ ...tower, hp: 0 }] }, tower.id, point), null);
  assert.equal(previewBarracksRally({ ...state, towers: [{ ...tower, type: 'barrier' }] }, tower.id, point), null);
  assert.deepEqual(previewBarracksRally(state, tower.id, tower), {
    ok: true, x: 5, y: 3, path: [{ x: 5, y: 3 }], reason: null,
  });
  assert.deepEqual(previewBarracksRally(state, tower.id, { x: 5.5, y: 3 }), {
    ok: false, x: null, y: 3, path: [], reason: 'Choose a tile on the map.',
  });
  assert.deepEqual(previewBarracksRally(state, tower.id, { x: -1, y: 3 }), {
    ok: false, x: -1, y: 3, path: [], reason: 'Choose a tile on the map.',
  });
  assert.deepEqual(previewBarracksRally(state, tower.id, { x: 10, y: 3 }), {
    ok: false, x: 10, y: 3, path: [], reason: 'Choose a rally point within 4 tiles of the Barracks.',
  });
  const destination = tile(state, point.x, point.y);
  destination.terrain = 'rock';
  assert.equal(previewBarracksRally(state, tower.id, point).reason, 'The Barracks and rally point need to be on grass.');
  Object.assign(destination, { terrain: 'grass', elevation: NaN });
  assert.equal(previewBarracksRally(state, tower.id, point).reason, 'This route needs valid terrain heights.');
  destination.elevation = 20;
  const before = structuredClone(state);
  assert.deepEqual(previewBarracksRally(state, tower.id, point), {
    ok: false, ...point, path: [], reason: 'The rally point needs connected grass with height steps of 10 units or less.',
  });
  assert.deepEqual(setBarracksRally(state, tower.id, point), {
    ok: false, reason: 'Choose reachable grass within four tiles of the barracks.',
  });
  assert.deepEqual(state, before);
});

test('Barracks preview reads only tiles inside the four-tile patrol disk', () => {
  const { state, tower } = barracksFixture();
  const reads = new Set();
  let total = 0;
  state.tiles = new Proxy(state.tiles, {
    get(tiles, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key)) {
        reads.add(Number(key));
        total++;
      }
      return Reflect.get(tiles, key, receiver);
    },
  });
  assert.equal(previewBarracksRally(state, tower.id, { x: 10, y: 3 }).ok, false);
  assert.equal(total, 0);
  assert.equal(previewBarracksRally(state, tower.id, { x: 5, y: 7 }).ok, true);
  assert.ok(reads.size > 4 && reads.size <= 49);
  assert.ok(total <= 49 * 4 * 2 + 2);
  for (const index of reads) {
    const x = index % state.width;
    const y = Math.floor(index / state.width);
    assert.ok(Math.hypot(x - tower.x, y - tower.y) <= 4, `out-of-range tile read at ${x},${y}`);
  }
});
