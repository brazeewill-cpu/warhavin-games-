/** Stand-alone expedition rules. No simulation mutation, timers or storage. */
import { CAMPAIGN_REGIONS } from './campaign.js';

export const CONSTRUCTIBLE_TYPES = Object.freeze([
  'bolt', 'frost', 'mortar', 'barracks', 'barrier', 'foundry', 'terraform', 'arc', 'medic', 'relay',
]);
export const MEDAL_RANK = Object.freeze({ none: 0, bronze: 1, silver: 2, gold: 3 });
const TYPES = new Set(CONSTRUCTIBLE_TYPES);
const ATTACK_TYPES = new Set(['bolt', 'frost', 'mortar', 'barracks', 'arc']);
const MAX = Number.MAX_SAFE_INTEGER;
const words = value => typeof value === 'string' && value.length > 0;
const bounded = (value, low, high) => Number.isFinite(value) && value >= low && value <= high;
const plain = value => !!value && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const safeScore = value => Math.max(0, Math.min(MAX, Math.floor(value)));
const loadout = types => Object.freeze([...types]);
const freeze = profile => Object.freeze({ ...profile, allowedTowers: loadout(profile.allowedTowers) });

const breachNames = ['Meadow Breaker', 'Silver Lock', 'Quarry Wedge', 'Fen Corridor', 'Causeway Breach', 'Glass Hammer', 'Rootcutter', 'Cinder Split', 'Basin Break', 'Citadel Opening'];
const holdNames = ['Dew Standard', 'Bridge Watch', 'Survey Hold', 'Reedlight Stand', 'Roadkeeper', 'Crescent Hold', 'Rootbound Guard', 'Ember Standard', 'Thaw Watch', 'Last Banner'];
const survivalNames = ['First Surge', 'Rising Banks', 'Stone Pressure', 'Marsh Siege', 'Sunken Watch', 'Glass Storm', 'Deep Roots', 'Cinder Tide', 'Whitewater', 'Final Deluge'];
const arsenals = [
  ['bolt', 'frost', 'mortar', 'barracks', 'barrier', 'foundry', 'terraform'],
  ['bolt', 'frost', 'arc', 'barrier', 'medic', 'relay'],
  ['mortar', 'barracks', 'barrier', 'foundry', 'terraform', 'medic'],
  ['bolt', 'arc', 'barracks', 'barrier', 'relay', 'terraform'],
  ['frost', 'mortar', 'arc', 'barrier', 'medic'],
];

/** Three optional challenges per region; campaign progression is independent. */
export const EXPEDITIONS = Object.freeze(CAMPAIGN_REGIONS.flatMap((region, index) => {
  const baseLevel = index * 10 + 1, pressure = 1 + (index % 3) * .15;
  const common = { version: 1, kind: 'challenge', baseLevel, endless: false };
  const holdSeconds = 60 + index * 15, survivalSeconds = 120 + index * 15;
  return [
    freeze({ ...common, id: `breach-${region.id}`, title: breachNames[index],
      briefing: `Breach the Flood source in ${region.name} with a restricted arsenal. Build an attack route, then finish the central node before pressure takes the home.`,
      objective: 'destroy', durationSeconds: 0, pressure,
      allowedTowers: arsenals[index % arsenals.length], goldSeconds: 100 + index * 10, parSeconds: 180 + index * 15 }),
    freeze({ ...common, id: `hold-${region.id}`, title: holdNames[index],
      briefing: `Secure the neutral standard in ${region.name} and hold it continuously for ${holdSeconds} active seconds. This support-focused loadout rewards layered defenses.`,
      objective: 'capture', durationSeconds: holdSeconds, pressure: pressure + .1,
      allowedTowers: index % 2 ? ['bolt', 'frost', 'barrier', 'foundry', 'medic', 'relay'] : ['bolt', 'barracks', 'barrier', 'terraform', 'medic', 'relay'],
      goldSeconds: holdSeconds + 45, parSeconds: holdSeconds + 100 }),
    freeze({ ...common, id: `survive-${region.id}`, title: survivalNames[index],
      briefing: `Keep the home standing for ${survivalSeconds} active seconds in ${region.name}. A defeated source reforms after twenty unfrozen seconds; use the breathing room to reinforce.`,
      objective: 'survive', durationSeconds: survivalSeconds, pressure: pressure + .2,
      allowedTowers: CONSTRUCTIBLE_TYPES, goldSeconds: survivalSeconds, parSeconds: survivalSeconds }),
  ];
}));

/** One endless record category per region, with all ten defenses available. */
export const ENDLESS_EXPEDITIONS = Object.freeze(CAMPAIGN_REGIONS.map((region, index) => freeze({
  version: 1, id: `endless-${region.id}`, title: `Endless ${region.name}`,
  briefing: `Survive the returning Flood in ${region.name} for as long as possible. Its source reforms after twenty unfrozen seconds. End the run to bank your local record, or fight until the home falls.`,
  kind: 'endless', baseLevel: index * 10 + 1, objective: 'survive', endless: true,
  durationSeconds: 0, pressure: 1, allowedTowers: CONSTRUCTIBLE_TYPES, goldSeconds: 600, parSeconds: 300,
})));
const BY_ID = new Map([...EXPEDITIONS, ...ENDLESS_EXPEDITIONS].map(profile => [profile.id, profile]));

export function getExpedition(id) { return typeof id === 'string' ? BY_ID.get(id) || null : null; }

/**
 * Structural validation permits a saved descriptor to remain playable if future
 * catalogs change. Only an exact current rule match can earn a ranked record.
 * Engine-owned runtime fields are deliberately checked at the engine boundary.
 */
export function validateExpedition(profile) {
  try {
    if (!plain(profile) || profile.version !== 1 || !words(profile.id) || profile.id.length > 80
        || !/^[a-z0-9-]+$/.test(profile.id) || !words(profile.title) || profile.title.length > 160
        || !words(profile.briefing) || profile.briefing.length > 1000
        || !['challenge', 'endless', 'custom'].includes(profile.kind)
        || !Number.isInteger(profile.baseLevel) || profile.baseLevel < 1 || profile.baseLevel > 91
        || (profile.baseLevel - 1) % 10 !== 0 || !['capture', 'destroy', 'survive'].includes(profile.objective)
        || typeof profile.endless !== 'boolean' || !bounded(profile.pressure, .5, 3)
        || !Array.isArray(profile.allowedTowers) || !profile.allowedTowers.length || profile.allowedTowers.length > 10
        || [...profile.allowedTowers].some(type => !TYPES.has(type))
        || new Set(profile.allowedTowers).size !== profile.allowedTowers.length
        || !bounded(profile.goldSeconds, 0, 3600) || !bounded(profile.parSeconds, 0, 3600)
        || !profile.endless && profile.parSeconds < profile.goldSeconds) return false;
    if (profile.kind === 'custom' && profile.id !== 'custom' || profile.kind !== 'custom' && profile.id === 'custom') return false;
    if (profile.endless) return profile.objective === 'survive' && profile.durationSeconds === 0
      && ['endless', 'custom'].includes(profile.kind);
    if (profile.kind === 'endless') return false;
    if (profile.objective === 'destroy') return profile.durationSeconds === 0
      && profile.allowedTowers.some(type => ATTACK_TYPES.has(type));
    return Number.isInteger(profile.durationSeconds) && bounded(profile.durationSeconds, 30, 600);
  } catch { return false; }
}

/** Validate before creating an immutable, bounded custom descriptor. */
export function createCustomExpedition(config = {}) {
  if (!plain(config)) throw new TypeError('Choose a custom expedition configuration.');
  const region = config.region ?? 1, objective = config.objective ?? 'survive', endless = config.endless ?? false;
  if (!Number.isInteger(region) || region < 1 || region > 10) throw new RangeError('Choose a region from one through ten.');
  if (!['capture', 'destroy', 'survive'].includes(objective) || typeof endless !== 'boolean'
      || endless && objective !== 'survive') throw new RangeError('Endless expeditions use the survival objective.');
  const durationSeconds = objective === 'destroy' || endless ? 0 : config.durationSeconds ?? 120;
  const allowedTowers = config.allowedTowers ?? CONSTRUCTIBLE_TYPES;
  const pressure = config.pressure ?? 1, regionInfo = CAMPAIGN_REGIONS[region - 1];
  const descriptor = {
    version: 1, id: 'custom', kind: 'custom', baseLevel: (region - 1) * 10 + 1,
    title: `Custom ${regionInfo.name}`,
    briefing: `A seeded custom expedition in ${regionInfo.name}. ${endless ? 'Survive until you end the run or the home falls.' : objective === 'destroy' ? 'Destroy the central Flood source.' : objective === 'capture' ? `Hold the neutral node for ${durationSeconds} continuous active seconds.` : `Survive for ${durationSeconds} active seconds.`} Custom runs are practice and do not replace ranked personal bests.`,
    objective, endless, durationSeconds, pressure, allowedTowers,
    goldSeconds: endless ? 600 : objective === 'destroy' ? 150 : durationSeconds + (objective === 'capture' ? 45 : 0),
    parSeconds: endless ? 900 : objective === 'destroy' ? 300 : durationSeconds + (objective === 'capture' ? 100 : 0),
  };
  if (!validateExpedition(descriptor)) throw new RangeError('Choose a valid duration, pressure and loadout. Destroy missions need an attack defense.');
  return freeze(descriptor);
}

function sameRankedRules(profile, canonical) {
  if (!canonical) return false;
  for (const key of ['version', 'id', 'kind', 'baseLevel', 'objective', 'endless', 'durationSeconds', 'pressure', 'parSeconds', 'goldSeconds']) {
    if (profile[key] !== canonical[key]) return false;
  }
  return [...profile.allowedTowers].sort().join(',') === [...canonical.allowedTowers].sort().join(',');
}

/** Derive a finite terminal summary; no network leaderboard or authority implied. */
export function scoreExpedition(state) {
  if (state?.mode !== 'expedition' || !['won', 'lost'].includes(state.phase) || !validateExpedition(state.expedition)) return null;
  const profile = state.expedition;
  if (!bounded(state.elapsed, 0, Number.MAX_VALUE) || !Number.isSafeInteger(state.kills) || state.kills < 0
      || !bounded(state.core?.hp, 0, 1000) || !Number.isInteger(state.seed) || !bounded(state.seed, 0, 0xffffffff)) return null;
  const activeCheats = state.cheats?.enabled && ['invincible', 'infiniteResources', 'freezeFlood', 'instantBuild'].some(key => state.cheats[key]);
  const eligible = !state.usedCheats && !activeCheats && state.level === profile.baseLevel
    && state.objective?.type === profile.objective && sameRankedRules(profile, getExpedition(profile.id));
  const completed = state.phase === 'won', killBonus = Math.min(state.kills, 10000) * 25;
  let score = state.elapsed * 10 + killBonus, medal = 'none';
  if (!profile.endless && completed) {
    score = 10000 + state.core.hp * 5 + killBonus + Math.max(0, profile.parSeconds * 2 - state.elapsed) * 10;
    if (eligible) {
      medal = 'bronze';
      if (state.core.hp >= 700 && (profile.objective === 'survive' || state.elapsed <= profile.parSeconds)) medal = 'silver';
      if (state.core.hp >= 900 && (profile.objective === 'survive' || state.elapsed <= profile.goldSeconds)) medal = 'gold';
    }
  } else if (profile.endless && eligible) {
    medal = state.elapsed >= 600 ? 'gold' : state.elapsed >= 300 ? 'silver' : state.elapsed >= 120 ? 'bronze' : 'none';
  }
  return {
    id: profile.id, kind: profile.kind, score: safeScore(score), medal,
    elapsed: state.elapsed, kills: state.kills, homeHp: state.core.hp,
    completed, eligible: !!eligible, seed: state.seed,
  };
}
