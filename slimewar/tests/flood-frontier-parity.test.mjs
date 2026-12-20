import test from 'node:test';
import assert from 'node:assert/strict';
import {
  craftBarrierCharge, createLevel, deployBarrierCharge, placeTower, startWave, tick, validateState,
} from '../src/engine.js';
import { getFloodVolume, setFloodDepth } from '../src/flood.js';
import { decodeState, encodeState } from '../src/storage.js';
import { restoreState } from '../src/validate.js';

const tileAt = (state, x, y) => state.tiles[y * state.width + x];
const spreadCells = state => state.events.filter(event => event.type === 'spread').map(({ x, y }) => [x, y]);

function grass(state, x, y, elevation = 0) {
  const tile = tileAt(state, x, y);
  Object.assign(tile, { terrain: 'grass', elevation });
  return tile;
}

function wet(state, x, y, depth, elevation = 0, hp = 100) {
  const tile = grass(state, x, y, elevation);
  tile.slime = tile.maxSlime = hp;
  setFloodDepth(state, tile, depth);
  return tile;
}

function board(seed = 1234) {
  const state = createLevel(2, 'campaign', seed);
  for (const tile of state.tiles) Object.assign(tile, { terrain: 'rock', slime: 0 });
  // Keep the isolated fixtures below the campaign's coverage loss threshold.
  for (let x = 75; x <= 105; x++) grass(state, x, 60);
  state.flood.baseGeneration = 0;
  state.flood.depths = {};
  wet(state, state.flood.x, state.flood.y, 100, 0, state.flood.hp);
  return state;
}

function launch(state, points) {
  state.flood.expansionPoints = points;
  assert.equal(startWave(state).ok, true);
}

test('funded edge and corner donors never reach across row boundaries', () => {
  const state = board();
  for (const [x, y] of [[199, 0], [0, 10], [0, 99]]) wet(state, x, y, 100);
  const reachable = [[198, 0], [199, 1], [0, 9], [1, 10], [0, 11], [0, 98], [1, 99]];
  const acrossRows = [[0, 1], [199, 9], [199, 98]];
  for (const [x, y] of [...reachable, ...acrossRows]) grass(state, x, y);
  launch(state, 4500);

  tick(state, .01);
  assert.deepEqual(spreadCells(state).sort(([ax, ay], [bx, by]) => ay - by || ax - bx), reachable);
  assert.ok(acrossRows.every(([x, y]) => tileAt(state, x, y).slime === 0));
  assert.equal(state.flood.expansionPoints, 1000);
  assert.equal(getFloodVolume(state), 400);
});

test('frost, equal heads and empty donors preserve credit until frost expires', () => {
  const state = board();
  const frozen = wet(state, 20, 20, 40);
  frozen.slow = .015;
  grass(state, 21, 20);
  wet(state, 30, 20, 10, -5);
  grass(state, 31, 20, 5);
  wet(state, 40, 20, 0, 100);
  grass(state, 41, 20);
  launch(state, 1500);
  const rng = state.randomState;

  tick(state, .01);
  tick(state, .01);
  assert.equal(frozen.slow, 0);
  assert.deepEqual(spreadCells(state), []);
  assert.equal(state.flood.expansionPoints, 1500);
  assert.equal(state.randomState, rng);

  tick(state, .01);
  assert.deepEqual(spreadCells(state), [[21, 20]]);
  assert.equal(state.flood.expansionPoints, 1000);
});

test('a target shared by two donors is seeded and funded only once', () => {
  const state = board();
  wet(state, 29, 30, 80);
  grass(state, 30, 30);
  wet(state, 31, 30, 140);
  launch(state, 1250);
  const rng = state.randomState;

  tick(state, .01);
  assert.deepEqual(spreadCells(state), [[30, 30]]);
  const index = 30 * state.width + 30;
  assert.equal(state.flood.depths[index - 1], 80);
  assert.equal(state.flood.depths[index], 10);
  assert.equal(state.flood.depths[index + 1], 130);
  assert.equal(state.flood.expansionPoints, 750);
  assert.equal(state.randomState, (rng + 2 * 0x9e3779b9) >>> 0);
});

test('a powered barrier and a ward block the frontier but an unpaid barrier lets it through', () => {
  const state = board();
  state.coins = 500;
  for (const node of state.resourceNodes) node.output = 0;
  wet(state, 30, 30, 90);
  wet(state, 40, 30, 90);
  for (const [x, y] of [[31, 30], [41, 30], [52, 30]]) grass(state, x, y);
  const barrier = placeTower(state, 'barrier', 31, 30);
  const foundry = placeTower(state, 'foundry', 52, 30);
  assert.equal(barrier.ok, true);
  assert.equal(foundry.ok, true);
  assert.equal(craftBarrierCharge(state, foundry.tower.id).ok, true);
  const ward = deployBarrierCharge(state, foundry.tower.id, 41, 30);
  assert.equal(ward.ok, true);
  launch(state, 1250);

  tick(state, .01);
  assert.equal(barrier.tower.powered, true);
  assert.equal(ward.tower.powered, true);
  assert.deepEqual(spreadCells(state), []);
  assert.equal(state.flood.expansionPoints, 1250);

  state.coins = 0;
  tick(state, .01);
  assert.equal(barrier.tower.powered, false);
  assert.equal(ward.tower.powered, true);
  assert.deepEqual(spreadCells(state), [[31, 30]]);
  assert.equal(state.flood.expansionPoints, 750);
});

test('depleted walls in a restored battle draw no upkeep and let Flood expand', () => {
  const state = board();
  state.coins = 500;
  for (const node of state.resourceNodes) node.output = 0;
  wet(state, 30, 30, 90);
  wet(state, 40, 30, 90);
  for (const x of [31, 41, 52]) grass(state, x, 30);
  const barrier = placeTower(state, 'barrier', 31, 30);
  const foundry = placeTower(state, 'foundry', 52, 30);
  assert.equal(barrier.ok, true);
  assert.equal(foundry.ok, true);
  assert.equal(craftBarrierCharge(state, foundry.tower.id).ok, true);
  const ward = deployBarrierCharge(state, foundry.tower.id, 41, 30);
  assert.equal(ward.ok, true);
  barrier.tower.hp = ward.tower.hp = 0;
  assert.equal(barrier.tower.powered, true);
  assert.equal(ward.tower.powered, true);
  launch(state, 1000);
  const restored = decodeState(encodeState(state));
  assert.equal(validateState(restored), true);

  tick(restored, .1);

  assert.equal(restored.coins, state.coins);
  assert.deepEqual(spreadCells(restored).sort(([ax], [bx]) => ax - bx), [[31, 30], [41, 30]]);
  assert.equal(restored.flood.expansionPoints, 0);
  assert.deepEqual(restored.towers.map(tower => tower.id), [foundry.tower.id]);
  assert.equal(validateState(restored), true);
});

test('a fractional Flood reserve expands only when it reaches 500 points', () => {
  const state = board();
  state.flood.baseGeneration = 25;
  wet(state, 30, 30, 90);
  grass(state, 31, 30);
  launch(state, 499.25);

  tick(state, .01);
  assert.equal(state.flood.expansionPoints, 499.5);
  assert.deepEqual(spreadCells(state), []);

  tick(state, .02);
  assert.equal(state.flood.expansionPoints, 0);
  assert.deepEqual(spreadCells(state), [[31, 30]]);
});

test('resuming an oversized Flood reserve debits 500 per seeded tile during active play', () => {
  const state = board();
  for (const x of [30, 40]) {
    wet(state, x, 30, 90);
    grass(state, x + 1, 30);
  }
  const savedReserve = 2 ** 64;
  launch(state, savedReserve);
  const snapshot = encodeState(state);
  assert.equal(snapshot.encoding, 'tile-runs-v1');
  const restored = restoreState(decodeState(JSON.parse(JSON.stringify(snapshot))));
  assert.ok(restored);
  assert.equal(restored.flood.expansionPoints, savedReserve);

  tick(restored, 0);
  assert.equal(restored.flood.expansionPoints, savedReserve);
  Object.assign(restored.cheats, { enabled: true, freezeFlood: true });
  tick(restored, .01);
  assert.equal(restored.flood.expansionPoints, savedReserve);
  assert.deepEqual(spreadCells(restored), []);

  restored.cheats.freezeFlood = false;
  tick(restored, .01);
  assert.deepEqual(spreadCells(restored).sort(([ax], [bx]) => ax - bx), [[31, 30], [41, 30]]);
  assert.equal(restored.flood.expansionPoints, Number.MAX_SAFE_INTEGER - 1000);
  assert.ok(restoreState(decodeState(encodeState(restored))));
});

test('finite Flood generation and a near-limit reserve still produce a restorable battle', () => {
  const state = board();
  state.flood.baseGeneration = Number.MAX_VALUE / 2;
  wet(state, 30, 30, 90);
  grass(state, 31, 30);
  launch(state, Number.MAX_VALUE);
  const restored = restoreState(decodeState(encodeState(state)));
  assert.ok(restored);

  tick(restored, .025);
  assert.deepEqual(spreadCells(restored), [[31, 30]]);
  assert.equal(restored.flood.expansionPoints, Number.MAX_SAFE_INTEGER - 500);
  assert.equal(validateState(restored), true);

  const next = restoreState(decodeState(encodeState(restored)));
  assert.ok(next);
  tick(next, .025);
  assert.equal(next.flood.expansionPoints, Number.MAX_SAFE_INTEGER);
  assert.deepEqual(spreadCells(next), []);
  assert.equal(validateState(next), true);
});

test('a compact save resumes the exact funded spread sequence and expansion bank', () => {
  const state = board(81342);
  for (let y = 40; y <= 44; y++) for (let x = 50; x <= 56; x++) grass(state, x, y);
  wet(state, 51, 41, 95);
  wet(state, 55, 43, 80);
  wet(state, 53, 42, 55);
  launch(state, 1620);
  const rng = state.randomState;

  tick(state, .017);
  assert.equal(spreadCells(state).length, 3);
  assert.equal(state.flood.expansionPoints, 120);
  const snapshot = encodeState(state);
  assert.equal(snapshot.encoding, 'tile-runs-v1');
  const restored = decodeState(JSON.parse(JSON.stringify(snapshot)));
  assert.equal(validateState(restored), true);
  assert.deepEqual(restored, state);

  for (const run of [state, restored]) {
    run.flood.expansionPoints += 1750;
    tick(run, .026);
  }
  assert.equal(state.flood.expansionPoints, 370);
  assert.equal(state.randomState, (rng + 12 * 0x9e3779b9) >>> 0);
  assert.deepEqual(spreadCells(state), [[52, 41], [50, 41], [50, 40], [51, 40], [50, 42], [52, 40]]);
  assert.deepEqual(restored, state);
});
