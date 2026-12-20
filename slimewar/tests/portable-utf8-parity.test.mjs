import test from 'node:test';
import assert from 'node:assert/strict';
import { crc32 } from 'node:zlib';
import { createLevel } from '../src/engine.js';
import { encodeState } from '../src/storage.js';
import { decodePortableSave, encodePortableSave, MAX_PORTABLE_SAVE_BYTES } from '../src/portable.js';

const shortLimit = Math.floor(MAX_PORTABLE_SAVE_BYTES / 3);
const byteLimitError = { name: 'RangeError', message: 'The save code exceeds the 8 MiB portable limit.' };
const accessorError = { name: 'TypeError', message: 'Portable saves cannot contain hidden or accessor properties.' };

test('export uses precise byte size for long ASCII and mixed strings', () => {
  const state = createLevel(2);
  for (const [label, notes] of [
    ['ASCII', 'a'.repeat(shortLimit + 1)],
    ['mixed', 'A雨🌊'.repeat(Math.floor(shortLimit / 4) + 1)],
  ]) {
    assert.ok(notes.length > shortLimit, label);
    state.notes = notes;
    const code = encodePortableSave(state);
    assert.ok(Buffer.byteLength(code) < MAX_PORTABLE_SAVE_BYTES, label);
    assert.ok(JSON.parse(JSON.parse(code).payload).state.notes === notes, label);
    assert.ok(state.notes === notes, label);
  }
});

test('escaped text and paired and lone surrogates preserve the exact export and restoration', () => {
  const state = createLevel(2);
  state.notes = ['"quoted"\\line\n\t\u0000', '\ud800', '\udc00', '\ud800\udc00', 'é雨🌊'];
  const before = structuredClone(state);
  const payload = JSON.stringify(encodeState(state));
  assert.ok(payload.includes('\\ud800') && payload.includes('\\udc00'));
  const checksum = crc32(Buffer.from(payload, 'utf8')).toString(16).padStart(8, '0');
  const expected = JSON.stringify({ format: 'slimewar-checkpoint', version: 1, payload, checksum });

  const code = encodePortableSave(state);
  assert.equal(code, expected);
  assert.deepEqual(decodePortableSave(code).state, before);
  assert.deepEqual(state, before);
});

test('a string over the byte limit still fails before a later accessor is considered', () => {
  const state = createLevel(2);
  const exactBelow = '雨'.repeat(shortLimit);
  const tooLong = exactBelow + '雨';
  state.notes = tooLong;
  let calls = 0;
  const get = () => { calls++; return 'unexpected'; };
  Object.defineProperty(state, 'later', { enumerable: true, get });

  assert.ok(tooLong.length < MAX_PORTABLE_SAVE_BYTES);
  assert.equal(Buffer.byteLength(tooLong), MAX_PORTABLE_SAVE_BYTES + 1);
  assert.throws(() => encodePortableSave(state), byteLimitError);
  assert.equal(calls, 0);
  assert.ok(state.notes === tooLong);

  state.notes = exactBelow;
  assert.equal(Buffer.byteLength(exactBelow), MAX_PORTABLE_SAVE_BYTES - 2);
  assert.throws(() => encodePortableSave(state), accessorError);
  assert.equal(calls, 0);
  assert.ok(state.notes === exactBelow);
  assert.deepEqual(Object.getOwnPropertyDescriptor(state, 'later'), {
    enumerable: true, configurable: false, get, set: undefined,
  });
});

test('long text within the per-string bound still respects the exact full export limit', () => {
  const state = createLevel(3);
  state.notes = '';
  const budget = MAX_PORTABLE_SAVE_BYTES - Buffer.byteLength(encodePortableSave(state));
  const notes = '雨'.repeat(Math.floor(budget / 3)) + 'a'.repeat(budget % 3);
  assert.ok(notes.length < shortLimit && notes.length * 3 < MAX_PORTABLE_SAVE_BYTES);

  state.notes = notes;
  const code = encodePortableSave(state);
  assert.equal(Buffer.byteLength(code), MAX_PORTABLE_SAVE_BYTES);
  const restored = decodePortableSave(code);
  assert.equal(restored.summary.bytes, MAX_PORTABLE_SAVE_BYTES);
  assert.ok(restored.state.notes === notes);
  assert.ok(state.notes === notes);

  state.notes = notes + 'a';
  assert.throws(() => encodePortableSave(state), byteLimitError);
  assert.equal(state.notes.length, notes.length + 1);
});
