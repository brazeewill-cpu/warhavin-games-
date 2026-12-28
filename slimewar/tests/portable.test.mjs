import { placeLegacyTower } from './fixtures/legacy-squad.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { crc32 } from 'node:zlib';
import * as game from '../src/engine.js';
import { createCustomExpedition } from '../src/expeditions.js';
import { encodeState, decodeState } from '../src/storage.js';
import { restoreState } from '../src/validate.js';
import { encodePortableSave, decodePortableSave, MAX_PORTABLE_SAVE_BYTES } from '../src/portable.js';

const textBytes = text => new TextEncoder().encode(text);
const crc = text => crc32(textBytes(text)).toString(16).padStart(8, '0');
const wrap = payload => JSON.stringify({ format: 'slimewar-checkpoint', version: 1, payload, checksum: crc(payload) });
const envelopeFor = state => JSON.parse(encodePortableSave(state));
const stable = value => Array.isArray(value) ? value.map(stable) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])])) : value;
const hash = value => createHash('sha256').update(JSON.stringify(stable(value))).digest('hex');
function battle() {
  const state = game.createLevel(2, 'campaign', 123); state.coins = 10000;
  for (let x = 5; x <= 10; x++) Object.assign(state.tiles[5 * 200 + x], { terrain: 'grass', slime: 0 });
  for (const [type, x] of [['bolt', 5], ['barracks', 6], ['foundry', 7], ['terraform', 8], ['relay', 9], ['medic', 10]]) assert.equal(game.placeTower(state, type, x, 5).ok, true);
  assert.equal(game.craftBarrierCharge(state, 3, 7).ok, true);
  const points = [{ x: 190, y: 90 }], quote = game.quoteTerrainEdit(state, 4, points, 10);
  assert.equal(game.applyTerrainEdit(state, 4, points, 10, quote.transactionId).ok, true);
  state.cheats.enabled = state.cheats.freezeFlood = true;
  game.startWave(state); game.tick(state, 1.2);
  state.session = { speed: 2, paused: true }; state.checkpointAt = 1794700000000;
  return state;
}

test('a full run round trips without changing the source or carrying transient events', () => {
  const state = battle(), before = structuredClone(state);
  const code = encodePortableSave(state), decoded = decodePortableSave(code);
  assert.deepEqual(state, before); assert.deepEqual(decoded.state, { ...state, events: [] });
  assert.equal(decoded.state.tiles.length, 20000); assert.equal(decoded.state.soldiers.length, 25);
  assert.equal(decoded.state.towers.find(tower => tower.type === 'foundry').charges, 7);
  assert.equal(decoded.state.tiles[90 * 200 + 190].elevation, 10);
  assert.deepEqual(decoded.state.session, { speed: 2, paused: true });
  assert.deepEqual(decoded.summary, { level: 2, mode: 'campaign', phase: 'wave', elapsed: state.elapsed, seed: 123,
    title: state.mission.title, towerCount: 6, soldierCount: 25, cheated: true, bytes: textBytes(code).length });
  decoded.state.tiles[0].elevation = 999; decoded.state.towers[0].hp = 1;
  assert.deepEqual(state, before); assert.notEqual(decodePortableSave(code).state.tiles[0].elevation, 999);
});

test('portable resumed combat has the same next-step fingerprint as local JSON recovery', () => {
  const state = battle(), local = restoreState(decodeState(encodeState(state))), portable = decodePortableSave(encodePortableSave(state)).state;
  game.tick(local, .3); game.tick(portable, .3);
  assert.equal(hash(portable), hash(local)); assert.equal(game.validateState(portable), true);
});

test('campaign build, victory, loss and tutorial checkpoints retain their actual modes', () => {
  for (const [phase, mode] of [['build', 'campaign'], ['won', 'replay'], ['lost', 'campaign'], ['build', 'tutorial']]) {
    const state = game.createLevel(1, mode); state.phase = phase;
    const decoded = decodePortableSave(encodePortableSave(state));
    assert.equal(decoded.state.phase, phase); assert.equal(decoded.summary.mode, mode);
    assert.equal(decoded.summary.cheated, false);
  }
});

test('ranked and custom expeditions preserve descriptors, timers and retirement without inventing progression', () => {
  for (const profile of ['endless-first-meadow', 'survive-first-meadow', createCustomExpedition({ region: 2, durationSeconds: 45, allowedTowers: ['bolt', 'foundry'] })]) {
    const state = game.createExpedition(profile, 99); game.startWave(state); state.elapsed = 121;
    if (typeof profile === 'string' && profile.startsWith('endless')) game.endExpedition(state);
    const decoded = decodePortableSave(encodePortableSave(state));
    assert.deepEqual(decoded.state, { ...state, events: [] }); assert.equal(decoded.summary.title, state.expedition.title);
    assert.equal(Object.hasOwn(JSON.parse(encodePortableSave(state)), 'progress'), false);
  }
});

test('the genuine 0.4 checkpoint keeps its map, army and original next-step fingerprint', async () => {
  const fixture = JSON.parse(await readFile(new URL('./fixtures/legacy-0.4.json', import.meta.url), 'utf8'));
  const original = restoreState(decodeState(fixture.snapshot));
  const decoded = decodePortableSave(encodePortableSave(original));
  assert.equal(decoded.state.mission, undefined); assert.equal(decoded.summary.title, `Level ${original.level}`);
  assert.deepEqual(decoded.state, original); game.tick(decoded.state, fixture.expected.afterStepSeconds);
  assert.equal(hash(decoded.state), fixture.expected.afterStepSha256);
});

test('the genuine 0.5 support scenario retains its original portable next-step fingerprint', () => {
  const state = game.createLevel(21, 'campaign', 534); state.coins = 10000;
  for (const [type, x, y] of [['arc', 71, 22], ['medic', 73, 22], ['relay', 73, 21], ['barracks', 72, 21], ['foundry', 74, 22], ['terraform', 72, 24]]) assert.equal(placeLegacyTower(state, type, x, y).ok, true);
  game.setTargetPriority(state, 1, 'weakest'); assert.equal(game.setBarracksRally(state, 4, { x: 73, y: 20 }).ok, true);
  game.craftBarrierCharge(state, 5, 9);
  const points = [{ x: 190, y: 90 }, { x: 191, y: 90 }], quote = game.quoteTerrainEdit(state, 6, points, 10);
  game.applyTerrainEdit(state, 6, points, 10, quote.transactionId);
  state.towers[0].hp = 60; state.soldiers[0].hp = 40; game.startWave(state); game.tick(state, 1.2);
  state.events = []; state.session = { speed: 2, paused: true }; state.checkpointAt = 1794096000000;
  // Recorded with the original0.5.0 engine, commit30012b6.
  assert.equal(hash(state), '33ca250286cf72a01b2cda1eae0a7bc02a64fe34123d4ac5e018ecc49143b3ea');
  const restored = decodePortableSave(encodePortableSave(state)).state; game.tick(restored, .3);
  assert.equal(hash(restored), 'd1008e1d3b0174a45fda4877038e58fe1e0a28f8cf925475b006157bff80a21d');
});

test('CRC32 is standard UTF-8 and includes non-ASCII state text deterministically', () => {
  const state = game.createLevel(2); state.mission.title = '守望 🌊 — Flood';
  const first = encodePortableSave(state), envelope = JSON.parse(first);
  assert.equal(envelope.checksum, crc(envelope.payload)); assert.equal(encodePortableSave(state), first);
  assert.equal(decodePortableSave(first).summary.title, state.mission.title);
  assert.equal(decodePortableSave(' \n' + first + '\t').summary.bytes, textBytes(' \n' + first + '\t').length);
});

test('raw-v1 tile extensions remain owned and lossless', () => {
  const state = game.createLevel(2); state.tiles[0].future = { label: 'Δ', flags: [1, null] };
  const code = encodePortableSave(state), envelope = JSON.parse(code);
  assert.equal(JSON.parse(envelope.payload).encoding, 'raw-v1');
  const decoded = decodePortableSave(code); assert.deepEqual(decoded.state, state);
  decoded.state.tiles[0].future.flags[0] = 9; assert.equal(state.tiles[0].future.flags[0], 1);
});

test('checksum failure refuses edited, incomplete and malformed outer data', () => {
  const envelope = envelopeFor(game.createLevel(2));
  for (const change of [value => value.payload += ' ', value => value.checksum = '00000000', value => value.checksum = 'ABCDEF12', value => value.checksum = 12]) {
    const altered = structuredClone(envelope); change(altered); assert.throws(() => decodePortableSave(JSON.stringify(altered)), /checksum|JSON/);
  }
  for (const value of ['', '{', 'null', '[]', 'true', '{"format":"else"}']) assert.throws(() => decodePortableSave(value));
  assert.throws(() => decodePortableSave(undefined), /text/);
});

test('unknown future versions, extra keys and duplicate keys are refused without fallback', () => {
  const envelope = envelopeFor(game.createLevel(2));
  assert.throws(() => decodePortableSave(JSON.stringify({ ...envelope, version: 2 })), /version is unsupported/);
  assert.throws(() => decodePortableSave(JSON.stringify({ ...envelope, progress: { completed: [100] } })), /not a Slimewar/);
  assert.throws(() => decodePortableSave(JSON.stringify(envelope).replace('"version":1', '"version":1,"version":1')), /duplicate/);
  const snapshot = encodeState(game.createLevel(2)), payload = JSON.stringify(snapshot).replace('"schema":1', '"schema":1,"schema":1');
  assert.throws(() => decodePortableSave(wrap(payload)), /duplicate/);
});

test('unsafe and escaped prototype keys reject before restoration and cannot pollute objects', () => {
  const payload = JSON.stringify(encodeState(game.createLevel(2)));
  for (const key of ['__proto__', 'prototype', 'constructor', 'constr\\u0075ctor']) {
    const bad = payload.replace('"schema":1', `"schema":1,"${key}":{"polluted":true}`);
    assert.throws(() => decodePortableSave(wrap(bad)), /unsupported object key/);
  }
  assert.equal(Object.prototype.polluted, undefined);
  const state = game.createLevel(2); Object.defineProperty(state, '__proto__', { value: { polluted: true }, enumerable: true });
  assert.throws(() => encodePortableSave(state), /unsupported object key/); assert.equal(Object.prototype.polluted, undefined);
});

test('bounds reject large UTF-8 codes, deep trees and excessive values before restoration', () => {
  assert.throws(() => decodePortableSave(' '.repeat(MAX_PORTABLE_SAVE_BYTES + 1)), /8 MiB/);
  assert.throws(() => decodePortableSave('界'.repeat(Math.floor(MAX_PORTABLE_SAVE_BYTES / 3) + 1)), /8 MiB/);
  assert.throws(() => decodePortableSave(wrap('['.repeat(66) + '0' + ']'.repeat(66))), /complexity/);
  const payload = '{"extra":[' + '0,'.repeat(500000) + '0]}';
  assert.throws(() => decodePortableSave(wrap(payload)), /complexity/);
  const state = game.createLevel(2); state.extra = 'x'.repeat(MAX_PORTABLE_SAVE_BYTES);
  assert.throws(() => encodePortableSave(state), /8 MiB/);
  const nested = game.createLevel(2); let point = nested;
  for (let depth = 0; depth < 66; depth++) point = point.extra = {};
  assert.throws(() => encodePortableSave(nested), /complexity/);
  const tooMany = game.createLevel(2); tooMany.extra = Array(500001).fill(0);
  assert.throws(() => encodePortableSave(tooMany), /complexity/);
});

test('non-JSON export data is refused without invoking accessors or modifying the run', () => {
  for (const extra of [Infinity, undefined, () => {}, new Date(), new Map(), Symbol('no')]) {
    const state = game.createLevel(2); state.extra = extra; assert.throws(() => encodePortableSave(state));
  }
  const state = game.createLevel(2); let calls = 0;
  Object.defineProperty(state, 'extra', { enumerable: true, get() { calls++; return {}; } });
  assert.throws(() => encodePortableSave(state), /accessor/); assert.equal(calls, 0);
  const cyclic = game.createLevel(2); cyclic.extra = cyclic; assert.throws(() => encodePortableSave(cyclic), /acyclic/);
  for (const extra of [Array(2), Object.assign(Array(1), { extra: 1 }), Object.assign([1], { extra: 1 })]) {
    const bad = game.createLevel(2); bad.extra = extra; assert.throws(() => encodePortableSave(bad), /arrays/);
  }
});

test('invalid schema, tile transport, identities and unsafe clocks cannot become portable runs', () => {
  const cases = [state => state.schema = 99, state => state.nextTowerId = 1.5,
    state => state.flood.nextGrowthAt = state.elapsed = 2 ** 58, state => state.tiles.pop()];
  for (const mutate of cases) {
    const state = game.createLevel(2); mutate(state); const before = structuredClone(state);
    assert.throws(() => encodePortableSave(state)); assert.deepEqual(state, before);
    const snapshot = { encoding: 'raw-v1', state: structuredClone(state) };
    assert.throws(() => decodePortableSave(wrap(JSON.stringify(snapshot))), /invalid|unsupported/);
  }
  const snapshot = encodeState(game.createLevel(2)); snapshot.encoding = 'future-v9';
  assert.throws(() => decodePortableSave(wrap(JSON.stringify(snapshot))), /invalid|unsupported/);
});

for (const size of [5, 25]) test(`10,000 soldiers in squads of ${size} fit the portable budget`, () => {
  const count = 10000 / size;
  const state = game.createLevel(2); state.coins = 1e6;
  assert.equal(game.placeTower(state, 'barracks', 5, 5).ok, true);
  const tower = structuredClone(state.towers[0]), squad = structuredClone(state.soldiers.slice(0, size));
  const positions = state.tiles.filter(tile => tile.terrain === 'grass' && tile.slime === 0
    && ![state.core, state.flood, state.neutral].some(node => node && node.x === tile.x && node.y === tile.y)).slice(0, count);
  state.towers = positions.map((point, index) => ({ ...tower, id: index + 1, x: point.x, y: point.y }));
  state.soldiers = positions.flatMap((point, index) => squad.map(soldier => ({ ...soldier,
    id: index * size + soldier.slot + 1, towerId: index + 1, x: point.x, y: point.y, cellX: point.x, cellY: point.y })));
  state.nextTowerId = count + 1; state.nextSoldierId = 10001; state.coins = 680000;
  assert.equal(game.validateState(state), true);
  const code = encodePortableSave(state), decoded = decodePortableSave(code);
  assert.ok(decoded.summary.bytes < MAX_PORTABLE_SAVE_BYTES); assert.equal(decoded.summary.towerCount, count);
  assert.equal(decoded.summary.soldierCount, 10000); assert.deepEqual(decoded.state, { ...state, events: [] });
});

test('stored effects are discarded, summary ownership is independent and inactive effects do not mark cheating', () => {
  const state = game.createLevel(2); state.events = [{ broken: Infinity, callback() {} }];
  state.cheats.invincible = true; state.cheats.enabled = false;
  const decoded = decodePortableSave(encodePortableSave(state)); assert.deepEqual(decoded.state.events, []);
  assert.equal(decoded.summary.cheated, false); decoded.state.mission.title = 'changed';
  assert.notEqual(decoded.summary.title, 'changed');
  const missingSeed = game.createLevel(2); delete missingSeed.seed;
  assert.equal(decodePortableSave(encodePortableSave(missingSeed)).summary.seed, null);
});
