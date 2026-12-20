/** Local save transport and persistence. No network service is required. */
import { getExpedition } from './expeditions.js';

const DATABASE = 'slimewar-rebuild-v1';
const PREFIX = DATABASE + ':';
const COUNT = 20_000;
const TILE_FIELDS = new Set(['x', 'y', 'terrain', 'elevation', 'slime', 'maxSlime', 'slow']);
const TERRAINS = new Set(['grass', 'water', 'rock']);
const PHASES = new Set(['build', 'wave', 'won', 'lost']);
const EXPEDITION_RECORDS_KEY = 'expedition-records-v1';
const MEDAL_RANK = Object.freeze({ none: 0, bronze: 1, silver: 2, gold: 3 });
const RESULT_FIELDS = new Set(['id', 'kind', 'score', 'medal', 'elapsed', 'kills', 'homeHp', 'completed', 'eligible', 'seed']);
const RECORD_ARCHIVE_LIMIT = 256 * 1024;
const RECORD_INSPECTION_LIMIT = 1024 * 1024;

/** Bounded, lossless JSON for recovery; refuse values JSON.stringify would omit. */
function recoveryJSON(value, limit = RECORD_INSPECTION_LIMIT) {
  const chunks = [], seen = new Set();
  let length = 0, nodes = 0;
  const append = text => {
    length += text.length;
    if (length > limit) throw new RangeError('Expedition records exceed the safe recovery size limit.');
    chunks.push(text);
  };
  const string = value => {
    if (value.length > limit) throw new RangeError('Expedition records exceed the safe recovery size limit.');
    append(JSON.stringify(value));
  };
  function visit(item, depth) {
    if (++nodes > 20_000 || depth > 64) throw new RangeError('Expedition records exceed the safe recovery complexity limit.');
    if (item === null) { append('null'); return; }
    if (typeof item === 'string') { string(item); return; }
    if (typeof item === 'boolean') { append(String(item)); return; }
    if (typeof item === 'number' && Number.isFinite(item)) { append(Object.is(item, -0) ? '-0' : String(item)); return; }
    if (!item || typeof item !== 'object' || seen.has(item)) throw new TypeError('Recovery requires finite, acyclic JSON data; the original was preserved.');
    if (!Array.isArray(item) && ![Object.prototype, null].includes(Object.getPrototypeOf(item))) throw new TypeError('Recovery requires ordinary JSON data; the original was preserved.');
    const keys = Reflect.ownKeys(item);
    if (keys.some(key => typeof key !== 'string') || keys.length > 20_000) throw new TypeError('Recovery cannot archive unsupported object properties.');
    seen.add(item);
    if (Array.isArray(item)) {
      if (keys.length !== item.length + 1) throw new TypeError('Recovery cannot archive sparse arrays or extra array properties.');
      append('[');
      for (let i = 0; i < item.length; i++) {
        const descriptor = Object.getOwnPropertyDescriptor(item, String(i));
        if (!descriptor?.enumerable || !Object.hasOwn(descriptor, 'value')) throw new TypeError('Recovery cannot archive accessor properties.');
        if (i) append(',');
        visit(descriptor.value, depth + 1);
      }
      append(']');
    } else {
      append('{');
      keys.forEach((key, index) => {
        const descriptor = Object.getOwnPropertyDescriptor(item, key);
        if (!descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) throw new TypeError('Recovery cannot archive hidden or accessor properties.');
        if (index) append(',');
        string(key); append(':'); visit(descriptor.value, depth + 1);
      });
      append('}');
    }
    seen.delete(item);
  }
  visit(value, 0);
  const result = chunks.join('');
  if (new TextEncoder().encode(result).length > limit) throw new RangeError('Expedition records exceed the safe recovery size limit.');
  return result;
}

function jsonCopy(value) {
  const seen = new Set();
  function check(item) {
    if (item === null || typeof item === 'string' || typeof item === 'boolean') return;
    if (typeof item === 'number' && Number.isFinite(item)) return;
    if (typeof item !== 'object' || seen.has(item)) throw new TypeError('Saved values must be finite, acyclic JSON data.');
    const prototype = Object.getPrototypeOf(item);
    if (!Array.isArray(item) && prototype !== Object.prototype && prototype !== null) throw new TypeError('Saved objects must contain ordinary JSON data.');
    seen.add(item);
    for (const child of Object.values(item)) check(child);
    seen.delete(item);
  }
  check(value);
  return JSON.parse(JSON.stringify(value));
}

function dimensions(state) {
  if (!state || typeof state !== 'object' || Array.isArray(state) || state.width !== 200 || state.height !== 100) throw new RangeError('A saved level must contain exactly 200 × 100 tiles.');
}

function validTileValues(terrain, elevation, slime, maxSlime, slow) {
  return TERRAINS.has(terrain) && Number.isFinite(elevation) && elevation >= -1000 && elevation <= 1000
    && Number.isFinite(slime) && slime >= 0 && Number.isFinite(maxSlime) && maxSlime >= 0
    && Number.isFinite(slow) && slow >= 0;
}

function checkTiles(state, compact = false) {
  dimensions(state);
  if (!Array.isArray(state.tiles) || state.tiles.length !== COUNT) throw new RangeError('Saved tile count does not match the level.');
  let runs = compact ? [] : null;
  let last;
  let column = 0, row = 0;
  for (let index = 0; index < COUNT; index++) {
    const tile = state.tiles[index];
    const { x, y, terrain, elevation, slime, maxSlime, slow } = tile || {};
    if (!tile || x !== column || y !== row || !validTileValues(terrain, elevation, slime, maxSlime, slow)) throw new TypeError('A saved tile has invalid coordinates or values.');
    if (++column === 200) { column = 0; row++; }
    if (!runs) continue;
    for (const key in tile) {
      if (!TILE_FIELDS.has(key) && Object.hasOwn(tile, key)) {
        // Raw encoding keeps the extensions. Keep checking the rest of the grid.
        runs = null;
        break;
      }
    }
    if (!runs) continue;
    if (last && last[1] === terrain && last[2] === elevation && last[3] === slime && last[4] === maxSlime && last[5] === slow) last[0]++;
    else {
      last = [1, terrain, elevation, slime, maxSlime, slow];
      runs.push(last);
    }
  }
  return runs;
}

/** Lossless tile runs preserve every supported field; future tile fields use raw JSON. */
export function encodeState(state) {
  const runs = checkTiles(state, true);
  if (!runs) return { encoding: 'raw-v1', state: jsonCopy(state) };
  const { tiles, ...metadata } = state;
  return { encoding: 'tile-runs-v1', state: jsonCopy(metadata), runs };
}

/** Validate the whole transport before allocating its bounded 20,000-tile result. */
export function decodeState(snapshot) {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) throw new TypeError('The save record is invalid.');
  if (!Object.hasOwn(snapshot, 'encoding')) { checkTiles(snapshot); return jsonCopy(snapshot); }
  if (snapshot.encoding === 'raw-v1') { checkTiles(snapshot.state); return jsonCopy(snapshot.state); }
  if (snapshot.encoding !== 'tile-runs-v1') throw new TypeError('The save encoding is unsupported.');
  dimensions(snapshot.state);
  if (Object.hasOwn(snapshot.state, 'tiles') || !Array.isArray(snapshot.runs) || snapshot.runs.length === 0 || snapshot.runs.length > COUNT) throw new TypeError('The saved tile runs are invalid.');
  let total = 0;
  for (const run of snapshot.runs) {
    if (!Array.isArray(run) || run.length !== 6 || !Number.isSafeInteger(run[0]) || run[0] <= 0
        || !validTileValues(run[1], run[2], run[3], run[4], run[5])) throw new TypeError('A saved tile run is invalid.');
    total += run[0];
    if (total > COUNT) throw new RangeError('Saved tile runs exceed the level.');
  }
  if (total !== COUNT) throw new RangeError('Saved tile runs do not fill the level.');
  const result = jsonCopy(snapshot.state);
  result.tiles = new Array(COUNT);
  let index = 0, x = 0, y = 0;
  for (const [length, terrain, elevation, slime, maxSlime, slow] of snapshot.runs) {
    for (let offset = 0; offset < length; offset++, index++) {
      result.tiles[index] = { x, y, terrain, elevation, slime, maxSlime, slow };
      if (++x === 200) { x = 0; y++; }
    }
  }
  return result;
}

function slotKey(index) {
  if (!Number.isInteger(index) || index < 0 || index >= 10) throw new RangeError('Choose a save slot from 0 through 9.');
  return 'slot:' + index;
}
const failure = error => error instanceof Error ? error : new Error(String(error));
function newAutoReceipt() {
  try { return globalThis.crypto?.randomUUID?.(); }
  catch { return undefined; }
}
const emptyExpeditionRecords = () => ({ version: 1, best: {} });
const ordinaryObject = value => !!value && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const CAMPAIGN_PROGRESS_REASONS = Object.freeze({
  unavailable: 'Campaign history could not be read. Existing progress was preserved. Retry when storage is available.',
  corrupt: 'Stored campaign history is corrupt. The original history was preserved.',
  unsupported: 'Stored campaign history uses an unsupported format. The original history was preserved.',
});
class CampaignProgressError extends Error {
  constructor(status) { super(CAMPAIGN_PROGRESS_REASONS[status]); this.name = 'CampaignProgressError'; this.status = status; }
}
/** Do not discard unknown JSON fields while adding a completion. No new size cap. */
function campaignProgress(value) {
  if (value == null) return { completed: [] };
  if (!ordinaryObject(value)) throw new CampaignProgressError('corrupt');
  if (Object.hasOwn(value, 'version')) throw new CampaignProgressError('unsupported');
  try {
    const seen = new Set();
    function check(item) {
      if (item === null || typeof item === 'string' || typeof item === 'boolean'
          || typeof item === 'number' && Number.isFinite(item)) return;
      if (!item || typeof item !== 'object' || seen.has(item)
          || !Array.isArray(item) && !ordinaryObject(item)) throw new TypeError('Unsupported campaign JSON.');
      const keys = Reflect.ownKeys(item);
      if (Array.isArray(item) && keys.length !== item.length + 1) throw new TypeError('Sparse or extended campaign array.');
      if (Array.isArray(item)) for (let index = 0; index < item.length; index++) {
        if (!Object.hasOwn(item, index)) throw new TypeError('Sparse campaign array.');
      }
      seen.add(item);
      for (const key of keys) {
        if (Array.isArray(item) && key === 'length') continue;
        if (typeof key !== 'string') throw new TypeError('Unsupported campaign property.');
        const descriptor = Object.getOwnPropertyDescriptor(item, key);
        if (!descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) throw new TypeError('Unsupported campaign descriptor.');
        check(descriptor.value);
      }
      seen.delete(item);
    }
    check(value);
    const progress = jsonCopy(value);
    if (!Array.isArray(progress.completed)) throw new TypeError('Missing campaign completions.');
    for (const level of progress.completed) if (!Number.isInteger(level) || level < 1 || level > 100) throw new TypeError('Invalid campaign completion.');
    progress.completed = [...new Set(progress.completed)].sort((a, b) => a - b);
    return progress;
  } catch { throw new CampaignProgressError('corrupt'); }
}
function validExpeditionResult(result) {
  if (!ordinaryObject(result) || Object.keys(result).length !== RESULT_FIELDS.size
      || Object.keys(result).some(key => !RESULT_FIELDS.has(key))) return false;
  const profile = getExpedition(result.id);
  return !!profile && profile.kind !== 'custom' && result.kind === profile.kind
    && Number.isSafeInteger(result.score) && result.score >= 0
    && Object.hasOwn(MEDAL_RANK, result.medal)
    && Number.isFinite(result.elapsed) && result.elapsed >= 0
    && Number.isSafeInteger(result.kills) && result.kills >= 0
    && Number.isFinite(result.homeHp) && result.homeHp >= 0 && result.homeHp <= 1000
    && typeof result.completed === 'boolean' && result.eligible === true
    && Number.isInteger(result.seed) && result.seed >= 0 && result.seed <= 0xffffffff;
}
function expeditionRecords(value) {
  if (value == null) return emptyExpeditionRecords();
  const records = JSON.parse(recoveryJSON(value));
  const archived = records.version === 2;
  if (!ordinaryObject(records) || Object.keys(records).length !== (archived ? 3 : 2)
      || ![1, 2].includes(records.version) || !ordinaryObject(records.best)
      || Object.keys(records.best).length > 40
      || Object.entries(records.best).some(([id, result]) => id !== result?.id || !validExpeditionResult(result))
      || archived && (!Object.hasOwn(records, 'archive') || typeof records.archive !== 'string')) {
    throw new TypeError('Stored expedition records are corrupt. Existing records were preserved.');
  }
  if (archived) {
    if (records.archive.length > RECORD_ARCHIVE_LIMIT || new TextEncoder().encode(records.archive).length > RECORD_ARCHIVE_LIMIT) throw new RangeError('The expedition recovery archive exceeds its safe size limit.');
    try { JSON.parse(records.archive); }
    catch { throw new TypeError('The expedition recovery archive is corrupt. Existing records were preserved.'); }
  }
  return { version: 1, best: records.best };
}

function inspectRecovery(value, atomic) {
  const result = { status: 'unsupported', revision: null, records: emptyExpeditionRecords(), validCount: 0,
    invalidCount: 0, rawJSON: null, archiveJSON: null, canRepair: false, canDiscardArchive: false, reason: null };
  try { result.rawJSON = result.revision = recoveryJSON(value); }
  catch (error) { result.reason = failure(error).message; return result; }
  if (value != null && (!ordinaryObject(value) || ![1, 2].includes(value.version))) {
    result.reason = 'This record format is unsupported. Export the original data; it will not be replaced.';
    return result;
  }
  try {
    result.records = expeditionRecords(value);
    result.validCount = Object.keys(result.records.best).length;
    result.status = value?.version === 2 ? 'archived' : 'healthy';
    result.archiveJSON = result.status === 'archived' ? value.archive : null;
    result.canDiscardArchive = result.status === 'archived' && atomic;
    if (result.status === 'archived' && !atomic) result.reason = 'Safe archive removal requires atomic storage updates.';
    return result;
  } catch (error) { result.reason = failure(error).message; }
  // Never nest archives or rewrite a damaged/future recovery envelope.
  if (value.version === 2) {
    if (typeof value.archive === 'string' && value.archive.length <= RECORD_ARCHIVE_LIMIT) result.archiveJSON = value.archive;
    result.reason = 'The recovery envelope is damaged. Export its data; another repair would risk the existing archive.';
    return result;
  }
  result.status = 'corrupt';
  if (ordinaryObject(value.best)) {
    for (const [id, entry] of Object.entries(value.best)) {
      if (id === entry?.id && validExpeditionResult(entry)) result.records.best[id] = jsonCopy(entry);
      else result.invalidCount++;
    }
    result.validCount = Object.keys(result.records.best).length;
  } else result.invalidCount = 1;
  if (new TextEncoder().encode(result.rawJSON).length > RECORD_ARCHIVE_LIMIT) result.reason = 'The original records exceed the 256 KiB recovery archive limit.';
  else if (!atomic) result.reason = 'Safe recovery requires atomic storage updates; the original was preserved.';
  else result.canRepair = true;
  return result;
}
function betterExpeditionResult(next, previous) {
  if (!previous) return true;
  const rank = MEDAL_RANK[next.medal] - MEDAL_RANK[previous.medal]
    || Number(next.completed) - Number(previous.completed) || next.score - previous.score;
  if (rank) return rank > 0;
  return next.kind === 'endless' ? next.elapsed > previous.elapsed : next.elapsed < previous.elapsed;
}
function expeditionMetadata(state) {
  if (state.mode !== 'expedition') return {};
  const title = state.expedition?.title;
  if (typeof title !== 'string' || !title.length || title.length > 160) throw new TypeError('Expedition save metadata is invalid.');
  return { runMode: 'expedition', expeditionTitle: title };
}

/** Adapter interface also permits a future native Android save backend. */
export function createSaveStore(adapter, initialWarning = null) {
  const pending = new Map();
  const atomicRecords = adapter.durable && adapter.atomicUpdates === true && typeof adapter.update === 'function';
  let closing = false, closed = false, lastError = initialWarning, lastExpeditionReadError = null;
  function ensureOpen() { if (closing || closed) throw new Error('The save store is closed.'); }
  function note(error) { lastError = failure(error).message; return failure(error); }
  function enqueue(key, action) {
    ensureOpen();
    if (!adapter.durable) return Promise.reject(note(new Error('Persistent storage is unavailable. This game can run, but progress cannot be saved.')));
    const result = (pending.get(key) || Promise.resolve()).catch(() => {}).then(action).catch(error => { throw note(error); });
    pending.set(key, result);
    result.finally(() => { if (pending.get(key) === result) pending.delete(key); }).catch(() => {});
    return result;
  }
  async function read(key) {
    ensureOpen();
    await pending.get(key)?.catch(() => {});
    try { return await adapter.get(key); } catch (error) { note(error); return null; }
  }
  function captureSaveRecord(state) {
    // Snapshot synchronously, before entering any asynchronous storage queue.
    const snapshot = encodeState(state);
    if (!Number.isInteger(state.level) || state.level < 1 || state.level > 100 || !PHASES.has(state.phase) || !Number.isFinite(state.elapsed) || state.elapsed < 0) throw new TypeError('Save metadata is invalid.');
    const savedAt = new Date().toISOString();
    return { version: 1, savedAt, metadata: { level: state.level, phase: state.phase, elapsed: state.elapsed, objectiveType: state.objective?.type || null, ...expeditionMetadata(state) }, snapshot };
  }
  function save(key, state, receipt) {
    const record = captureSaveRecord(state);
    if (receipt !== undefined) record.receipt = receipt;
    return enqueue(key, async () => {
      await adapter.set(key, record);
      return { ok: true, durable: true, savedAt: record.savedAt, ...(receipt === undefined ? {} : { receipt }) };
    });
  }
  function saveIfEmpty(key, state) {
    const record = captureSaveRecord(state);
    return enqueue(key, async () => {
      const insert = previous => {
        if (previous != null) throw new Error('This slot is no longer empty. Refresh the save list before saving.');
        return { value: record, changed: true };
      };
      if (typeof adapter.update === 'function') {
        const outcome = await adapter.update(key, insert);
        if (!outcome?.changed) throw new Error('The empty-slot write was not confirmed.');
      } else {
        // Recheck even on older adapters. Cross-window atomicity additionally
        // requires an atomic update adapter (IndexedDB or localStorage Web Locks).
        insert(await adapter.get(key));
        await adapter.set(key, record);
      }
      return { ok: true, durable: true, savedAt: record.savedAt };
    });
  }
  function validRecord(record) {
    return record?.version === 1 && typeof record.savedAt === 'string' && Number.isFinite(Date.parse(record.savedAt))
      && Number.isInteger(record.metadata?.level) && record.metadata.level >= 1 && record.metadata.level <= 100
      && PHASES.has(record.metadata.phase) && Number.isFinite(record.metadata.elapsed) && record.metadata.elapsed >= 0
      && [null, 'capture', 'destroy', 'survive'].includes(record.metadata.objectiveType)
      && (record.metadata.runMode === undefined && record.metadata.expeditionTitle === undefined
        || record.metadata.runMode === 'expedition' && typeof record.metadata.expeditionTitle === 'string'
          && record.metadata.expeditionTitle.length > 0 && record.metadata.expeditionTitle.length <= 160)
      && record.snapshot;
  }
  async function loadSnapshot(key) {
    const record = await read(key);
    if (record == null) return null;
    try { if (!validRecord(record)) throw new TypeError('Saved game metadata is corrupt.'); return record.snapshot; }
    catch (error) { note(error); return null; }
  }
  async function load(key) {
    const snapshot = await loadSnapshot(key);
    if (snapshot == null) return null;
    try { return decodeState(snapshot); }
    catch (error) { note(error); return null; }
  }
  async function readSlotRecord(key) {
    ensureOpen();
    await pending.get(key)?.catch(() => {});
    if (!adapter.durable) {
      note(new Error('Persistent storage is unavailable.'));
      return { available: false, record: null };
    }
    try { return { available: true, record: await adapter.get(key) }; }
    catch (error) { note(error); return { available: false, record: null }; }
  }
  async function inspectSlot(index) {
    const result = await readSlotRecord(slotKey(index)), record = result.record;
    const summary = { index, exists: null, status: 'unavailable', canRecover: false,
      savedAt: null, level: null, phase: null, elapsed: 0, objectiveType: null,
      reason: 'This slot could not be read. Its stored data was preserved. Retry the save list.' };
    if (!result.available) return summary;
    if (record == null) return { ...summary, exists: false, status: 'empty', reason: null };
    const canRecover = record?.version === 1 && record.snapshot != null;
    if (record?.version !== 1) return { ...summary, exists: true, status: 'unsupported',
      reason: 'This slot uses an unsupported save format. Its stored data was preserved.' };
    if (!validRecord(record)) {
      note(new Error(`Save slot ${index + 1} has corrupt metadata.`));
      return { ...summary, exists: true, status: 'damaged', canRecover,
        reason: 'This slot has damaged save details. Its stored data was preserved.' };
    }
    const details = record.metadata.runMode === 'expedition'
      ? { runMode: 'expedition', expeditionTitle: record.metadata.expeditionTitle } : {};
    return { ...summary, exists: true, status: 'saved', canRecover,
      savedAt: record.savedAt, level: record.metadata.level, phase: record.metadata.phase,
      elapsed: record.metadata.elapsed, objectiveType: record.metadata.objectiveType,
      reason: null, ...details };
  }
  async function recoverSlot(index) {
    const { available, record } = await readSlotRecord(slotKey(index));
    if (!available || record == null) return null;
    try {
      if (record?.version !== 1 || record.snapshot == null) throw new TypeError('This slot has no supported snapshot to recover.');
      // Display metadata can be damaged independently of the whole-map snapshot.
      // The caller still applies the ordinary game-state validation boundary.
      return decodeState(record.snapshot);
    } catch (error) { note(error); return null; }
  }
  function changeRecovery(revision, discard) {
    if (typeof revision !== 'string' || revision.length > RECORD_INSPECTION_LIMIT) return Promise.reject(note(new TypeError('Inspect the current records before confirming a recovery change.')));
    return enqueue(EXPEDITION_RECORDS_KEY, async () => {
      if (!atomicRecords) throw new Error('Safe recovery requires atomic storage updates; the original was preserved.');
      const outcome = await adapter.update(EXPEDITION_RECORDS_KEY, previous => {
        const inspection = inspectRecovery(previous, true);
        if (inspection.revision !== revision) throw new Error('Expedition records changed since inspection. Inspect them again before confirming.');
        if (discard ? !inspection.canDiscardArchive : !inspection.canRepair) throw new Error(inspection.reason || (discard ? 'There is no recovery archive to discard.' : 'These records do not need repair.'));
        const value = discard ? inspection.records : { version: 2, best: inspection.records.best, archive: inspection.rawJSON };
        expeditionRecords(value);
        return { value, changed: true };
      });
      return { ok: true, durable: true, changed: outcome.changed, records: expeditionRecords(outcome.value) };
    });
  }
  return {
    durable: Boolean(adapter.durable), backend: adapter.name,
    get status() { return closed || closing ? 'closed' : adapter.durable ? 'ready' : 'unavailable'; },
    get lastError() { return lastError; },
    get lastExpeditionReadError() { return lastExpeditionReadError; },
    async saveAuto(state) { return save('auto', state, newAutoReceipt()); },
    async hasAutoReceipt(receipt) {
      if (typeof receipt !== 'string') return false;
      const record = await read('auto');
      return record?.receipt === receipt && !!validRecord(record);
    },
    loadAuto: () => load('auto'),
    async clearAuto() { return enqueue('auto', () => adapter.delete('auto')); },
    async saveSlot(index, state) { return save(slotKey(index), state); },
    async saveSlotIfEmpty(index, state) { return saveIfEmpty(slotKey(index), state); },
    async loadSlot(index) { return load(slotKey(index)); },
    // Export can decode this same snapshot elsewhere after the ordered read.
    async loadSlotSnapshot(index) { return loadSnapshot(slotKey(index)); },
    recoverSlot,
    async deleteSlot(index) { return enqueue(slotKey(index), () => adapter.delete(slotKey(index))); },
    async listSlots() {
      return Promise.all(Array.from({ length: 10 }, (_, index) => inspectSlot(index)));
    },
    async readSettings() {
      const value = await read('settings');
      if (value == null) return {};
      if (typeof value !== 'object' || Array.isArray(value)) { note(new Error('Stored settings are corrupt.')); return {}; }
      try { return jsonCopy(value); } catch (error) { note(error); return {}; }
    },
    async writeSettings(settings) { const value = jsonCopy(settings); if (!value || typeof value !== 'object' || Array.isArray(value)) return Promise.reject(new TypeError('Settings must be an object.')); return enqueue('settings', () => adapter.set('settings', value)); },
    async readProgress() {
      const value = await read('progress');
      if (value == null) return { completed: [] };
      if (!value || !Array.isArray(value.completed) || value.completed.some(level => !Number.isInteger(level) || level < 1 || level > 100)) { note(new Error('Stored campaign progress is corrupt.')); return { completed: [] }; }
      try { return jsonCopy(value); } catch (error) { note(error); return { completed: [] }; }
    },
    async writeProgress(progress) {
      const value = jsonCopy(progress);
      if (!value || !Array.isArray(value.completed) || value.completed.some(level => !Number.isInteger(level) || level < 1 || level > 100)) return Promise.reject(new TypeError('Campaign progress is invalid.'));
      return enqueue('progress', () => adapter.set('progress', value));
    },
    async readCampaignProgress() {
      ensureOpen();
      await pending.get('progress')?.catch(() => {});
      let value;
      try {
        if (!adapter.durable) throw new Error('Persistent storage is unavailable.');
        value = await adapter.get('progress');
      } catch (error) {
        note(error);
        return { status: 'unavailable', progress: null, reason: CAMPAIGN_PROGRESS_REASONS.unavailable };
      }
      try { return { status: value == null ? 'missing' : 'ready', progress: campaignProgress(value), reason: null }; }
      catch (error) {
        note(error);
        const status = error.status === 'unsupported' ? 'unsupported' : 'corrupt';
        return { status, progress: null, reason: CAMPAIGN_PROGRESS_REASONS[status] };
      }
    },
    async completeCampaignLevel(level) {
      if (!Number.isInteger(level) || level < 1 || level > 100) throw new RangeError('Choose a whole campaign level from 1 through 100.');
      return enqueue('progress', async () => {
        const merge = previous => {
          const progress = campaignProgress(previous);
          const changed = !progress.completed.includes(level);
          if (changed) progress.completed = [...progress.completed, level].sort((a, b) => a - b);
          return { value: progress, changed };
        };
        let outcome;
        if (typeof adapter.update === 'function') outcome = await adapter.update('progress', merge);
        else {
          // Older adapters still validate the latest read. Shared-window
          // serialization additionally requires an atomic update implementation.
          outcome = merge(await adapter.get('progress'));
          if (outcome.changed) await adapter.set('progress', outcome.value);
        }
        if (!outcome || typeof outcome.changed !== 'boolean') throw new Error('The campaign completion was not confirmed.');
        const progress = campaignProgress(outcome.value);
        if (!progress.completed.includes(level)) throw new Error('The campaign completion was not confirmed.');
        return { ok: true, durable: true, changed: outcome.changed, progress, atomic: Boolean(atomicRecords) };
      });
    },
    async readExpeditionRecords() {
      ensureOpen();
      lastExpeditionReadError = null;
      await pending.get(EXPEDITION_RECORDS_KEY)?.catch(() => {});
      try {
        // Read directly so an adapter error cannot look like a healthy empty table.
        const records = expeditionRecords(await adapter.get(EXPEDITION_RECORDS_KEY));
        lastExpeditionReadError = null;
        return records;
      } catch (error) {
        lastExpeditionReadError = note(error).message;
        return emptyExpeditionRecords();
      }
    },
    async inspectExpeditionRecovery() {
      ensureOpen();
      await pending.get(EXPEDITION_RECORDS_KEY)?.catch(() => {});
      try {
        if (!adapter.durable) throw new Error('Persistent storage is unavailable.');
        return inspectRecovery(await adapter.get(EXPEDITION_RECORDS_KEY), atomicRecords);
      } catch (error) {
        return { ...inspectRecovery(null, false), status: 'unavailable', revision: null, rawJSON: null, reason: note(error).message };
      }
    },
    repairExpeditionRecords: revision => changeRecovery(revision, false),
    discardExpeditionArchive: revision => changeRecovery(revision, true),
    async recordExpeditionResult(result) {
      // Capture before the queued read so callers cannot alter a pending result.
      const snapshot = jsonCopy(result);
      if (!validExpeditionResult(snapshot)) throw new TypeError('Only valid, eligible expedition results can be recorded.');
      return enqueue(EXPEDITION_RECORDS_KEY, async () => {
        // Read inside this key's queue. A delayed older acknowledgment cannot
        // replace a newer best, and failed/corrupt reads never discard records.
        const merge = previous => {
          const records = expeditionRecords(previous);
          if (!betterExpeditionResult(snapshot, records.best[snapshot.id])) return { value: previous ?? records, changed: false };
          records.best[snapshot.id] = snapshot;
          return { value: previous?.version === 2 ? { version: 2, best: records.best, archive: previous.archive } : records, changed: true };
        };
        let outcome;
        if (adapter.update) outcome = await adapter.update(EXPEDITION_RECORDS_KEY, merge);
        else {
          outcome = merge(await adapter.get(EXPEDITION_RECORDS_KEY));
          if (outcome.changed) await adapter.set(EXPEDITION_RECORDS_KEY, outcome.value);
        }
        return { ok: true, durable: true, changed: outcome.changed, records: expeditionRecords(outcome.value) };
      });
    },
    async close() { if (closed || closing) return; closing = true; await Promise.allSettled([...pending.values()]); adapter.close?.(); closed = true; },
  };
}

function idbAdapter(indexedDB, timeout) {
  return new Promise((resolve, reject) => {
    let request, settled = false;
    const finish = (error, value) => { if (settled) return; settled = true; clearTimeout(timer); error ? reject(error) : resolve(value); };
    const timer = setTimeout(() => finish(new Error('Opening IndexedDB timed out.')), timeout);
    try { request = indexedDB.open(DATABASE, 1); } catch (error) { finish(error); return; }
    request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains('records')) request.result.createObjectStore('records', { keyPath: 'key' }); };
    request.onerror = () => finish(request.error || new Error('IndexedDB could not be opened.'));
    request.onblocked = () => finish(new Error('IndexedDB upgrade is blocked by another open game.'));
    request.onsuccess = () => {
      const database = request.result;
      if (settled) { database.close(); return; }
      database.onversionchange = () => database.close();
      function transact(mode, operation) {
        return new Promise((done, fail) => {
          let transaction, value;
          try {
            transaction = database.transaction('records', mode);
            const result = operation(transaction.objectStore('records'));
            result.onsuccess = () => { value = result.result?.value ?? null; };
            transaction.oncomplete = () => done(value);
            transaction.onerror = () => fail(transaction.error || result.error || new Error('The save transaction failed.'));
            transaction.onabort = () => fail(transaction.error || new Error('The save transaction was canceled.'));
          } catch (error) { fail(error); }
        });
      }
      function update(key, updater) {
        return new Promise((done, fail) => {
          let transaction, outcome, problem;
          try {
            transaction = database.transaction('records', 'readwrite');
            const records = transaction.objectStore('records'), request = records.get(key);
            request.onsuccess = () => {
              try {
                outcome = updater(request.result?.value ?? null);
                if (outcome.changed) records.put({ key, value: outcome.value });
              } catch (error) { problem = error; transaction.abort(); }
            };
            transaction.oncomplete = () => done(outcome);
            transaction.onerror = () => fail(problem || transaction.error || new Error('The record update failed.'));
            transaction.onabort = () => fail(problem || transaction.error || new Error('The record update was canceled.'));
          } catch (error) { fail(error); }
        });
      }
      finish(null, { name: 'indexedDB', durable: true, atomicUpdates: true, get: key => transact('readonly', store => store.get(key)), set: (key, value) => transact('readwrite', store => store.put({ key, value })), delete: key => transact('readwrite', store => store.delete(key)), update, close: () => database.close() });
    };
  });
}

/** Prefer IndexedDB; localStorage is a compact fallback, never a silent memory save. */
export async function openSaveStore(options = {}) {
  let warning = null, indexedDB, localStorage;
  try { indexedDB = Object.hasOwn(options, 'indexedDB') ? options.indexedDB : globalThis.indexedDB; } catch (error) { warning = failure(error).message; }
  if (indexedDB) {
    try { return createSaveStore(await idbAdapter(indexedDB, options.openTimeout ?? 5000)); }
    catch (error) { warning = failure(error).message; }
  }
  try { localStorage = Object.hasOwn(options, 'localStorage') ? options.localStorage : globalThis.localStorage; } catch (error) { warning = failure(error).message; }
  if (localStorage) {
    try {
      const probe = PREFIX + 'probe:' + Date.now() + ':' + Math.random().toString(36).slice(2);
      localStorage.setItem(probe, '1'); localStorage.removeItem(probe);
      const locks = globalThis.navigator?.locks;
      return createSaveStore({ name: 'localStorage', durable: true, atomicUpdates: typeof locks?.request === 'function',
        get: async key => { const text = localStorage.getItem(PREFIX + key); return text == null ? null : JSON.parse(text); },
        set: async (key, value) => localStorage.setItem(PREFIX + key, JSON.stringify(value)),
        delete: async key => localStorage.removeItem(PREFIX + key),
        update: async (key, updater) => {
          const change = () => {
            const text = localStorage.getItem(PREFIX + key), outcome = updater(text == null ? null : JSON.parse(text));
            if (outcome.changed) localStorage.setItem(PREFIX + key, JSON.stringify(outcome.value));
            return outcome;
          };
          return locks?.request ? locks.request(PREFIX + key, change) : change();
        },
      }, warning);
    } catch (error) { warning = failure(error).message; }
  }
  return createSaveStore({ name: 'unavailable', durable: false, get: async () => null }, warning || 'Persistent storage is unavailable.');
}
