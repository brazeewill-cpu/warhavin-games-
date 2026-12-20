/** Orthogonal ground movement; elevations are the map's persistent height units. */
export const SOLDIER_MAX_STEP = 10;
export const SOLDIER_PATROL_RANGE = 4;

const onGrid = (state, point) => state && Number.isInteger(state.width) && Number.isInteger(state.height)
  && state.width > 0 && state.height > 0 && Array.isArray(state.tiles)
  && point && Number.isInteger(point.x) && Number.isInteger(point.y)
  && point.x >= 0 && point.y >= 0 && point.x < state.width && point.y < state.height;
const cell = (state, point) => state.tiles[point.y * state.width + point.x];
const validHeight = tile => tile && Number.isFinite(tile.elevation) && tile.elevation >= -1000 && tile.elevation <= 1000;

/** Pure result suitable for movement, previews, and accessible tile descriptions. */
export function soldierEdge(state, from, to, maxStep = SOLDIER_MAX_STEP) {
  if (!onGrid(state, from) || !onGrid(state, to)) return { ok: false, reason: 'Outside the map.' };
  if (!Number.isFinite(maxStep) || maxStep < 0) return { ok: false, reason: 'The movement height limit is invalid.' };
  if (Math.abs(to.x - from.x) + Math.abs(to.y - from.y) !== 1) return { ok: false, reason: 'Soldiers move between orthogonal neighbors.' };
  const origin = cell(state, from), destination = cell(state, to);
  if (!validHeight(origin) || !validHeight(destination)) return { ok: false, reason: 'The terrain height is invalid.' };
  const heightChange = destination.elevation - origin.elevation;
  if (origin.terrain !== 'grass' || destination.terrain !== 'grass') return { ok: false, reason: 'Soldiers need grass on both sides.', heightChange };
  if (Math.abs(heightChange) > maxStep) return { ok: false, reason: `Height changes over ${maxStep} units block soldiers.`, heightChange };
  return { ok: true, reason: heightChange ? `Traversable ${heightChange > 0 ? 'ascent' : 'descent'} of ${Math.abs(heightChange)} units.` : 'Level grass is traversable.', heightChange };
}

/** Find a first step towards reachable Flood, preserving the original BFS order. */
export function findSoldierStep(state, soldier, tower, { maxStep = SOLDIER_MAX_STEP, range = SOLDIER_PATROL_RANGE } = {}) {
  const start = { x: soldier?.cellX, y: soldier?.cellY };
  if (!onGrid(state, start) || !tower || !Number.isFinite(tower.x) || !Number.isFinite(tower.y)
      || !Number.isFinite(range) || range < 0 || !Number.isFinite(maxStep) || maxStep < 0) return null;
  const queue = [{ point: start, first: null }], seen = new Set([start.y * state.width + start.x]);
  for (let index = 0; index < queue.length; index++) {
    const node = queue[index];
    if (cell(state, node.point)?.slime > 0 && node.first) return node.first;
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const next = { x: node.point.x + dx, y: node.point.y + dy };
      if (!onGrid(state, next)) continue;
      const key = next.y * state.width + next.x;
      if (seen.has(key) || Math.hypot(next.x - tower.x, next.y - tower.y) > range || !soldierEdge(state, node.point, next, maxStep).ok) continue;
      seen.add(key); queue.push({ point: next, first: node.first || next });
    }
  }
  return null;
}

const unavailableRally = reason => ({ reachable: false, first: null, reason });
const rallyRangeReason = `Choose a rally point within ${SOLDIER_PATROL_RANGE} tiles of the Barracks.`;
const rallyRouteReason = `The rally point needs connected grass with height steps of ${SOLDIER_MAX_STEP} units or less.`;

function rallyRoute(state, start, tower, target, includePath = false) {
  if (!onGrid(state, start) || !onGrid(state, tower) || !onGrid(state, target)) return unavailableRally('Choose a tile on the map.');
  if (Math.hypot(target.x - tower.x, target.y - tower.y) > SOLDIER_PATROL_RANGE) return unavailableRally(rallyRangeReason);
  const origin = cell(state, start), destination = cell(state, target);
  if (!validHeight(origin) || !validHeight(destination)) return unavailableRally('This route needs valid terrain heights.');
  if (origin.terrain !== 'grass' || destination.terrain !== 'grass') return unavailableRally('The Barracks and rally point need to be on grass.');
  const queue = [{ point: { x: start.x, y: start.y }, first: null }];
  const seen = new Set([start.y * state.width + start.x]);
  const parents = includePath ? [-1] : null;
  for (let index = 0; index < queue.length; index++) {
    const node = queue[index];
    if (node.point.x === target.x && node.point.y === target.y) {
      if (!parents) return { reachable: true, first: node.first };
      const path = [];
      for (let cursor = index; cursor >= 0; cursor = parents[cursor]) path.push(queue[cursor].point);
      return { reachable: true, first: node.first, path: path.reverse() };
    }
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const next = { x: node.point.x + dx, y: node.point.y + dy };
      if (!onGrid(state, next)) continue;
      const key = next.y * state.width + next.x;
      if (seen.has(key) || Math.hypot(next.x - tower.x, next.y - tower.y) > SOLDIER_PATROL_RANGE
          || !soldierEdge(state, node.point, next).ok) continue;
      seen.add(key); queue.push({ point: next, first: node.first || next });
      if (parents) parents.push(index);
    }
  }
  return unavailableRally(rallyRouteReason);
}

/** Read back the inclusive route and why an invalid destination cannot be reached. */
export function previewSoldierRally(state, tower, point) {
  const x = Number.isInteger(point?.x) ? point.x : null;
  const y = Number.isInteger(point?.y) ? point.y : null;
  const route = rallyRoute(state, tower, tower, { x, y }, true);
  return { ok: route.reachable, x, y, path: route.path ?? [], reason: route.reason ?? null };
}

/** Validate a rally destination against the barracks' current terrain graph. */
export function canSoldierRally(state, tower, target) {
  return rallyRoute(state, tower, tower, target).reachable;
}

/** Move one edge towards a rally, or wait when arrived, blocked or unset. */
export function findSoldierRallyStep(state, soldier, tower) {
  return rallyRoute(state, { x: soldier?.cellX, y: soldier?.cellY }, tower, tower?.rallyTarget).first;
}

export const SOLDIER_ROUTE_CACHE_LIMIT = 256;

/** Reuse identical searches during one synchronous soldier phase only.
 * Call invalidate after a world change; never retain this cache across steps.
 * Points are copied so a unit or caller cannot mutate another unit's route.
 */
export function createSoldierRouteCache(state) {
  const entries = new Map();
  const stats = { requests: 0, searches: 0, hits: 0, invalidations: 0, evictions: 0, maxSize: 0 };
  function route(kind, soldier, tower) {
    stats.requests++;
    const target = kind === 'rally' ? tower?.rallyTarget : null;
    const key = JSON.stringify([kind, tower?.x, tower?.y, soldier?.cellX, soldier?.cellY, target?.x, target?.y]);
    let result = entries.get(key);
    if (result !== undefined) stats.hits++;
    else {
      stats.searches++;
      result = kind === 'rally' ? findSoldierRallyStep(state, soldier, tower) : findSoldierStep(state, soldier, tower);
      if (entries.size === SOLDIER_ROUTE_CACHE_LIMIT) {
        entries.delete(entries.keys().next().value); stats.evictions++;
      }
      entries.set(key, result ? { x: result.x, y: result.y } : null);
      stats.maxSize = Math.max(stats.maxSize, entries.size);
    }
    return result ? { x: result.x, y: result.y } : null;
  }
  return {
    patrol: (soldier, tower) => route('patrol', soldier, tower),
    rally: (soldier, tower) => route('rally', soldier, tower),
    invalidate() { entries.clear(); stats.invalidations++; },
    getStats: () => ({ ...stats, size: entries.size, capacity: SOLDIER_ROUTE_CACHE_LIMIT }),
  };
}
