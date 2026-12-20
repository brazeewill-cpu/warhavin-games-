/** A copied terminal snapshot, without simulation, persistence, ranking or history. */
import { getCoverage, getResourceIncome } from './engine.js';
import { getKnownRunSeed } from './campaign.js';

const TEXT_LIMIT = 200;
const WIN_CAUSES = Object.freeze({
  source: 'The Flood central node was destroyed.',
  capture: 'The neutral node was held for the required time.',
  survival: 'The survival objective was completed.',
});
const CHEAT_EFFECTS = Object.freeze([
  ['invincible', 'Invincible defenders'],
  ['infiniteResources', 'Unlimited resources'],
  ['freezeFlood', 'Frozen Flood'],
  ['instantBuild', 'Instant initial soldier deployment'],
]);
const ENDED_EXPEDITION = 'The commander ended this expedition.';
const finite = value => Number.isFinite(value) ? value : null;

function boundedText(value, fallback) {
  const text = typeof value === 'string' && value.trim() ? value : fallback;
  return {
    text: text.length > TEXT_LIMIT ? text.slice(0, TEXT_LIMIT - 1) + '…' : text,
    truncated: text.length > TEXT_LIMIT,
  };
}

/**
 * Capture a validated terminal run in O(map + defenses + soldiers + nodes).
 * Callers may cache by run/revision; this function retains no state or unit rows.
 * Text fields are plain data and must be rendered as text, never as HTML.
 */
export function createBattleDebrief(state) {
  if (!state || !['won', 'lost'].includes(state.phase)) return null;

  const outcome = state.phase;
  const title = boundedText(state.mode === 'expedition' ? state.expedition?.title : state.mission?.title, `Level ${state.level}`);
  const cause = boundedText(outcome === 'won'
    ? Object.hasOwn(WIN_CAUSES, state.winReason) ? WIN_CAUSES[state.winReason] : null
    : state.lossReason, outcome === 'won'
    ? 'Victory recorded; the completion condition was not recorded.'
    : 'Defeat recorded; the cause was not recorded.');

  let defensesAlive = 0, defensesDamaged = 0;
  for (const tower of state.towers) {
    if (!(tower.hp > 0)) continue;
    defensesAlive++;
    if (tower.hp < tower.maxHp) defensesDamaged++;
  }
  let soldiersAlive = 0, soldiersDeploying = 0, soldiersRespawning = 0;
  for (const soldier of state.soldiers) {
    if (soldier.alive) soldiersAlive++;
    else if (soldier.deployed) soldiersRespawning++;
    else soldiersDeploying++;
  }
  const rawIncome = getResourceIncome(state);
  const incomeCapped = rawIncome === Infinity;
  const enabled = state.cheats?.enabled === true;
  return {
    mode: state.mode, level: state.level,
    title: title.text, titleTruncated: title.truncated,
    outcome,
    outcomeLabel: outcome === 'won' ? 'Victory'
      : state.mode === 'expedition' && state.lossReason === ENDED_EXPEDITION ? 'Expedition ended' : 'Defeat',
    cause: cause.text, causeTruncated: cause.truncated,
    elapsed: finite(state.elapsed), wave: finite(state.wave),
    home: { hp: finite(state.core.hp), maxHp: finite(state.core.maxHp) },
    source: { hp: finite(state.flood.hp), maxHp: finite(state.flood.maxHp) },
    coverage: getCoverage(state),
    defenses: { alive: defensesAlive, damaged: defensesDamaged },
    soldiers: { alive: soldiersAlive, deploying: soldiersDeploying, respawning: soldiersRespawning },
    resources: {
      bank: finite(state.coins), nodes: state.resourceNodes.length,
      income: incomeCapped ? Number.MAX_VALUE : finite(rawIncome), incomeCapped,
      credits: finite(state.defeatCredits),
    },
    defeats: { kills: finite(state.kills), cleared: finite(state.cleared) },
    objective: {
      type: state.objective.type, holdTime: finite(state.objective.holdTime), holdRequired: finite(state.objective.holdRequired),
      captured: state.objective.captured === true, contested: state.objective.contested === true,
      endless: state.mode === 'expedition' && state.expedition?.endless === true,
    },
    seed: getKnownRunSeed(state),
    cheats: {
      historyRecorded: state.usedCheats === true, enabled,
      effects: enabled ? CHEAT_EFFECTS.filter(([key]) => state.cheats[key] === true).map(([, label]) => label) : [],
    },
  };
}
