import test from 'node:test';
import assert from 'node:assert/strict';
import { createLevel, reinforceBarracks, validateState, startWave, tick } from '../src/engine.js';
import { placeLegacyTower } from './fixtures/legacy-squad.mjs';

function legacyPair() {
  const state = createLevel(2);
  state.coins = 10000;
  for (const x of [5, 7]) assert.ok(placeLegacyTower(state, 'barracks', x, 5).ok);
  Object.assign(state.cheats, { enabled: true, freezeFlood: true });
  startWave(state);
  return state;
}

test('legacy reinforcements queue behind each existing squad and preserve individual timers', () => {
  const state = legacyPair();
  tick(state, 7);
  Object.assign(state.soldiers[0], { hp: 0, alive: false, respawnRemaining: 72 });
  state.soldiers[1].hp = 39;
  const original = structuredClone(state.soldiers);
  assert.equal(reinforceBarracks(state), 40);
  assert.deepEqual(state.soldiers.slice(0, 10), original);
  assert.equal(new Set(state.soldiers.map(s => s.id)).size, 50);
  for (const tower of state.towers) {
    const squad = state.soldiers.filter(s => s.towerId === tower.id);
    assert.equal(squad.length, 25);
    assert.ok(Math.abs(squad[5].deploymentRemaining - 18) < 1e-8);
    assert.ok(Math.abs(squad[24].deploymentRemaining - 113) < 1e-8);
  }
  assert.ok(validateState(state));
  assert.equal(reinforceBarracks(state), 0);
  state.soldiers.at(-1).slot = 25;
  assert.equal(validateState(state), false);
});

test('mature squads start reinforcements after five seconds and the last soldier respawns independently', () => {
  const state = legacyPair();
  tick(state, 22);
  reinforceBarracks(state);
  assert.equal(state.soldiers[10].deploymentRemaining, 5);
  tick(state, 100);
  const last = state.soldiers.at(-1);
  assert.ok(last.alive);
  Object.assign(last, { hp: 0, alive: false, respawnRemaining: 100 });
  tick(state, 99.9);
  assert.equal(state.soldiers.filter(s => s.alive).length, 49);
  tick(state, .1);
  assert.ok(last.alive && last.hp === 100);
});

test('legacy reinforcement reserves identifiers for all squads before recruiting', () => {
  const state = legacyPair();
  state.nextSoldierId = Number.MAX_SAFE_INTEGER - 20;
  const before = structuredClone(state.soldiers);
  assert.equal(reinforceBarracks(state), 0);
  assert.deepEqual(state.soldiers, before);
  assert.equal(state.nextSoldierId, Number.MAX_SAFE_INTEGER - 20);
});

test('instant build deploys all legacy reinforcements immediately', () => {
  const state = legacyPair();
  state.cheats.instantBuild = true;
  assert.equal(reinforceBarracks(state), 40);
  assert.ok(state.soldiers.slice(10).every(s => s.alive && s.hp === 100));
});
