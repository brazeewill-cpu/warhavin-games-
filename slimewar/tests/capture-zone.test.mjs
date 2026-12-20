import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CAPTURE_RADIUS, createCaptureZoneReport, createLevel, placeTower, sellTower,
  craftBarrierCharge, deployBarrierCharge, setBarracksRally, startWave, tick,
} from '../src/engine.js';

const tile = (state, x, y) => state.tiles[y * state.width + x];
function fixture() {
  const state = createLevel(1);
  state.coins = 1000;
  Object.assign(state.cheats, { enabled: true, freezeFlood: true });
  return state;
}

test('a capture zone requires a capture mission and an in-bounds grid flag', () => {
  const state = fixture();
  for (const type of ['destroy', 'survive']) {
    assert.equal(createCaptureZoneReport({ ...state, objective: { type } }), null);
  }
  for (const neutral of [null, {}, { x: 1.25, y: 1 }, { x: -1, y: 0 }, { x: 0, y: state.height }]) {
    assert.equal(createCaptureZoneReport({ ...state, neutral }), null);
  }
  assert.equal(createCaptureZoneReport(null), null);
});

test('only the nine neighboring cells are read in row order, clipping at map edges', () => {
  const state = fixture(), reads = [];
  state.tiles = new Proxy(state.tiles, {
    get(tiles, key) {
      if (typeof key === 'string' && /^\d+$/.test(key)) reads.push(Number(key));
      return tiles[key];
    },
  });
  for (const [x, y, columns, rows] of [
    [6, 4, [5, 6, 7], [3, 4, 5]], [0, 0, [0, 1], [0, 1]],
    [199, 99, [198, 199], [98, 99]], [6, 0, [5, 6, 7], [0, 1]],
  ]) {
    state.neutral = { x, y };
    reads.length = 0;
    const report = createCaptureZoneReport(state);
    const expected = rows.flatMap(row => columns.map(column => [column, row]));
    assert.deepEqual(reads, expected.map(([col, row]) => row * state.width + col));
    assert.deepEqual(report.cells.map(c => [c.x, c.y]), expected);
    assert.deepEqual(report.cells.filter(c => c.neutral).map(c => [c.x, c.y]), [[x, y]]);
  }
});

test('a paused report copies the board and counts living support and wards despite stale objective flags', () => {
  const state = fixture();
  const { tower: foundry } = placeTower(state, 'foundry', 4, 4);
  assert.equal(craftBarrierCharge(state, foundry.id).ok, true);
  assert.equal(deployBarrierCharge(state, foundry.id, 5, 3).ok, true);
  const { tower: relay } = placeTower(state, 'relay', 7, 5);
  assert.equal(relay.powered, false);
  placeTower(state, 'bolt', 5, 4).tower.hp = 0;
  Object.assign(tile(state, 6, 3), { terrain: 'rock', slime: .01 });
  tile(state, 6, 4).slime = 12;
  tile(state, 8, 4).slime = 100;
  startWave(state);
  state.session = { paused: true, speed: 1 };
  Object.assign(state.objective, { captured: true, contested: false, holdTime: 10 });
  const before = structuredClone(state);
  const { cells, ...summary } = createCaptureZoneReport(state);
  assert.deepEqual(summary, { x: 6, y: 4, defenses: 2, soldiers: 0, floodTiles: 2, friendly: true, contested: true });
  assert.deepEqual(cells.map(c => c.defenseType), ['ward', null, null, null, null, null, null, null, 'relay']);
  assert.deepEqual(cells[1], { x: 6, y: 3, terrain: 'rock', slime: .01, defenseType: null, neutral: false });
  cells[0].defenseType = 'bolt';
  cells[4].slime = 0;
  cells.reverse();
  assert.deepEqual(state, before);
});

test('only live soldiers in the exact radius count, independent of their last grid cell', () => {
  assert.equal(CAPTURE_RADIUS, 1.5);
  const state = fixture();
  state.soldiers = [
    { x: 7.5, y: 4, cellX: 8, cellY: 4, alive: true },
    { x: 7.500001, y: 4, cellX: 7, cellY: 4, alive: true },
    { x: 5, y: 2.8, cellX: 5, cellY: 3, alive: true },
    { x: 6, y: 4, cellX: 6, cellY: 4, alive: false },
  ];
  const report = createCaptureZoneReport(state);
  assert.equal(report.soldiers, 1);
  assert.equal(report.friendly, true);
  state.soldiers[0].alive = false;
  assert.equal(createCaptureZoneReport(state).friendly, false);
});

test('a rally starts the hold mid-step before the soldier reaches the next grid cell', () => {
  const state = fixture();
  const { tower } = placeTower(state, 'barracks', 4, 4);
  assert.equal(setBarracksRally(state, tower.id, { x: 5, y: 4 }).ok, true);
  startWave(state);
  for (let i = 0; i < 8; i++) {
    tick(state, .1);
    const report = createCaptureZoneReport(state);
    assert.equal(report.defenses, 0);
    assert.equal(report.friendly, state.objective.captured);
    if (report.friendly) {
      assert.equal(report.soldiers, 1);
      assert.equal(state.soldiers[0].cellX, 4);
      assert.equal(state.objective.holdTime, .1);
      return;
    }
  }
  assert.fail('The soldier never reached the capture zone');
});

test('the live report predicts capture, interruption, recovery and loss of the last defense', () => {
  const state = fixture();
  startWave(state);
  function check(friendly, contested, holdTime) {
    const report = createCaptureZoneReport(state);
    assert.equal(report.friendly, friendly);
    assert.equal(report.contested, contested);
    tick(state, .1);
    assert.equal(state.objective.contested, report.contested);
    assert.equal(state.objective.captured, report.friendly && !report.contested);
    assert.equal(state.objective.holdTime, holdTime);
  }
  check(false, false, 0);
  const { tower } = placeTower(state, 'barrier', 5, 5);
  check(true, false, .1);
  tile(state, 7, 3).slime = 1;
  check(true, true, 0);
  tile(state, 7, 3).slime = 0;
  check(true, false, .1);
  assert.equal(sellTower(state, tower.id).ok, true);
  check(false, false, 0);
});
