import test from 'node:test';
import assert from 'node:assert/strict';
import { getAssaultArmorProfile } from '../src/campaign.js';
import {
  createExpedition, createLevel, getSourceArmor, placeTower, previewTowerTarget, setTargetPriority, startWave,
  tick, TOWER_TYPES, usePurge, validateState,
} from '../src/engine.js';
import { createFloodReport, sourceArmorText } from '../src/inspection.js';
import { decodeState, encodeState } from '../src/storage.js';

const closeTo = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} should be near ${b}`);
const damage = TOWER_TYPES.bolt.damage;

function cannonAtSource(state) {
  const site = state.tiles.find(tile => {
    const range = Math.hypot(tile.x - state.flood.x, tile.y - state.flood.y);
    return range > 0 && range <= TOWER_TYPES.bolt.range && tile.terrain === 'grass' && !tile.slime;
  });
  assert.ok(site, 'a fresh encounter leaves a firing pad');
  const built = placeTower(state, 'bolt', site.x, site.y);
  assert.ok(built.ok);
  assert.ok(setTargetPriority(state, built.tower.id, 'source').ok);
  return built.tower;
}

test('only new late campaign and replay assaults stamp the authored armor tiers', () => {
  const expected = [[50,9], [40,10], [30,10], [20,12], [10,25]];
  for (const level of [2, 50, 51, 99]) {
    assert.equal(getAssaultArmorProfile(level), null);
    assert.equal(createLevel(level).flood.openingArmor, undefined);
  }
  for (let index = 0; index < expected.length; index++) {
    const level = 52 + index * 10;
    const [damagePercent, until] = expected[index];
    for (const mode of ['campaign', 'replay']) {
      const state = createLevel(level, mode);
      assert.deepEqual(state.flood.openingArmor, { damagePercent, until });
      assert.equal(state.flood.hp, 1000);
      assert.ok(validateState(state));
    }
    assert.equal(createLevel(level, 'tutorial').flood.openingArmor, undefined);
  }
  assert.equal(createExpedition('endless-first-meadow').flood.openingArmor, undefined);
});

test('source armor survives a checkpoint and wears off at its active-time boundary', () => {
  const initial = createLevel(100);
  Object.assign(initial.cheats, { enabled: true, freezeFlood: true });
  const tower = cannonAtSource(initial);
  tick(initial, 20);
  assert.equal(initial.elapsed, 0);
  assert.equal(sourceArmorText(initial), 'Source armor absorbs 90% of damage for 25s of active play');
  const earlyForecast = previewTowerTarget(initial, tower.id);
  assert.equal(earlyForecast.primaryDamage, damage / 10);
  assert.ok(startWave(initial).ok);
  tick(initial, .1);
  closeTo(initial.flood.hp, 1000 - damage / 10);
  assert.ok(usePurge(initial, initial.flood.x, initial.flood.y).ok);
  closeTo(initial.flood.hp, 1000 - damage / 10);
  tick(initial, 24.8);
  const restored = decodeState(encodeState(initial));
  assert.deepEqual(restored, initial);
  assert.ok(validateState(restored));
  assert.deepEqual(getSourceArmor(restored), { damagePercent: 10, until: 25 });
  assert.match(createFloodReport(restored).detail, /absorbs 90% of damage for 1s of active play/);
  const hp = restored.flood.hp;
  restored.towers[0].cooldown = 0;
  tick(restored, .1);
  assert.equal(getSourceArmor(restored), null);
  assert.doesNotMatch(createFloodReport(restored).detail, /armor/);
  closeTo(restored.flood.hp, hp - damage);
  assert.equal(previewTowerTarget(restored, tower.id).primaryDamage, damage);
  assert.equal(earlyForecast.primaryDamage, damage / 10);
});

test('older assault saves use full damage and invalid armor metadata fails validation', () => {
  const state = createLevel(100);
  cannonAtSource(state);
  for (const openingArmor of [null, { damagePercent: 0, until: 25 }, { damagePercent: 10, until: Infinity }]) {
    state.flood.openingArmor = openingArmor;
    assert.equal(validateState(state), false);
  }
  delete state.flood.openingArmor;
  const legacy = decodeState(encodeState(state));
  assert.ok(validateState(legacy));
  assert.ok(startWave(legacy).ok);
  tick(legacy, .1);
  assert.equal(legacy.flood.hp, 1000 - damage);
});
