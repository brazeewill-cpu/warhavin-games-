import test from 'node:test';
import assert from 'node:assert/strict';
import { canPlayCampaignLevel } from '../src/campaign.js';
import { createLevel, validateState } from '../src/engine.js';

test('a fresh profile can start only the first campaign level', () => {
  assert.equal(canPlayCampaignLevel(1, []), true);
  for (let level = 2; level <= 100; level++) assert.equal(canPlayCampaignLevel(level, []), false, `level ${level}`);
});

test('completed levels remain replayable while the first gap is the next campaign mission', () => {
  const completed = [4, 2, 1, 4];
  for (const level of [1, 2, 3, 4]) assert.equal(canPlayCampaignLevel(level, completed), true, `level ${level}`);
  for (const level of [5, 20, 71, 100]) assert.equal(canPlayCampaignLevel(level, completed), false, `level ${level}`);
});

test('normal sequential progression preserves each of the one hundred level boundaries', () => {
  for (let count = 0; count < 100; count++) {
    const completed = Array.from({ length: count }, (_, index) => index + 1);
    assert.equal(canPlayCampaignLevel(count + 1, completed), true, `next after ${count}`);
    if (count) assert.equal(canPlayCampaignLevel(count, completed), true, `replay ${count}`);
    if (count < 99) assert.equal(canPlayCampaignLevel(count + 2, completed), false, `locked after ${count}`);
  }
});

test('a loaded campaign or replay retains access to exactly its current mission', () => {
  for (const mode of ['campaign', 'replay']) for (const phase of ['build', 'wave', 'won', 'lost']) {
    const current = { mode, level: 71, phase };
    assert.equal(canPlayCampaignLevel(71, [], current), true, `${mode}/${phase}`);
    assert.equal(canPlayCampaignLevel(70, [], current), false);
    assert.equal(canPlayCampaignLevel(72, [], current), false);
    assert.equal(canPlayCampaignLevel(1, [], current), true);
  }
});

test('a valid legacy tutorial checkpoint at level seventy-one cannot open that campaign level', () => {
  const tutorial = createLevel(71, 'tutorial');
  assert.equal(validateState(tutorial), true, 'the practice checkpoint remains supported');
  const before = structuredClone(tutorial), completed = [];
  assert.equal(canPlayCampaignLevel(71, completed, tutorial), false);
  assert.equal(canPlayCampaignLevel(1, completed, tutorial), true);
  assert.equal(canPlayCampaignLevel(71, [71], tutorial), true, 'existing completion still permits replay');
  assert.deepEqual(tutorial, before);
  assert.deepEqual(completed, []);
});

test('expedition and unknown modes grant no current campaign-level exception', () => {
  for (const mode of ['expedition', 'tutorial', undefined, null, '', 'Campaign', 'practice']) {
    assert.equal(canPlayCampaignLevel(71, [], { mode, level: 71 }), false, String(mode));
    assert.equal(canPlayCampaignLevel(71, [71], { mode, level: 71 }), true);
  }
  assert.equal(canPlayCampaignLevel(71, [], null), false);
  assert.equal(canPlayCampaignLevel(71, [], {}), false);
});

test('requested campaign levels must be integers from one through one hundred without coercion', () => {
  for (const level of [0, -1, 101, 1.5, NaN, Infinity, -Infinity, '1', null, undefined, true, {}, new Number(1)]) {
    assert.equal(canPlayCampaignLevel(level, [1, 2, 100], { mode: 'campaign', level }), false, String(level));
  }
});

test('invalid completion entries do not manufacture progress or hide the first real gap', () => {
  const history = [1, '2', 0, -1, 101, 2.5, NaN, Infinity, null, undefined, {}, 4];
  assert.equal(canPlayCampaignLevel(2, history), true);
  assert.equal(canPlayCampaignLevel(3, history), false, 'the string 2 is not a completed level');
  assert.equal(canPlayCampaignLevel(4, history), true);
  assert.equal(canPlayCampaignLevel(5, history), false);
});

test('missing or non-array history behaves as fresh progress without dropping a loaded campaign', () => {
  for (const history of [undefined, null, {}, { completed: [1] }, new Set([1]), '1', 1]) {
    assert.equal(canPlayCampaignLevel(1, history), true);
    assert.equal(canPlayCampaignLevel(2, history), false);
    assert.equal(canPlayCampaignLevel(71, history, { mode: 'campaign', level: 71 }), true);
  }
});

test('access checks do not change frozen history, the current run or unrelated gameplay data', () => {
  const history = Object.freeze([5, 1, 2, 1]);
  const current = Object.freeze({ mode: 'replay', level: 71, get tiles() { throw Error('access does not read map tiles'); } });
  assert.equal(canPlayCampaignLevel(3, history, current), true);
  assert.equal(canPlayCampaignLevel(71, history, current), true);
  assert.equal(canPlayCampaignLevel(72, history, current), false);
  assert.deepEqual(history, [5, 1, 2, 1]);
  assert.equal(current.mode, 'replay'); assert.equal(current.level, 71);
});

test('a fully completed campaign keeps every level replayable without opening level one hundred one', () => {
  const history = Array.from({ length: 100 }, (_, index) => 100 - index);
  for (let level = 1; level <= 100; level++) assert.equal(canPlayCampaignLevel(level, history), true, `level ${level}`);
  assert.equal(canPlayCampaignLevel(101, history, { mode: 'campaign', level: 101 }), false);
  assert.deepEqual(history, Array.from({ length: 100 }, (_, index) => 100 - index));
});
