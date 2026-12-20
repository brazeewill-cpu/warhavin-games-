import assert from 'node:assert/strict';
import test from 'node:test';
import { cycleFor, validateHistory } from '../scripts/modernization.mjs';

const review = {
  gameplay: 'Seeded campaigns retained the same objectives.',
  accessibility: 'Keyboard and touch checks passed.',
  savesAndOffline: 'Restored a paused checkpoint offline.',
  performance: 'Compared tower reads in identical battles.',
  security: 'Checked the locked dependency inventory.',
  toolingAndDelivery: 'Reproduced the playable archive from source.',
};
const baseline = {
  version: '0.80.0', versionCode: 82, cacheGeneration: 86,
  runtimeBytes: 499775, integritySha256: 'a'.repeat(64),
};
const patch = { ...baseline, version: '0.80.1', versionCode: 83 };
const next = {
  ...baseline, version: '0.90.0', versionCode: 92, cacheGeneration: 98,
  runtimeBytes: 500000, integritySha256: 'b'.repeat(64),
};

function record(snapshot, fields = {}) {
  return {
    ...snapshot, summary: 'Improved camera updates.', verification: 'Inspection tests passed.',
    open: {}, resolved: {}, ...fields,
  };
}
const first = record(baseline, { review });

test('cycles use numeric minor boundaries and patches inherit the last review', () => {
  for (const [version, milestone, following] of [
    ['0.89.9', '0.80.0', '0.90.0'],
    ['0.90.0', '0.90.0', '0.100.0'],
    ['0.90.1', '0.90.0', '0.100.0'],
    ['0.100.0', '0.100.0', '0.110.0'],
    ['1.0.0', '1.0.0', '1.10.0'],
  ]) assert.deepEqual(cycleFor(version), { milestone, next: following }, version);
  for (const bad of ['0.8', '0.080.0', '0.-1.0', '0.90.0-rc.1', '0.90.0 ', '0.9007199254740992.0']) {
    assert.throws(() => cycleFor(bad), bad);
  }
});

test('release history requires every milestone in order and a complete review at each boundary', () => {
  const full = record(next, { review });
  const major = { ...next, version: '1.0.0' };
  validateHistory([first, record(patch), full], next);
  validateHistory([first, record(major, { review })], major);
  for (const invalid of [
    [full], [first, first], [first, record(next)], [first, record(major)],
    [first, { ...full, version: '0.90.1' }], [first, { ...full, version: '0.100.0' }],
    [first, { ...full, review: { ...review, accessibility: '  ' } }],
    [{ ...first, review: undefined }, full],
    [first, record(patch, { summary: '' })], [first, record(patch, { verification: ' ' })],
  ]) {
    const { version, versionCode, cacheGeneration, runtimeBytes, integritySha256 } = invalid.at(-1);
    assert.throws(() => validateHistory(invalid, { version, versionCode, cacheGeneration, runtimeBytes, integritySha256 }));
  }
});

test('version codes advance and changed inventories require a newer cache generation', () => {
  validateHistory([first, record(patch)], patch);
  for (const invalid of [
    { ...patch, versionCode: 82 }, { ...patch, cacheGeneration: 85 },
    { ...patch, integritySha256: next.integritySha256 },
  ]) assert.throws(() => validateHistory([first, record(invalid)], invalid));
  for (const key of Object.keys(next)) {
    assert.throws(() => validateHistory([first], { ...baseline, [key]: next[key] }), key);
  }
});

test('refinements carry open issues forward until a resolution has evidence', () => {
  const open = { 'device-upgrade': 'Check all ten slots on Android.' };
  const start = { ...first, open };
  validateHistory([start, record(patch, { open })], patch);
  validateHistory([start, record(patch, { resolved: { 'device-upgrade': 'All slots restored in the upgrade test.' } })], patch);
  for (const fields of [{}, { resolved: { 'device-upgrade': '  ' } }, { open: { 'device-upgrade': '' } }]) {
    assert.throws(() => validateHistory([start, record(patch, fields)], patch));
  }
});
