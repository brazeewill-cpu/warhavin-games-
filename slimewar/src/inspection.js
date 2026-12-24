/** Copied facts for the current battle. Single-tile inspection reads only
 * the cell and its four neighbors. Flag recovery checks the ring and pulse area.
 */
import {
  CAPTURE_RADIUS, PULSE_DAMAGE, TOWER_TYPES, createCaptureZoneReport, getPulseCooldown,
  getSourceArmor, previewPulse, quoteTowerPlacement,
} from './engine.js';
import { getFloodDepth, getFloodSurface } from './flood.js';
import { soldierEdge, SOLDIER_MAX_STEP } from './navigation.js';

const DIRECTIONS = Object.freeze([
  Object.freeze(['west', -1, 0]), Object.freeze(['east', 1, 0]),
  Object.freeze(['north', 0, -1]), Object.freeze(['south', 0, 1]),
]);
const grid = state => !!state && Number.isInteger(state.width) && state.width > 0
  && Number.isInteger(state.height) && state.height > 0;
const inside = (state, point) => grid(state) && !!point && Number.isInteger(point.x) && Number.isInteger(point.y)
  && point.x >= 0 && point.y >= 0 && point.x < state.width && point.y < state.height;
const same = (left, right) => !!left && !!right && left.x === right.x && left.y === right.y;

/** A 20,000-tile meadow can be just 0.001 percentage points below defeat.
 * Keep that distinction in the HUD, accessible progress and final report. */
export function formatFloodCoverage(percent, digits = 0) {
  if (!Number.isFinite(percent)) return 'Unavailable';
  if (percent >= 79.5 && percent < 80) return `${Number(percent.toFixed(3))}%`;
  if (percent > 0 && percent < 1) return `${percent.toFixed(2)}%`;
  return `${digits ? percent.toFixed(digits) : Math.round(percent)}%`;
}

// The map and text must agree at fractional frame boundaries, even right after a load.
// Null means that no return is pending. Zero means it is due on the next unfrozen tick.
export function sourceReturnSeconds(state) {
  if (state.mode !== 'expedition' || state.objective.type !== 'survive' || state.flood.hp > 0
    || (state.phase !== 'wave' && state.phase !== 'build')) return null;
  return Math.max(0, Math.ceil(state.expedition.regrowthRemaining - 1e-8));
}

/** Use the same active-time boundary as source damage. */
export function sourceArmorText(state) {
  const armor = getSourceArmor(state);
  return armor ? `Source armor absorbs ${100 - armor.damagePercent}% of damage for ${Math.ceil(armor.until - state.elapsed - 1e-8)}s of active play` : '';
}

/** Share the survival countdown between the mission header and the map.
 * Growth keeps its original clock while the source is down, but no points accrue. */
export function createFloodReport(state) {
  const { flood, tiles, width, phase, objective, cheats } = state;
  const frozen = cheats?.enabled && cheats.freezeFlood;
  if (flood.hp > 0) {
    const depth = getFloodDepth(state, tiles[flood.y * width + flood.x]);
    const pressure = frozen ? 'Flood frozen' : `${flood.growthMultiplier.toFixed(1)}×`;
    const armor = sourceArmorText(state);
    return {
      detail: `Core ${Math.ceil(flood.hp)} HP · ${Math.floor(flood.expansionPoints)} / 500 points · ${pressure} · source depth ${depth.toFixed(1)}${armor ? ` · ${armor}` : ''}`,
      countdown: null,
    };
  }

  const active = phase === 'wave' || phase === 'build';
  const seconds = sourceReturnSeconds(state);
  if (seconds !== null) {
    let countdown = frozen ? 'Source return frozen' : 'Source ready to reform';
    if (seconds > 0) countdown = frozen ? `Source return frozen · ${seconds}s left` : `Source reforms in ${seconds}s`;
    return { detail: countdown + ' · No new expansion points', countdown };
  }
  const warning = active && objective.type === 'capture' ? ' Flood can still contest the flag.' : '';
  return { detail: 'Source destroyed. No new expansion points.' + warning, countdown: null };
}

// An unaffordable site may also be occupied or flooded. Only accept a price-only rejection.
export function placementNeedsResources(quote) {
  return !quote.affordable && quote.reason === `You need ${quote.cost} resources.`;
}

/** Scout from live cells. Residual Flood can contest a flag after its source falls.
 * No target, payment or placement is reserved by this report. */
export function createFlagRecovery(state) {
  if (!['campaign', 'replay'].includes(state?.mode) || !['build', 'wave'].includes(state.phase)) return null;
  const zone = createCaptureZoneReport(state);
  if (!zone) return null;
  const cooldown = Math.ceil(getPulseCooldown(state));
  const preview = zone.contested && !cooldown ? previewPulse(state, zone.x, zone.y) : null;
  // Pulse excludes the Flood source. Hits elsewhere cannot resolve a source-only contest.
  const pulse = preview?.affected.some(cell => Math.hypot(cell.x - zone.x, cell.y - zone.y) <= CAPTURE_RADIUS)
    ? preview : null;
  const isSource = cell => cell.x === state.flood.x && cell.y === state.flood.y;
  const sourceContests = zone.cells.some(cell => cell.slime > 0 && isSource(cell));
  const pulseClears = pulse ? zone.cells.filter(cell => cell.slime > 0 && cell.slime <= PULSE_DAMAGE && !isSource(cell)).length : 0;
  const distance = cell => Math.hypot(cell.x - state.core.x, cell.y - state.core.y);
  let site = null;
  for (const { x, y } of [...zone.cells].sort((a, b) => distance(a) - distance(b))) {
    const quote = quoteTowerPlacement(state, 'bolt', x, y);
    if (quote.ok || placementNeedsResources(quote)) {
      site = { x, y, quote };
      break;
    }
  }
  return { zone, pulse, pulseClears, sourceContests, cooldown, site };
}
const copyPoint = (state, point) => inside(state, point) ? { x: point.x, y: point.y } : null;
const objectivePoint = state => state?.objective?.type === 'capture' ? state.neutral
  : state?.objective?.type === 'destroy' ? state.flood
    : state?.objective?.type === 'survive' ? state.core : null;
const health = node => node ? { hp: node.hp, maxHp: node.maxHp } : null;
const roundedHealth = value => Math.ceil(value).toLocaleString('en-US');

/** Always return three fresh entries; unavailable positions remain explicit. */
export function createLandmarkTargets(state) {
  return [
    { id: 'home', label: 'Home base', point: copyPoint(state, state?.core) },
    { id: 'objective', label: 'Objective', point: copyPoint(state, objectivePoint(state)) },
    { id: 'source', label: 'Flood source', point: copyPoint(state, state?.flood) },
  ];
}

/** Inspect a validated game's cell without changing selection or simulation. */
export function createTileReport(state, point) {
  if (!inside(state, point) || !Array.isArray(state.tiles)) return null;
  const tile = state.tiles[point.y * state.width + point.x];
  if (!tile) return null;
  const { x, y } = point;
  const node = same(point, state.core) ? 'home' : same(point, state.neutral) ? 'neutral'
    : same(point, state.flood) ? 'source' : null;
  const nodeHealth = node === 'home' ? health(state.core) : node === 'source' ? health(state.flood) : null;
  const objective = same(point, objectivePoint(state)) ? {
    type: state.objective.type, holdTime: state.objective.holdTime,
    holdRequired: state.objective.holdRequired, contested: state.objective.contested,
    captured: state.objective.captured,
  } : null;
  const depth = getFloodDepth(state, tile), surface = getFloodSurface(state, tile);
  const flood = { health: tile.slime, maxHealth: tile.maxSlime, depth, surface };
  const tower = state.towers?.find(item => item.x === x && item.y === y);
  const defense = tower ? {
    id: tower.id, type: tower.type, name: TOWER_TYPES[tower.type]?.name || tower.type,
    level: tower.level, hp: tower.hp, maxHp: tower.maxHp,
    powered: typeof tower.powered === 'boolean' ? tower.powered : null,
  } : null;
  const soldiers = { alive: 0, injured: 0 };
  for (const unit of state.soldiers || []) if (unit.alive && Math.round(unit.x) === x && Math.round(unit.y) === y) {
    soldiers.alive++;
    // Barracks soldiers have a fixed 100 HP, including older checkpoints.
    if (unit.hp < 100) soldiers.injured++;
  }
  let openPaths = 0, totalPaths = 0;
  const paths = DIRECTIONS.map(([direction, dx, dy]) => {
    const next = { x: x + dx, y: y + dy }, inMap = inside(state, next);
    const edge = soldierEdge(state, point, next), open = inMap && edge.ok;
    if (inMap) totalPaths++;
    if (open) openPaths++;
    return { direction, x: next.x, y: next.y, inside: inMap, open, reason: edge.reason };
  });

  const details = [`Column ${x + 1}, row ${y + 1}, ${tile.terrain}, height ${tile.elevation}.`];
  if (node === 'neutral') details.push('Neutral node.');
  else if (nodeHealth) details.push(`${node === 'home' ? 'Home base' : 'Flood source'}: ${roundedHealth(nodeHealth.hp)} / ${roundedHealth(nodeHealth.maxHp)} health.`);
  if (node === 'source' && nodeHealth?.hp > 0) {
    const armor = sourceArmorText(state);
    if (armor) details.push(armor + '.');
  }
  if (node === 'source' && nodeHealth?.hp <= 0) {
    const { detail, countdown } = createFloodReport(state);
    details.push(countdown ? detail + '.' : detail);
  }
  if (tile.slime > 0) details.push(`Flood occupied, ${roundedHealth(tile.slime)} health, water depth ${depth.toFixed(1)}, ${surface === null ? 'no wet surface' : `surface height ${surface.toFixed(1)}`}.`);
  else details.push('No Flood on this tile.');
  if (state.objective?.type === 'capture' && state.neutral
    && Math.hypot(x - state.neutral.x, y - state.neutral.y) <= CAPTURE_RADIUS) {
    details.push(tile.slime > 0 ? 'Flood on this tile contests the flag.' : 'Inside the capture zone.');
  }
  if (defense) details.push(`${defense.name} #${defense.id}, level ${defense.level}, ${roundedHealth(defense.hp)} / ${roundedHealth(defense.maxHp)} health${defense.powered === null ? '' : defense.powered ? ', supplied' : ', without supply'}.`);
  details.push(`${soldiers.alive} ${soldiers.alive === 1 ? 'soldier' : 'soldiers'} alive, ${soldiers.injured} injured.`);
  if (objective?.type === 'capture') details.push(`Capture and hold at last check: ${objective.holdTime} / ${objective.holdRequired} active seconds; ${objective.contested ? 'contested' : objective.captured ? 'holding' : 'not held'}.`);
  else if (objective?.type === 'destroy') details.push('Objective: destroy the Flood source.');
  else if (objective?.type === 'survive') details.push(state.expedition?.endless ? 'Objective: survive as long as possible.' : `Objective: survive for ${objective.holdRequired} active seconds.`);
  details.push(`${openPaths} of ${totalPaths} neighboring soldier paths open; maximum step ${SOLDIER_MAX_STEP}.`);
  return { x, y, column: x + 1, row: y + 1, terrain: tile.terrain, elevation: tile.elevation,
    node, nodeHealth, objective, flood, defense, soldiers, paths, openPaths, totalPaths,
    description: details.join(' ') };
}
