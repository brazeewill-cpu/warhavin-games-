/** Portable run checkpoints. CRC32 detects accidental damage; it is not authentication. */
import { encodeState, decodeState } from './storage.js';
import { restoreState } from './validate.js';
import { getKnownRunSeed } from './campaign.js';

export const MAX_PORTABLE_SAVE_BYTES = 8 * 1024 * 1024;
const MAX_DEPTH = 64, MAX_VALUES = 500_000;
const FORMAT = 'slimewar-checkpoint';
const ENVELOPE_KEYS = new Set(['format', 'version', 'payload', 'checksum']);
const UNSAFE_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
const encoder = new TextEncoder();
const crcTable = new Uint32Array(256);
for (let index = 0; index < crcTable.length; index++) {
  let value = index;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ value >>> 1 : value >>> 1;
  crcTable[index] = value >>> 0;
}
const invalid = () => new TypeError('The save code does not contain supported JSON data.');

function bytesOf(text) {
  // UTF-16 length is a cheap lower bound before allocating UTF-8 bytes.
  if (typeof text !== 'string') throw new TypeError('Paste a save code as text.');
  if (text.length > MAX_PORTABLE_SAVE_BYTES) throw new RangeError('The save code exceeds the 8 MiB portable limit.');
  const bytes = encoder.encode(text);
  if (bytes.length > MAX_PORTABLE_SAVE_BYTES) throw new RangeError('The save code exceeds the 8 MiB portable limit.');
  return bytes;
}
function checksum(bytes) {
  let value = 0xffffffff;
  for (let index = 0; index < bytes.length; index++) value = crcTable[(value ^ bytes[index]) & 255] ^ value >>> 8;
  return ((value ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0');
}

/** Validate grammar/complexity before JSON.parse can allocate nested containers. */
function boundedJSON(text) {
  let cursor = 0, values = 0;
  const numberPattern = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
  const space = () => {
    while (cursor < text.length) {
      const code = text.charCodeAt(cursor);
      if (code !== 32 && code !== 9 && code !== 10 && code !== 13) break;
      cursor++;
    }
  };
  const string = decode => {
    const start = cursor++;
    let escaped = false;
    while (cursor < text.length) {
      const character = text[cursor++];
      if (character === '"') {
        if (!decode) return;
        return escaped ? JSON.parse(text.slice(start, cursor)) : text.slice(start + 1, cursor - 1);
      }
      if (character.charCodeAt(0) < 32) throw invalid();
      if (character === '\\') {
        escaped = true;
        const escape = text[cursor++];
        if (escape === 'u') {
          if (!/^[0-9a-fA-F]{4}$/.test(text.slice(cursor, cursor + 4))) throw invalid();
          cursor += 4;
        } else if (!escape || !'"\\/bfnrt'.includes(escape)) throw invalid();
      }
    }
    throw invalid();
  };
  function value(depth) {
    if (++values > MAX_VALUES || depth > MAX_DEPTH) throw new RangeError('The save code exceeds the portable complexity limit.');
    space();
    const character = text[cursor];
    if (character === '"') { string(false); return; }
    if (character === '{') {
      cursor++; space(); const keys = new Set();
      if (text[cursor] === '}') { cursor++; return; }
      while (cursor < text.length) {
        if (text[cursor] !== '"') throw invalid();
        const key = string(true);
        if (UNSAFE_KEYS.has(key)) throw new TypeError('The save code contains an unsupported object key.');
        if (keys.has(key)) throw new TypeError('The save code contains duplicate object keys.');
        keys.add(key); space(); if (text[cursor++] !== ':') throw invalid();
        value(depth + 1); space(); const next = text[cursor++];
        if (next === '}') return;
        if (next !== ',') throw invalid();
        space();
      }
      throw invalid();
    }
    if (character === '[') {
      cursor++; space(); if (text[cursor] === ']') { cursor++; return; }
      while (cursor < text.length) {
        value(depth + 1); space(); const next = text[cursor++];
        if (next === ']') return;
        if (next !== ',') throw invalid();
      }
      throw invalid();
    }
    if (character === 't' && text.startsWith('true', cursor)) { cursor += 4; return; }
    if (character === 'f' && text.startsWith('false', cursor)) { cursor += 5; return; }
    if (character === 'n' && text.startsWith('null', cursor)) { cursor += 4; return; }
    numberPattern.lastIndex = cursor;
    const number = numberPattern.exec(text);
    if (!number || !Number.isFinite(Number(number[0]))) throw invalid();
    cursor += number[0].length;
  }
  value(0); space(); if (cursor !== text.length) throw invalid();
  return JSON.parse(text);
}

function restorePayload(payload) {
  const snapshot = boundedJSON(payload);
  let state;
  try { state = restoreState(decodeState(snapshot)); }
  catch { throw new TypeError('The save code contains an invalid or unsupported checkpoint.'); }
  if (!state) throw new TypeError('The save code contains an invalid or unsupported checkpoint.');
  return state;
}
function summaryOf(state, bytes) {
  return {
    level: state.level, mode: state.mode, phase: state.phase, elapsed: state.elapsed, seed: getKnownRunSeed(state),
    title: state.mode === 'expedition' ? state.expedition.title : state.mission?.title || `Level ${state.level}`,
    towerCount: state.towers.length, soldierCount: state.soldiers.length,
    cheated: !!state.usedCheats || !!state.cheats.enabled && ['invincible', 'infiniteResources', 'freezeFlood', 'instantBuild'].some(key => state.cheats[key]),
    bytes,
  };
}

/** Read one complete run; external preferences, slots and local records are not bundled. */
export function decodePortableSave(code) {
  const codeBytes = bytesOf(code);
  const envelope = boundedJSON(code);
  if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)
      || Object.keys(envelope).length !== ENVELOPE_KEYS.size || Object.keys(envelope).some(key => !ENVELOPE_KEYS.has(key))
      || envelope.format !== FORMAT) throw new TypeError('This is not a Slimewar checkpoint code.');
  if (envelope.version !== 1) throw new TypeError('This save-code version is unsupported. Keep the original code for compatible software.');
  if (typeof envelope.payload !== 'string' || typeof envelope.checksum !== 'string' || !/^[a-f0-9]{8}$/.test(envelope.checksum)) throw invalid();
  const payloadBytes = bytesOf(envelope.payload);
  if (checksum(payloadBytes) !== envelope.checksum) throw new TypeError('The save-code checksum does not match. Paste the complete original code.');
  const state = restorePayload(envelope.payload);
  return { state, summary: summaryOf(state, codeBytes.length) };
}

/** Reject non-JSON export values without evaluating accessors or custom toJSON. */
function checkExportData(candidate) {
  const seen = new Set(); let values = 0;
  function visit(value, depth) {
    if (++values > MAX_VALUES || depth > MAX_DEPTH) throw new RangeError('The run exceeds the portable complexity limit.');
    if (value === null || typeof value === 'boolean') return;
    if (typeof value === 'string') {
      // UTF-8 needs at most three bytes per UTF-16 code unit, including lone surrogates.
      if (value.length * 3 > MAX_PORTABLE_SAVE_BYTES) bytesOf(value);
      return;
    }
    if (typeof value === 'number' && Number.isFinite(value)) return;
    if (!value || typeof value !== 'object' || seen.has(value)) throw new TypeError('Portable saves require finite, acyclic JSON data.');
    const array = Array.isArray(value), prototype = Object.getPrototypeOf(value);
    if (array ? prototype !== Array.prototype : prototype !== Object.prototype && prototype !== null) throw new TypeError('Portable saves require ordinary JSON objects.');
    const keys = Reflect.ownKeys(value);
    if (keys.length > MAX_VALUES) throw new RangeError('The run exceeds the portable complexity limit.');
    if (array && keys.length !== value.length + 1) throw new TypeError('Portable saves cannot contain sparse arrays or extra array properties.');
    seen.add(value);
    for (const key of keys) {
      if (array && key === 'length') continue;
      if (array && (typeof key !== 'string' || !Number.isInteger(Number(key)) || Number(key) < 0 || Number(key) >= value.length || String(Number(key)) !== key)) throw new TypeError('Portable saves require dense JSON arrays.');
      if (typeof key !== 'string' || UNSAFE_KEYS.has(key)) throw new TypeError('The run contains an unsupported object key.');
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) throw new TypeError('Portable saves cannot contain hidden or accessor properties.');
      if (depth === 0 && key === 'events') {
        if (!Array.isArray(descriptor.value)) throw new TypeError('The current run has invalid transient events.');
        continue;
      }
      visit(descriptor.value, depth + 1);
    }
    seen.delete(value);
  }
  visit(candidate, 0);
}

/** Export only a checkpoint that the identical portable boundary can read back. */
export function encodePortableSave(candidate) {
  checkExportData(candidate);
  const state = restoreState({ ...candidate, events: [] });
  if (!state) throw new TypeError('The current run cannot be exported safely. Keep its existing checkpoints.');
  let payload;
  try { payload = JSON.stringify(encodeState(state)); }
  catch { throw new TypeError('The current run cannot be exported as supported JSON data.'); }
  const envelope = { format: FORMAT, version: 1, payload, checksum: checksum(bytesOf(payload)) };
  const code = JSON.stringify(envelope);
  decodePortableSave(code);
  return code;
}

/** Apply ordinary slot restoration before exporting its persisted snapshot. */
export function encodePortableSlotSnapshot(snapshot) {
  let candidate;
  try { candidate = restoreState(decodeState(snapshot)); }
  catch { /* A missing or unreadable snapshot cannot be exported. */ }
  if (!candidate) throw new TypeError('This slot is empty or cannot be restored. Your original saves are unchanged.');
  return encodePortableSave(candidate);
}
