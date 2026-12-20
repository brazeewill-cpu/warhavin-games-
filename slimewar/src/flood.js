/** Lightweight, source-fed Flood liquid on the game's orthogonal elevation grid.
 * Health and fluid volume are deliberately independent. No rendering or timers.
 */
export const FLOOD_WATER = Object.freeze({
  initialDepth: 100, seedDepth: 10, depthPer500Points: 200,
  flowRate: 4, fixedStep: 1 / 30,
});
const EPSILON = 1e-9;
const indexOf = (state, tile) => tile.y * state.width + tile.x;
const occupied = tile => tile.slime > 0;
// Dense slows are cheaper to revisit in board order than to queue by reference.
export const MAX_TRACKED_SLOWS = 128;
function assertGrid(state, collectBoard = false) {
  if (!state?.flood || !Number.isSafeInteger(state.width) || !Number.isSafeInteger(state.height)
      || state.width < 1 || state.height < 1 || !Array.isArray(state.tiles)
      || state.tiles.length !== state.width * state.height) throw new TypeError('Flood water needs a complete tile grid.');
  if (!Number.isInteger(state.flood.x) || !Number.isInteger(state.flood.y)
      || state.flood.x < 0 || state.flood.y < 0 || state.flood.x >= state.width || state.flood.y >= state.height
      || !Number.isFinite(state.flood.hp)) throw new TypeError('Flood water needs a finite source inside the grid.');
  const depthKeys = validatedDepthKeys(state);
  if (depthKeys === null) throw new TypeError('Flood water contains invalid depth or time data.');
  const { tiles, width, height } = state;
  const depths = state.flood.depths;
  const wet = [];
  let available = tiles.length, covered = 0, slowed = null;
  let volume = 0;
  let index = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++, index++) {
      const tile = tiles[index];
      if (!tile || tile.x !== x || tile.y !== y
          || !Number.isFinite(tile.elevation) || !Number.isFinite(tile.slime)) throw new TypeError('Flood water needs finite, indexed tiles.');
      if (collectBoard && slowed !== tiles) {
        if (tile.terrain !== 'grass') available--;
        if (tile.slow > 0) {
          if (slowed?.length === MAX_TRACKED_SLOWS) slowed = tiles;
          else (slowed ??= []).push(tile);
        }
      }
      if (occupied(tile)) {
        if (collectBoard && tile.terrain === 'grass') covered++;
        wet.push(index);
        // The wet tile's position has already been checked against this index.
        volume += depths === undefined ? FLOOD_WATER.initialDepth : depths[index] || 0;
      }
    }
  }
  if (!Number.isFinite(volume)) throw new RangeError('Flood volume would overflow.');
  const board = collectBoard && slowed !== tiles ? { available, covered, slowed } : null;
  return { wet, volume, depthKeys, board };
}
function validatedDepthKeys(state) {
  if (!state?.flood || !Array.isArray(state.tiles)) return null;
  const depths = state?.flood?.depths, remainder = state?.flood?.waterRemainder;
  if (depths !== undefined && (!depths || typeof depths !== 'object' || Array.isArray(depths)
      || ![Object.prototype, null].includes(Object.getPrototypeOf(depths)))) return null;
  const keys = depths === undefined ? [] : Object.keys(depths);
  let volume = 0;
  for (const key of keys) {
    const index = Number(key);
    const depth = depths[key];
    if (!Number.isSafeInteger(index) || index < 0 || index >= state.tiles.length
        || String(index) !== key || !Number.isFinite(depth) || depth < 0) return null;
    volume += depth;
    if (!Number.isFinite(volume)) return null;
  }
  const validRemainder = remainder === undefined || !!remainder && typeof remainder === 'object' && !Array.isArray(remainder)
    && Number.isFinite(remainder.seconds) && remainder.seconds >= 0 && remainder.seconds < FLOOD_WATER.fixedStep + EPSILON
    && Number.isFinite(remainder.points) && remainder.points >= 0 && (remainder.seconds > 0 || remainder.points === 0);
  return validRemainder ? keys : null;
}
/** Missing data is an old save: occupied tiles implicitly contain the initial depth. */
export function validateFloodWater(state) {
  return validatedDepthKeys(state) !== null;
}
export function getFloodDepth(state, tile) {
  if (!occupied(tile)) return 0;
  return state.flood.depths === undefined ? FLOOD_WATER.initialDepth : state.flood.depths[indexOf(state, tile)] || 0;
}
export function getFloodSurface(state, tile) {
  const depth = getFloodDepth(state, tile);
  return depth > EPSILON ? tile.elevation + depth : null;
}
/** Wet head must exceed the victim's ground. Equal-height water does not overtop. */
export function isFloodContact(state, tile, victimElevation) {
  const surface = getFloodSurface(state, tile);
  return Number.isFinite(victimElevation) && surface !== null && surface > victimElevation + EPSILON;
}
export function initializeFloodWater(state) {
  const grid = assertGrid(state);
  return initializeUnchecked(state, grid.wet);
}
function initializeUnchecked(state, wet) {
  if (state.flood.depths === undefined) {
    const depths = {};
    for (const index of wet) depths[index] = FLOOD_WATER.initialDepth;
    state.flood.depths = depths;
  }
  state.flood.waterRemainder ??= { seconds: 0, points: 0 };
  return state.flood.depths;
}
export function setFloodDepth(state, tile, depth) {
  if (!Number.isFinite(depth) || depth < 0) throw new RangeError('Flood depth must be finite and nonnegative.');
  if (state.flood.depths === undefined) initializeFloodWater(state);
  if (depth > 0) state.flood.depths[indexOf(state, tile)] = depth;
  else delete state.flood.depths[indexOf(state, tile)];
}
export function clearFloodDepth(state, tile) {
  if (state.flood.depths !== undefined) delete state.flood.depths[indexOf(state, tile)];
}
function neighbors(state, tile) {
  const result = [];
  if (tile.x > 0) result.push(state.tiles[indexOf(state, tile) - 1]);
  if (tile.x + 1 < state.width) result.push(state.tiles[indexOf(state, tile) + 1]);
  if (tile.y > 0) result.push(state.tiles[indexOf(state, tile) - state.width]);
  if (tile.y + 1 < state.height) result.push(state.tiles[indexOf(state, tile) + state.width]);
  return result;
}
function hasFloodEntryEdge(from, target) {
  return !!from && !!target && occupied(from) && from.slow <= 0 && target.slime <= 0 && target.terrain === 'grass'
    && Math.abs(from.x - target.x) + Math.abs(from.y - target.y) === 1;
}
export function canFloodEnter(state, from, target) {
  if (!hasFloodEntryEdge(from, target)) return false;
  const depth = getFloodDepth(state, from);
  return depth > EPSILON && from.elevation + depth > target.elevation + EPSILON * 2;
}
/** Transfer a seed into a funded target. The caller still spends exactly 500 points. */
export function seedFloodCell(state, target) {
  if (!target || !Number.isInteger(target.x) || !Number.isInteger(target.y)
      || target.x < 0 || target.y < 0 || target.x >= state.width || target.y >= state.height
      || target.slime > 0 || target.terrain !== 'grass') return null;
  let donor = null, donorDepth = 0, highest = -Infinity;
  const requiredSurface = target.elevation + EPSILON * 2;
  for (const tile of neighbors(state, target)) {
    if (!hasFloodEntryEdge(tile, target)) continue;
    const available = getFloodDepth(state, tile);
    if (!(available > EPSILON)) continue;
    const surface = tile.elevation + available;
    if (surface > requiredSurface && surface > highest) {
      donor = tile; donorDepth = available; highest = surface;
    }
  }
  if (!donor) return null;
  const depth = Math.min(FLOOD_WATER.seedDepth, donorDepth, (highest - target.elevation) / 2);
  if (depth <= EPSILON) return null;
  if (state.flood.depths === undefined) initializeFloodWater(state);
  setFloodDepth(state, donor, donorDepth - depth);
  setFloodDepth(state, target, depth);
  return { depth, donor: { x: donor.x, y: donor.y } };
}
/** Includes only active tile water; weapon-cleared cells no longer hold Flood. */
export function getFloodVolume(state) {
  let total = 0;
  for (const tile of state.tiles) total += getFloodDepth(state, tile);
  return total;
}
function relaxEdge(tiles, depths, index, tile, next, fraction, currentDepth) {
  const other = tiles[next];
  if (!occupied(other)) return;
  const a = currentDepth ?? (depths[index] || 0), b = depths[next] || 0;
  const difference = tile.elevation + a - other.elevation - b;
  const towardNext = difference >= 0;
  const available = towardNext ? a : b;
  const amount = Math.min(available, Math.abs(difference) / 2 * fraction);
  if (amount <= 0) return a;
  if (towardNext) {
    const remaining = a - amount;
    depths[index] = remaining;
    depths[next] = b + amount;
    return remaining;
  }
  const received = a + amount;
  depths[next] = b - amount;
  depths[index] = received;
  return received;
}

function relax(state, wet, fraction) {
  const { tiles, width, height } = state;
  const depths = state.flood.depths;
  for (const index of wet) {
    const tile = tiles[index];
    // Only the east transfer can change this tile before its south transfer.
    const afterEastDepth = tile.x + 1 < width
      ? relaxEdge(tiles, depths, index, tile, index + 1, fraction) : undefined;
    if (tile.y + 1 < height) relaxEdge(tiles, depths, index, tile, index + width, fraction, afterEastDepth);
  }
}
/** Positive steps return occupied indices in board order. Battle steps also
 * request the pre-spread board counts, with null indicating a dense fallback. */
export function advanceFloodWater(state, seconds, generatedPoints = 0, collectBoard = false) {
  if (!Number.isFinite(seconds) || seconds < 0 || seconds > 1 || !Number.isFinite(generatedPoints)
      || generatedPoints < 0 || seconds === 0 && generatedPoints !== 0) throw new RangeError('Use a finite water step from zero through one second.');
  const grid = assertGrid(state, collectBoard);
  if (seconds === 0) return;
  const nextTime = (state.flood.waterRemainder?.seconds || 0) + seconds;
  const nextPoints = (state.flood.waterRemainder?.points || 0) + generatedPoints;
  if (!Number.isFinite(nextPoints) || !Number.isFinite(grid.volume + nextPoints * (FLOOD_WATER.depthPer500Points / 500))) throw new RangeError('Flood volume would overflow.');
  const { wet, depthKeys } = grid;
  const depths = initializeUnchecked(state, wet);
  // Newly initialized legacy depths contain only occupied cells.
  for (const key of depthKeys) if (!occupied(state.tiles[key])) delete depths[key];
  let time = nextTime, points = nextPoints;
  const source = state.tiles[state.flood.y * state.width + state.flood.x];
  const sourceActive = state.flood.hp > 0 && source && occupied(source);
  const step = FLOOD_WATER.fixedStep, fraction = -Math.expm1(-FLOOD_WATER.flowRate * step);
  while (time + EPSILON >= step) {
    const processedTime = Math.min(step, time), earned = points * processedTime / time;
    if (sourceActive) setFloodDepth(state, source, getFloodDepth(state, source) + earned * (FLOOD_WATER.depthPer500Points / 500));
    relax(state, wet, fraction);
    time = Math.max(0, time - processedTime); points = Math.max(0, points - earned);
  }
  state.flood.waterRemainder = { seconds: time < EPSILON ? 0 : time, points: time < EPSILON ? 0 : points };
  return collectBoard ? { wet, board: grid.board } : wet;
}
