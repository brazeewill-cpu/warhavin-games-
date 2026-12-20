/** Optional practice guidance derived from a validated tutorial checkpoint.
 * No action history or lesson progress is stored, and no map tiles are scanned.
 */
import { CAPTURE_RADIUS, TARGET_PRIORITIES, TOWER_TYPES, canAffordPurchase, getPulseCooldown, getResourceIncome, getWholeResources, purchasePaymentError, quoteTowerUpgrade, supportsTargetPriority } from './engine.js';
import { SOLDIER_PATROL_RANGE } from './navigation.js';

const ACTIVE = new Set(['build', 'wave']);
const amount = value => Math.abs(value) >= 1e12 ? value.toExponential(3) : value.toLocaleString(undefined, { maximumFractionDigits: 1 });
const insideFlag = (unit, flag) => Math.hypot(unit.x - flag.x, unit.y - flag.y) <= CAPTURE_RADIUS;
const PRIORITY_LABELS = { strongest: 'Strongest Flood', weakest: 'Weakest Flood', source: 'Flood source first' };

function hasStoredRally(state, tower) {
  const point = tower.rallyTarget;
  return point && Number.isInteger(point.x) && Number.isInteger(point.y)
    && point.x >= 0 && point.x < state.width && point.y >= 0 && point.y < state.height
    && Math.hypot(point.x - tower.x, point.y - tower.y) <= SOLDIER_PATROL_RANGE;
}

/** Capture a fresh report in O(towers + soldiers + resource nodes). */
export function createTrainingReport(state, pulseTarget = null) {
  if (state?.mode !== 'tutorial') return null;

  const active = ACTIVE.has(state.phase), terminal = !active;
  const won = state.phase === 'won', capture = state.objective.type === 'capture';
  const flag = capture ? state.neutral : null;
  let livingDefenses = 0, friendly = false;
  let foundry, chargedFoundry, ward, terrainWorks, editedTerrainWorks;
  let barracks, ralliedBarracks, upgradedBarracks;
  let attackTower, orderedAttackTower;
  for (const tower of state.towers) {
    if (tower.hp <= 0) continue;
    livingDefenses++;
    // Every living tower counts, including barriers and support structures.
    if (flag && insideFlag(tower, flag)) friendly = true;
    if (tower.type === 'foundry') {
      foundry ??= tower;
      if (tower.charges > 0) chargedFoundry ??= tower;
    } else if (tower.type === 'ward') ward ??= tower;
    else if (tower.type === 'terraform') {
      terrainWorks ??= tower;
      if (Number.isSafeInteger(tower.terrainRevision) && tower.terrainRevision > 0) editedTerrainWorks ??= tower;
    } else if (tower.type === 'barracks') {
      barracks ??= tower;
      if (hasStoredRally(state, tower)) ralliedBarracks ??= tower;
      if (tower.level === 2 || tower.level === 3) upgradedBarracks ??= tower;
    } else if (supportsTargetPriority(tower.type)) {
      attackTower ??= tower;
      if (tower.targetPriority !== 'home' && TARGET_PRIORITIES.includes(tower.targetPriority)) orderedAttackTower ??= tower;
    }
  }
  if (flag && !friendly) for (const soldier of state.soldiers) {
    // Match the engine's alive flag; do not invent an extra HP/type condition.
    if (soldier.alive && insideFlag(soldier, flag)) { friendly = true; break; }
  }
  const started = state.phase === 'wave' || state.wave > 0 || state.elapsed > 0;
  const income = getResourceIncome(state), elapsed = Math.max(0, state.elapsed);
  const contested = !!state.objective.contested;
  const hold = Math.max(0, state.objective.holdTime), required = state.objective.holdRequired;
  const status = (complete, ready) => complete ? 'complete' : ready && active ? 'ready' : 'blocked';
  const ended = ' This run has ended. Restart the tutorial to try this action, or review the reference lessons.';
  const goal = (id, title, copy, complete, ready, detail, target) => ({
    id, title, copy, status: status(complete, ready),
    detail: `${detail}${terminal && !complete ? ended : ''}`,
    target: terminal && !complete ? 'reference' : target,
  });
  const validPulseTarget = pulseTarget && Number.isInteger(pulseTarget.x) && Number.isInteger(pulseTarget.y)
    && pulseTarget.x >= 0 && pulseTarget.x < state.width && pulseTarget.y >= 0 && pulseTarget.y < state.height
    && (pulseTarget.x !== state.flood.x || pulseTarget.y !== state.flood.y);
  const pulseCooldown = Math.ceil(getPulseCooldown(state));
  const pulseCooling = state.phase !== 'build' && pulseCooldown > 0;
  const pulseReady = state.phase === 'wave' && !pulseCooling;
  let pulseDetail;
  if (state.phase === 'build') pulseDetail = 'Start defending to use Nature’s pulse.';
  else if (terminal) pulseDetail = pulseCooling ? 'A pulse was used. Recharge stops when the run ends.' : 'Use Nature’s pulse during active defense.';
  else if (pulseCooling) pulseDetail = `Nature’s pulse is recharging. ${pulseCooldown} active ${pulseCooldown === 1 ? 'second' : 'seconds'} remaining. Pausing freezes the timer.`;
  else if (validPulseTarget) pulseDetail = `A Flood patch is available at column ${pulseTarget.x + 1}, row ${pulseTarget.y + 1}.`;
  else pulseDetail = 'Nature’s pulse is ready. Use Overview to find a Flood patch.';
  const pulseGoal = goal('cast-pulse', 'Cast Nature’s pulse',
    'During active defense, choose Nature’s pulse, then tap a Flood patch. It clears Flood within 2.2 tiles and recharges in 25 active seconds. Use towers to damage the core.',
    pulseCooling, pulseReady, pulseDetail,
    terminal ? 'reference' : state.phase === 'build' ? 'start' : pulseReady && validPulseTarget ? 'pulse-patch' : 'pulse-control');
  if (pulseGoal.target === 'pulse-patch') pulseGoal.point = { x: pulseTarget.x, y: pulseTarget.y };
  const defenseLesson = (id, title, copy, complete, ready, detail, tower, buildType) => {
    const item = goal(id, title, copy, complete, ready, detail, tower ? 'defense' : 'build');
    if (item.target === 'defense') item.towerId = tower.id;
    else if (item.target === 'build') item.buildType = buildType;
    return item;
  };
  const paymentHelp = (cost, ready, shortfall) => {
    const reason = purchasePaymentError(state, cost);
    return reason === `You need ${cost} resources.` ? shortfall : reason ?? ready;
  };
  const buildHelp = type => {
    const { name, cost } = TOWER_TYPES[type];
    return `${name} costs ${cost} points. ${paymentHelp(cost, 'Find clear ground to build it.', 'Earn resources while defending.')}`;
  };
  const canCraft = !!foundry && canAffordPurchase(state, 50);
  const upgradeTarget = upgradedBarracks || barracks;
  const upgrade = upgradeTarget ? quoteTowerUpgrade(state, upgradeTarget.id) : null;
  let upgradeHelp;
  if (!upgradeTarget) upgradeHelp = buildHelp('barracks');
  else if (Number.isSafeInteger(upgrade.cost)) {
    upgradeHelp = `Level ${upgrade.nextLevel} costs ${upgrade.cost} points. Base attack interval ${upgrade.currentAttackInterval.toFixed(2)}s → ${upgrade.nextAttackInterval.toFixed(2)}s.`;
    if (!upgrade.affordable) {
      const short = upgrade.cost - getWholeResources(state.coins);
      upgradeHelp += ` ${paymentHelp(upgrade.cost, '', `${amount(short)} more ${short === 1 ? 'resource' : 'resources'} needed.`)}`;
    }
  } else upgradeHelp = `A living Barracks is at level ${upgradeTarget.level}. ${upgrade.reason}`;
  const optionalGoals = [
    defenseLesson('craft-charge', 'Craft a Foundry charge',
      'Build and select a Barrier foundry. Use Craft 1 to store one charge for 50 resources. Each Foundry can hold up to 100 charges.',
      !!(chargedFoundry || ward), canCraft,
      chargedFoundry ? 'A Foundry has a stored charge ready to deploy.'
        : ward ? 'A living prepaid ward shows that a charge has been used.'
        : foundry ? paymentHelp(50, 'The Foundry can craft one charge now.', 'The Foundry needs 50 points in reserve to craft one charge.')
        : buildHelp('foundry'),
      chargedFoundry || foundry || ward, 'foundry'),
    defenseLesson('deploy-ward', 'Deploy a prepaid ward',
      'Select a Foundry with a charge. Choose Deploy charge, then choose a clear tile. One charge builds a 500-HP ward with no upkeep.',
      !!ward, !!chargedFoundry,
      ward ? 'A living prepaid ward is on the map.' : chargedFoundry ? 'A stored charge is ready for deployment.'
        : foundry ? 'Craft a charge first, then return to deploy it.' : buildHelp('foundry'),
      ward || chargedFoundry || foundry, 'foundry'),
    defenseLesson('edit-terrain', 'Review and apply a terrain edit',
      'Build and select Terrain works. Choose Select tiles and pick one tile with room to rise. Keep the height change at +10. Review the price and height, then confirm the edit.',
      !!editedTerrainWorks, !!terrainWorks,
      editedTerrainWorks ? 'A living Terrain works has committed an edit.'
        : terrainWorks ? `A one-tile change of +10 costs 30 points. ${paymentHelp(30, 'Review it before confirming.', 'You can review now and confirm when the reserve reaches 30.')}`
        : buildHelp('terraform'),
      editedTerrainWorks || terrainWorks, 'terraform'),
    defenseLesson('rally-barracks', 'Set a Barracks rally point',
      'Build and select a Grove barracks. In Squad rally, enter reachable grass within four tiles and choose Set rally point. Soldiers return there when clear. Clear the order to resume patrol.',
      !!ralliedBarracks, !!barracks,
      ralliedBarracks ? `A Barracks has an order for column ${ralliedBarracks.rallyTarget.x + 1}, row ${ralliedBarracks.rallyTarget.y + 1}.`
        : barracks ? 'Choose connected grass. Rock, water and height steps over 10 units block soldier routes.'
        : buildHelp('barracks'),
      ralliedBarracks || barracks, 'barracks'),
    defenseLesson('upgrade-barracks', 'Upgrade a Barracks',
      'Review the price and projected base attack interval, then choose Upgrade. The five soldiers keep a 100-HP maximum and independent 100-second respawn timers.',
      !!upgradedBarracks, !!upgrade?.ok, upgradeHelp, upgradeTarget, 'barracks'),
    defenseLesson('set-target-priority', 'Set an attack tower priority',
      'Choose Target priority on a cannon, Frost beacon, mortar or Storm coil. Nearest the home aims at the closest threat to your base. Strongest Flood targets the most remaining health, and Weakest Flood targets the least. Flood source first aims at the core when it is in reach and falls back to Nearest the home. All four orders use the tower’s range.',
      !!orderedAttackTower, !!attackTower,
      orderedAttackTower ? `${TOWER_TYPES[orderedAttackTower.type].name} is set to ${PRIORITY_LABELS[orderedAttackTower.targetPriority]}.`
        : attackTower ? 'Choose a different priority to try an order. You can return to Nearest the home at any time.'
        : buildHelp('bolt'),
      orderedAttackTower || attackTower, 'bolt'),
    pulseGoal,
  ];
  const occupation = !flag
    ? 'This saved practice uses a source objective and has no neutral flag. Focus the Flood source instead.'
    : `${friendly ? 'A friendly defense or soldier is within' : 'Place a defense or bring a soldier within'} 1.5 tiles of the flag at column ${flag.x + 1}, row ${flag.y + 1}. ${contested ? 'The last active check found Flood in that radius, so the flag is contested.' : 'Keep Flood outside that radius to begin or continue holding.'}`;
  let objective;
  if (won) objective = state.winReason === 'capture'
    ? `You held the neutral flag continuously for ${amount(required)} active seconds.`
    : state.winReason === 'source'
      ? 'You defeated the Flood source and won this practice level.'
      : 'Practice objective complete. Review any lessons you would like to try next.';
  else if (!capture) objective = `Flood source: ${amount(Math.max(0, state.flood.hp))} / 1,000 HP. Defeat it while protecting your home.`;
  else objective = `${amount(hold)} / ${amount(required)} active seconds held. ${contested ? 'Flood contests the flag; the hold resets on the next active check.' : !friendly ? 'Without a friendly in range, the hold resets on the next active check.' : 'Keep the friendly in range and Flood outside the capture radius.'} Pause and menus freeze the timer.`;

  const goals = [
    goal('build', 'Build a living defense',
      'Choose a defense, then clear grass. A Sprout cannon starts at 70 resource points. Your home begins with 1,000 HP.',
      livingDefenses > 0, active,
      `${livingDefenses} living ${livingDefenses === 1 ? 'defense is' : 'defenses are'} currently on this map. Recycled or destroyed defenses do not remain checked.`, 'build'),
    goal('start', 'Start the defense',
      'Use Start defense when you are ready. Construction alone does not advance combat, resource production or objective timers.',
      started, state.phase === 'build',
      started ? 'Defense has started. Pause and resume whenever you need.' : 'The map is still in preparation; active game time has not begun.', 'start'),
    goal('income', 'Observe five active seconds',
      'The home starts with ten resource nodes producing 10 points each per active second. Ten Flood defeats earn one credit for an extra node or a +20% node upgrade.',
      elapsed >= 5, state.phase === 'wave',
      `${amount(Math.min(5, elapsed))} / 5 active seconds. ${state.resourceNodes.length} current nodes produce ${amount(income)} gross points per active second; defense upkeep can reduce the amount you keep. Pausing, menus and backgrounding stop these timers.`, 'home'),
    goal('occupy', 'Position a friendly at the objective',
      'A living defense of any type or an alive soldier within 1.5 tiles can secure a neutral flag. Flood in the same radius contests it.',
      !!flag && friendly, !!flag && active, occupation, 'objective'),
    goal('hold', 'Win the practice objective',
      capture
        ? `Keep the flag continuously secure for ${amount(required)} active seconds. Fresh campaign holds start at 30 seconds on level 1 and add 5 seconds per level. Losing friendly presence or becoming contested resets the hold.`
        : 'This saved practice asks you to defeat the 1,000-HP Flood source. Follow its actual source objective rather than looking for a neutral flag.',
      won, state.phase === 'wave' && (!capture || !!flag && friendly && !contested), objective, 'objective'),
  ];
  const completed = goals.filter(item => item.status === 'complete').length;
  const incomplete = goals.filter(item => item.status !== 'complete');
  const recommendedId = goals.find(item => item.status === 'ready')?.id
    ?? incomplete.find(item => item.target === 'reference')?.id
    ?? (incomplete.some(item => item.id === 'hold') ? 'hold' : incomplete[0]?.id ?? null);
  const summary = won
    ? 'Practice won. Review any lesson or start a campaign level when you are ready.'
    : state.phase === 'lost'
      ? 'Practice ended. Restart the tutorial from the main menu to try again, or review the reference lessons. Your campaign progress is separate.'
      : `${completed} of 5 practice goals currently met. Try the lessons in any order.`;
  return { goals, optionalGoals, completed, total: goals.length, recommendedId, summary, terminal };
}
