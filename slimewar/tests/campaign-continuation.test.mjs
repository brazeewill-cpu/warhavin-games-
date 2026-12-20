import test from 'node:test';
import assert from 'node:assert/strict';
import { getCampaignContinuation, getKnownRunSeed } from '../src/campaign.js';

test('fresh progress has a first campaign mission and no replay destination', () => {
  assert.deepEqual(getCampaignContinuation([], 1), {
    completedCount: 0, allCompleted: false, nextCampaignLevel: 1, nextReplayLevel: null,
  });
});

test('campaign continuation uses the first unfinished mission rather than the current successor', () => {
  assert.deepEqual(getCampaignContinuation([1, 2, 4, 71], 71), {
    completedCount: 4, allCompleted: false, nextCampaignLevel: 3, nextReplayLevel: 1,
  });
});

test('a separately imported level seventy-one does not skip earlier campaign missions', () => {
  assert.deepEqual(getCampaignContinuation([71], 71), {
    completedCount: 1, allCompleted: false, nextCampaignLevel: 1, nextReplayLevel: null,
  });
});

test('a replay continues the unfinished campaign separately from its next completed replay', () => {
  const completed = Array.from({ length: 20 }, (_, index) => index + 1);
  assert.deepEqual(getCampaignContinuation(completed, 1), {
    completedCount: 20, allCompleted: false, nextCampaignLevel: 21, nextReplayLevel: 2,
  });
});

test('sparse replays select only completed levels and wrap in ascending order', () => {
  const completed = [71, 4, 1, 2];
  assert.equal(getCampaignContinuation(completed, 2).nextReplayLevel, 4);
  assert.equal(getCampaignContinuation(completed, 4).nextReplayLevel, 71);
  assert.equal(getCampaignContinuation(completed, 71).nextReplayLevel, 1);
});

test('the current level need not be completed to select the next completed replay', () => {
  assert.equal(getCampaignContinuation([1, 4, 71], 2).nextReplayLevel, 4);
  assert.equal(getCampaignContinuation([1, 4, 71], 100).nextReplayLevel, 1);
  assert.equal(getCampaignContinuation([71], 1).nextReplayLevel, 71);
});

test('a single completed current level does not replay itself', () => {
  for (const level of [1, 71, 100]) assert.equal(getCampaignContinuation([level], level).nextReplayLevel, null);
});

test('all one hundred campaign boundaries return the first remaining mission or completion', () => {
  for (let count = 0; count <= 100; count++) {
    const completed = Array.from({ length: count }, (_, index) => index + 1);
    const result = getCampaignContinuation(completed, count || 1);
    assert.equal(result.completedCount, count);
    assert.equal(result.allCompleted, count === 100);
    assert.equal(result.nextCampaignLevel, count === 100 ? null : count + 1);
    assert.equal(result.nextReplayLevel, count > 1 ? 1 : null);
  }
});

test('a fully completed campaign has no unfinished destination and wraps replay one hundred', () => {
  const completed = Array.from({ length: 100 }, (_, index) => 100 - index);
  assert.deepEqual(getCampaignContinuation(completed, 100), {
    completedCount: 100, allCompleted: true, nextCampaignLevel: null, nextReplayLevel: 1,
  });
  assert.equal(getCampaignContinuation(completed, 99).nextReplayLevel, 100);
});

test('duplicate and invalid history entries cannot invent completion or replay destinations', () => {
  const completed = [4, 1, 1, '2', 0, -1, 101, 2.5, NaN, Infinity, -Infinity, null, undefined, {}, true, new Number(2), 4];
  assert.deepEqual(getCampaignContinuation(completed, 1), {
    completedCount: 2, allCompleted: false, nextCampaignLevel: 2, nextReplayLevel: 4,
  });
});

test('missing or non-array history behaves as fresh progress', () => {
  for (const completed of [undefined, null, {}, { completed: [1] }, new Set([1]), '1', 1]) {
    assert.deepEqual(getCampaignContinuation(completed, 1), {
      completedCount: 0, allCompleted: false, nextCampaignLevel: 1, nextReplayLevel: null,
    });
  }
});

test('invalid current levels start replay navigation at the first completed mission without coercion', () => {
  for (const current of [undefined, null, 0, -1, 101, 1.5, NaN, Infinity, -Infinity, '4', {}, true, new Number(4)]) {
    assert.equal(getCampaignContinuation([71, 4, 2], current).nextReplayLevel, 2, String(current));
  }
});

test('continuation reads frozen history without mutation and returns independent value reports', () => {
  const completed = Object.freeze([71, 4, 1, 2, 4]);
  const first = getCampaignContinuation(completed, 2);
  first.completedCount = 100; first.nextCampaignLevel = null; first.nextReplayLevel = 100;
  assert.deepEqual(getCampaignContinuation(completed, 2), {
    completedCount: 4, allCompleted: false, nextCampaignLevel: 3, nextReplayLevel: 4,
  });
  assert.deepEqual(completed, [71, 4, 1, 2, 4]);
});

test('known run seeds retain zero, ordinary values and the unsigned integer ceiling', () => {
  for (const seed of [0, 42, 73491, 0xffffffff]) assert.equal(getKnownRunSeed({ seed }), seed);
});

test('unknown legacy or invalid run seeds remain unknown without coercion', () => {
  for (const seed of [undefined, null, '0', '42', NaN, Infinity, -Infinity, -1, 0x100000000, .5, true, {}, new Number(0)]) {
    assert.equal(getKnownRunSeed({ seed }), null, String(seed));
  }
  for (const state of [undefined, null, {}, { randomState: 42 }]) assert.equal(getKnownRunSeed(state), null);
});

test('known seed lookup does not read the map or mutate frozen run data', () => {
  const state = Object.freeze({ seed: 0, get tiles() { throw Error('seed lookup must not inspect the map'); } });
  assert.equal(getKnownRunSeed(state), 0);
  assert.equal(state.seed, 0);
});
