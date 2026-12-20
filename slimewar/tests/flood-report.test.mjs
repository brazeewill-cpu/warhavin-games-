import test from 'node:test';
import assert from 'node:assert/strict';
import { createLevel, createExpedition, startWave, tick } from '../src/engine.js';
import { createFloodReport, createTileReport } from '../src/inspection.js';
import { encodeState, decodeState } from '../src/storage.js';

function removeSource(state) {
  const index = state.flood.y * state.width + state.flood.x;
  state.flood.hp = state.tiles[index].slime = 0;
  delete state.flood.depths[index];
}

test('a working source keeps its live depth and pressure unless the enabled cheat freezes it', () => {
  const state = createLevel(1);
  state.cheats.freezeFlood = true;
  const before = structuredClone(state);
  assert.deepEqual(createFloodReport(state), {
    detail: 'Core 1000 HP · 0 / 500 points · 1.0× · source depth 100.0', countdown: null,
  });
  assert.deepEqual(state, before);
  state.cheats.enabled = true;
  assert.equal(createFloodReport(state).detail, 'Core 1000 HP · 0 / 500 points · Flood frozen · source depth 100.0');
});

test('campaign source defeat hides dormant expansion and only warns about a live capture', () => {
  const state = createLevel(83);
  startWave(state);
  removeSource(state);
  state.flood.expansionPoints = 126.125;
  const initial = createFloodReport(state);
  assert.equal(initial.detail, 'Source destroyed. No new expansion points. Flood can still contest the flag.');
  assert.equal(initial.countdown, null);
  tick(state, 15);
  assert.equal(state.flood.growthMultiplier, 1.1);
  assert.equal(state.flood.expansionPoints, 126.125);
  assert.deepEqual(createFloodReport(state), initial);
  state.phase = 'won';
  assert.equal(createFloodReport(state).detail, 'Source destroyed. No new expansion points.');
});

test('a restored survival countdown follows active unfrozen time and hands back to live pressure', () => {
  const state = createExpedition('endless-first-meadow');
  startWave(state);
  removeSource(state);
  state.expedition.regrowthRemaining = 20;
  state.cheats.enabled = state.cheats.freezeFlood = true;
  tick(state, 3);
  assert.equal(createFloodReport(state).countdown, 'Source return frozen · 20s left');
  state.cheats.enabled = false;
  tick(state, 19);
  const resumed = decodeState(encodeState(state));
  assert.deepEqual(createFloodReport(resumed), {
    detail: 'Source reforms in 1s · No new expansion points', countdown: 'Source reforms in 1s',
  });
  assert.match(createTileReport(resumed, resumed.flood).description, /Source reforms in 1s/);
  tick(resumed, .99);
  assert.equal(createFloodReport(resumed).countdown, 'Source reforms in 1s');
  tick(resumed, .01);
  assert.equal(resumed.expedition.resurgences, 1);
  assert.equal(createFloodReport(resumed).countdown, null);
  assert.doesNotMatch(createTileReport(resumed, resumed.flood).description, /reforms|No new expansion/);
  assert.match(createFloodReport(resumed).detail, /^Core 1000 HP .*1\.1× · source depth 100\.0$/);
});

test('a finished survival report never promises another source', () => {
  const state = createExpedition('survive-first-meadow');
  removeSource(state);
  state.expedition.regrowthRemaining = 13;
  for (const phase of ['won', 'lost']) {
    state.phase = phase;
    assert.deepEqual(createFloodReport(state), { detail: 'Source destroyed. No new expansion points.', countdown: null });
  }
});

test('a due survival return waits for an unfrozen tick without inventing another second', () => {
  const state = createExpedition('endless-first-meadow');
  startWave(state);
  removeSource(state);
  state.cheats.enabled = state.cheats.freezeFlood = true;
  assert.equal(createFloodReport(state).countdown, 'Source return frozen');
  state.cheats.enabled = false;
  assert.equal(createFloodReport(state).countdown, 'Source ready to reform');
  tick(state, .1);
  assert.equal(createFloodReport(state).countdown, null);
  assert.equal(state.flood.hp, 1000);
});
