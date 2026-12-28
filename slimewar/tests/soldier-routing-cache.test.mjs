import { legacyGame } from './fixtures/legacy-squad.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as game from '../src/engine.js';
import { createSoldierRouteCache, SOLDIER_ROUTE_CACHE_LIMIT, findSoldierStep, findSoldierRallyStep } from '../src/navigation.js';
import { runRoutingSequence, runClearedRouteSequence, routingFingerprint } from '../scripts/benchmark-idle-soldiers.mjs';

const grid = () => ({ width: 32, height: 32, tiles: Array.from({ length: 1024 }, (_, index) => ({ x: index % 32, y: Math.floor(index / 32), terrain: 'grass', elevation: 0, slime: 0 })) });
const cell = (state, x, y) => state.tiles[y * state.width + x];
const soldier = (x = 15, y = 15) => ({ cellX: x, cellY: y });

test('co-located idle soldiers perform one null search and return copied diagnostics', () => {
  const state = grid(), tower = { x: 15, y: 15 }, routes = createSoldierRouteCache(state), before = structuredClone(state);
  for (let index = 0; index < 5; index++) assert.equal(routes.patrol(soldier(), tower), null);
  assert.deepEqual(routes.getStats(), { requests: 5, searches: 1, hits: 4, invalidations: 0, evictions: 0, maxSize: 1, size: 1, capacity: 256 });
  routes.getStats().searches = 100; assert.equal(routes.getStats().searches, 1); assert.deepEqual(state, before);
});

test('cached patrol points preserve BFS tie order without sharing mutable waypoints', () => {
  const state = grid(), tower = { x: 15, y: 15 }, routes = createSoldierRouteCache(state);
  cell(state, 13, 15).slime = cell(state, 17, 15).slime = 100;
  const first = routes.patrol(soldier(), tower), second = routes.patrol(soldier(), tower);
  assert.deepEqual(first, { x: 14, y: 15 }); assert.deepEqual(first, findSoldierStep(state, soldier(), tower));
  assert.notEqual(first, second); first.x = 0; second.y = 0;
  assert.deepEqual(routes.patrol(soldier(), tower), { x: 14, y: 15 }); assert.equal(routes.getStats().searches, 1);
});

test('rally destination, anchor and parent geometry use distinct cache entries', () => {
  const state = grid(), tower = { x: 15, y: 15, rallyTarget: { x: 17, y: 15 } }, routes = createSoldierRouteCache(state);
  assert.deepEqual(routes.rally(soldier(), tower), { x: 16, y: 15 });
  assert.deepEqual(routes.rally(soldier(), tower), findSoldierRallyStep(state, soldier(), tower));
  tower.rallyTarget = { x: 13, y: 15 }; assert.deepEqual(routes.rally(soldier(), tower), { x: 14, y: 15 });
  assert.deepEqual(routes.rally(soldier(14, 15), tower), { x: 13, y: 15 });
  cell(state, 17, 15).slime = 100;
  assert.deepEqual(routes.patrol(soldier(), tower), { x: 16, y: 15 });
  assert.equal(routes.patrol(soldier(), { x: 1, y: 1 }), null);
  assert.equal(routes.getStats().searches, 5); assert.equal(routes.getStats().hits, 1);
});

test('explicit invalidation refreshes cleared Flood and changed terrain without retaining old points', () => {
  const state = grid(), tower = { x: 15, y: 15 }, routes = createSoldierRouteCache(state);
  cell(state, 17, 15).slime = 10; assert.deepEqual(routes.patrol(soldier(), tower), { x: 16, y: 15 });
  cell(state, 17, 15).slime = 0; routes.invalidate(); assert.equal(routes.patrol(soldier(), tower), null);
  tower.rallyTarget = { x: 17, y: 15 }; assert.deepEqual(routes.rally(soldier(), tower), { x: 16, y: 15 });
  for (let y = 11; y <= 19; y++) cell(state, 16, y).elevation = 100;
  routes.invalidate(); assert.equal(routes.rally(soldier(), tower), null);
  assert.equal(routes.getStats().invalidations, 2); assert.equal(routes.getStats().size, 1);
});

test('FIFO eviction stays bounded and continues admitting searches beyond 256 distinct anchors', () => {
  const state = grid(), tower = { x: 15, y: 5 }, routes = createSoldierRouteCache(state);
  cell(state, 15, 6).slime = 100;
  for (let index = 0; index < 320; index++) {
    const unit = soldier(index % 32, Math.floor(index / 32));
    assert.deepEqual(routes.patrol(unit, tower), findSoldierStep(state, unit, tower));
  }
  let stats = routes.getStats(); assert.equal(stats.size, SOLDIER_ROUTE_CACHE_LIMIT); assert.equal(stats.maxSize, SOLDIER_ROUTE_CACHE_LIMIT); assert.equal(stats.evictions, 64);
  const recent = soldier(319 % 32, Math.floor(319 / 32)); routes.patrol(recent, tower); assert.equal(routes.getStats().hits, 1);
  routes.patrol(soldier(0, 0), tower); stats = routes.getStats(); assert.equal(stats.searches, 321); assert.equal(stats.evictions, 65); assert.equal(stats.size, SOLDIER_ROUTE_CACHE_LIMIT);
  routes.patrol(soldier(0, 0), tower); assert.equal(routes.getStats().hits, 2);
  routes.invalidate(); assert.equal(routes.getStats().size, 0); assert.deepEqual(routes.patrol(soldier(15, 5), tower), findSoldierStep(state, soldier(15, 5), tower));
});

// Executed against clean 0.9.1 commit 1c6c454b2f1a2d3c39aaa3cc394ec0e4a88213f8.
// Full-state JSON fingerprints include all gameplay, water, counters and events.
const originals = {
  idle: 'bc5558a89bad7d4633b8e36fbf36e763637875428acc0c7630b3368fe02cebfa',
  patrol: '34bba47a30b049e71e008e50ddac099bf1fe295dfff13d5b64835975bb647b05',
  rally: '494d68101aba6e8aa91dd3f32e6cf6832851898381e78c3ef9e85faebc911677',
  mixed: 'f1648422b59296a3d08bdb8fc8fa2f92960294e631189912b8d4e642bd8df67e',
};
for (const [mode, expected] of Object.entries(originals)) test(`120 ${mode} ticks preserve the original 0.9.1 full-state fingerprint`, () => {
  assert.equal(routingFingerprint(runRoutingSequence(legacyGame, mode)), expected);
});

test('an earlier soldier clearing a cached destination forces later soldiers to choose the remaining Flood', () => {
  const state = runClearedRouteSequence(legacyGame);
  assert.deepEqual(state.soldiers[0].waypoint, { x: 41, y: 20 });
  assert.deepEqual(state.soldiers[2].waypoint, { x: 40, y: 21 });
  assert.notEqual(state.soldiers[2].waypoint, state.soldiers[3].waypoint); assert.equal(state.kills, 1);
  assert.equal(routingFingerprint(state), 'f88af1dcf547e806ef7848ab8b0cb8e1daa598ac74d204b4420d8139c3a5616d');
});
