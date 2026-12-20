import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FLOOD_WATER, validateFloodWater, initializeFloodWater, getFloodDepth,
  getFloodSurface, isFloodContact, canFloodEnter, seedFloodCell,
  getFloodVolume, advanceFloodWater, clearFloodDepth,
} from '../src/flood.js';
import { createLevel, startWave, tick, placeTower, usePurge, validateState } from '../src/engine.js';
import { encodeState, decodeState } from '../src/storage.js';

function grid(depths = [100, 20, 0], elevations = depths.map(() => 0)) {
  return { width: depths.length, height: 1,
    flood: { x: 0, y: 0, hp: 1000, expansionPoints: 500, depths: Object.fromEntries(depths.flatMap((depth, i) => depth > 0 ? [[String(i), depth]] : [])) },
    tiles: depths.map((depth, x) => ({ x, y: 0, terrain: 'grass', elevation: elevations[x], slime: depth > 0 ? 7 : 0, slow: 0 })),
  };
}
const copy = state => JSON.parse(JSON.stringify(state));
const close = (actual, expected, epsilon = 1e-8) => assert.ok(Math.abs(actual - expected) <= epsilon, `${actual} != ${expected}`);

test('legacy saves migrate occupied tiles to independent initial fluid depth', () => {
  const state = grid([100, 1, 0]); delete state.flood.depths;
  state.tiles[0].slime = 1000; state.tiles[1].slime = .01;
  assert.equal(getFloodDepth(state, state.tiles[0]), 100);
  assert.equal(validateFloodWater(state), true);
  initializeFloodWater(state);
  assert.deepEqual(state.flood.depths, { 0: 100, 1: 100 });
  assert.equal(getFloodDepth(state, state.tiles[2]), 0);
});
test('occupied water levels conservatively without negative depths or automatic infection', () => {
  const state = grid(); const before = getFloodVolume(state);
  for (let i = 0; i < 30; i++) advanceFloodWater(state, .1);
  close(getFloodVolume(state), before);
  assert.ok(getFloodDepth(state, state.tiles[0]) < 100);
  assert.ok(getFloodDepth(state, state.tiles[1]) > 20);
  assert.equal(state.tiles[2].slime, 0);
  assert.ok(Object.values(state.flood.depths).every(value => value >= 0 && Number.isFinite(value)));
});
test('spill and damage require a positive wet head strictly above target elevation', () => {
  const state = grid([100, 0], [0, 100]);
  assert.equal(getFloodSurface(state, state.tiles[0]), 100);
  assert.equal(canFloodEnter(state, ...state.tiles), false);
  assert.equal(isFloodContact(state, state.tiles[0], 100), false);
  state.tiles[1].elevation = 99;
  assert.equal(canFloodEnter(state, ...state.tiles), true);
  state.tiles[0].slow = 1; assert.equal(canFloodEnter(state, ...state.tiles), false);
  state.tiles[0].slow = 0; state.tiles[1].terrain = 'rock';
  assert.equal(canFloodEnter(state, ...state.tiles), false);
});
test('negative beds and player terrain edits affect head without creating volume', () => {
  const state = grid([100, 0], [-1000, -950]);
  assert.equal(getFloodSurface(state, state.tiles[0]), -900);
  assert.equal(canFloodEnter(state, ...state.tiles), true);
  const volume = getFloodVolume(state); state.tiles[0].elevation = 1000;
  assert.equal(getFloodSurface(state, state.tiles[0]), 1100);
  assert.equal(getFloodVolume(state), volume);
});
test('one existing generated-point stream pumps source volume but never spends expansion points', () => {
  const state = grid([100, 0]); advanceFloodWater(state, 1, 500);
  close(getFloodVolume(state), 100 + FLOOD_WATER.depthPer500Points);
  assert.equal(state.flood.expansionPoints, 500);
  assert.equal(state.tiles[1].slime, 0);
});
test('a funded seed transfers existing water, preserves health and respects Frost', () => {
  const state = grid([100, 0]);
  state.tiles[0].slow = 1; assert.equal(seedFloodCell(state, state.tiles[1]), null);
  state.tiles[0].slow = 0; const seeded = seedFloodCell(state, state.tiles[1]);
  assert.equal(seeded.depth, 10); assert.equal(state.tiles[1].slime, 0);
  assert.equal(state.tiles[0].slime, 7);
  state.tiles[1].slime = 7; close(getFloodVolume(state), 100);
  close(getFloodDepth(state, state.tiles[0]), 90);
  const legacy = grid([100, 100, 0]); delete legacy.flood.depths;
  const migrated = seedFloodCell(legacy, legacy.tiles[2]);
  assert.equal(migrated.depth, 10); legacy.tiles[2].slime = 7;
  close(getFloodVolume(legacy), 200, 1e-8);
});
test('impounded source production eventually overtops initially protective terrain', () => {
  const state = grid([100, 0], [0, 100]);
  assert.equal(canFloodEnter(state, ...state.tiles), false);
  advanceFloodWater(state, .5, 50);
  assert.equal(canFloodEnter(state, ...state.tiles), true);
  assert.equal(isFloodContact(state, state.tiles[0], 100), true);
});
test('fixed flow steps survive frame subdivision and exact JSON restoration', () => {
  const whole = grid(), split = copy(whole);
  advanceFloodWater(whole, .2, 100);
  for (let i = 0; i < 10; i++) advanceFloodWater(split, .02, 10);
  for (const tile of whole.tiles) close(getFloodDepth(whole, tile), getFloodDepth(split, split.tiles[tile.x]));
  const restored = copy(split); advanceFloodWater(split, .07, 35); advanceFloodWater(restored, .07, 35);
  assert.deepEqual(restored, split);
});
test('destroyed sources stop pumping and cleared cells retain no active water', () => {
  const state = grid(); state.flood.hp = 0;
  const before = getFloodVolume(state); advanceFloodWater(state, 1, 500);
  close(getFloodVolume(state), before);
  state.tiles[1].slime = 0; clearFloodDepth(state, state.tiles[1]);
  assert.equal(getFloodDepth(state, state.tiles[1]), 0);
  assert.equal(state.flood.depths[1], undefined);
});
test('invalid time, volume and sparse save keys reject without mutation', () => {
  for (const [seconds, points] of [[-1, 0], [Infinity, 0], [1.1, 0], [.1, -1], [.1, Infinity], [0, 1]]) {
    const state = grid(), before = copy(state);
    assert.throws(() => advanceFloodWater(state, seconds, points));
    assert.deepEqual(state, before);
  }
  for (const depths of [{ '-1': 3 }, { '00': 3 }, { 3: 3 }, { 0: -3 }, { 0: Infinity }]) {
    const state = grid(); state.flood.depths = depths;
    assert.equal(validateFloodWater(state), false);
    assert.throws(() => advanceFloodWater(state, .1));
  }
  const malformed = grid(); malformed.flood.waterRemainder = { seconds: 0, points: 1 };
  assert.equal(validateFloodWater(malformed), false);
  const badSource = grid(); badSource.flood.x = -1; const before = copy(badSource);
  assert.throws(() => advanceFloodWater(badSource, .1)); assert.deepEqual(badSource, before);
});

function isolatedLevel() {
  const state = createLevel(2);
  for (const tile of state.tiles) { tile.terrain = 'grass'; tile.slime = 0; }
  state.flood.depths = {}; state.flood.baseGeneration = 0; state.flood.expansionPoints = 0;
  return state;
}
const cell = (state, x, y) => state.tiles[y * state.width + x];
function wet(state, x, y, depth = 100, hp = 1000) {
  const tile = cell(state, x, y); tile.slime = tile.maxSlime = hp;
  state.flood.depths[y * state.width + x] = depth;
  return tile;
}
test('actual game spends 500 once per new wet tile and conserves transferred volume', () => {
  const state = isolatedLevel(); wet(state, state.flood.x, state.flood.y, 200);
  state.flood.expansionPoints = 5000; state.cheats.enabled = state.cheats.invincible = true;
  startWave(state); tick(state, .1);
  assert.equal(state.tiles.filter(tile => tile.slime > 0).length, 11);
  assert.equal(state.flood.expansionPoints, 0); close(getFloodVolume(state), 200);
  assert.equal(state.flood.hp, 1000);
});
test('actual home and raised defenses resist level water, then take damage when overtopped', () => {
  const state = isolatedLevel(); wet(state, 4, 8, 100);
  startWave(state); tick(state, .1); assert.equal(state.core.hp, 1000);
  state.flood.depths[8 * state.width + 4] = 110;
  tick(state, .1); assert.ok(state.core.hp < 1000);
  const wallState = isolatedLevel(); cell(wallState, 5, 5).elevation = 100;
  const wall = placeTower(wallState, 'barrier', 5, 5).tower;
  wet(wallState, 4, 5, 100); startWave(wallState); tick(wallState, .1);
  assert.equal(wall.hp, 500);
  wallState.flood.depths[5 * state.width + 4] = 110; tick(wallState, .1);
  assert.ok(wall.hp < 500);
});
test('soldiers on raised ground take incoming damage only after liquid reaches their height', () => {
  const state = isolatedLevel(); state.coins = 1000; cell(state, 5, 5).elevation = 100;
  placeTower(state, 'barracks', 5, 5); wet(state, 4, 5, 100);
  startWave(state); tick(state, .1); assert.equal(state.soldiers[0].hp, 100);
  state.flood.depths[5 * state.width + 4] = 110; tick(state, .1);
  assert.ok(state.soldiers[0].hp < 100);
});
test('freeze cheat stops pumping and flow; defeating a cell removes its liquid', () => {
  const state = createLevel(2); state.cheats.enabled = state.cheats.freezeFlood = true;
  const before = copy(state.flood); startWave(state); tick(state, 1);
  assert.deepEqual(state.flood, before);
  const clear = isolatedLevel(); const tile = wet(clear, 4, 5, 100);
  startWave(clear); assert.equal(usePurge(clear, 4, 5).ok, true);
  assert.equal(tile.slime, 0); assert.equal(getFloodDepth(clear, tile), 0);
  assert.equal(clear.flood.depths[5 * clear.width + 4], undefined);
});
test('destroyed central nodes stop liquid production and remove their own water', () => {
  const state = isolatedLevel(); const source = wet(state, state.flood.x, state.flood.y, 100, 1);
  state.flood.hp = 1; placeTower(state, 'bolt', 12, 0); startWave(state); tick(state, .1);
  assert.equal(state.phase, 'won'); assert.equal(state.flood.hp, 0);
  assert.equal(source.slime, 0); assert.equal(getFloodDepth(state, source), 0);
});
test('compact saves retain sparse liquid/remainders and legacy saves remain resumable', () => {
  const state = createLevel(2); startWave(state); tick(state, .05);
  const encoded = encodeState(state); assert.equal(encoded.encoding, 'tile-runs-v1');
  const restored = decodeState(encoded); assert.deepEqual(restored.flood, state.flood);
  tick(state, .15); tick(restored, .15); assert.deepEqual(restored, state);
  delete restored.flood.depths; delete restored.flood.waterRemainder;
  assert.equal(validateState(restored), true); tick(restored, .1);
  assert.equal(validateState(restored), true); assert.ok(restored.flood.depths);
  restored.flood.depths[-1] = 10; assert.equal(validateState(restored), false);
});
test('incremental burst frontier chooses the same funded cells as fresh per-spread frontiers', () => {
  const whole = createLevel(2), split = copy(whole);
  for (const state of [whole, split]) {
    state.flood.baseGeneration = 0; state.cheats.enabled = state.cheats.invincible = true;
    startWave(state);
  }
  whole.flood.expansionPoints = 5000; tick(whole, .1);
  for (let i = 0; i < 10; i++) { split.flood.expansionPoints = 500; tick(split, .01); }
  const occupiedIndexes = state => state.tiles.flatMap((tile, i) => tile.slime > 0 ? [i] : []);
  assert.deepEqual(occupiedIndexes(whole), occupiedIndexes(split));
  assert.equal(whole.randomState, split.randomState);
});
