import test from 'node:test';
import assert from 'node:assert/strict';
import { createLevel, createExpedition, startWave, tick, validateState } from '../src/engine.js';
import { restoreState } from '../src/validate.js';
import { encodeState, decodeState } from '../src/storage.js';

function fixture() {
  const state = createLevel(2);
  startWave(state);
  return state;
}
const generationError = error => error.name === 'InvalidGameStateError'
  && /Flood generation cannot advance safely/.test(error.message);

function rejectsWithoutMutation(state, seconds = .1) {
  const before = structuredClone(state);
  assert.throws(() => tick(state, seconds), generationError);
  assert.deepEqual(state, before);
}

test('restore rejects negative, missing and nonfinite Flood generation coefficients', () => {
  for (const key of ['baseGeneration', 'growthMultiplier']) {
    for (const value of [-1, -Number.MIN_VALUE, Infinity, -Infinity, NaN, undefined, null, '1']) {
      const state = fixture(); state.flood[key] = value;
      const before = structuredClone(state);
      assert.equal(validateState(state), false, `${key}=${value}`);
      assert.equal(restoreState(state), null);
      assert.deepEqual(state, before);
      rejectsWithoutMutation(state);
    }
  }
});

test('finite coefficients whose exact substep product overflows are rejected before any mutation', () => {
  for (const [base, multiplier] of [[Number.MAX_VALUE, Number.MAX_VALUE], [Number.MAX_VALUE, 2]]) {
    const state = fixture();
    Object.assign(state.flood, { baseGeneration:base, growthMultiplier:multiplier });
    assert.equal(validateState(state), false);
    assert.equal(restoreState(state), null);
    // The intermediate base * multiplier also matters: multiplying by dt later
    // cannot recover a JavaScript Infinity, even when the real result is finite.
    rejectsWithoutMutation(state);
    rejectsWithoutMutation(state, .001);
  }
});

test('restore checks generation after all growth increments already due in an imported clock', () => {
  const state = fixture(); state.elapsed = 45;
  state.flood.baseGeneration = Number.MAX_VALUE / 1.5;
  // Current multiplier and first two increments fit; the third becomes 1.6.
  assert.ok(Number.isFinite(state.flood.baseGeneration * 1.3 * .1));
  assert.equal(validateState(state), false);
  assert.equal(restoreState(state), null);
  rejectsWithoutMutation(state);
});

test('tick checks every crossed growth boundary before changing elapsed time or the resource bank', () => {
  const state = fixture(); state.elapsed = 14.8;
  state.flood.baseGeneration = Number.MAX_VALUE;
  assert.equal(validateState(state), true);
  assert.ok(restoreState(state));
  rejectsWithoutMutation(state, .3);
  const repeated = structuredClone(state);
  repeated.cheats.enabled = repeated.cheats.freezeFlood = true;
  tick(repeated, .1);
  assert.ok(Math.abs(repeated.elapsed - 14.9) < 1e-8);
  assert.equal(repeated.flood.growthStep, 0);
});

test('tick checks later boundaries across its full supported horizon and clamps larger requests', () => {
  const state = fixture();
  state.flood.baseGeneration = Number.MAX_VALUE / 2;
  // The first four growth increments total 2; the fifth at 75s exceeds 2.
  assert.equal(validateState(state), true);
  rejectsWithoutMutation(state, 80);
  rejectsWithoutMutation(state, 3600);
  rejectsWithoutMutation(state, Number.MAX_VALUE);
  const clamped = fixture();
  clamped.cheats.enabled = clamped.cheats.freezeFlood = true;
  clamped.flood.nextGrowthAt = 4000;
  clamped.flood.baseGeneration = Number.MAX_VALUE;
  clamped.core.hp = 0;
  assert.doesNotThrow(() => tick(clamped, Number.MAX_VALUE));
  assert.equal(clamped.elapsed, .1);
});

test('the generation horizon follows actual floating-point clock additions', () => {
  const state = fixture(); state.elapsed = 2 ** 49;
  state.flood.nextGrowthAt = state.elapsed + 4000;
  state.flood.baseGeneration = Number.MAX_VALUE;
  assert.equal(validateState(state), true);
  // At this supported elapsed value .1 rounds to .125. A one-hour request can
  // reach the boundary at +4000 even though elapsed + 3600 would miss it.
  assert.equal(state.elapsed + .1 - state.elapsed, .125);
  rejectsWithoutMutation(state, 3600);
});

test('rounded future clocks cannot exhaust a previously safe growth-step counter', () => {
  const state = fixture(); state.elapsed = 2 ** 49;
  state.flood.nextGrowthAt = state.elapsed - 3600;
  state.flood.growthStep = Number.MAX_SAFE_INTEGER - 482;
  state.flood.baseGeneration = 0;
  // The current backlog fits the clock guard's reserve. Rounded additions over
  // the requested hour would require more increments than that reserve allows.
  assert.equal(validateState(state), true);
  rejectsWithoutMutation(state, 3600);
});

test('invalid generation is still refused while frozen or while the source is destroyed', () => {
  for (const mutate of [
    state => { state.cheats.enabled = state.cheats.freezeFlood = true; },
    state => { state.flood.hp = 0; },
  ]) {
    const state = fixture(); mutate(state); state.flood.baseGeneration = -1;
    assert.equal(validateState(state), false);
    rejectsWithoutMutation(state);
  }
});

test('zero and extreme finite coefficients retain their representable values without arbitrary caps', () => {
  for (const [baseGeneration, growthMultiplier] of [
    [0, Number.MAX_VALUE], [Number.MAX_VALUE, 0], [Number.MAX_VALUE, 1],
    [Number.MIN_VALUE, Number.MAX_VALUE], [Number.MAX_VALUE, Number.MIN_VALUE],
  ]) {
    const state = fixture();
    Object.assign(state.flood, { baseGeneration, growthMultiplier });
    state.cheats.enabled = state.cheats.freezeFlood = true;
    assert.equal(validateState(state), true);
    const resumed = restoreState(decodeState(encodeState(state)));
    assert.ok(resumed);
    tick(state, .1); tick(resumed, .1);
    assert.deepEqual(resumed, state);
    assert.equal(state.flood.baseGeneration, baseGeneration);
    assert.equal(state.flood.growthMultiplier, growthMultiplier);
    assert.equal(validateState(state), true);
  }
});

test('clock and defeat-counter diagnostics retain precedence over malformed generation', () => {
  const clocks = fixture(); clocks.elapsed = -1; clocks.flood.baseGeneration = -1;
  const before = structuredClone(clocks);
  assert.throws(() => tick(clocks, .1), error => error.name === 'InvalidGameStateError'
    && /simulation clocks cannot advance safely/.test(error.message));
  assert.deepEqual(clocks, before);
  const counters = fixture(); counters.kills = -1; counters.flood.baseGeneration = -1;
  assert.throws(() => tick(counters, .1), /defeat counters cannot advance safely/);
});

test('normal generation growth and compact restoration remain identical across a boundary', () => {
  const state = createExpedition('endless-first-meadow');
  state.cheats.enabled = state.cheats.invincible = true;
  state.elapsed = 14.8; startWave(state); state.events = [];
  const restored = restoreState(decodeState(encodeState(state)));
  assert.ok(restored);
  tick(state, .4); tick(restored, .4);
  assert.deepEqual(restored, state);
  assert.equal(state.flood.growthStep, 1);
  assert.equal(state.flood.growthMultiplier, 1.1);
  assert.equal(state.flood.nextGrowthAt, 30);
  assert.equal(validateState(state), true);
});
