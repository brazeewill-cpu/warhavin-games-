/** Slimewar's deterministic simulation. No DOM, timers, storage or renderer state. */
import {
  FLOOD_WATER, MAX_TRACKED_SLOWS, initializeFloodWater, setFloodDepth, clearFloodDepth, canFloodEnter,
  seedFloodCell, advanceFloodWater, isFloodContact, validateFloodWater,
} from './flood.js';
import { createSoldierRouteCache, canSoldierRally, previewSoldierRally, soldierEdge } from './navigation.js';
import { ballistic, launchShot, traceFlight, flightTime, groundSpeed, validPhysics, wallLoad } from './physics.js';
import { emitEvent, EVENT_LIMIT } from './events.js';
import { getMission, missionTerrain, floodSeeds, getAssaultArmorProfile } from './campaign.js';
import { getExpedition, validateExpedition } from './expeditions.js';

export const TOWER_TYPES = Object.freeze({
  bolt: { name: 'Sprout cannon', cost: 70, damage: 22, range: 3.05, interval: .78, maxHp: 100 },
  frost: { name: 'Frost beacon', cost: 100, damage: 10, range: 3.1, interval: 1.05, maxHp: 90 },
  mortar: { name: 'Ember mortar', cost: 140, damage: 36, range: 4.1, interval: 2.15, maxHp: 125 },
  barracks: { name: 'Grove barracks', cost: 160, damage: 14, range: 4, interval: 1.2, maxHp: 150 },
  barrier: { name: 'Root barrier', cost: 100, upkeep: 10, damage: 0, range: 0, interval: 0, maxHp: 500 },
  foundry: { name: 'Barrier foundry', cost: 180, damage: 0, range: 0, interval: 0, maxHp: 180 },
  terraform: { name: 'Terrain works', cost: 180, damage: 0, range: 0, interval: 0, maxHp: 180 },
  arc: { name: 'Storm coil', cost: 220, damage: 28, range: 3.6, interval: 1.4, maxHp: 110 },
  medic: { name: 'Mender station', cost: 200, damage: 0, range: 3.4, interval: 1.5, maxHp: 130 },
  relay: { name: 'Signal spire', cost: 170, upkeep: 12, damage: 0, range: 3.5, interval: 0, maxHp: 110 },
  ward: { name: 'Anti-Flood ward', cost: 50, damage: 0, range: 0, interval: 0, maxHp: 500 },
});
for (const definition of Object.values(TOWER_TYPES)) Object.freeze(definition);
export const TARGET_PRIORITIES = Object.freeze(['home', 'strongest', 'weakest', 'source']);
export const BARRACKS_CAPACITY = 25;
const DEPLOYMENT_INTERVAL = 5;
export const MAX_TOWER_LEVEL = 11; // Placement plus ten paid upgrades.
export const NEW_RESOURCE_NODE_OUTPUT = 10;
const TARGETABLE = new Set(['bolt', 'frost', 'mortar', 'arc']);
export const supportsTargetPriority = type => TARGETABLE.has(type);

const WIDTH = 200, HEIGHT = 100, EPSILON = 1e-8;
// Even a saturated reserve must be able to pay exactly 500 points per spread.
const MAX_FLOOD_EXPANSION_POINTS = Number.MAX_SAFE_INTEGER;
// Imported clocks may lag by at most one supported tick (one active hour).
// Normal saves lag by at most one substep; modest accelerated fixtures/legacy
// clocks remain supported without allowing billions of catch-up iterations.
const MAX_TIMER_CATCH_UP = 3600;
const MAX_GROWTH_CATCH_UP = Math.ceil(2 * MAX_TIMER_CATCH_UP / 15) + 2;
const MAX_WAVE_CATCH_UP = Math.ceil(2 * MAX_TIMER_CATCH_UP / 25) + 2;
function safeTimerSchedule(state, advance = 0) {
  const elapsed = state?.elapsed, waveTime = state?.waveTime, flood = state?.flood;
  const end = typeof elapsed === 'number' ? elapsed + advance : NaN;
  return Number.isFinite(elapsed) && elapsed >= 0 && elapsed + .1 > elapsed
    && Number.isFinite(end) && end + .1 > end
    && Number.isFinite(waveTime) && waveTime >= 0 && waveTime <= MAX_TIMER_CATCH_UP
    && Number.isSafeInteger(state.wave) && state.wave >= 0 && state.wave <= Number.MAX_SAFE_INTEGER - MAX_WAVE_CATCH_UP
    && !!flood && Number.isFinite(flood.nextGrowthAt) && flood.nextGrowthAt > 0
    && flood.nextGrowthAt + 15 > flood.nextGrowthAt
    && elapsed - flood.nextGrowthAt <= MAX_TIMER_CATCH_UP + EPSILON
    && Number.isSafeInteger(flood.growthStep) && flood.growthStep >= 0
    && flood.growthStep <= Number.MAX_SAFE_INTEGER - MAX_GROWTH_CATCH_UP;
}
// Called only after the timer preflight. Mirror clock additions locally so even
// large, representable elapsed values cannot round a tick past the checked
// horizon. At most one supported hour of substeps is checked. Keep the product
// order identical to step(): a later multiplication cannot recover Infinity.
// No simulation data changes until all due generation is known safe.
function safeGenerationSchedule(state, advance = 0) {
  const base = state.flood.baseGeneration;
  let multiplier = state.flood.growthMultiplier;
  if (!Number.isFinite(base) || base < 0 || !Number.isFinite(multiplier) || multiplier < 0
      || !Number.isFinite(base * multiplier * .1)) return false;
  let end = state.elapsed, remaining = advance;
  while (remaining > EPSILON) {
    const dt = Math.min(.1, remaining);
    end += dt; remaining -= dt;
  }
  let growthStep = state.flood.growthStep, nextGrowthAt = state.flood.nextGrowthAt;
  while (end + EPSILON >= nextGrowthAt) {
    growthStep++; multiplier += growthStep / 10; nextGrowthAt += 15;
    if (!Number.isSafeInteger(growthStep) || !Number.isFinite(multiplier)
        || !Number.isFinite(base * multiplier * .1)) return false;
  }
  return true;
}
const active = state => state && ['build', 'wave'].includes(state.phase);
const failed = reason => ({ ok: false, reason });
const DEFEAT_COUNTERS = ['kills', 'cleared', 'resourceDefeats', 'defeatCredits'];
const validDefeatCounter = value => Number.isSafeInteger(value) && value >= 0;
const validDefeatCounters = state => DEFEAT_COUNTERS.every(key => validDefeatCounter(state[key]));
// Counters remain representable even when exhausted. A commit reserves room for
// the post-allocation counter before spending money, credits or stored charges.
function validIdentifierSequence(items, next, reserve = 0) {
  if (!Array.isArray(items) || !Number.isSafeInteger(next) || next <= 0
      || next > Number.MAX_SAFE_INTEGER - reserve) return false;
  const seen = new Set();
  for (const item of items) {
    if (!Number.isSafeInteger(item?.id) || item.id <= 0 || item.id >= next || seen.has(item.id)) return false;
    seen.add(item.id);
  }
  return true;
}
function validIdentifiers(state) {
  return validIdentifierSequence(state.towers, state.nextTowerId)
    && validIdentifierSequence(state.soldiers, state.nextSoldierId)
    && validIdentifierSequence(state.resourceNodes, state.nextResourceNodeId);
}
function towerAllocationError(state, type) {
  if (!validIdentifierSequence(state.towers, state.nextTowerId, 1)) return 'The defense identifier history is invalid or exhausted. Reload a valid checkpoint.';
  if (type === 'barracks' && !validIdentifierSequence(state.soldiers, state.nextSoldierId, BARRACKS_CAPACITY)) return 'The soldier identifier history is invalid or exhausted. Reload a valid checkpoint.';
  return null;
}
const cheat = (state, key) => !!(state.cheats?.enabled && state.cheats[key]);
// Whole purchases and the displayed bank agree at tiny rounding boundaries.
export function getWholeResources(balance) {
  const next = Math.ceil(balance);
  return next - balance <= EPSILON ? next : Math.floor(balance);
}
const PURCHASE_PRECISION_ERROR = 'The reserve cannot represent this price exactly.';
export function purchasePaymentError(state, cost) {
  if (cheat(state, 'infiniteResources')) return null;
  const balance = state.coins;
  if (!(balance >= cost)) {
    if (Number.isSafeInteger(cost) && getWholeResources(balance) >= cost) return null;
    return `You need ${cost} resources.`;
  }
  // For a covered price, require the stored reserve to reflect the full debit.
  if (cost > 0 && balance - (balance - cost) !== cost) return PURCHASE_PRECISION_ERROR;
  return null;
}
export function canAffordPurchase(state, cost) {
  return purchasePaymentError(state, cost) === null;
}
function spend(state, cost) {
  if (cheat(state, 'infiniteResources')) {
    if (state.mode === 'expedition') state.usedCheats = true;
    state.coins = 1e9;
  } else state.coins = Math.max(0, state.coins - cost);
}
function payOperatingCost(state, cost) {
  // Passive effects need a positive debit. Keep normal fractional rounding.
  if (!cheat(state, 'infiniteResources')
      && !(cost > 0 && state.coins >= cost && state.coins - cost < state.coins)) return false;
  spend(state, cost);
  return true;
}
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const coordinate = (state, x, y) => Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < state.width && y < state.height;
const tileAt = (state, x, y) => state.tiles[y * state.width + x];
const isWall = tower => tower.type === 'barrier' || tower.type === 'ward';
function around(state, tile) {
  return [[tile.x - 1, tile.y], [tile.x + 1, tile.y], [tile.x, tile.y - 1], [tile.x, tile.y + 1]]
    .filter(([x, y]) => coordinate(state, x, y)).map(([x, y]) => tileAt(state, x, y));
}
function* inRange(state, center, radius) {
  const minX = Math.max(0, Math.ceil(center.x - radius));
  const maxX = Math.min(state.width - 1, Math.floor(center.x + radius));
  const minY = Math.max(0, Math.ceil(center.y - radius));
  const maxY = Math.min(state.height - 1, Math.floor(center.y + radius));
  const limit = radius * radius;
  // Preserve the original hypot comparison where rounding can decide a tie.
  const margin = limit * Number.EPSILON * 8;
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const tile = tileAt(state, x, y);
      const dx = center.x - tile.x, dy = center.y - tile.y;
      const squared = dx * dx + dy * dy;
      if (squared < limit - margin || (squared <= limit + margin && distance(center, tile) <= radius)) yield tile;
    }
  }
}
function hasFloodContact(state, center, radius, elevation) {
  for (const tile of inRange(state, center, radius)) {
    if (isFloodContact(state, tile, elevation)) return true;
  }
  return false;
}
function random(state) {
  let value = state.randomState = (state.randomState + 0x9e3779b9) >>> 0;
  value = Math.imul(value ^ value >>> 16, 0x21f0aaad);
  value = Math.imul(value ^ value >>> 15, 0x735a2d97);
  return ((value ^ value >>> 15) >>> 0) / 4294967296;
}
function infect(state, tile, depth = FLOOD_WATER.initialDepth) {
  tile.maxSlime = (26 + state.wave * 5.5) * state.difficultyScale;
  tile.slime = tile.maxSlime; tile.slow = 0;
  setFloodDepth(state, tile, depth);
  emitEvent(state, { type: 'spread', x: tile.x, y: tile.y });
}

function seedAssaultApproach(state) {
  const chapter = state.mission.chapter;
  if (state.objective.type !== 'destroy' || chapter < 6) return;
  const radius = chapter < 8 ? Math.sqrt(5) : chapter < 10 ? Math.sqrt(8) : TOWER_TYPES.bolt.range;
  const openPads = chapter < 8 ? 5 : chapter < 10 ? 3 : 2;
  const clear = [...inRange(state, state.flood, TOWER_TYPES.bolt.range)]
    .filter(tile => tile.terrain === 'grass' && tile.slime === 0);
  // Keep some firing positions, preferring the approach nearest the home.
  const covered = clear.filter(tile => distance(tile, state.flood) <= radius)
    .sort((a, b) => distance(a, state.flood) - distance(b, state.flood)
      || distance(b, state.core) - distance(a, state.core));
  const count = Math.min(covered.length, Math.max(0, clear.length - openPads));
  for (let index = 0; index < count; index++) infect(state, covered[index]);
}

function createBattlefield(level, mode, seed, assaultPacing) {
  level = Math.max(1, Math.min(100, Math.floor(Number(level) || 1)));
  const mission = getMission(level);
  const state = {
    schema: 1, width: WIDTH, height: HEIGHT, level,
    mission: Object.fromEntries(['id', 'level', 'chapter', 'regionId', 'regionName', 'title', 'briefing'].map(key => [key, mission[key]])),
    mode: ['campaign', 'tutorial', 'replay'].includes(mode) ? mode : 'campaign',
    seed: Number(seed) >>> 0, randomState: (Number(seed) + level * 104729) >>> 0,
    phase: 'build', elapsed: 0, coins: 100, wave: 0, waveTime: 0, waveDuration: 25, waveRemaining: 25,
    difficultyScale: 1 + .025 * (level - 1), damageScale: 1 + .01 * (level - 1),
    core: { ...mission.home, hp: 1000, maxHp: 1000 },
    flood: { ...mission.flood, hp: 1000, maxHp: 1000, expansionPoints: 0,
      baseGeneration: 250 * (1 + .025 * (level - 1)), growthMultiplier: 1, growthStep: 0, nextGrowthAt: 15,
      depths: {}, waterRemainder: { seconds: 0, points: 0 } },
    neutral: mission.neutral ? { ...mission.neutral } : null,
    objective: { type: level % 2 ? 'capture' : 'destroy', holdRequired: 30 + 5 * (level - 1), holdTime: 0, contested: false, captured: false },
    tiles: [], towers: [], soldiers: [], nextTowerId: 1, nextSoldierId: 1,
    resourceNodes: Array.from({ length: 10 }, (_, i) => ({ id: i + 1, level: 1, output: NEW_RESOURCE_NODE_OUTPUT })),
    nextResourceNodeId: 11, defeatCredits: 0, resourceDefeats: 0, kills: 0, cleared: 0,
    cheats: { enabled: false, invincible: false, infiniteResources: false, freezeFlood: false, instantBuild: false },
    purgeCooldown: 0, events: [],
  };
  // Regional terrain is deterministic and leaves clear objective corridors.
  // Heights retain the original rule: only the home tile starts at +100.
  for (let y = 0; y < HEIGHT; y++) for (let x = 0; x < WIDTH; x++) {
    const value = random(state);
    const terrain = missionTerrain(mission, x, y, value);
    state.tiles.push({ x, y, terrain, elevation: x === state.core.x && y === state.core.y ? 100 : 0, slime: 0, maxSlime: 26 * state.difficultyScale, slow: 0 });
  }
  for (const point of floodSeeds(mission)) infect(state, tileAt(state, point.x, point.y));
  if (assaultPacing && state.mode !== 'tutorial') {
    seedAssaultApproach(state);
    const armor = getAssaultArmorProfile(level);
    if (armor) state.flood.openingArmor = { ...armor };
  }
  Object.assign(tileAt(state, state.flood.x, state.flood.y), { slime: 1000, maxSlime: 1000 });
  initializeFloodWater(state);
  state.events = [];
  return state;
}

export function createLevel(level = 1, mode = 'campaign', seed = 73491) {
  return createBattlefield(level, mode, seed, true);
}

/** Optional battles reuse the campaign's verified terrain and simulation rules. */
export function createExpedition(profileOrId, seed = 73491) {
  const profile = typeof profileOrId === 'string' ? getExpedition(profileOrId) : profileOrId;
  if (!validateExpedition(profile)) throw new TypeError('Choose a valid expedition profile.');
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff) throw new RangeError('Choose a whole seed from 0 through 4294967295.');
  const state = createBattlefield(profile.baseLevel, 'campaign', seed, false);
  const keys = ['version', 'id', 'title', 'briefing', 'kind', 'baseLevel', 'objective', 'durationSeconds', 'endless', 'pressure', 'allowedTowers', 'parSeconds', 'goldSeconds'];
  state.mode = 'expedition';
  state.expedition = { ...Object.fromEntries(keys.filter(key => profile[key] !== undefined).map(key => [key, structuredClone(profile[key])])),
    regrowthRemaining: 0, resurgences: 0, retired: false };
  state.objective = { type: profile.objective, holdRequired: profile.objective === 'destroy' ? 1 : profile.durationSeconds,
    holdTime: 0, contested: false, captured: false };
  if (profile.objective !== 'capture') state.neutral = null;
  state.flood.baseGeneration *= profile.pressure;
  return state;
}

/** Retirement banks an expedition result; it never completes a campaign level. */
export function endExpedition(state) {
  if (state?.mode !== 'expedition' || !state.expedition || !active(state)) return failed('Only an active expedition can be ended.');
  state.expedition.retired = true;
  if (state.physics) state.physics.shots.length = 0;
  state.phase = 'lost'; state.lossReason = 'The commander ended this expedition.';
  return { ok: true, retired: true };
}

const permittedTower = (state, type) => state.mode !== 'expedition' || state.expedition?.allowedTowers?.includes(type === 'ward' ? 'foundry' : type);

function validExpeditionState(state) {
  if (state?.mode !== 'expedition') return state?.expedition === undefined;
  const profile = state.expedition;
  return validateExpedition(profile) && profile.baseLevel === state.level
    && Number.isFinite(profile.regrowthRemaining) && profile.regrowthRemaining >= 0 && profile.regrowthRemaining <= 20
    && Number.isSafeInteger(profile.resurgences) && profile.resurgences >= 0
    && typeof profile.retired === 'boolean' && (!profile.retired || state.phase === 'lost')
    && (state.usedCheats === undefined || typeof state.usedCheats === 'boolean')
    && Number.isInteger(state.seed) && state.seed >= 0 && state.seed <= 0xffffffff
    && Number.isSafeInteger(state.kills) && state.kills >= 0
    && state.objective?.type === profile.objective
    && state.objective.holdRequired === (profile.objective === 'destroy' ? 1 : profile.durationSeconds)
    && (profile.objective === 'capture' || state.neutral === null)
    && (profile.objective === 'survive' || profile.regrowthRemaining === 0)
    && (state.flood?.hp <= 0 || profile.regrowthRemaining === 0)
    && Array.isArray(state.towers) && state.towers.every(tower => permittedTower(state, tower.type));
}

function coveragePercent(occupied, available) {
  return available ? occupied / available * 100 : 0;
}

export function getCoverage(state) {
  let available = 0, occupied = 0;
  for (const tile of state.tiles) if (tile.terrain === 'grass') { available++; if (tile.slime > 0) occupied++; }
  return coveragePercent(occupied, available);
}
export function getResourceIncome(state) { return state.resourceNodes.reduce((sum, node) => sum + node.output, 0); }
function roundPulseCooldown(seconds) { return seconds <= EPSILON ? 0 : seconds; }
export function getPulseCooldown(state) { return roundPulseCooldown(state.purgeCooldown); }
export function getUpgradeCost(tower) {
  return typeof tower?.type === 'string' && Object.hasOwn(TOWER_TYPES, tower.type)
    && Number.isInteger(tower.level) && tower.level >= 1 && tower.level < MAX_TOWER_LEVEL
    ? Math.round(TOWER_TYPES[tower.type].cost * (.7 + tower.level * .35)) : null;
}
function towerAttackInterval(definition, level) {
  return definition.interval / (1 + (level - 1) * .12);
}
function towerAttackRange(definition, level) {
  return definition.range + (level - 1) * .4;
}
function soldierAttackInterval(level) {
  // Retain the original timings and taper to 0.40s at the tenth upgrade.
  return level <= 3 ? TOWER_TYPES.barracks.interval - (level - 1) * .2 : (19 - level) / 20;
}
const repairAmount = level => 18 * (1 + (level - 1) * .5);
const signalRate = level => 1.15 + (level - 1) * .1;
function armorPercent(tower) {
  return isWall(tower) || tower.type === 'foundry' || tower.type === 'terraform'
    ? 4 * (tower.level - 1) : 0;
}
// The inspector uses the same base values as combat, before local boosts.
export function towerStats(tower) {
  const { type, level } = tower, definition = TOWER_TYPES[type];
  if (type === 'barracks') return { interval: soldierAttackInterval(level) };
  if (type === 'medic') return { range: towerAttackRange(definition, level),
    repair: repairAmount(level), targets: level + 2, interval: towerAttackInterval(definition, level) };
  if (type === 'relay') return { range: towerAttackRange(definition, level), rate: signalRate(level) };
  if (TARGETABLE.has(type)) return { range: towerAttackRange(definition, level),
    damage: primaryAttackDamage(definition, level), interval: towerAttackInterval(definition, level),
    targets: type === 'arc' ? level + 2 : 1 };
  return { armor: armorPercent(tower) };
}
function locationError(state, x, y) {
  if (!coordinate(state, x, y)) return 'Choose a tile inside the map.';
  const tile = tileAt(state, x, y);
  if (tile.terrain !== 'grass' || tile.slime > 0) return 'Choose clear grass outside the Flood.';
  if ([state.core, state.flood, state.neutral].some(node => node && node.x === x && node.y === y)) return 'Keep the base and objective nodes clear.';
  if (state.towers.some(tower => tower.x === x && tower.y === y)) return 'A tower already occupies that tile.';
  return null;
}
function makeTower(state, type, x, y, spent) {
  const definition = TOWER_TYPES[type];
  const tower = { id: state.nextTowerId++, type, x, y, level: 1, hp: definition.maxHp, maxHp: definition.maxHp, cooldown: 0, spent };
  if (isWall(tower)) tower.powered = true;
  if (type === 'foundry') { tower.charges = 0; tower.maxCharges = 100; }
  if (type === 'terraform') tower.terrainRevision = 0;
  if (type === 'relay') tower.powered = false;
  state.towers.push(tower); emitEvent(state, { type: 'build', towerId: tower.id, towerType: type, x, y });
  return tower;
}
function spawnSoldier(soldier, tower) {
  Object.assign(soldier, { x: tower.x, y: tower.y, cellX: tower.x, cellY: tower.y,
    hp: 100, maxHp: 100, alive: true, deployed: true, respawnRemaining: 0,
    deploymentRemaining: 0, attackCooldown: 0, waypoint: null });
}
function towerPlacementDefinition(type) {
  return typeof type === 'string' && type !== 'ward' && Object.hasOwn(TOWER_TYPES, type) ? TOWER_TYPES[type] : null;
}
/** Pure placement report; committing always rechecks the current game through this path. */
export function quoteTowerPlacement(state, type, x, y) {
  const definition = towerPlacementDefinition(type);
  const paymentError = state && definition ? purchasePaymentError(state, definition.cost) : null;
  const quote = { ok: false, type: typeof type === 'string' ? type : null,
    x: Number.isInteger(x) ? x : null, y: Number.isInteger(y) ? y : null,
    cost: definition?.cost ?? null, range: definition?.range ?? 0, maxHp: definition?.maxHp ?? null,
    affordable: !!(state && definition && paymentError === null) };
  const reject = reason => ({ ...quote, reason });
  if (!active(state)) return reject('Start a level before building.');
  if (!definition) return reject('Choose a constructible tower. Wards require foundry charges.');
  if (!permittedTower(state, type)) return reject('This defense is outside the expedition loadout.');
  const reason = locationError(state, x, y); if (reason) return reject(reason);
  if (paymentError) return reject(paymentError);
  const allocation = towerAllocationError(state, type); if (allocation) return reject(allocation);
  return { ...quote, ok: true };
}
export function placeTower(state, type, x, y) {
  const quote = quoteTowerPlacement(state, type, x, y); if (!quote.ok) return failed(quote.reason);
  const cost = quote.cost;
  spend(state, cost); const tower = makeTower(state, type, x, y, cost);
  if (type === 'barracks') recruit(state, tower, 0, 0);
  return { ok: true, tower };
}
function recruit(state, tower, firstSlot, delay) {
  const { x, y } = tower;
  for (let slot = firstSlot; slot < BARRACKS_CAPACITY; slot++) {
    const soldier = { id: state.nextSoldierId++, towerId: tower.id, slot, x, y, cellX: x, cellY: y,
      hp: 100, maxHp: 100, alive: false, deployed: false,
      deploymentRemaining: delay + (slot - firstSlot) * DEPLOYMENT_INTERVAL,
      respawnRemaining: 0, attackCooldown: 0, waypoint: null };
    if (slot === 0 || cheat(state, 'instantBuild')) {
      if (slot > 0 && state.mode === 'expedition') state.usedCheats = true;
      spawnSoldier(soldier, tower);
    }
    state.soldiers.push(soldier);
  }
}

// Only expand complete legacy squads when adopting a playable checkpoint.
// Decoding, inspecting or exporting an old save must leave its contents intact.
export function reinforceBarracks(state) {
  if (!active(state) || !state.soldiers.length) return 0;
  const legacySize = 5, groups = new Map();
  for (const tower of state.towers) if (tower.type === 'barracks' && tower.hp > 0) {
    groups.set(tower.id, { tower, slots: 0, count: 0, delay: 0 });
  }
  for (const soldier of state.soldiers) {
    const group = groups.get(soldier.towerId);
    if (!group) continue;
    group.slots |= 1 << soldier.slot;
    group.count++;
    if (!soldier.deployed) group.delay = Math.max(group.delay, soldier.deploymentRemaining);
  }
  const squads = [...groups.values()].filter(g => g.count === legacySize && g.slots === (1 << legacySize) - 1);
  const needed = squads.length * (BARRACKS_CAPACITY - legacySize);
  if (!needed || !validIdentifierSequence(state.soldiers, state.nextSoldierId, needed)) return 0;
  for (const {tower, delay} of squads) recruit(state, tower, legacySize, delay + DEPLOYMENT_INTERVAL);
  return needed;
}
function towerUpgradeQuote(state, tower) {
  if (!active(state)) return failed('This level has ended.');
  if (!Number.isInteger(tower?.level) || tower.level < 1) return failed('This defense has no further upgrades.');
  const cost = getUpgradeCost(tower);
  if (cost === null) return failed('This defense has no further upgrades.');
  // A checkpoint can contain a destroyed defense before the next cleanup tick.
  if (!Number.isFinite(tower.hp) || tower.hp <= 0) return failed('Select a living defense.');
  const { level, maxHp: currentMaxHp } = tower;
  if (!Number.isFinite(currentMaxHp) || currentMaxHp <= 0) return failed('The defense health is invalid. Reload a valid checkpoint.');
  const paymentError = purchasePaymentError(state, cost), affordable = paymentError === null;
  const nextLevel = level + 1, nextMaxHp = currentMaxHp + 35;
  const quote = { ok: affordable, cost, affordable, level, nextLevel, currentMaxHp, nextMaxHp };
  if (tower.type === 'barracks') {
    quote.currentAttackInterval = soldierAttackInterval(level);
    quote.nextAttackInterval = soldierAttackInterval(nextLevel);
  } else if (TARGETABLE.has(tower.type)) {
    const definition = TOWER_TYPES[tower.type];
    quote.currentAttackInterval = towerAttackInterval(definition, level);
    quote.nextAttackInterval = towerAttackInterval(definition, nextLevel);
  }
  return affordable ? quote : { ...quote, reason: paymentError };
}
/** Copy the next upgrade stats before any temporary speed boost. */
export function quoteTowerUpgrade(state, id) {
  return towerUpgradeQuote(state, state?.towers?.find(tower => tower.id === id));
}
export function upgradeTower(state, id) {
  const tower = state?.towers?.find(tower => tower.id === id), quote = towerUpgradeQuote(state, tower);
  if (!quote.ok) return failed(quote.reason);
  spend(state, quote.cost);
  tower.spent += quote.cost;
  tower.level = quote.nextLevel;
  tower.maxHp = quote.nextMaxHp;
  tower.hp = tower.maxHp;
  emitEvent(state, { type: 'upgrade', towerId: id, x: tower.x, y: tower.y }); return { ok: true, tower };
}
export function setTargetPriority(state, id, priority) {
  const tower = state.towers.find(item => item.id === id && item.hp > 0);
  if (!active(state) || !tower || !TARGETABLE.has(tower.type)) return failed('Select a living attack tower.');
  if (!TARGET_PRIORITIES.includes(priority)) return failed('Choose a supported target priority.');
  tower.targetPriority = priority; return { ok: true, tower, priority };
}
function livingBarracks(state, id) {
  return active(state) && state.towers?.find(item => item.id === id && item.type === 'barracks' && item.hp > 0);
}
/** Inspect a rally route without issuing an order. */
export function previewBarracksRally(state, id, point) {
  const tower = livingBarracks(state, id);
  return tower ? previewSoldierRally(state, tower, point) : null;
}
export function setBarracksRally(state, id, point) {
  const tower = livingBarracks(state, id);
  if (!tower) return failed('Select a living barracks.');
  if (point !== null && (!coordinate(state, point?.x, point?.y) || !canSoldierRally(state, tower, point))) return failed('Choose reachable grass within four tiles of the barracks.');
  tower.rallyTarget = point === null ? null : { x: point.x, y: point.y };
  return { ok: true, tower, rallyTarget: tower.rallyTarget };
}
export function sellTower(state, id) {
  if (!active(state)) return failed('This level has ended.');
  const index = state.towers.findIndex(tower => tower.id === id); if (index < 0) return failed('Select a defense.');
  const tower = state.towers[index];
  if (!Number.isFinite(state.coins) || state.coins < 0 || !Number.isFinite(tower.spent) || tower.spent < 0) {
    return failed('The recycling resource totals are invalid. Reload a valid checkpoint.');
  }
  const refund = Math.floor(tower.spent * .6), coins = Math.min(Number.MAX_VALUE, state.coins + refund);
  state.towers.splice(index, 1);
  state.soldiers = state.soldiers.filter(soldier => soldier.towerId !== id); state.coins = coins;
  emitEvent(state, { type: 'sell', towerId: id, x: tower.x, y: tower.y }); return { ok: true, refund };
}
function livingFoundry(state, id) {
  return state?.towers?.find(tower => tower.id === id && tower.type === 'foundry' && tower.hp > 0);
}
function foundryChargeQuote(state, tower, count) {
  if (!active(state) || !tower) return failed('Select a living foundry.');
  if (!permittedTower(state, 'foundry')) return failed('Foundry charges are outside this expedition loadout.');
  const remainingSpace = 100 - tower.charges;
  if (!Number.isInteger(count) || count < 1 || count > remainingSpace) {
    return { ...failed('Choose a whole batch within the 100-charge limit.'), remainingSpace };
  }
  const cost = count * 50, paymentError = purchasePaymentError(state, cost), affordable = paymentError === null;
  const quote = { ok: affordable, cost, affordable, remainingSpace };
  return affordable ? quote : { ...quote, reason: paymentError };
}
export function quoteBarrierCharge(state, id, count = 1) {
  return foundryChargeQuote(state, livingFoundry(state, id), count);
}
export function craftBarrierCharge(state, id, count = 1) {
  const tower = livingFoundry(state, id), quote = foundryChargeQuote(state, tower, count);
  if (!quote.ok) return failed(quote.reason);
  spend(state, quote.cost); tower.charges += count; return { ok: true, cost: quote.cost, charges: tower.charges, tower };
}
function barrierDeploymentPrerequisiteError(state, tower) {
  if (!active(state) || !tower || tower.charges < 1) return 'A foundry needs at least one stored charge.';
  if (!permittedTower(state, 'ward')) return 'Foundry barriers are outside this expedition loadout.';
  return null;
}
function barrierDeploymentError(state, tower, x, y) {
  return barrierDeploymentPrerequisiteError(state, tower) || locationError(state, x, y) || towerAllocationError(state, 'ward');
}
/** Inspect a prepaid ward destination without consuming a charge. */
export function previewBarrierDeployment(state, id, x, y) {
  const tower = livingFoundry(state, id);
  const reason = barrierDeploymentError(state, tower, x, y);
  return { ok: reason === null, x: Number.isInteger(x) ? x : null, y: Number.isInteger(y) ? y : null,
    reason, charges: Number.isFinite(tower?.charges) ? tower.charges : null, maxHp: TOWER_TYPES.ward.maxHp };
}
export function deployBarrierCharge(state, id, x, y) {
  const tower = livingFoundry(state, id);
  const reason = barrierDeploymentError(state, tower, x, y); if (reason) return failed(reason);
  tower.charges--; return { ok: true, tower: makeTower(state, 'ward', x, y, 50) };
}
// Manhattan rings ordered by distance, row and column within each ring.
const NEARBY_BUILD_OFFSETS = [
  [0, -1], [-1, 0], [1, 0], [0, 1],
  [0, -2], [-1, -1], [1, -1], [-2, 0], [2, 0], [-1, 1], [1, 1], [0, 2],
];
/** Suggest a legal site up to two steps from an in-bounds, blocked build attempt. */
export function suggestNearbyBuildSite(state, type, x, y, foundryId = null) {
  if (!active(state) || !coordinate(state, x, y)) return null;
  if (type === 'ward') {
    if (barrierDeploymentPrerequisiteError(state, livingFoundry(state, foundryId))) return null;
  } else {
    const definition = towerPlacementDefinition(type);
    if (!definition || !permittedTower(state, type) || !canAffordPurchase(state, definition.cost)) return null;
  }
  if (!locationError(state, x, y) || towerAllocationError(state, type)) return null;
  for (const [dx, dy] of NEARBY_BUILD_OFFSETS) {
    const candidateX = x + dx, candidateY = y + dy;
    if (!locationError(state, candidateX, candidateY)) return { x: candidateX, y: candidateY };
  }
  return null;
}
export function addResourceNode(state) {
  if (!validDefeatCounter(state?.defeatCredits)) return failed('The upgrade credit counter is invalid. Reload a valid checkpoint.');
  if (!active(state) || state.defeatCredits < 1) return failed('Earn a credit by defeating ten Flood cells.');
  if (!validIdentifierSequence(state.resourceNodes, state.nextResourceNodeId, 1)) return failed('The resource node identifier history is invalid or exhausted. Reload a valid checkpoint.');
  const node = { id: state.nextResourceNodeId++, level: 1, output: NEW_RESOURCE_NODE_OUTPUT };
  state.defeatCredits--; state.resourceNodes.push(node); return { ok: true, node };
}
/** Copy the next resource proposal without consuming a credit or retaining nodes.
 * Zero-credit and ended runs can still preview a representable upgrade. Error
 * precedence matches the action. Unavailable numeric proposals use null so the
 * read-only envelope remains JSON-safe even at the production boundary.
 */
export function quoteResourceNodeUpgrade(state, id) {
  const quote = { ok: false, id: Number.isSafeInteger(id) && id > 0 ? id : null,
    creditCost: 1, currentOutput: null, nextOutput: null, currentIncome: null,
    nextIncome: null, affordable: false, productionLimited: false };
  const reject = reason => ({ ...quote, reason });
  if (!validDefeatCounter(state?.defeatCredits)) return reject('The upgrade credit counter is invalid. Reload a valid checkpoint.');
  const node = state.resourceNodes.find(node => node.id === id);
  const income = getResourceIncome(state);
  quote.currentIncome = Number.isFinite(income) ? income : null;
  quote.affordable = state.defeatCredits >= quote.creditCost;
  if (node && Number.isFinite(node.output)) quote.currentOutput = node.output;
  const hasNextLevel = node && Number.isSafeInteger(node.level) && node.level >= 1 && node.level < Number.MAX_SAFE_INTEGER;
  if (hasNextLevel) {
    const output = node.output * 1.2;
    const nextIncome = state.resourceNodes.reduce((sum, current) => sum + (current === node ? output : current.output), 0);
    quote.nextOutput = Number.isFinite(output) ? output : null;
    quote.nextIncome = Number.isFinite(nextIncome) ? nextIncome : null;
    quote.productionLimited = !Number.isFinite(output) || !Number.isFinite(nextIncome);
  }
  if (!active(state) || !node || !quote.affordable) return reject('Select a node and earn an upgrade credit.');
  if (!hasNextLevel) return reject('This resource node cannot advance to another level.');
  if (quote.productionLimited) return reject('This upgrade would exceed the maximum resource production.');
  return { ...quote, ok: true };
}
export function upgradeResourceNode(state, id) {
  // Rejected input bursts stay independent of the resource-node count. The
  // separate quote still provides rich previews before a credit is available.
  if (!validDefeatCounter(state?.defeatCredits)) return failed('The upgrade credit counter is invalid. Reload a valid checkpoint.');
  if (!active(state) || state.defeatCredits < 1) return failed('Select a node and earn an upgrade credit.');
  const quote = quoteResourceNodeUpgrade(state, id);
  if (!quote.ok) return failed(quote.reason);
  const node = state.resourceNodes.find(node => node.id === id);
  state.defeatCredits--; node.level++; node.output = quote.nextOutput; return { ok: true, node };
}

function terrainRequest(state, id, positions, delta) {
  const tower = state?.towers?.find(tower => tower.id === id && tower.type === 'terraform' && tower.hp > 0);
  if (!active(state) || !tower) return failed('Select a living Terrain works tower.');
  if (!Number.isInteger(delta) || !delta || delta % 10) return failed('Use nonzero height changes in steps of ten.');
  if (!Array.isArray(positions) || !positions.length || positions.length > state.tiles.length) return failed('Select at least one map tile.');
  const seen = new Set(), ordered = [];
  for (const point of positions) {
    if (!coordinate(state, point?.x, point?.y)) return failed('The selection contains an invalid coordinate.');
    const key = point.y * state.width + point.x; if (seen.has(key)) return failed('Each selected tile must appear once.');
    seen.add(key); ordered.push({ x: point.x, y: point.y });
  }
  ordered.sort((a, b) => a.y - b.y || a.x - b.x);
  if (!Number.isSafeInteger(tower.terrainRevision) || tower.terrainRevision < 0 || tower.terrainRevision === Number.MAX_SAFE_INTEGER) return failed('The tower transaction history is invalid.');
  return { ok: true, tower, positions: ordered, delta, signature: JSON.stringify([ordered, delta]) };
}
export function quoteTerrainEdit(state, id, positions, delta) {
  const request = terrainRequest(state, id, positions, delta); if (!request.ok) return request;
  const changes = [];
  for (const point of request.positions) {
    const before = tileAt(state, point.x, point.y).elevation, after = before + delta;
    if (!Number.isFinite(before) || before < -1000 || before > 1000 || after < -1000 || after > 1000) return failed('Every height must stay between −1000 and +1000.');
    changes.push({ ...point, before, after });
  }
  const cost = changes.length * Math.abs(delta) * 3, revision = request.tower.terrainRevision + 1;
  return { ok: true, cost, changes, delta, revision, transactionId: `${id}:${revision}`, affordable: canAffordPurchase(state, cost) };
}
export function applyTerrainEdit(state, id, positions, delta, transactionId) {
  const request = terrainRequest(state, id, positions, delta); if (!request.ok) return request;
  const last = request.tower.lastTerrainEdit;
  if (last?.id === transactionId) return last.signature === request.signature ? { ...structuredClone(last.result), replayed: true } : failed('This confirmation was already used for a different edit.');
  if (transactionId !== `${id}:${request.tower.terrainRevision + 1}`) return failed('Review a new preview before confirming.');
  const quote = quoteTerrainEdit(state, id, positions, delta);
  if (!quote.ok) return quote;
  if (!quote.affordable) {
    const paymentError = purchasePaymentError(state, quote.cost);
    return failed(paymentError === PURCHASE_PRECISION_ERROR ? paymentError : `You need ${quote.cost} resources for this edit.`);
  }
  const cells = quote.changes.map(point => tileAt(state, point.x, point.y));
  const writable = (object, key) => { const descriptor = Object.getOwnPropertyDescriptor(object, key); return descriptor ? descriptor.writable === true : Object.isExtensible(object); };
  if (cells.some(tile => !writable(tile, 'elevation')) || !writable(state, 'coins') || !writable(request.tower, 'terrainRevision') || !writable(request.tower, 'lastTerrainEdit') || !Object.isExtensible(state.events) || !writable(state.events, 'length') || state.events.length >= EVENT_LIMIT && !writable(state, 'events')) return failed('The terrain state cannot be modified safely.');
  const result = { ...quote, replayed: false }, original = { coins: state.coins, revision: request.tower.terrainRevision, last, events: state.events, eventCount: state.events.length };
  try {
    for (let i = 0; i < cells.length; i++) cells[i].elevation = quote.changes[i].after;
    spend(state, quote.cost); request.tower.terrainRevision = quote.revision;
    request.tower.lastTerrainEdit = { id: transactionId, signature: request.signature, result: structuredClone(result) };
    const first = quote.changes[0];
    emitEvent(state, { type: 'terrain', towerId: id, x: first.x, y: first.y, count: quote.changes.length });
  } catch {
    for (let i = 0; i < cells.length; i++) cells[i].elevation = quote.changes[i].before;
    state.coins = original.coins; request.tower.terrainRevision = original.revision;
    if (original.last === undefined) delete request.tower.lastTerrainEdit; else request.tower.lastTerrainEdit = original.last;
    if (state.events !== original.events) state.events = original.events;
    state.events.length = original.eventCount;
    return failed('The edit failed; its heights and resource balance were restored.');
  }
  return result;
}

/** Saved runs without an opening armor record keep their original damage rules. */
export function getSourceArmor(state, at = state.elapsed) {
  const armor = state.flood.openingArmor;
  return armor && state.flood.hp > 0 && at + EPSILON < armor.until ? armor : null;
}

function validOpeningArmor(state) {
  const armor = state.flood?.openingArmor;
  return armor === undefined || !!armor && !Array.isArray(armor)
    && ['campaign', 'replay'].includes(state.mode) && state.objective?.type === 'destroy'
    && !!getAssaultArmorProfile(state.level)
    && Number.isInteger(armor.damagePercent) && armor.damagePercent > 0 && armor.damagePercent < 100
    && Number.isInteger(armor.until) && armor.until > 0 && armor.until <= 60;
}

function sourceHitDamage(state, damage, at) {
  const armor = getSourceArmor(state, at);
  return armor ? damage * armor.damagePercent / 100 : damage;
}

function primaryAttackDamage(definition, level) {
  return definition.damage * (1 + (level - 1) * .55);
}

function hit(state, tile, damage, at) {
  if (tile.x === state.flood.x && tile.y === state.flood.y) {
    const wasAlive = state.flood.hp > 0;
    state.flood.hp = Math.max(0, state.flood.hp - sourceHitDamage(state, damage, at));
    tile.slime = state.flood.hp; tile.maxSlime = 1000;
    if (!state.flood.hp) clearFloodDepth(state, tile);
    if (wasAlive && !state.flood.hp && state.mode === 'expedition' && state.objective.type === 'survive') state.expedition.regrowthRemaining = 20;
    if (!state.flood.hp && state.objective.type === 'destroy') { state.phase = 'won'; state.winReason = 'source'; }
    return;
  }
  if (tile.slime <= 0) return;
  tile.slime = Math.max(0, tile.slime - damage);
  if (tile.slime === 0) {
    clearFloodDepth(state, tile);
    tile.slow = 0;
    // Keep lifetime totals representable without repeatedly awarding a credit
    // once the resource-defeat counter can no longer advance.
    state.kills = Math.min(Number.MAX_SAFE_INTEGER, state.kills + 1);
    state.cleared = Math.min(Number.MAX_SAFE_INTEGER, state.cleared + 1);
    const previousDefeats = state.resourceDefeats;
    state.resourceDefeats = Math.min(Number.MAX_SAFE_INTEGER, previousDefeats + 1);
    if (state.resourceDefeats !== previousDefeats && state.resourceDefeats % 10 === 0) state.defeatCredits = Math.min(Number.MAX_SAFE_INTEGER, state.defeatCredits + 1);
    emitEvent(state, { type: 'clear', x: tile.x, y: tile.y });
  }
}
function enemy(state, tile) {
  return tile.slime > 0 || tile.x === state.flood.x && tile.y === state.flood.y && state.flood.hp > 0;
}
function enemyHealth(state, tile) {
  return tile.x === state.flood.x && tile.y === state.flood.y ? state.flood.hp : tile.slime;
}
function selectTarget(state, tower, range) {
  const priority = tower.targetPriority || 'home';
  let target = null, score = Infinity, homeGap = Infinity;
  for (const tile of inRange(state, tower, range)) if (enemy(state, tile)) {
    const gap = distance(tile, state.core);
    const value = priority === 'strongest' ? -enemyHealth(state, tile) : priority === 'weakest' ? enemyHealth(state, tile)
      : priority === 'source' && tile.x === state.flood.x && tile.y === state.flood.y ? -1 : gap;
    if (value < score || value === score && gap < homeGap) { target = tile; score = value; homeGap = gap; }
  }
  return target;
}
/** Copy the current primary target and expected damage, independently of cooldown. */
export function previewTowerTarget(state, id) {
  if (!active(state)) return null;
  const tower = state.towers?.find(item => item.id === id);
  if (!(tower?.hp > 0) || !supportsTargetPriority(tower.type) || !coordinate(state, tower.x, tower.y)
      || !Number.isInteger(tower.level) || tower.level < 1 || tower.level > MAX_TOWER_LEVEL) return null;
  const priority = tower.targetPriority || 'home';
  const definition = TOWER_TYPES[tower.type];
  const range = towerAttackRange(definition, tower.level);
  const tile = selectTarget(state, tower, range);
  const kind = tile ? tile.x === state.flood.x && tile.y === state.flood.y ? 'source' : 'flood' : null;
  const target = tile ? { x: tile.x, y: tile.y, kind, health: enemyHealth(state, tile) } : null;
  let fallback = null;
  if (priority === 'source' && kind !== 'source') fallback = state.flood.hp > 0 ? 'source-out-of-range' : 'source-defeated';
  let damage = primaryAttackDamage(definition, tower.level), trajectory;
  if (state.physics && tile && ballistic(tower.type)) {
    const shot = launchShot(state, tower, tile);
    const { tile: impact, time: seconds } = traceFlight(state, shot, flightTime(shot));
    const blocked = impact !== tile;
    if (blocked) damage *= distance(impact, tile) <= payloadRadius(tower.type) ? SPLASH_FACTOR : 0;
    trajectory = { seconds, blocked, x: impact.x, y: impact.y };
  }
  const primaryDamage = target ? Math.max(0, Math.min(target.health, kind === 'source' ? sourceHitDamage(state, damage, state.elapsed + (trajectory?.seconds ?? 0)) : damage)) : null;
  const preview = { priority, range, target, fallback, primaryDamage };
  if (trajectory) preview.trajectory = trajectory;
  return preview;
}
const SUPPORT_BUCKET = 8, SUPPORT_COLUMNS = Math.ceil(WIDTH / SUPPORT_BUCKET);
function indexSupport(buckets, point, entry) {
  const key = Math.floor(point.y / SUPPORT_BUCKET) * SUPPORT_COLUMNS + Math.floor(point.x / SUPPORT_BUCKET);
  const bucket = buckets.get(key);
  if (bucket) bucket.push(entry);
  else buckets.set(key, [entry]);
}
function* nearbySupport(index, point, radius = towerAttackRange(TOWER_TYPES.relay, MAX_TOWER_LEVEL)) {
  if (!index) return;
  const minX = Math.max(0, Math.floor((point.x - radius) / SUPPORT_BUCKET));
  const maxX = Math.min(SUPPORT_COLUMNS - 1, Math.floor((point.x + radius) / SUPPORT_BUCKET));
  const minY = Math.max(0, Math.floor((point.y - radius) / SUPPORT_BUCKET));
  const maxY = Math.min(Math.ceil(HEIGHT / SUPPORT_BUCKET) - 1, Math.floor((point.y + radius) / SUPPORT_BUCKET));
  for (let row = minY; row <= maxY; row++) for (let column = minX; column <= maxX; column++) {
    const items = index.get(row * SUPPORT_COLUMNS + column); if (items) yield* items;
  }
}
function rateAt(target, relays) {
  let rate = 1;
  if (relays) for (const relay of nearbySupport(relays, target)) if (distance(target, relay) <= towerAttackRange(TOWER_TYPES.relay, relay.level)) rate = Math.max(rate, signalRate(relay.level));
  return rate;
}
function prepareSupport(state, dt) {
  const towersById = state.soldiers.length ? new Map() : null;
  let relays = null, repairReady = false;
  for (const tower of state.towers) {
    // Soldier lookup uses this same pass. Preserve the first match for each ID.
    if (towersById && !towersById.has(tower.id)) towersById.set(tower.id, tower);
    if (tower.type === 'relay') {
      const cost = dt * TOWER_TYPES.relay.upkeep;
      tower.powered = tower.hp > 0 && payOperatingCost(state, cost);
      if (tower.powered) indexSupport(relays ??= new Map(), tower, tower);
    } else if (tower.type === 'medic' && tower.hp > 0 && tower.cooldown - dt <= EPSILON) repairReady = true;
  }
  let patients = null;
  if (repairReady) {
    patients = new Map();
    for (const target of state.towers) if (target.hp > 0 && target.hp < target.maxHp) indexSupport(patients, target, { target, kind: 0 });
    for (const target of state.soldiers) if (target.alive && target.hp > 0 && target.hp < target.maxHp) indexSupport(patients, target, { target, kind: 1 });
  }
  return { towersById, relays, patients };
}
function repair(state, tower, dt, patients) {
  tower.cooldown = Math.max(0, tower.cooldown - dt); if (tower.cooldown > EPSILON) return;
  tower.cooldown = towerAttackInterval(TOWER_TYPES.medic, tower.level);
  const range = towerAttackRange(TOWER_TYPES.medic, tower.level);
  const candidates = [];
  for (const candidate of nearbySupport(patients, tower, range)) {
    const { target, kind } = candidate;
    if (target !== tower && target.hp > 0 && target.hp < target.maxHp && (kind === 0 || target.alive) && distance(target, tower) <= range) candidates.push(candidate);
  }
  candidates.sort((a, b) => a.target.hp / a.target.maxHp - b.target.hp / b.target.maxHp
    || distance(a.target, tower) - distance(b.target, tower) || a.kind - b.kind || a.target.id - b.target.id);
  const amount = repairAmount(tower.level);
  let healed = 0;
  for (const { target } of candidates) {
    if (healed >= tower.level + 2) break;
    const restored = Math.min(amount, target.maxHp - target.hp), nextHp = target.hp + restored;
    const gained = nextHp - target.hp;
    if (!(gained > 0) || Math.abs(gained - restored) > EPSILON || !payOperatingCost(state, restored * .4)) continue;
    target.hp = nextHp; healed++;
    emitEvent(state, { type: 'repair', fromX: tower.x, fromY: tower.y, x: target.x, y: target.y, towerType: 'medic', amount: restored });
  }
}
const SPLASH_FACTOR = .72;
const payloadRadius = type => type === 'mortar' ? 1.45 : type === 'frost' ? 1.05 : 0;
function payload(state, type, target, damage, at) {
  if (type === 'bolt') hit(state, target, damage, at);
  else for (const tile of inRange(state, target, payloadRadius(type))) {
    if (type === 'frost') tile.slow = 3.8;
    hit(state, tile, damage * (tile === target ? 1 : SPLASH_FACTOR), at);
    if (state.phase !== 'wave') break;
  }
}
function advanceShots(state, dt) {
  const shots = state.physics.shots;
  let pending = 0;
  for (const shot of shots) {
    const impact = traceFlight(state, shot, dt);
    if (!impact) {
      shot.age += dt;
      shots[pending++] = shot;
      continue;
    }
    const time = state.elapsed - dt + impact.time - shot.age;
    payload(state, shot.type, impact.tile, primaryAttackDamage(TOWER_TYPES[shot.type], shot.level), time);
    emitEvent(state, { type:'impact', towerType:shot.type, x:impact.tile.x, y:impact.tile.y });
    if (state.phase !== 'wave') { pending = 0; break; }
  }
  shots.length = pending;
}
function fire(state, tower, dt, relays) {
  const definition = TOWER_TYPES[tower.type]; if (!definition.damage || tower.type === 'barracks' || tower.hp <= 0) return;
  tower.cooldown = Math.max(0, tower.cooldown - dt * rateAt(tower, relays)); if (tower.cooldown > EPSILON) return;
  const range = towerAttackRange(definition, tower.level);
  const target = selectTarget(state, tower, range); if (!target) return;
  const damage = primaryAttackDamage(definition, tower.level);
  if (tower.type === 'arc') {
    const visited = new Set(); let current = target, previous = tower;
    for (let jump = 0; current && jump < tower.level + 2; jump++) {
      visited.add(current.y * state.width + current.x);
      hit(state, current, damage * .65 ** jump);
      emitEvent(state, { type: 'shot', fromX: previous.x, fromY: previous.y, x: current.x, y: current.y, towerType: 'arc' });
      if (state.phase !== 'wave') break;
      let next = null, nearest = Infinity;
      for (const tile of inRange(state, current, 2.25)) if (!visited.has(tile.y * state.width + tile.x) && enemy(state, tile)) {
        const gap = distance(current, tile); if (gap < nearest) { next = tile; nearest = gap; }
      }
      previous = current; current = next;
    }
  } else {
    if (state.physics) {
      // Saturated batteries hold fire until the next free flight slot.
      if (state.physics.shots.length >= state.tiles.length) return;
      state.physics.shots.push(launchShot(state, tower, target));
    } else {
      payload(state, tower.type, target, damage);
      emitEvent(state, { type: 'shot', fromX: tower.x, fromY: tower.y, x: target.x, y: target.y, towerType: tower.type });
    }
  }
  tower.cooldown = towerAttackInterval(definition, tower.level);
}
function updateSoldier(state, soldier, dt, towersById, relays, routes) {
  const tower = towersById.get(soldier.towerId); if (!tower) return;
  if (!soldier.alive) {
    const timer = soldier.deployed ? 'respawnRemaining' : 'deploymentRemaining';
    soldier[timer] = Math.max(0, soldier[timer] - dt);
    const instant = !soldier.deployed && cheat(state, 'instantBuild');
    if (instant || soldier[timer] <= EPSILON) {
      if (instant && state.mode === 'expedition') state.usedCheats = true;
      spawnSoldier(soldier, tower);
    }
    return;
  }
  if (soldier.waypoint) {
    const anchor = { x: soldier.cellX, y: soldier.cellY };
    const retreating = soldier.waypoint.x === anchor.x && soldier.waypoint.y === anchor.y;
    if (!retreating && !soldierEdge(state, anchor, soldier.waypoint).ok) {
      // A terrain edit can invalidate an edge while a soldier occupies it.
      // Return along that edge at normal speed instead of snapping or turning
      // diagonally through the new cliff. The existing waypoint saves this state.
      soldier.waypoint = distance(soldier, anchor) > EPSILON ? anchor : null;
    }
  }
  if (soldier.waypoint) {
    const gap = distance(soldier, soldier.waypoint), travel = dt * (state.physics ? groundSpeed(state, soldier) : 1.85);
    if (gap <= travel + EPSILON) { soldier.x = soldier.cellX = soldier.waypoint.x; soldier.y = soldier.cellY = soldier.waypoint.y; soldier.waypoint = null; }
    else { soldier.x += (soldier.waypoint.x - soldier.x) * travel / gap; soldier.y += (soldier.waypoint.y - soldier.y) * travel / gap; }
  }
  soldier.attackCooldown = Math.max(0, soldier.attackCooldown - dt * rateAt(soldier, relays));
  let target = null;
  for (const tile of inRange(state, soldier, 1.05)) if ((tile.slime > 0 || tile.x === state.flood.x && tile.y === state.flood.y && state.flood.hp > 0) && distance(tile, tower) <= 4) { target = tile; break; }
  if (target && soldier.attackCooldown <= EPSILON) {
    hit(state, target, 14); routes.invalidate(); soldier.attackCooldown = soldierAttackInterval(tower.level);
    emitEvent(state, { type: 'shot', fromX: soldier.x, fromY: soldier.y, x: target.x, y: target.y, towerType: 'barracks' });
    if (state.phase !== 'wave') return;
  } else if (!target && !soldier.waypoint) soldier.waypoint = tower.rallyTarget ? routes.rally(soldier, tower) : routes.patrol(soldier, tower);
  if (!cheat(state, 'freezeFlood') && !cheat(state, 'invincible')) {
    const elevation = tileAt(state, soldier.cellX, soldier.cellY).elevation;
    if (hasFloodContact(state, soldier, 1.1, elevation)) {
      soldier.hp = Math.max(0, soldier.hp - 9 * state.damageScale * dt);
    }
  }
  if (!soldier.hp) { soldier.alive = false; soldier.respawnRemaining = 100; soldier.waypoint = null; }
}
const compareFloodTiles = (a, b) => a.y - b.y || a.x - b.x;
function floodFrontier(state, blocked, wet) {
  const { tiles, width, height } = state;
  const candidates = new Map();
  const consider = (from, index) => {
    const target = tiles[index];
    if (canFloodEnter(state, from, target) && !blocked.has(index)) candidates.set(index, target);
  };
  // The water step already found the occupied tiles in row-major order.
  for (const index of wet) {
    const tile = tiles[index];
    if (!(tile.slow <= 0)) continue;
    if (tile.x > 0) consider(tile, index - 1);
    if (tile.x + 1 < width) consider(tile, index + 1);
    if (tile.y > 0) consider(tile, index - width);
    if (tile.y + 1 < height) consider(tile, index + width);
  }
  return [...candidates.values()].sort(compareFloodTiles);
}
function updateFloodCandidate(candidates, tile, eligible) {
  // Keep the order used by both the nearest and the lateral selection.
  let first = 0, end = candidates.length;
  while (first < end) {
    const middle = (first + end) >>> 1;
    if (compareFloodTiles(candidates[middle], tile) < 0) first = middle + 1;
    else end = middle;
  }
  const present = candidates[first] === tile;
  if (present === eligible) return;
  if (eligible) candidates.splice(first, 0, tile);
  else candidates.splice(first, 1);
}
function refreshFloodCandidate(state, index, candidates, blocked) {
  const { tiles, width, height } = state;
  const tile = tiles[index];
  // The spread has already removed its target. These cells cannot be candidates.
  if (tile.slime > 0 || tile.terrain !== 'grass' || blocked.has(index)) return;
  const eligible = (tile.x > 0 && canFloodEnter(state, tiles[index - 1], tile))
    || (tile.x + 1 < width && canFloodEnter(state, tiles[index + 1], tile))
    || (tile.y > 0 && canFloodEnter(state, tiles[index - width], tile))
    || (tile.y + 1 < height && canFloodEnter(state, tiles[index + width], tile));
  updateFloodCandidate(candidates, tile, eligible);
}
function refreshFloodNeighbors(state, center, candidates, blocked) {
  const { width, height } = state;
  const { x, y } = center;
  const index = y * width + x;
  if (x > 0) refreshFloodCandidate(state, index - 1, candidates, blocked);
  if (x + 1 < width) refreshFloodCandidate(state, index + 1, candidates, blocked);
  if (y > 0) refreshFloodCandidate(state, index - width, candidates, blocked);
  if (y + 1 < height) refreshFloodCandidate(state, index + width, candidates, blocked);
}
function spread(state, candidates, blocked, homeDistances) {
  if (!candidates.length) return false;
  // Most pressure advances toward the home, with a reproducible lateral front.
  const roll = random(state); let target;
  if (roll < .72) {
    let best = Infinity, choices = [];
    for (const tile of candidates) {
      let gap = homeDistances?.get(tile);
      if (gap === undefined) {
        gap = distance(tile, state.core);
        homeDistances?.set(tile, gap);
      }
      if (gap < best - EPSILON) { best = gap; choices = [tile]; }
      else if (Math.abs(gap - best) <= EPSILON) choices.push(tile);
    }
    target = choices[Math.floor(random(state) * choices.length)];
  } else target = candidates[Math.floor(random(state) * candidates.length)];
  const seed = seedFloodCell(state, target); if (!seed) return false;
  infect(state, target, seed.depth); updateFloodCandidate(candidates, target, false);
  // Only the new tile and its donor changed head/occupancy during this burst.
  // Rebuild these local edges rather than scanning all 20,000 tiles per spread.
  refreshFloodNeighbors(state, target, candidates, blocked);
  refreshFloodNeighbors(state, seed.donor, candidates, blocked);
  return true;
}

export const CAPTURE_RADIUS = 1.5;
const defenseInZone = (tower, flag) => tower.hp > 0 && distance(tower, flag) <= CAPTURE_RADIUS;
const soldierInZone = (soldier, flag) => soldier.alive && distance(soldier, flag) <= CAPTURE_RADIUS;
const contestsZone = tile => tile.slime > 0;

/** Snapshot the live zone, including changes made since the last simulation step. */
export function createCaptureZoneReport(state) {
  const flag = state?.neutral;
  if (state?.objective?.type !== 'capture' || !flag || !coordinate(state, flag.x, flag.y)) return null;
  const defenseTypes = new Map(), cells = [];
  for (const tower of state.towers) {
    if (defenseInZone(tower, flag)) defenseTypes.set(tower.y * state.width + tower.x, tower.type);
  }
  let soldiers = 0, floodTiles = 0;
  for (const soldier of state.soldiers) if (soldierInZone(soldier, flag)) soldiers++;
  for (const tile of inRange(state, flag, CAPTURE_RADIUS)) {
    if (contestsZone(tile)) floodTiles++;
    const { x, y, terrain, slime } = tile;
    cells.push({ x, y, terrain, slime, defenseType: defenseTypes.get(y * state.width + x) ?? null,
      neutral: x === flag.x && y === flag.y });
  }
  const defenses = defenseTypes.size;
  return { x: flag.x, y: flag.y, defenses, soldiers, floodTiles, friendly: defenses + soldiers > 0,
    contested: floodTiles > 0, cells };
}

function updateObjective(state, dt) {
  if (state.mode === 'expedition' && state.objective.type === 'survive') {
    state.objective.holdTime = state.expedition.endless ? state.elapsed : Math.min(state.elapsed, state.objective.holdRequired);
    if (!state.expedition.endless && state.elapsed + EPSILON >= state.objective.holdRequired) {
      state.elapsed = state.objective.holdTime = state.objective.holdRequired;
      state.phase = 'won'; state.winReason = 'survival';
    }
    return;
  }
  if (state.objective.type !== 'capture') return;
  const friendly = state.towers.some(tower => defenseInZone(tower, state.neutral))
    || state.soldiers.some(soldier => soldierInZone(soldier, state.neutral));
  let contested = false;
  for (const tile of inRange(state, state.neutral, CAPTURE_RADIUS)) {
    if (contestsZone(tile)) { contested = true; break; }
  }
  state.objective.contested = contested; state.objective.captured = friendly && !contested;
  state.objective.holdTime = state.objective.captured ? state.objective.holdTime + dt : 0;
  if (state.objective.holdTime + EPSILON >= state.objective.holdRequired) { state.objective.holdTime = state.objective.holdRequired; state.phase = 'won'; state.winReason = 'capture'; }
}
export function setPhysicalCombat(state, enabled) {
  if (state.phase !== 'build' || typeof enabled !== 'boolean') return failed('Choose the physics rules before defending.');
  if (enabled) state.physics = { version: 1, shots: [] };
  else delete state.physics;
  return { ok: true };
}
export function startWave(state) {
  if (state.phase !== 'build') return failed('The expedition is already active or complete.');
  state.phase = 'wave'; state.wave = 1; state.waveTime = 0; return { ok: true };
}
function thawTiles(tiles, dt) {
  for (let i = 0; i < tiles.length; i++) {
    const tile = tiles[i], slow = tile.slow;
    if (slow > 0) tile.slow = Math.max(0, slow - dt);
  }
}

// Remember dense timers only as a performance hint for this board instance.
const denseTimers = new WeakSet();
function scanBoard(tiles, dt) {
  let count = 0;
  let available = tiles.length, covered = 0;
  for (let index = 0; index < tiles.length; index++) {
    const tile = tiles[index];
    if (tile.terrain !== 'grass') available--;
    else if (tile.slime > 0) covered++;
    const slow = tile.slow;
    if (slow > 0) {
      tile.slow = Math.max(0, slow - dt);
      if (tile.slow > 0) count++;
    }
  }
  if (count <= MAX_TRACKED_SLOWS) denseTimers.delete(tiles);
  return { available, covered };
}

function step(state, dt) {
  if (state.flood.depths === undefined) initializeFloodWater(state);
  state.elapsed += dt; state.waveTime += dt;
  let reformSource = false;
  if (state.mode === 'expedition') {
    if (cheat(state, 'freezeFlood') || cheat(state, 'invincible')) state.usedCheats = true;
    if (state.objective.type === 'survive' && state.flood.hp <= 0 && !cheat(state, 'freezeFlood')) {
      state.expedition.regrowthRemaining = Math.max(0, state.expedition.regrowthRemaining - dt);
      reformSource = state.expedition.regrowthRemaining <= EPSILON;
    }
  }
  while (state.waveTime + EPSILON >= 25) {
    state.waveTime = Math.max(0, state.waveTime - 25);
    state.wave++;
  }
  state.waveRemaining = Math.max(0, 25 - state.waveTime);
  // Continuous upgrades can reach the finite numeric boundary. Keep the bank
  // representable instead of corrupting an otherwise valid, resumable game.
  state.coins = Math.min(Number.MAX_VALUE, state.coins + getResourceIncome(state) * dt);
  state.purgeCooldown = roundPulseCooldown(state.purgeCooldown - dt);
  if (state.physics?.shots.length) {
    advanceShots(state, dt);
    if (state.phase !== 'wave') return;
  }
  // Relays pay in a support phase before combat, independent of build order.
  const support = prepareSupport(state, dt);
  for (const tower of state.towers) {
    if (tower.type === 'barrier') {
      const cost = dt * TOWER_TYPES.barrier.upkeep;
      tower.powered = tower.hp > 0 && payOperatingCost(state, cost);
    }
    if (tower.type === 'medic' && tower.hp > 0) repair(state, tower, dt, support.patients);
    fire(state, tower, dt, support.relays);
    if (state.phase !== 'wave') return;
  }
  if (support.towersById) {
    const routes = createSoldierRouteCache(state);
    for (const soldier of state.soldiers) {
      updateSoldier(state, soldier, dt, support.towersById, support.relays, routes);
      if (state.phase !== 'wave') return;
    }
  }
  while (state.elapsed + EPSILON >= state.flood.nextGrowthAt) {
    state.flood.growthStep++; state.flood.growthMultiplier += state.flood.growthStep / 10; state.flood.nextGrowthAt += 15;
  }
  const floodActive = !cheat(state, 'freezeFlood');
  const contactDamage = floodActive && !cheat(state, 'invincible');
  let board = null;
  if (floodActive) {
    const generatedPoints = state.flood.hp > 0 ? state.flood.baseGeneration * state.flood.growthMultiplier * dt : 0;
    const flow = advanceFloodWater(state, dt, generatedPoints, !denseTimers.has(state.tiles));
    board = flow.board ?? null;
    if (state.flood.hp > 0) {
      state.flood.expansionPoints = Math.min(MAX_FLOOD_EXPANSION_POINTS, state.flood.expansionPoints + generatedPoints);
      if (state.flood.expansionPoints + EPSILON >= 500) {
        const blocked = new Set();
        for (const tower of state.towers) {
          if (tower.hp > 0 && isWall(tower) && tower.powered) blocked.add(tower.y * state.width + tower.x);
        }
        const frontier = floodFrontier(state, blocked, flow.wet ?? flow);
        // The home position stays fixed during this burst. Single spreads need no cache.
        const homeDistances = state.flood.expansionPoints + EPSILON >= 1000 ? new Map() : null;
        while (state.flood.expansionPoints + EPSILON >= 500) {
          if (!spread(state, frontier, blocked, homeDistances)) break;
          // A successful seed always occupies exactly one previously dry grass tile.
          if (board) board.covered++;
          state.flood.expansionPoints = Math.max(0, state.flood.expansionPoints - 500);
        }
      }
    }
    if (contactDamage) {
      const homeElevation = tileAt(state, state.core.x, state.core.y).elevation;
      // The home takes damage for each tile whose Flood reaches it.
      for (const tile of inRange(state, state.core, 1.45)) {
        if (isFloodContact(state, tile, homeElevation)) {
          state.core.hp = Math.max(0, state.core.hp - 13 * state.damageScale * dt);
        }
      }
    }
  }
  // Check removals during contact. Existing losses still count if damage is disabled.
  let dead = null;
  for (const tower of state.towers) {
    if (contactDamage) {
      const footing = tileAt(state, tower.x, tower.y);
      const wall = isWall(tower);
      const exposed = wall ? hasFloodContact(state, tower, 1.1, footing.elevation)
        : isFloodContact(state, footing, footing.elevation);
      if (exposed) {
        // Calibrate one metre of liquid against a single face to ordinary wear.
        const wear = wall && state.physics ? Math.min(3, .5 + wallLoad(state, tower) / 19613.3) : 1;
        tower.hp = Math.max(0, tower.hp - (wall ? 8 : 13) * wear * state.damageScale * dt * (1 - armorPercent(tower) / 100));
      }
    }
    if (tower.hp <= 0) (dead ??= new Set()).add(tower.id);
  }
  const homeFell = state.core.hp <= 0;
  if (board) {
    if (board.slowed) thawTiles(board.slowed, dt);
  } else {
    if (board === null && floodActive) denseTimers.add(state.tiles);
    if (homeFell) thawTiles(state.tiles, dt);
    else board = scanBoard(state.tiles, dt);
  }
  const { available, covered: occupied } = board ?? {};
  if (dead) {
    state.towers = state.towers.filter(tower => !dead.has(tower.id));
    state.soldiers = state.soldiers.filter(soldier => !dead.has(soldier.towerId));
  }
  let coverage = homeFell ? undefined : coveragePercent(occupied, available);
  if (homeFell || coverage >= 80) {
    state.phase = 'lost';
    state.lossReason = homeFell ? 'The home base fell.' : 'The Flood consumed 80% of the meadow.';
    return coverage;
  }
  if (reformSource && state.flood.hp <= 0) {
    const source = tileAt(state, state.flood.x, state.flood.y);
    // Regrowth changes the displayed board after this step's defeat check.
    if (source.terrain === 'grass' && !(source.slime > 0)) coverage = coveragePercent(occupied + 1, available);
    state.flood.hp = 1000; Object.assign(source, { slime: 1000, maxSlime: 1000, slow: 0 });
    setFloodDepth(state, source, FLOOD_WATER.initialDepth);
    state.expedition.regrowthRemaining = 0;
    state.expedition.resurgences = Math.min(Number.MAX_SAFE_INTEGER, state.expedition.resurgences + 1);
    emitEvent(state, { type: 'resurgence', x: source.x, y: source.y, count: state.expedition.resurgences });
  }
  if (state.phase === 'wave') updateObjective(state, dt);
  if (state.events.length > EVENT_LIMIT) state.events = state.events.slice(-EVENT_LIMIT);
  return coverage;
}
/** Return the final board's Flood percentage, or undefined if the last step skipped counting or no step ran. */
export function tick(state, seconds) {
  if (state.phase !== 'wave' || !Number.isFinite(seconds) || seconds <= 0) return;
  let remaining = Math.min(seconds, MAX_TIMER_CATCH_UP);
  const unsafe = !safeTimerSchedule(state, remaining) ? 'simulation clocks' : !validDefeatCounters(state) ? 'defeat counters'
    : !safeGenerationSchedule(state, remaining) ? 'Flood generation' : null;
  if (unsafe) {
    const error = new RangeError(`The saved ${unsafe} cannot advance safely. Reload a valid checkpoint.`);
    error.name = 'InvalidGameStateError';
    throw error;
  }
  let coverage;
  while (remaining > EPSILON && state.phase === 'wave') {
    let dt = Math.min(.1, remaining);
    if (state.mode === 'expedition' && state.objective.type === 'survive' && !state.expedition.endless) {
      const untilGoal = state.objective.holdRequired - state.elapsed;
      if (untilGoal <= EPSILON) { updateObjective(state, 0); break; }
      dt = Math.min(dt, untilGoal);
    }
    coverage = step(state, dt);
    remaining -= dt;
  }
  if (state.physics && state.phase !== 'wave') state.physics.shots.length = 0;
  return coverage;
}

export const PULSE_RADIUS = 2.2;
export const PULSE_RECHARGE = 25;
export const PULSE_DAMAGE = 1e9;
function canUsePulse(state, x, y) {
  return state?.phase === 'wave' && !(getPulseCooldown(state) > 0) && coordinate(state, x, y) && validDefeatCounters(state);
}
function* pulseTiles(state, x, y) {
  for (const tile of inRange(state, { x, y }, PULSE_RADIUS)) {
    if (tile.x !== state.flood.x || tile.y !== state.flood.y) yield tile;
  }
}
export function previewPulse(state, x, y) {
  if (!canUsePulse(state, x, y)) return null;
  const tiles = [], affected = [];
  for (const tile of pulseTiles(state, x, y)) {
    tiles.push({ x: tile.x, y: tile.y });
    if (tile.slime > 0) affected.push({ x: tile.x, y: tile.y });
  }
  return { x, y, radius: PULSE_RADIUS, tiles, affected };
}
export function usePurge(state, x, y) {
  if (!canUsePulse(state, x, y)) return failed('The pulse is unavailable.');
  let affected = 0, cleared = 0;
  for (const tile of pulseTiles(state, x, y)) {
    if (tile.slime <= 0) continue;
    affected++;
    hit(state, tile, PULSE_DAMAGE);
    if (tile.slime === 0) cleared++;
  }
  state.purgeCooldown = PULSE_RECHARGE;
  return { ok: true, affected, cleared };
}

function validStateTiles(tiles) {
  if (!Array.isArray(tiles) || tiles.length !== WIDTH * HEIGHT) return false;
  let index = 0;
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++, index++) {
      const tile = tiles[index];
      if (!tile || tile.x !== x || tile.y !== y) return false;
      const { terrain, elevation, slime, maxSlime, slow } = tile;
      if ((terrain !== 'grass' && terrain !== 'rock' && terrain !== 'water')
          || !Number.isFinite(elevation) || elevation < -1000 || elevation > 1000
          || !Number.isFinite(slime) || !Number.isFinite(maxSlime) || !Number.isFinite(slow)) return false;
    }
  }
  return true;
}

/** Validate stored simulation data before the UI resumes ticking it. */
export function validateState(state) {
  const finite = (object, keys) => !!object && keys.every(key => Number.isFinite(object[key]));
  const point = object => finite(object, ['x', 'y']) && object.x >= 0 && object.y >= 0 && object.x < WIDTH && object.y < HEIGHT;
  const gridPoint = object => point(object) && Number.isInteger(object.x) && Number.isInteger(object.y);
  const text = (value, limit) => typeof value === 'string' && value.length > 0 && value.length <= limit;
  const occupied = new Set();
  function validTower(tower) {
    if (!gridPoint(tower) || typeof tower.type !== 'string' || !Object.hasOwn(TOWER_TYPES, tower.type)) return false;
    const index = tower.y * WIDTH + tower.x;
    if (occupied.has(index)) return false;
    occupied.add(index);
    return finite(tower, ['id', 'level', 'hp', 'maxHp', 'cooldown', 'spent'])
      && Number.isSafeInteger(tower.id) && tower.id > 0 && Number.isInteger(tower.level)
      && tower.level >= 1 && tower.level <= MAX_TOWER_LEVEL && tower.maxHp > 0
      && (tower.type !== 'foundry' || Number.isInteger(tower.charges) && tower.charges >= 0 && tower.charges <= 100)
      && (tower.type !== 'terraform' || Number.isSafeInteger(tower.terrainRevision) && tower.terrainRevision >= 0)
      && (tower.targetPriority === undefined || TARGETABLE.has(tower.type) && TARGET_PRIORITIES.includes(tower.targetPriority))
      && (tower.rallyTarget === undefined || tower.rallyTarget === null || tower.type === 'barracks' && gridPoint(tower.rallyTarget) && distance(tower, tower.rallyTarget) <= 4)
      && (tower.type !== 'relay' || tower.powered === undefined || typeof tower.powered === 'boolean');
  }
  const mission = state?.mission;
  const missionValid = mission === undefined || !!mission && !Array.isArray(mission)
    && mission.level === state.level && Number.isInteger(mission.chapter) && mission.chapter >= 1 && mission.chapter <= 10
    && text(mission.id, 80) && text(mission.regionId, 80) && text(mission.regionName, 120)
    && text(mission.title, 160) && text(mission.briefing, 1000);
  return !!state && state.schema === 1 && state.width === WIDTH && state.height === HEIGHT
    && Number.isInteger(state.level) && state.level >= 1 && state.level <= 100
    && ['campaign', 'tutorial', 'replay', 'expedition'].includes(state.mode) && ['build', 'wave', 'won', 'lost'].includes(state.phase)
    && validPhysics(state, TOWER_TYPES, MAX_TOWER_LEVEL) && missionValid && validExpeditionState(state) && safeTimerSchedule(state) && validDefeatCounters(state) && safeGenerationSchedule(state)
    && validStateTiles(state.tiles)
    && gridPoint(state.core) && finite(state.core, ['hp', 'maxHp']) && state.core.maxHp === 1000 && gridPoint(state.flood) && state.flood.maxHp === 1000
    && finite(state.flood, ['hp', 'maxHp', 'baseGeneration', 'expansionPoints', 'growthMultiplier', 'growthStep', 'nextGrowthAt'])
    && validOpeningArmor(state)
    && finite(state, ['elapsed', 'coins', 'wave', 'waveTime', 'waveDuration', 'difficultyScale', 'damageScale', 'nextTowerId', 'nextSoldierId', 'nextResourceNodeId', 'defeatCredits', 'resourceDefeats', 'randomState', 'purgeCooldown'])
    && Array.isArray(state.towers) && state.towers.length <= WIDTH * HEIGHT && state.towers.every(validTower)
    && Array.isArray(state.soldiers) && state.soldiers.every(soldier => point(soldier) && finite(soldier, ['id', 'towerId', 'hp', 'maxHp', 'slot', 'cellX', 'cellY', 'deploymentRemaining', 'respawnRemaining', 'attackCooldown']) && gridPoint({ x: soldier.cellX, y: soldier.cellY }) && Number.isSafeInteger(soldier.id) && Number.isInteger(soldier.slot) && soldier.slot >= 0 && soldier.slot < BARRACKS_CAPACITY && soldier.maxHp === 100 && typeof soldier.alive === 'boolean' && typeof soldier.deployed === 'boolean' && (!soldier.waypoint || gridPoint(soldier.waypoint)))
    && Array.isArray(state.resourceNodes) && state.resourceNodes.length >= 10 && state.resourceNodes.every(node => finite(node, ['id', 'level', 'output']) && node.output >= 0)
    && validIdentifiers(state)
    && Array.isArray(state.events)
    && validateFloodWater(state)
    && !!state.cheats && ['enabled', 'invincible', 'infiniteResources', 'freezeFlood', 'instantBuild'].every(key => typeof state.cheats[key] === 'boolean')
    && ['capture', 'destroy', ...(state.mode === 'expedition' ? ['survive'] : [])].includes(state.objective?.type)
    && finite(state.objective, ['holdRequired', 'holdTime'])
    && (state.objective.holdRequired > 0 || state.mode === 'expedition' && state.expedition.endless && state.objective.holdRequired === 0)
    && state.objective.holdTime >= 0 && (state.objective.type !== 'capture' || gridPoint(state.neutral));
}
