import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const execute = promisify(execFile);
import { createLevel, createExpedition, startWave, tick, validateState } from '../src/engine.js';
import { restoreState } from '../src/validate.js';
import { encodeState, decodeState } from '../src/storage.js';

function quiet() {
  const state = createExpedition('endless-first-meadow');
  state.cheats.enabled = state.cheats.freezeFlood = state.cheats.invincible = true;
  startWave(state);
  return state;
}

test('restore rejects corrupted growth and wave clocks before simulation', () => {
  const corruptions = [
    state => { state.elapsed = 1e12; state.flood.nextGrowthAt = 15; },
    state => { state.elapsed = state.flood.nextGrowthAt = 2 ** 58; },
    state => { state.flood.nextGrowthAt = 2 ** 58; },
    state => { state.waveTime = 2 ** 58; },
    state => { state.waveTime = 1e12; },
    state => { state.elapsed = -1; },
    state => { state.waveTime = -1; },
    state => { state.flood.nextGrowthAt = 0; },
    state => { state.flood.growthStep = .5; },
    state => { state.flood.growthStep = Number.MAX_SAFE_INTEGER; },
    state => { state.wave = Number.MAX_SAFE_INTEGER; },
  ];
  for (const mutate of corruptions) {
    const state = quiet(); mutate(state);
    assert.equal(validateState(state), false);
    assert.equal(restoreState(state), null);
  }
});

test('direct tick refuses dangerous clocks before changing any state', () => {
  for (const mutate of [
    state => { state.elapsed = 1e12; },
    state => { state.elapsed = state.flood.nextGrowthAt = 2 ** 58; },
    state => { state.waveTime = 2 ** 58; },
  ]) {
    const state = quiet(); mutate(state); const original = structuredClone(state);
    assert.throws(() => tick(state, .1), error => error.name === 'InvalidGameStateError');
    assert.deepEqual(state, original);
  }
});

test('previous nonprogressing-loop inputs terminate in a bounded child process', async () => {
  const engine = new URL('../src/engine.js', import.meta.url).href;
  const script = `import assert from 'node:assert/strict'; import {createLevel,startWave,tick} from ${JSON.stringify(engine)};
    for (const kind of ['growth','wave','backlog']) {
      const state=createLevel(2);startWave(state);
      if(kind==='growth')state.elapsed=state.flood.nextGrowthAt=2**58;
      if(kind==='wave')state.waveTime=2**58;
      if(kind==='backlog')state.elapsed=1e12;
      assert.throws(()=>tick(state,.1), error=>error.name==='InvalidGameStateError');
    }`;
  const result = await execute(process.execPath, ['--input-type=module', '--eval', script], { timeout: 3000, encoding: 'utf8' });
  assert.equal(result.stderr, '');
});

test('one-hour imported timer catch-up preserves the original iterative arithmetic', () => {
  const state = quiet(); state.elapsed = 3615; state.waveTime = 3600;
  const initialWave = state.wave;
  const expected = structuredClone(state.flood);
  while (state.elapsed + .1 + 1e-8 >= expected.nextGrowthAt) {
    expected.growthStep++; expected.growthMultiplier += expected.growthStep / 10; expected.nextGrowthAt += 15;
  }
  assert.equal(validateState(state), true);
  tick(state, .1);
  assert.equal(state.flood.growthStep, expected.growthStep);
  assert.equal(state.flood.growthMultiplier, expected.growthMultiplier);
  assert.equal(state.flood.nextGrowthAt, expected.nextGrowthAt);
  assert.equal(state.wave, initialWave + 144);
  assert.ok(Math.abs(state.waveTime - .1) < 1e-8);
  assert.equal(validateState(state), true);
  const tooLate = quiet(); tooLate.elapsed = 3615.1;
  assert.equal(validateState(tooLate), false);
});

test('exact wave rollover remains valid and resumes from a compact checkpoint', () => {
  for (const elapsed of [25, 50]) {
    const state = createLevel(2, 'campaign', 4);
    startWave(state);
    tick(state, elapsed);
    assert.equal(state.phase, 'wave');
    assert.equal(state.wave, elapsed / 25 + 1);
    assert.ok(state.waveTime >= 0 && state.waveTime < 1e-8,
      `wave time at ${elapsed}s must start near zero, got ${state.waveTime}`);
    assert.equal(validateState(state), true);

    // Checkpoints omit transient visual effects before encoding.
    state.events = [];
    const restored = restoreState(decodeState(encodeState(state)));
    assert.ok(restored);
    tick(state, .1);
    tick(restored, .1);
    assert.deepEqual(restored, state);
    assert.equal(restored.wave, elapsed / 25 + 1);
    assert.ok(Math.abs(restored.waveTime - .1) < 1e-8);
    assert.equal(validateState(restored), true);
  }
});

test('legitimate long endless clocks remain resumable and advance normally', () => {
  const state = quiet();
  state.elapsed = 86400; state.wave = 3456; state.waveTime = 0;
  state.flood.growthStep = 5760; state.flood.nextGrowthAt = 86415;
  state.flood.growthMultiplier = 1;
  for (let step = 1; step <= state.flood.growthStep; step++) state.flood.growthMultiplier += step / 10;
  assert.equal(validateState(state), true);
  const resumed = restoreState(decodeState(encodeState(state)));
  assert.ok(resumed);
  tick(state, .1); tick(resumed, .1);
  assert.deepEqual(resumed, state);
  assert.equal(state.elapsed, 86400.1);
  assert.equal(state.flood.growthStep, 5760);
  assert.equal(validateState(state), true);
});

test('the supported one-hour tick remains accepted and stops at a terminal outcome', () => {
  const state = createLevel(2); startWave(state);
  state.core.hp = 0;
  tick(state, 3600);
  assert.equal(state.phase, 'lost');
  assert.equal(state.elapsed, .1);
  assert.equal(validateState(state), true);
});

test('a numerically stalled clock is rejected even without growth due', () => {
  const state = quiet(); state.elapsed = 2 ** 58; state.flood.nextGrowthAt = 2 ** 58 + 64;
  assert.equal(validateState(state), false);
  assert.throws(() => tick(state, .1), /clocks cannot advance safely/);
});
