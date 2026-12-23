import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PULSE_DAMAGE, createLevel, placeTower, previewPulse, quoteTowerPlacement, startWave, tick, usePurge,
} from '../src/engine.js';
import { createFlagRecovery } from '../src/inspection.js';
import { decodeState, encodeState } from '../src/storage.js';
import { contestedFlag } from './fixtures/flag-83.mjs';
import { restoreState } from '../src/validate.js';

test('flag recovery is limited to playable campaign and replay capture missions', () => {
  const state = createLevel(1);
  for (const other of [null, createLevel(2), createLevel(1, 'tutorial'), { ...state, mode: 'expedition' },
    { ...state, phase: 'won' }, { ...state, phase: 'lost' }, { ...state, neutral: null }]) {
    assert.equal(createFlagRecovery(other), null);
  }
  assert.equal(createFlagRecovery(state).zone.contested, false);
  assert.equal(createFlagRecovery(createLevel(1, 'replay')).zone.friendly, false);
});

test('pulse guidance requires removable Flood in the ring and a ready active wave', () => {
  const state = createLevel(1, 'replay');
  const { x, y } = state.neutral;
  const wet = dx => { state.tiles[y * state.width + x + dx].slime = 1; };
  wet(2); // Within pulse range but outside the capture ring.
  assert.ok(startWave(state).ok);
  assert.ok(previewPulse(state, x, y).affected.length);
  assert.equal(createFlagRecovery(state).pulse, null);
  wet(1);
  assert.equal(createFlagRecovery({ ...state, phase: 'build' }).pulse, null);
  assert.deepEqual(createFlagRecovery(state).pulse, previewPulse(state, x, y));
  const cooling = createFlagRecovery({ ...state, purgeCooldown: 1.01 });
  assert.equal(cooling.cooldown, 2);
  assert.equal(cooling.pulse, null);
  // A source tile cannot be purged, even on an unusual legacy layout.
  Object.assign(state.flood, { x: x + 1, y });
  assert.equal(createFlagRecovery(state).pulse, null);
});

test('the nearest Sprout site follows live prices, occupancy and terrain', () => {
  const state = createLevel(1);
  state.coins = Number.MAX_VALUE;
  assert.equal(createFlagRecovery(state).site, null, 'an inexact debit is not a resource shortfall');
  state.coins = 69;
  const { site } = createFlagRecovery(state);
  assert.deepEqual(site, { x: 5, y: 5, quote: quoteTowerPlacement(state, 'bolt', 5, 5) });
  assert.equal(site.quote.affordable, false);
  assert.equal(placeTower(state, 'bolt', site.x, site.y).ok, false);
  state.coins = 70;
  assert.ok(createFlagRecovery(state).site.quote.ok);
  const ground = state.tiles[site.y * state.width + site.x];
  ground.slime = 1;
  assert.equal(placeTower(state, 'bolt', site.x, site.y).ok, false);
  assert.equal(state.coins, 70);
  assert.equal(createFlagRecovery(state).site.x, 6);
  ground.slime = 0;
  assert.ok(placeTower(state, 'bolt', site.x, site.y).ok);
  assert.equal(state.coins, 0);
  const next = createFlagRecovery(state);
  assert.ok(next.zone.friendly);
  assert.equal(next.site.x, 6);
  assert.equal(next.site.y, 5);
  for (const { x, y } of next.zone.cells) state.tiles[y * state.width + x].terrain = 'rock';
  assert.equal(createFlagRecovery(state).site, null);
});

test('a restored level 83 can retake the flooded flag after its source falls', () => {
  const battle = contestedFlag();
  assert.equal(battle.flood.hp, 0);
  assert.equal(battle.objective.holdTime, 0);
  const checkpoint = encodeState(battle);
  const state = restoreState(decodeState(JSON.parse(JSON.stringify(checkpoint))));
  const before = encodeState(state);
  const plan = createFlagRecovery(state);
  assert.deepEqual(plan, createFlagRecovery(battle));
  assert.deepEqual(encodeState(state), before, 'scouting changes no saved state');
  assert.equal(plan.zone.floodTiles, 9);
  assert.equal(plan.zone.friendly, false);
  assert.equal(plan.site, null);
  assert.deepEqual(plan.pulse, previewPulse(state, 37, 77));
  assert.ok(usePurge(state, plan.pulse.x, plan.pulse.y).ok);
  assert.equal(createFlagRecovery(state).zone.contested, false);
  assert.equal(plan.zone.floodTiles, 9, 'the original report is a snapshot');
  tick(state, 6);
  const { site, cooldown, zone } = createFlagRecovery(state);
  assert.equal(cooldown, 19);
  assert.equal(zone.friendly, false);
  assert.equal(state.objective.holdTime, 0);
  assert.deepEqual([site.x, site.y], [38, 76]);
  const bank = state.coins;
  assert.ok(placeTower(state, 'bolt', site.x, site.y).ok);
  assert.equal(state.coins, bank - 70);
  tick(state, 3);
  assert.ok(state.objective.captured);
  assert.ok(Math.abs(state.objective.holdTime - 3) < 1e-8);
  assert.equal(state.objective.holdRequired, 440);
});


test('flag pulse forecasts which tiles will clear and which will still contest', () => {
  const state = createLevel(1);
  const { x, y } = state.neutral;
  state.tiles[y * state.width + x - 1].slime = PULSE_DAMAGE;
  state.tiles[y * state.width + x].slime = PULSE_DAMAGE + 1;
  Object.assign(state.flood, { x: x + 1, y });
  state.tiles[y * state.width + x + 1].slime = state.flood.hp;

  assert.ok(startWave(state).ok);
  const plan = createFlagRecovery(state);
  assert.ok(plan.pulse);
  assert.equal(plan.zone.floodTiles, 3);
  assert.equal(plan.pulseClears, 1);
  assert.equal(plan.sourceContests, true);

  assert.ok(usePurge(state, x, y).ok);
  const after = createFlagRecovery(state);
  assert.equal(after.zone.floodTiles, 2);
  assert.equal(after.zone.contested, true);
  assert.equal(after.sourceContests, true);
  assert.equal(state.tiles[y * state.width + x].slime, 1);
});
