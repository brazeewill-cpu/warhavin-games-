/** Run a bounded, repeatable campaign playbook through ordinary engine actions. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const { values: options } = parseArgs({ options: {
  root: { type: 'string', default: fileURLToPath(new URL('..', import.meta.url)) },
  output: { type: 'string' },
  levels: { type: 'string' },
  seeds: { type: 'string' },
  strategy: { type: 'string', default: 'rush' },
  'require-wins': { type: 'boolean', default: false },
  physics: { type: 'boolean', default: false },
} });
assert.ok(['rush', 'defense-first', 'adapted-defense', 'breach', 'compare'].includes(options.strategy), 'Choose rush, defense-first, adapted-defense, breach, or compare.');
const strategies = options.strategy === 'compare' ? ['rush', 'defense-first'] : [options.strategy];
const pacingEvidence = options.strategy !== 'rush';
const root = path.resolve(options.root);
const representative = Array.from({ length: 10 }, (_, chapter) => [chapter * 10 + 1, chapter * 10 + 2]).flat().concat(99, 100);
const defaultSeeds = [73491, 42, 24681357];
const decisionSeconds = 1;
const sourceDefenseLimit = 8;
const timeBeyondHold = 120;
const homeRadius = 2.25;
const homeDefenses = 3;
const homeDefenseLevel = 2;
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

function selection(value, fallback, maximum, name) {
  if (value === undefined) return fallback;
  if (value === 'all' && name === 'levels') return Array.from({ length: 100 }, (_, index) => index + 1);
  const entries = value.split(',');
  assert.ok(entries.every(entry => /^\d+$/u.test(entry)), `${name} must be comma-separated integers.`);
  const numbers = entries.map(Number);
  assert.ok(numbers.every(number => Number.isSafeInteger(number) && number >= (name === 'levels' ? 1 : 0) && number <= maximum));
  return [...new Set(numbers)].sort((a, b) => a - b);
}

const levels = selection(options.levels, representative, 100, 'levels');
const seeds = selection(options.seeds, defaultSeeds, 0xffffffff, 'seeds');
const packageFile = path.join(root, 'package.json');
const packageBytes = await readFile(packageFile);
const manifest = JSON.parse(packageBytes);
assert.equal(manifest.name, 'slimewar');
const modules = ['engine', 'campaign', 'navigation', 'flood', 'storage'];
if (options.physics) modules.push('physics');
const sources = Object.fromEntries(await Promise.all(modules.map(async name => {
  const file = path.join(root, 'src', name + '.js');
  return [name, { path: file, sha256: hash(await readFile(file)) }];
})));
const game = await import(pathToFileURL(sources.engine.path));
const campaign = await import(pathToFileURL(sources.campaign.path));
const storage = await import(pathToFileURL(sources.storage.path));
const cannon = game.TOWER_TYPES.bolt;
const mortar = game.TOWER_TYPES.mortar;

function cellsNear(state, center, radius) {
  const cells = [];
  for (let y = Math.max(0, Math.ceil(center.y - radius)); y <= Math.min(state.height - 1, Math.floor(center.y + radius)); y++) {
    for (let x = Math.max(0, Math.ceil(center.x - radius)); x <= Math.min(state.width - 1, Math.floor(center.x + radius)); x++) {
      const cell = state.tiles[y * state.width + x];
      if (distance(cell, center) <= radius) cells.push(cell);
    }
  }
  return cells;
}

function legalCannonCells(state, center, radius) {
  return cellsNear(state, center, radius).filter(cell => game.quoteTowerPlacement(state, 'bolt', cell.x, cell.y).ok);
}

function sourcePosition(state, support = null, type = 'bolt') {
  const positions = cellsNear(state, state.flood, game.TOWER_TYPES[type].range)
    .filter(cell => (!support || distance(cell, support) <= cannon.range) && game.quoteTowerPlacement(state, type, cell.x, cell.y).ok).map(cell => ({
    cell, adjacentFlood: cellsNear(state, cell, 1.45).filter(tile => tile.slime > 0).length,
  }));
  positions.sort((a, b) => a.adjacentFlood - b.adjacentFlood || distance(a.cell, state.flood) - distance(b.cell, state.flood));
  return positions[0]?.cell;
}

function holdPosition(state, support = null) {
  const positions = legalCannonCells(state, state.neutral, 1.5).filter(cell => !support || support.some(tower => distance(cell, tower) <= cannon.range));
  positions.sort((a, b) => distance(a, state.core) - distance(b, state.core));
  return positions[0];
}

function roundSeconds(seconds) { return Number(seconds.toFixed(2)); }

function homePosition(state) {
  return legalCannonCells(state, state.core, homeRadius).sort((a, b) => distance(a, state.flood) - distance(b, state.flood))[0];
}

function advancingPosition(state, anchor, target) {
  const priorDistance = distance(anchor, target);
  return legalCannonCells(state, anchor, cannon.range)
    .filter(cell => distance(cell, target) < priorDistance)
    .sort((a, b) => distance(a, target) - distance(b, target))[0];
}

function trial(level, seed, strategy) {
  const state = game.createLevel(level, 'campaign', seed);
  if (options.physics) assert.ok(game.setPhysicalCombat(state, true).ok);
  const initialResources = state.coins;
  const tileCount = state.tiles.length;
  const actions = [];
  const initial = storage.decodeState(storage.encodeState(state));
  assert.deepEqual(initial, state);
  const goal = state.objective.type;
  const timeLimit = goal === 'capture' ? state.objective.holdRequired + timeBeyondHold : timeBeyondHold;
  const startLegalSourceCells = legalCannonCells(state, state.flood, cannon.range).length;
  const startLegalHoldCells = state.neutral ? legalCannonCells(state, state.neutral, 1.5).length : null;
  let longestHold = 0, sourceDefeatedAt = null;
  let firstSourceFocus = null, firstSourceDamage = null, firstHomeDamage = null, firstTowerLost = null, builds = 0;

  function targetSource(tower) {
    if (pacingEvidence && !firstSourceFocus) firstSourceFocus = {
      at: roundSeconds(state.elapsed), resources: Number(state.coins.toFixed(3)),
      floodHealth: Number(state.flood.hp.toFixed(3)), homeHealth: Number(state.core.hp.toFixed(3)), growthStep: state.flood.growthStep,
      defenses: state.towers.length, homeDefenses: state.towers.filter(item => distance(item, state.core) <= homeRadius).length,
      investment: actions.reduce((total, action) => total + (action.cost || 0), 0),
    };
    assert.ok(game.setTargetPriority(state, tower.id, 'source').ok);
    actions.push({ at: roundSeconds(state.elapsed), action: 'priority', id: tower.id, priority: 'source' });
  }

  function build(point, focusSource, stage, type = 'bolt') {
    if (!point) return false;
    const { x, y } = point;
    const purchase = game.placeTower(state, type, x, y);
    assert.ok(purchase.ok, purchase.reason);
    builds++;
    actions.push({ at: roundSeconds(state.elapsed), action: 'build', type, x, y, id: purchase.tower.id, cost: game.TOWER_TYPES[type].cost, ...(stage ? { stage } : {}) });
    if (focusSource) targetSource(purchase.tower);
    return true;
  }

  function upgrade(tower) {
    const cost = game.getUpgradeCost(tower);
    if (cost === null || cost > state.coins) return;
    assert.ok(game.upgradeTower(state, tower.id).ok);
    actions.push({ at: roundSeconds(state.elapsed), action: 'upgrade', id: tower.id, level: tower.level, cost });
  }

  function rush(pulseWhenBlocked = false) {
    const sourceTowers = state.towers.filter(tower => tower.targetPriority === 'source');
    if (state.neutral && !state.towers.some(tower => distance(tower, state.neutral) <= 1.5)) build(holdPosition(state), false);
    if (state.flood.hp > 0) {
      if (sourceTowers.length < sourceDefenseLimit) {
        const point = sourcePosition(state);
        if (point) build(point, true);
        else if (pulseWhenBlocked && state.coins >= cannon.cost && !state.purgeCooldown
            && cellsNear(state, state.flood, 2.2).some(cell => cell.slime > 0 && distance(cell, state.flood) > 0)) {
          assert.ok(game.usePurge(state, state.flood.x, state.flood.y).ok);
          actions.push({ at: roundSeconds(state.elapsed), action: 'purge', x: state.flood.x, y: state.flood.y, stage: 'breach' });
          build(sourcePosition(state), true, 'breach');
        }
      }
      for (const tower of sourceTowers) upgrade(tower);
    }
  }

  function reopenApproach(anchor, target) {
    if (target === state.flood && build(sourcePosition(state, anchor, 'mortar'), true, 'mortar', 'mortar')) return;
    if (state.coins < cannon.cost || state.purgeCooldown) return;
    const blocked = cellsNear(state, anchor, cannon.range).filter(cell => cell.terrain === 'grass' && cell.slime > 0
      && distance(cell, target) < distance(anchor, target) && distance(cell, state.flood) > 0
      && !state.towers.some(tower => tower.x === cell.x && tower.y === cell.y));
    blocked.sort((a, b) => distance(a, target) - distance(b, target));
    if (!blocked.length) return;
    const { x, y } = blocked[0];
    assert.ok(game.usePurge(state, x, y).ok);
    actions.push({ at: roundSeconds(state.elapsed), action: 'purge', x, y, stage: 'approach' });
    build(advancingPosition(state, anchor, target), false, 'field');
  }

  function defendFirst(adapted = false) {
    const homeLine = state.towers.filter(tower => distance(tower, state.core) <= homeRadius);
    if (homeLine.length < homeDefenses) { build(homePosition(state), false, 'home'); return; }
    const pendingUpgrade = homeLine.find(tower => tower.level < homeDefenseLevel);
    if (pendingUpgrade) { upgrade(pendingUpgrade); return; }
    const needsHold = state.neutral && !state.towers.some(tower => distance(tower, state.neutral) <= 1.5);
    if (needsHold && build(holdPosition(state, state.towers), false, 'neutral')) return;
    const advancingToward = state.flood.hp > 0 ? state.flood : needsHold ? state.neutral : null;
    if (!advancingToward) return;
    const anchor = state.towers.reduce((closest, tower) => distance(tower, advancingToward) < distance(closest, advancingToward) ? tower : closest);
    const sourceReach = tower => distance(tower, state.flood) <= (tower.type === 'mortar' ? mortar.range : cannon.range);
    if (advancingToward === state.flood && sourceReach(anchor)) {
      const sourceTowers = state.towers.filter(sourceReach);
      for (const tower of sourceTowers) if (tower.targetPriority !== 'source') targetSource(tower);
      if (sourceTowers.length < sourceDefenseLimit && !build(sourcePosition(state, anchor), true, 'source') && adapted) reopenApproach(anchor, advancingToward);
      for (const tower of sourceTowers) upgrade(tower);
      return;
    }
    if (!build(advancingPosition(state, anchor, advancingToward), false, 'field') && adapted) reopenApproach(anchor, advancingToward);
  }

  let opening;
  if (strategy === 'defense-first' || strategy === 'adapted-defense') opening = build(homePosition(state), false, 'home');
  else {
    opening = build(sourcePosition(state), true);
    if (!opening && strategy === 'breach') opening = build(homePosition(state), false, 'home');
    if (!opening && state.neutral) opening = build(holdPosition(state), false);
  }
  const openingResources = state.coins;
  assert.ok(game.startWave(state).ok);
  for (let step = 0; step < timeLimit && state.phase === 'wave'; step++) {
    if (strategy === 'defense-first' || strategy === 'adapted-defense') defendFirst(strategy === 'adapted-defense');
    else rush(strategy === 'breach');
    if (state.neutral && !state.purgeCooldown && cellsNear(state, state.neutral, 1.5).some(cell => cell.slime > 0)) {
      assert.ok(game.usePurge(state, state.neutral.x, state.neutral.y).ok);
      actions.push({ at: roundSeconds(state.elapsed), action: 'purge', ...state.neutral });
    }
    game.tick(state, decisionSeconds);
    longestHold = Math.max(longestHold, state.objective.holdTime);
    if (!state.flood.hp && sourceDefeatedAt === null) sourceDefeatedAt = roundSeconds(state.elapsed);
    if (pacingEvidence) {
      if (state.flood.hp < state.flood.maxHp && firstSourceDamage === null) firstSourceDamage = roundSeconds(state.elapsed);
      if (state.core.hp < state.core.maxHp && firstHomeDamage === null) firstHomeDamage = roundSeconds(state.elapsed);
      if (state.towers.length < builds && firstTowerLost === null) firstTowerLost = roundSeconds(state.elapsed);
    }
  }
  assert.ok(game.validateState(state), `Invalid state after level ${level} seed ${seed}.`);
  assert.ok(Object.values(state.cheats).every(value => value === false));
  assert.ok(!state.usedCheats && state.coins >= 0);
  const outcome = state.phase === 'wave' ? 'time-limit' : state.phase;
  const snapshot = storage.encodeState(state);
  const replayableState = storage.decodeState(snapshot);
  assert.deepEqual(replayableState, state);
  const report = {
    level, seed, chapter: state.mission.chapter, region: state.mission.regionId, objective: goal, tileCount,
    initialResources, startLegalSourceCells, startLegalHoldCells, openingBuilt: Boolean(opening), elapsed: roundSeconds(state.elapsed), timeLimit,
    outcome, winReason: state.winReason ?? null, lossReason: state.lossReason ?? null, sourceDefeatedAt,
    holdRequired: goal === 'capture' ? state.objective.holdRequired : null, longestHold: roundSeconds(longestHold),
    homeHp: Number(state.core.hp.toFixed(3)), floodHp: Number(state.flood.hp.toFixed(3)), resources: Number(state.coins.toFixed(3)),
    remainingTowers: state.towers.length, defeatedFloodCells: state.kills, actions, checkpointRoundTrip: true,
    finalStateSha256: hash(JSON.stringify(snapshot)),
  };
  if (pacingEvidence) {
    report.strategy = strategy;
    report.pacing = {
      openingSpend: initialResources - openingResources, openingResources, openingDistanceFromHome: opening ? roundSeconds(distance(actions[0], state.core)) : null,
      firstSourceFocus, firstSourceDamage, firstHomeDamage, firstTowerLost, lostTowers: builds - state.towers.length,
      growthStep: state.flood.growthStep, floodCoverage: Number(game.getCoverage(state).toFixed(4)),
    };
  }
  if (outcome === 'won') {
    assert.equal(state.winReason, goal === 'capture' ? 'capture' : 'source');
    if (goal === 'capture') assert.equal(state.objective.holdTime, state.objective.holdRequired);
    else assert.equal(state.flood.hp, 0);
    // Test the permission boundary for this mission with a complete prefix of
    // prior wins. The selected representative fights do not fabricate results
    // for the omitted levels.
    const prefix = Array.from({ length: level - 1 }, (_, index) => index + 1);
    assert.ok(campaign.canPlayCampaignLevel(level, prefix));
    if (level < 100) assert.equal(campaign.canPlayCampaignLevel(level + 1, prefix), false);
    const completed = prefix.concat(level);
    const continuation = campaign.getCampaignContinuation(completed, level);
    assert.equal(continuation.nextCampaignLevel, level < 100 ? level + 1 : null);
    assert.equal(continuation.allCompleted, level === 100);
    assert.ok(campaign.canPlayCampaignLevel(level, completed));
    report.nextCampaignLevel = continuation.nextCampaignLevel;
  }
  return report;
}

const results = [];
const comparisons = [];
const log = options.output ? console.log : console.error;
for (const level of levels) {
  for (const seed of seeds) {
    const paired = {};
    for (const strategy of strategies) {
      const result = trial(level, seed, strategy);
      results.push(result);
      if (pacingEvidence) {
        const { outcome, elapsed, homeHp, floodHp, sourceDefeatedAt, pacing } = result;
        paired[strategy] = { outcome, elapsed, homeHp, floodHp, sourceDefeatedAt, ...pacing };
      }
      log(`Level ${level} | seed ${seed} | ${result.objective} | ${pacingEvidence ? strategy + ' | ' : ''}${result.outcome} in ${result.elapsed}s | home ${result.homeHp} HP | source ${result.floodHp} HP`);
    }
    if (strategies.length === 2) comparisons.push({ level, seed, objective: results.at(-1).objective, ...paired });
  }
}
assert.deepEqual(await readFile(packageFile), packageBytes);
for (const { path: file, sha256 } of Object.values(sources)) assert.equal(hash(await readFile(file)), sha256);
const misses = results.filter(result => result.outcome !== 'won');
const report = {
  audit: 'campaign-progression', version: 1, node: process.version,
  source: { root, name: manifest.name, version: manifest.version, packageJsonSha256: hash(packageBytes), modules: sources },
  scope: 'Legal Sprout cannon placements, source targeting, upgrades, Nature’s pulse, and the ordinary resource income. Decisions occur at one active second intervals. Outcomes apply to this playbook and these seeds.',
  selection: { levels, seeds, physics: options.physics, decisionSeconds, sourceDefenseLimit, timeBeyondHold },
  summary: { trials: results.length, wins: results.length - misses.length, misses: misses.length,
    earliestMiss: misses.length ? { level: misses[0].level, seed: misses[0].seed, outcome: misses[0].outcome } : null },
  results,
};
if (pacingEvidence) {
  report.scope += ' Recorded first damage is observed at one-second boundaries or victory.';
  report.selection.strategies = strategies;
  if (strategies.includes('defense-first') || strategies.includes('adapted-defense')) {
    report.scope += ' Defense-first funds three level-two home cannons, then advances within cannon range of an existing friendly cannon before prioritizing the Flood source.';
    report.selection.defenseFirst = { homeRadius, homeDefenses, homeDefenseLevel, advancementRange: cannon.range };
  }
  if (strategies.includes('adapted-defense')) {
    report.scope += ' Adapted defense uses a supported mortar with range to the source, or pulses a blocked advancing tile, only after a funded bolt has no legal next position.';
  }
  if (strategies.includes('breach')) {
    report.scope += ' Breach opens at the home when the source has no clear cannon tile, then uses Nature’s pulse at the source when a funded cannon has no legal placement.';
  }
  report.summary.byStrategy = Object.fromEntries(strategies.map(strategy => {
    const attempts = results.filter(result => result.strategy === strategy);
    const wins = attempts.filter(result => result.outcome === 'won').length;
    return [strategy, { trials: attempts.length, wins, misses: attempts.length - wins }];
  }));
  if (comparisons.length) report.comparisons = comparisons;
}
const json = JSON.stringify(report, null, 2) + '\n';
if (options.output) await writeFile(path.resolve(options.output), json);
else process.stdout.write(json);
if (options['require-wins'] && misses.length) process.exitCode = 1;
