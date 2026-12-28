import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TOWER_TYPES, createLevel, placeTower, setPhysicalCombat, setTargetPriority, previewTowerTarget,
  quoteTerrainEdit, applyTerrainEdit, setBarracksRally, startWave, tick, validateState,
} from '../src/engine.js';
import { setFloodDepth } from '../src/flood.js';
import { decodeState, encodeState } from '../src/storage.js';
import { decodePortableSave, encodePortableSave } from '../src/portable.js';
import { restoreState } from '../src/validate.js';

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} vs ${expected}`);
const impacts = state => state.events.filter(event => event.type === 'impact');

// The second mission has a clear three-tile approach from the east to the source at (11, 0).
function mission(physical = true) {
  const state = createLevel(2, 'campaign', 73491);
  state.coins = 5000;
  if (physical) assert.ok(setPhysicalCombat(state, true).ok);
  return state;
}

function build(state, type, x, y) {
  const result = placeTower(state, type, x, y);
  assert.ok(result.ok, result.reason);
  return result.tower;
}

function battery(state, type = 'bolt') {
  const tower = build(state, type, 14, 0);
  assert.ok(setTargetPriority(state, tower.id, 'source').ok);
  return tower;
}

function raiseRidge(state) {
  const works = build(state, 'terraform', 7, 0);
  const points = [{ x: 12, y: 0 }];
  const quote = quoteTerrainEdit(state, works.id, points, 400);
  assert.ok(quote.affordable);
  assert.ok(applyTerrainEdit(state, works.id, points, 400, quote.transactionId).ok);
}

test('physical combat is optional during construction and cannot replace the rules during play', () => {
  const state = mission(false), tower = battery(state);
  assert.equal(state.physics, undefined);
  assert.equal(setPhysicalCombat(state, 1).ok, false);
  assert.ok(setPhysicalCombat(state, true).ok);
  assert.ok(setPhysicalCombat(state, false).ok);
  assert.equal(state.physics, undefined);
  assert.equal(previewTowerTarget(state, tower.id).trajectory, undefined);
  assert.ok(startWave(state).ok);
  assert.equal(setPhysicalCombat(state, true).ok, false);
  tick(state, .1);
  assert.equal(state.flood.hp, 1000 - TOWER_TYPES.bolt.damage);
  assert.equal(state.events.at(-1).type, 'shot');
});

test('only projectile towers delay damage until the forecast flight completes', () => {
  for (const type of ['bolt', 'mortar', 'frost', 'arc']) {
    const state = mission(), tower = battery(state, type);
    const preview = previewTowerTarget(state, tower.id);
    assert.equal(preview.target.kind, 'source');
    assert.equal(preview.primaryDamage, TOWER_TYPES[type].damage);
    assert.ok(startWave(state).ok);
    tick(state, .1);
    if (type === 'arc') {
      assert.equal(preview.trajectory, undefined);
      assert.equal(state.physics.shots.length, 0);
    } else {
      assert.equal(preview.trajectory.blocked, false);
      assert.equal(setPhysicalCombat(state, false).ok, false);
      tick(state, preview.trajectory.seconds - .01);
      assert.equal(state.physics.shots.length, 1);
      assert.equal(state.flood.hp, 1000);
      assert.equal(impacts(state).length, 0);
      tick(state, .01);
      assert.equal(state.physics.shots.length, 0);
      assert.deepEqual(impacts(state), [{ type: 'impact', towerType: type, x: 11, y: 0 }]);
      if (type === 'frost') assert.ok(state.tiles[11].slow > 0);
    }
    close(state.flood.hp, 1000 - preview.primaryDamage);
  }
});

test('a ridge raised during flight intercepts a cannon shot without hitting the source', () => {
  const state = mission(), cannon = battery(state);
  assert.ok(startWave(state).ok);
  tick(state, .15);
  assert.ok(state.physics.shots[0].age > 0);
  assert.equal(previewTowerTarget(state, cannon.id).trajectory.blocked, false);
  raiseRidge(state);
  const next = previewTowerTarget(state, cannon.id);
  assert.equal(next.trajectory.blocked, true);
  assert.equal(next.primaryDamage, 0);
  tick(state, .25);
  assert.deepEqual(impacts(state), [{ type: 'impact', towerType: 'bolt', x: 12, y: 0 }]);
  assert.equal(state.flood.hp, 1000);
  assert.equal(state.physics.shots.length, 0);
});

test('a blocked blast can still splash the nearby source for the previewed damage', () => {
  for (const type of ['mortar', 'frost']) {
    const state = mission(), tower = battery(state, type);
    raiseRidge(state);
    const preview = previewTowerTarget(state, tower.id);
    assert.equal(preview.trajectory.blocked, true);
    assert.equal(preview.trajectory.x, 12);
    assert.equal(preview.trajectory.y, 0);
    assert.ok(startWave(state).ok);
    tick(state, .1);
    tick(state, preview.trajectory.seconds);
    close(1000 - state.flood.hp, TOWER_TYPES[type].damage * .72);
    close(preview.primaryDamage, 1000 - state.flood.hp);
  }
});

test('compact and portable checkpoints resume a partially flown mortar at the same instant', () => {
  const state = mission();
  battery(state, 'mortar');
  assert.ok(startWave(state).ok);
  tick(state, .7);
  close(state.physics.shots[0].age, .6);
  const snapshot = encodeState(state);
  assert.equal(snapshot.encoding, 'tile-runs-v1');
  const local = restoreState(decodeState(snapshot));
  const portable = decodePortableSave(encodePortableSave(state)).state;
  for (const copy of [local, portable]) {
    assert.deepEqual(copy.physics, state.physics);
    assert.notEqual(copy.physics.shots[0], state.physics.shots[0]);
  }
  state.events = [];
  for (const run of [state, local, portable]) {
    tick(run, .7);
    assert.equal(impacts(run).length, 0);
    tick(run, .1);
    assert.equal(impacts(run).length, 1);
    assert.equal(run.physics.shots.length, 0);
    assert.ok(validateState(run));
  }
  assert.deepEqual(local, state);
  assert.deepEqual(portable, state);
});

test('malformed physics and impossible shots cannot resume or be exported', () => {
  const state = mission();
  battery(state);
  assert.ok(startWave(state).ok);
  tick(state, .1);
  const [shot] = state.physics.shots;
  for (const physics of [null, { version: 2, shots: [] }, { version: 1, shots: null },
    ...[{ level: 12 }, { age: -1 }, { age: 5 }, { end: 11 }, { start: NaN }, { type: 'arc' },
      { fromY: 1.5 }, { x: state.width }, { x: 2 }].map(change => ({ version: 1, shots: [{ ...shot, ...change }] })),
  ]) {
    assert.equal(restoreState({ ...state, physics }), null);
  }
  assert.equal(restoreState({ ...state, phase: 'build' }), null);
  state.physics.shots[0].level = 12;
  assert.equal(restoreState(decodeState(encodeState(state))), null);
  assert.throws(() => encodePortableSave(state), TypeError);
});

test('source victory resolves at impact and cancels pending shots', () => {
  const state = mission();
  battery(state);
  const mortar = build(state, 'mortar', 15, 0);
  assert.ok(setTargetPriority(state, mortar.id, 'source').ok);
  state.tiles[11].slime = state.flood.hp = 1;
  assert.ok(startWave(state).ok);
  tick(state, .3);
  assert.equal(state.phase, 'wave');
  assert.equal(state.physics.shots.length, 2);
  tick(state, .1);
  assert.equal(state.phase, 'won');
  assert.equal(state.winReason, 'source');
  assert.equal(state.flood.hp, 0);
  assert.equal(state.physics.shots.length, 0);
  assert.equal(impacts(state).length, 1);
  assert.ok(validateState(state));
});

test('a reachable uphill rally slows movement while retaining the squad and deployment schedule', () => {
  function march(physical, elevation) {
    const state = mission(physical), tower = build(state, 'barracks', 5, 5);
    state.tiles[5 * state.width + 6].elevation = elevation;
    assert.ok(setBarracksRally(state, tower.id, { x: 6, y: 5 }).ok);
    assert.ok(startWave(state).ok);
    tick(state, .2);
    assert.deepEqual(state.soldiers.map(s => s.hp), [100, 100, 100, 100, 100]);
    close(state.soldiers[1].deploymentRemaining, 4.8);
    return state.soldiers[0].x - 5;
  }
  const ordinary = march(false, 10), uphill = march(true, 10);
  close(march(true, 0), ordinary);
  assert.ok(uphill > 0 && uphill < ordinary);
});

test('barrier wear rises with adjacent water depth only in physical combat', () => {
  function wear(physical, depth) {
    const state = mission(physical), wall = build(state, 'barrier', 5, 5);
    const wet = state.tiles[5 * state.width + 6];
    wet.slime = 10;
    setFloodDepth(state, wet, depth);
    assert.ok(startWave(state).ok);
    tick(state, .1);
    assert.ok(wall.powered);
    return wall.maxHp - wall.hp;
  }
  const ordinary = wear(false, 25);
  close(wear(false, 210), ordinary);
  close(wear(true, 100), ordinary);
  assert.ok(wear(true, 25) < ordinary);
  assert.ok(wear(true, 210) > ordinary);
});

test('instant victory clears projectiles before a terminal checkpoint', () => {
  const state = mission();
  state.flood.hp = 1;
  battery(state);
  const arc = build(state, 'arc', 13, 0);
  assert.ok(setTargetPriority(state, arc.id, 'source').ok);
  startWave(state);
  tick(state, .1);
  assert.equal(state.phase, 'won');
  assert.equal(state.physics.shots.length, 0);
  assert.ok(validateState(state));
});

test('mortar forecasts armor at the time of impact, including expiry during flight', () => {
  const state = createLevel(100, 'campaign', 73491);
  state.coins = 500;
  setPhysicalCombat(state, true);
  const site = state.tiles.find(tile => Math.hypot(tile.x-state.flood.x,tile.y-state.flood.y) === 4
    && tile.terrain === 'grass' && !tile.slime);
  const mortar = build(state, 'mortar', site.x, site.y);
  setTargetPriority(state, mortar.id, 'source');
  const armor = state.flood.openingArmor;
  state.elapsed = armor.until - 1.1;
  const preview = previewTowerTarget(state, mortar.id);
  assert.equal(preview.primaryDamage, TOWER_TYPES.mortar.damage);
  startWave(state);
  tick(state, 1.8);
  close(1000 - state.flood.hp, preview.primaryDamage);
});
