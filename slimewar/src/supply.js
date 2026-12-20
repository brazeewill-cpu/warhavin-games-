/** Copied supply figures for a validated run; no simulation or state is retained. */
import { NEW_RESOURCE_NODE_OUTPUT, TOWER_TYPES, getResourceIncome, quoteResourceNodeUpgrade } from './engine.js';

const LAST_SUPPLY_CHECK = 'Supply flags describe construction or the last active update. Start or resume defending to refresh them.';
const REPAIR_NOTE = 'Mender stations spend 0.4 points per HP actually restored; repairs are not included in fixed upkeep or net production.';

/** Read supply rates and defense counts without accessing the board or soldiers. */
export function captureSupply(state) {
  let barriers = 0, relays = 0, medics = 0, barrierOutages = 0, relayOutages = 0, unknownSupply = 0;
  for (const tower of state.towers) {
    if (!(tower.hp > 0)) continue;
    if (tower.type === 'medic') { medics++; continue; }
    if (tower.type !== 'barrier' && tower.type !== 'relay') continue;
    if (tower.type === 'barrier') barriers++; else relays++;
    if (tower.powered === false) {
      if (tower.type === 'barrier') barrierOutages++; else relayOutages++;
    } else if (tower.powered !== true) unknownSupply++;
  }
  const fixedUpkeep = barriers * TOWER_TYPES.barrier.upkeep + relays * TOWER_TYPES.relay.upkeep;
  const rawIncome = getResourceIncome(state);
  const incomeKnown = Number.isFinite(rawIncome) || rawIncome === Infinity;
  const incomeCapped = rawIncome === Infinity;
  const income = incomeKnown ? incomeCapped ? Number.MAX_VALUE : rawIncome : null;
  // A valid array's fixed demand is finite. With an overflowing positive sum,
  // MAX_VALUE minus that demand is a lower bound, not an exact uncapped rate.
  // Never turn an unsupported/ambiguous numeric input into a positive forecast.
  const netKnown = incomeKnown && Number.isFinite(fixedUpkeep);
  const netBeforeRepairs = netKnown ? income - fixedUpkeep : null;
  return {
    income, incomeCapped, incomeKnown, fixedUpkeep, netBeforeRepairs,
    netCapped: netKnown && incomeCapped, netKnown,
    barriers, relays, medics, barrierOutages, relayOutages,
    outages: barrierOutages + relayOutages, unknownSupply,
  };
}

/** Capture the current bank and selected upgrade along with the supply rates. */
export function createSupplyReport(state, selectedNodeId) {
  const supply = captureSupply(state);
  const node = state.resourceNodes.find(item => item.id === selectedNodeId);
  return {
    bank: state.coins, nodes: state.resourceNodes.length, credits: state.defeatCredits,
    ...supply,
    unlimitedResources: !!(state.cheats?.enabled && state.cheats.infiniteResources),
    lastSupplyCheck: LAST_SUPPLY_CHECK, repairNote: REPAIR_NOTE,
    selectedNode: node ? { id: node.id, level: node.level, output: node.output } : null,
    quote: { ...quoteResourceNodeUpgrade(state, selectedNodeId) },
  };
}

function compareDraftBalance(fixedUpkeep, draftUpkeep, currentIncome, nextIncome) {
  if (!Number.isFinite(draftUpkeep) || draftUpkeep <= 0 || !Number.isFinite(fixedUpkeep) || fixedUpkeep < 0) return null;
  if (!Number.isFinite(currentIncome) || currentIncome < 0 || !Number.isFinite(nextIncome) || nextIncome < currentIncome) return null;
  const demand = fixedUpkeep + draftUpkeep;
  if (!Number.isFinite(demand)) return null;
  return { before: currentIncome - demand, after: nextIncome - demand };
}

/** Compare fixed-supply balances with a staged defense and one node upgrade. */
export function projectDraftNodeUpgrade({ fixedUpkeep, quote }, draftUpkeep) {
  return compareDraftBalance(fixedUpkeep, draftUpkeep, quote.currentIncome, quote.nextIncome);
}

/** Compare the same draft balance when one credit adds a node instead. */
export function projectDraftNodeAddition({ fixedUpkeep, income, incomeKnown, incomeCapped }, draftUpkeep) {
  if (!incomeKnown || incomeCapped) return null;
  return compareDraftBalance(fixedUpkeep, draftUpkeep, income, income + NEW_RESOURCE_NODE_OUTPUT);
}
