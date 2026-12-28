import { placeLegacyTower } from './fixtures/legacy-squad.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  createLevel, createExpedition, craftBarrierCharge, deployBarrierCharge,
  startWave, tick, validateState,
} from '../src/engine.js';
import { getFloodDepth, setFloodDepth } from '../src/flood.js';

const cell = (state, x, y) => state.tiles[y * state.width + x];
function wet(state, x, y, depth, hp = 1_000_000) {
  const tile = cell(state, x, y);
  tile.slime = tile.maxSlime = hp;
  setFloodDepth(state, tile, depth);
  return tile;
}

function isolatedBattle(state = createLevel(2)) {
  for (const tile of state.tiles) {
    tile.terrain = 'grass';
    tile.slime = 0;
  }
  state.coins = 10_000;
  state.flood.depths = {};
  state.flood.baseGeneration = 0;
  wet(state, state.flood.x, state.flood.y, 100, state.flood.hp);
  return state;
}

function build(state, type, x, y) {
  const result = placeLegacyTower(state, type, x, y);
  assert.equal(result.ok, true, result.reason);
  return result.tower;
}

function close(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);
}

// Fingerprints cover saved simulation fields and events after every listed
// step. Expected values were captured from committed 0.15.0 at ada9621.
function trace() {
  const hash = createHash('sha256');
  return {
    step(state, seconds) {
      assert.equal(validateState(state), true, 'valid starting fixture');
      tick(state, seconds);
      assert.equal(validateState(state), true, 'valid resulting state');
      hash.update(JSON.stringify(state)).update('\n');
    },
    digest: () => hash.digest('hex'),
  };
}

test('moving soldier contact uses fractional position and the current anchor elevation', () => {
  const state = isolatedBattle(), history = trace();
  build(state, 'barracks', 0, 0);
  const [soldier] = state.soldiers;
  cell(state, 0, 0).elevation = 10;
  cell(state, 0, 1).terrain = 'water';
  cell(state, 2, 0).terrain = 'rock';
  const threat = wet(state, 1, 1, 0);
  Object.assign(soldier, { x: .54, waypoint: { x: 1, y: 0 } });
  assert.equal(startWave(state).ok, true);

  history.step(state, .02);
  assert.equal(soldier.hp, 100, 'occupied but dry tile causes no damage');
  setFloodDepth(state, threat, 10);
  history.step(state, .02);
  assert.equal(soldier.hp, 100, 'water at the anchor height causes no damage');
  setFloodDepth(state, threat, 10.01);
  history.step(state, .02);
  const distance = Math.hypot(soldier.x - threat.x, soldier.y - threat.y);
  assert.ok(distance > 1.05 && distance <= 1.1, 'inside contact range and outside attack range');
  const damage = 9 * state.damageScale * .02;
  close(soldier.hp, 100 - damage);
  assert.equal(soldier.cellX, 0);
  assert.equal(threat.slime, 1_000_000);

  setFloodDepth(state, threat, 5);
  cell(state, 1, 0).elevation = 35;
  const beforeRetreat = soldier.x;
  history.step(state, .02);
  assert.deepEqual(soldier.waypoint, { x: 0, y: 0 });
  assert.ok(soldier.x < beforeRetreat, 'the invalid edge causes retreat');
  close(soldier.hp, 100 - damage);

  cell(state, 1, 0).elevation = 0;
  soldier.waypoint = { x: 1, y: 0 };
  history.step(state, .22);
  assert.equal(soldier.cellX, 1);
  close(soldier.hp, 100 - 2 * damage);
  assert.equal(history.digest(), '2bf4194316e828e2dc55ca56868f7ff362af4e290d181a53c92931bdbdf8f5f7');
});

test('a clearing hit prevents contact damage, while exposure retains the soldier death and respawn sequence', () => {
  const state = isolatedBattle(), history = trace();
  build(state, 'barracks', 20, 20);
  const [soldier] = state.soldiers;
  const threat = wet(state, 20, 19, 30, 14);
  soldier.hp = .25;
  assert.equal(startWave(state).ok, true);

  history.step(state, .1);
  assert.equal(soldier.alive, true);
  assert.equal(soldier.hp, .25);
  assert.equal(threat.slime, 0);
  assert.equal(getFloodDepth(state, threat), 0);
  assert.equal(state.kills, 1);
  assert.deepEqual(state.events.slice(-2).map(event => event.type), ['clear', 'shot']);

  wet(state, 20, 19, 30);
  history.step(state, .1);
  assert.equal(soldier.alive, false);
  assert.equal(soldier.hp, 0);
  assert.equal(soldier.respawnRemaining, 100);
  assert.equal(soldier.waypoint, null);

  // Represent a valid later save near the end of the 100-second wait.
  soldier.respawnRemaining = .15;
  history.step(state, .1);
  assert.equal(soldier.alive, false);
  history.step(state, .05);
  assert.equal(soldier.alive, true);
  assert.equal(soldier.hp, 100, 'respawn returns before applying contact');
  history.step(state, .1);
  close(soldier.hp, 100 - 9 * state.damageScale * .1);
  assert.equal(history.digest(), '1307089476666bed62668fea30c680260297e9b32f0b16e9c10d73cab009da38');
});

test('barriers and wards take one hit, the home takes each hit, and other towers need local contact', () => {
  const state = isolatedBattle(), history = trace();
  const barrier = build(state, 'barrier', 20, 20);
  const ordinary = build(state, 'terraform', 40, 20);
  const foundry = build(state, 'foundry', 50, 20);
  assert.equal(craftBarrierCharge(state, foundry.id).ok, true);
  const deployed = deployBarrierCharge(state, foundry.id, 30, 20);
  assert.equal(deployed.ok, true, deployed.reason);
  const ward = deployed.tower;
  const { x: homeX, y: homeY } = state.core;
  for (const [x, y] of [[19, 20], [21, 20], [30, 19], [30, 21], [39, 20],
    [homeX - 1, homeY], [homeX + 1, homeY + 1]]) wet(state, x, y, 120);
  state.coins = 0;
  for (const node of state.resourceNodes) node.output = 0;
  assert.equal(startWave(state).ok, true);

  history.step(state, .1);
  const wallDamage = 8 * state.damageScale * .1;
  const buildingDamage = 13 * state.damageScale * .1;
  assert.equal(barrier.powered, false);
  close(barrier.hp, 500 - wallDamage);
  close(ward.hp, 500 - wallDamage);
  assert.equal(ordinary.hp, ordinary.maxHp);
  close(state.core.hp, 1000 - 2 * buildingDamage);

  wet(state, ordinary.x, ordinary.y, 120);
  history.step(state, .1);
  close(barrier.hp, 500 - 2 * wallDamage);
  close(ward.hp, 500 - 2 * wallDamage);
  close(ordinary.hp, ordinary.maxHp - buildingDamage);
  close(state.core.hp, 1000 - 4 * buildingDamage);
  assert.equal(history.digest(), '509c10a0e64cf4fc10321addaa1574a961c99cab38ecfc69861f18dce8118aa5');
});

test('contact honors the cheat master switch, freeze, and invincibility independently', () => {
  const history = trace();
  for (const flags of [
    { enabled: false, freezeFlood: true, invincible: true },
    { enabled: true, freezeFlood: true, invincible: false },
    { enabled: true, freezeFlood: false, invincible: true },
    { enabled: true, freezeFlood: true, invincible: true },
  ]) {
    const state = isolatedBattle(createExpedition('endless-first-meadow'));
    const barrier = build(state, 'barrier', 20, 21);
    build(state, 'barracks', 20, 20);
    wet(state, 21, 20, 20);
    wet(state, 21, 21, 20);
    const source = cell(state, state.flood.x, state.flood.y);
    state.flood.baseGeneration = 100;
    Object.assign(state.cheats, flags);
    assert.equal(startWave(state).ok, true);
    history.step(state, .1);

    const protectedUnits = flags.enabled && (flags.freezeFlood || flags.invincible);
    close(state.soldiers[0].hp, protectedUnits ? 100 : 100 - .9);
    close(barrier.hp, protectedUnits ? 500 : 500 - .8);
    assert.equal(Boolean(state.usedCheats), protectedUnits);
    close(getFloodDepth(state, source), flags.enabled && flags.freezeFlood ? 100 : 104);
  }
  assert.equal(history.digest(), '8f912c754a653a0fe7d6728ac486a283fc30f377dc5554dbf48a704b1738285d');
});

test('fractional attack and contact boundaries preserve hypot rounding', () => {
  for (const [radius, x, outside] of [
    [1.05, .32015621187164295, .320156211871644],
    [1.1, .4582575694955845, .4582575694955855],
  ]) {
    for (const position of [x, outside]) {
      const state = isolatedBattle();
      build(state, 'barracks', 0, 0);
      const [soldier] = state.soldiers;
      const enemy = wet(state, 0, 1, 30);
      soldier.x = position;
      assert.ok(startWave(state).ok && validateState(state));
      assert.equal(Math.hypot(position, 1) <= radius, position === x);
      assert.ok(position * position + 1 > radius * radius);
      tick(state, .1);
      if (radius === 1.05) assert.equal(enemy.slime, 1_000_000 - (position === x ? 14 : 0));
      else close(soldier.hp, 100 - (position === x ? 9 * state.damageScale * .1 : 0));
    }
  }
});
