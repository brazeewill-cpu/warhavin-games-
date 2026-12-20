import test from 'node:test';
import assert from 'node:assert/strict';
import { crc32 } from 'node:zlib';
import { createLevel } from '../src/engine.js';
import { encodeState } from '../src/storage.js';
import { decodePortableSave, MAX_PORTABLE_SAVE_BYTES } from '../src/portable.js';

const jsonError = { name: 'TypeError', message: 'The save code does not contain supported JSON data.' };
const duplicateError = { name: 'TypeError', message: 'The save code contains duplicate object keys.' };
const keyError = { name: 'TypeError', message: 'The save code contains an unsupported object key.' };
const limitError = { name: 'RangeError', message: 'The save code exceeds the 8 MiB portable limit.' };
const crcError = { name: 'TypeError', message: 'The save-code checksum does not match. Paste the complete original code.' };

function envelope(payload) {
  const checksum = crc32(Buffer.from(payload, 'utf8')).toString(16).padStart(8, '0');
  return { format: 'slimewar-checkpoint', version: 1, payload, checksum };
}
const wrap = payload => JSON.stringify(envelope(payload));
const loneSurrogate = String.fromCharCode(0xd800);

test('portable scan preserves plain and escaped Unicode keys and string values', () => {
  const state = createLevel(2);
  state.notes = {
    '雨': 'flood\u2028report\u2029ends',
    '🌊': [true, false, null],
    [loneSurrogate]: { value: '\\path "quoted"' },
    ['line\nname']: 'tab\tline\n',
  };
  const original = structuredClone(state);
  const ordinary = JSON.stringify(encodeState(state));
  // A raw surrogate in JSON text is a valid JS string and must remain the
  // same code unit as its escaped spelling.
  const raw = ordinary.replace('"\\ud800"', '"' + loneSurrogate + '"');
  const escaped = ordinary.replace('"雨"', '"\\u96e8"').replace('"🌊"', '"\\uD83C\\uDF0A"');
  assert.notEqual(raw, ordinary);
  assert.notEqual(escaped, ordinary);

  for (const payload of [raw, escaped]) {
    const code = wrap(payload).replace('"format":', '"\\u0066ormat":');
    const restored = decodePortableSave(code);
    assert.deepEqual(restored.state, original);
    assert.equal(restored.summary.bytes, Buffer.byteLength(code));
  }
  assert.deepEqual(state, original);
});

test('decoded keys still detect escaped equivalents of duplicates and unsupported names', () => {
  for (const [raw, escaped] of [
    ['雨', '\\u96e8'],
    ['🌊', '\\ud83c\\udf0a'],
    [loneSurrogate, '\\ud800'],
    ['plain', 'pla\\u0069n'],
  ]) {
    assert.throws(() => decodePortableSave(wrap('{"' + raw + '":0,"' + escaped + '":0}')), duplicateError);
  }
  const outerDuplicate = wrap('{}').replace('"version":1', '"version":1,"v\\u0065rsion":1');
  assert.throws(() => decodePortableSave(outerDuplicate), duplicateError);

  for (const key of ['\\u005f\\u005fproto\\u005f\\u005f', 'protot\\u0079pe', '\\u0063onstructor']) {
    assert.throws(() => decodePortableSave(wrap('{"' + key + '":null}')), keyError);
  }
});

test('portable scan permits only JSON whitespace and rejects raw string controls', () => {
  const state = createLevel(3);
  const whitespace = ' \t\n\r';
  const payload = JSON.stringify(encodeState(state), null, '\t');
  const padded = whitespace + wrap(whitespace + payload + whitespace) + whitespace;
  assert.deepEqual(decodePortableSave(padded).state, state);

  for (const invalid of ['\u000b', '\u000c', '\u00a0', '\u2028', '\u2029', '\ufeff']) {
    assert.throws(() => decodePortableSave(invalid + wrap(payload)), jsonError);
    assert.throws(() => decodePortableSave(wrap(invalid + payload)), jsonError);
  }
  for (const control of ['\u0000', '\u001f', '\t', '\r', '\n']) {
    assert.throws(() => decodePortableSave(wrap('{"k' + control + '":0}')), jsonError);
    assert.throws(() => decodePortableSave(wrap('{"key":"v' + control + '"}')), jsonError);
  }
  for (const invalidEscape of ['\\u012', '\\u0XYZ', '\\q']) {
    assert.throws(() => decodePortableSave(wrap('{"' + invalidEscape + '":0}')), jsonError);
  }
});

test('exact UTF-8 limit accepts the complete code and an edited payload still fails its checksum', () => {
  const state = createLevel(2);
  state.notes = '雨🌊';
  const original = structuredClone(state);
  const payload = JSON.stringify(encodeState(state));
  const code = wrap(payload);
  const exact = code + ' '.repeat(MAX_PORTABLE_SAVE_BYTES - Buffer.byteLength(code));
  const restored = decodePortableSave(exact);
  assert.equal(restored.summary.bytes, MAX_PORTABLE_SAVE_BYTES);
  assert.deepEqual(restored.state, original);

  const over = exact + ' ';
  assert.ok(over.length < MAX_PORTABLE_SAVE_BYTES, 'the UTF-16 length is still below the limit');
  assert.throws(() => decodePortableSave(over), limitError);
  const edited = { ...envelope(payload), payload: payload + ' ' };
  assert.throws(() => decodePortableSave(JSON.stringify(edited)), crcError);
  assert.deepEqual(state, original);
});
