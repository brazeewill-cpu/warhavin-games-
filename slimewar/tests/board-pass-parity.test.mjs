import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createExpedition, createLevel, getCoverage, placeTower, startWave, tick, validateState } from '../src/engine.js';
import { MAX_TRACKED_SLOWS, setFloodDepth } from '../src/flood.js';

const cell = (state, x, y) => state.tiles[y * state.width + x];

function isolatedBoard({ freezeFlood = false } = {}) {
  const state = createLevel(2);
  for (const tile of state.tiles) Object.assign(tile, { terrain: 'rock', slime: 0, slow: 0 });
  state.flood.depths = {};
  state.flood.baseGeneration = 0;
  if (freezeFlood) Object.assign(state.cheats, { enabled: true, freezeFlood: true });
  occupy(state, cell(state, state.flood.x, state.flood.y), state.flood.hp, 100);
  return state;
}

function occupy(state, tile, hp = 100, depth = 0) {
  tile.maxSlime = tile.slime = hp;
  setFloodDepth(state, tile, depth);
}

function grass(state, x, y) {
  const tile = cell(state, x, y);
  tile.terrain = 'grass';
  return tile;
}

// Captured from the committed 0.16.0 engine at 66b5a8f. Each digest covers
// the full state and events at every checked step.
function history() {
  const hash = createHash('sha256');
  return {
    step(state) {
      assert.equal(validateState(state), true, 'valid input');
      const coverage = tick(state, .1);
      assert.equal(coverage, state.core.hp <= 0 ? undefined : getCoverage(state));
      assert.equal(validateState(state), true, 'valid output');
      hash.update(JSON.stringify(state)).update('\n');
    },
    digest: () => hash.digest('hex'),
  };
}

test('the board survives just below eighty percent and loses at precisely eighty percent', () => {
  const state = isolatedBoard({ freezeFlood: true }), trace = history();
  for (let index = 0; index < 10_000; index++) {
    const tile = state.tiles[index];
    tile.terrain = 'grass';
    if (index < 7999 && tile.slime === 0) occupy(state, tile);
  }
  const slowTile = state.tiles[9999];
  slowTile.slow = .125;
  assert.equal(startWave(state).ok, true);
  assert.ok(getCoverage(state) < 80);

  trace.step(state);
  assert.equal(state.phase, 'wave');
  assert.equal(slowTile.slow, .125 - .1, 'Freeze Flood still allows slow timers to decay');

  occupy(state, state.tiles[7999]);
  assert.equal(getCoverage(state), 80);
  trace.step(state);
  assert.equal(state.phase, 'lost');
  assert.match(state.lossReason, /^The Flood consumed/);
  assert.equal(slowTile.slow, 0, 'slow decays before the terminal coverage check');
  assert.equal(trace.digest(), '5b3cef5c314aea5627b918c79218efa2c6f00cc2481a5c233af01c8e2e1721f4');
});

test('zero grass gives zero coverage and occupied rock and water stay outside the ratio', () => {
  const state = isolatedBoard({ freezeFlood: true }), trace = history();
  const rock = cell(state, 199, 99);
  const water = cell(state, 198, 99);
  water.terrain = 'water';
  occupy(state, rock);
  occupy(state, water);
  rock.slow = water.slow = .125;
  assert.equal(startWave(state).ok, true);
  assert.equal(getCoverage(state), 0);

  trace.step(state);
  assert.equal(state.phase, 'wave');
  assert.equal(rock.slow, .125 - .1);
  assert.equal(water.slow, .125 - .1);

  grass(state, 150, 70);
  occupy(state, grass(state, 151, 70));
  trace.step(state);
  assert.equal(getCoverage(state), 50);
  assert.equal(state.phase, 'wave');
  assert.equal(rock.slow, 0);
  assert.equal(water.slow, 0);
  assert.equal(trace.digest(), 'fc915b95f98da08811025d2e1c5dbd4ce27a3f8e5199b7d466d82341054279f6');
});

test('a slow source thaws after its spread attempt and the next seed counts toward defeat', () => {
  const state = isolatedBoard(), trace = history();
  const source = grass(state, state.flood.x, state.flood.y);
  const neighbor = grass(state, source.x + 1, source.y);
  occupy(state, grass(state, 140, 60));
  occupy(state, grass(state, 160, 60));
  grass(state, 180, 60);
  source.slow = .05;
  state.flood.expansionPoints = 500;
  assert.equal(startWave(state).ok, true);

  trace.step(state);
  assert.equal(source.slow, 0);
  assert.equal(neighbor.slime, 0, 'source is still slowed when checking spread');
  assert.equal(state.flood.expansionPoints, 500);
  assert.equal(getCoverage(state), 60);
  assert.equal(state.phase, 'wave');

  trace.step(state);
  assert.ok(neighbor.slime > 0);
  assert.equal(state.flood.expansionPoints, 0);
  assert.equal(getCoverage(state), 80);
  assert.equal(state.phase, 'lost');
  assert.equal(trace.digest(), '377da6020fb4bde6f6e4d434a15847a0defca194c9438702384e8ee05f57b075');
});

test('a cell cleared by a tower counts as grass without Flood in the same step', () => {
  const state = isolatedBoard({ freezeFlood: true }), trace = history();
  grass(state, 120, 60);
  assert.equal(placeTower(state, 'bolt', 120, 60).ok, true);
  const target = grass(state, 121, 60);
  occupy(state, target, 1);
  for (const x of [140, 160, 180]) occupy(state, grass(state, x, 60));
  assert.equal(getCoverage(state), 80);
  assert.equal(startWave(state).ok, true);

  trace.step(state);
  assert.equal(target.slime, 0);
  assert.equal(state.kills, 1);
  assert.equal(getCoverage(state), 60);
  assert.equal(state.phase, 'wave');
  assert.equal(trace.digest(), '7199edcdca01b36e8dc9d024cba1968a92d932273311bdda0209439abe9a75bb');
});

test('home failure still takes precedence over eighty-percent coverage and finishes cleanup', () => {
  const state = isolatedBoard(), trace = history();
  for (const x of [120, 140, 160, 180]) occupy(state, grass(state, x, 60));
  grass(state, 100, 60);
  assert.equal(placeTower(state, 'barrier', 100, 60).ok, true);
  state.towers[0].hp = .1;
  occupy(state, cell(state, 101, 60), 100, 200);
  occupy(state, cell(state, state.core.x + 1, state.core.y), 100, 200);
  state.core.hp = .1;
  const slowTile = cell(state, 199, 99);
  slowTile.slow = .05;
  assert.equal(getCoverage(state), 80);
  assert.equal(startWave(state).ok, true);

  trace.step(state);
  assert.equal(state.core.hp, 0);
  assert.equal(state.towers.length, 0);
  assert.equal(slowTile.slow, 0);
  assert.equal(state.phase, 'lost');
  assert.equal(state.lossReason, 'The home base fell.');
  assert.equal(trace.digest(), '3c229e6c6d358b250ae02b96062a3a726774a5a420632dc94140393f168c5c19');
});

function returningSource() {
  const state = createExpedition('endless-first-meadow');
  for (const tile of state.tiles) Object.assign(tile, { terrain: 'rock', slime: 0 });
  Object.assign(state.flood, { hp: 0, depths: {}, baseGeneration: 0 });
  state.expedition.regrowthRemaining = .1;
  assert.ok(startWave(state).ok);
  return state;
}

test('source return updates displayed coverage before the next defeat check', () => {
  const state = returningSource();
  grass(state, state.flood.x, state.flood.y);
  for (const x of [100, 120, 140]) occupy(state, grass(state, x, 60));
  grass(state, 160, 60);
  assert.equal(getCoverage(state), 60);
  assert.equal(tick(state, .1), 80);
  assert.equal(getCoverage(state), 80);
  assert.equal(state.flood.hp, 1000);
  assert.equal(state.phase, 'wave');
  assert.equal(tick(state, .1), 80);
  assert.equal(state.phase, 'lost');
});

test('source return counts only newly occupied grass and reports the final substep', () => {
  for (const terrain of ['rock', 'water', 'grass']) {
    const state = returningSource();
    const source = cell(state, state.flood.x, state.flood.y);
    source.terrain = terrain;
    if (terrain === 'grass') occupy(state, source);
    grass(state, 120, 60);
    const before = getCoverage(state);
    assert.equal(tick(state, .1), before);
    assert.equal(state.flood.hp, 1000);
    assert.equal(getCoverage(state), before);
  }
  const state = returningSource();
  grass(state, state.flood.x, state.flood.y);
  grass(state, 120, 60);
  state.expedition.regrowthRemaining = .2;
  assert.equal(tick(state, .2), 50);
  assert.equal(getCoverage(state), 50);
});

test('no coverage is returned for idle frames or an early victory in the last substep', () => {
  const state = isolatedBoard({ freezeFlood: true });
  const { x, y } = state.flood;
  occupy(state, grass(state, x, y), 1, 100);
  state.flood.hp = 1;
  grass(state, x, y + 2);
  assert.ok(placeTower(state, 'bolt', x, y + 2).ok);
  state.towers[0].cooldown = .15;
  assert.equal(tick(state, .1), undefined);
  assert.ok(startWave(state).ok);
  assert.equal(tick(state, 0), undefined);
  assert.equal(getCoverage(state), 50);
  assert.equal(tick(state, .2), undefined);
  assert.equal(state.elapsed, .2);
  assert.equal(state.phase, 'won');
  assert.equal(getCoverage(state), 0);
  assert.equal(tick(state, .1), undefined);
});

test('a thawed source counts each successful grass seed and keeps credit for a blocked third', () => {
  const state = isolatedBoard();
  const { x, y } = state.flood;
  const source = grass(state, x, y);
  const bridge = grass(state, x + 1, y);
  const next = grass(state, x + 2, y);
  const blocked = grass(state, x + 3, y);
  grass(state, 120, 60);
  assert.ok(placeTower(state, 'barrier', blocked.x, blocked.y).ok);
  source.slow = .1;
  bridge.slow = next.slow = blocked.slow = .5;
  state.flood.expansionPoints = 1500;
  assert.ok(startWave(state).ok);

  assert.equal(tick(state, .1), 20, 'the donor is still slowed during the spread attempt');
  assert.equal(state.flood.expansionPoints, 1500);
  assert.equal(source.slow, 0);
  assert.equal(tick(state, .1), 60);
  assert.equal(getCoverage(state), 60);
  assert.equal(state.flood.expansionPoints, 500);
  assert.ok([bridge, next].every(tile => tile.slime > 0 && tile.slow === 0));
  assert.equal(blocked.slime, 0);
  assert.equal(blocked.slow, .5 - .1 - .1);
});

test('wet and dry timers decay exactly once across the sparse limit and a fully slowed board', () => {
  const terrain = ['grass', 'rock', 'water'];
  for (const count of [MAX_TRACKED_SLOWS, MAX_TRACKED_SLOWS + 1, 20_000]) {
    const state = isolatedBoard();
    for (const [index, tile] of state.tiles.entries()) {
      tile.terrain = terrain[index % terrain.length];
      if (index < count) tile.slow = .125;
    }
    grass(state, state.flood.x, state.flood.y);
    occupy(state, grass(state, 199, 99));
    const before = getCoverage(state);
    assert.ok(startWave(state).ok);
    assert.equal(tick(state, .1), before);
    assert.ok(state.tiles.every((tile, index) => tile.slow === (index < count ? .125 - .1 : 0)));
    assert.equal(tick(state, .1), before);
    assert.ok(state.tiles.every(tile => tile.slow === 0));
  }
});

test('late grid and production failures leave pending slow timers intact', () => {
  const state = isolatedBoard();
  const first = state.tiles[0], last = state.tiles.at(-1);
  first.slow = .25;
  assert.ok(startWave(state).ok);
  last.x = -1;
  assert.throws(() => tick(state, .1), /finite, indexed tiles/);
  assert.equal(first.slow, .25);

  last.x = state.width - 1;
  setFloodDepth(state, cell(state, state.flood.x, state.flood.y), Number.MAX_VALUE);
  state.flood.waterRemainder = { seconds: .01, points: Number.MAX_VALUE };
  assert.throws(() => tick(state, .1), /volume would overflow/);
  assert.equal(first.slow, .25);
});
