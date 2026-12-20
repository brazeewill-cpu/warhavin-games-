/** Read-only, bounded snapshots for the defense roster. No simulation state is retained. */
import { TOWER_TYPES, getResourceIncome } from './engine.js';

const PAGE_SIZE = 64;
const TYPES = new Set(Object.keys(TOWER_TYPES));
const STATUSES = new Set(['all', 'damaged', 'unpowered', 'squads']);
const SORTS = new Set(['position', 'health', 'type']);
const emptySquad = () => ({ alive: 0, deploying: 0, respawning: 0, nextDeployment: null, nextRespawn: null });
const remaining = value => Math.max(0, value);
const firstTimer = (previous, next) => previous === null ? remaining(next) : Math.min(previous, remaining(next));
const positionOrder = (a, b) => a.y - b.y || a.x - b.x || a.id - b.id;
const lexical = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const copyRow = row => ({ ...row, squad: row.squad ? { ...row.squad } : null, rally: row.rally ? { ...row.rally } : null });

/** Capture one report from an already validated game, in O(towers + soldiers). */
export function createDefenseReport(state) {
  const squads = new Map();
  for (const tower of state.towers) if (tower.type === 'barracks' && !squads.has(tower.id)) squads.set(tower.id, emptySquad());
  let soldiersAlive = 0, soldiersWaiting = 0;
  for (const soldier of state.soldiers) {
    const squad = squads.get(soldier.towerId);
    if (!squad) continue;
    if (soldier.alive) { squad.alive++; soldiersAlive++; }
    else {
      soldiersWaiting++;
      if (soldier.deployed) {
        squad.respawning++;
        squad.nextRespawn = firstTimer(squad.nextRespawn, soldier.respawnRemaining);
      } else {
        squad.deploying++;
        squad.nextDeployment = firstTimer(squad.nextDeployment, soldier.deploymentRemaining);
      }
    }
  }
  let damagedCount = 0, unpoweredCount = 0, fixedUpkeep = 0;
  const rows = state.towers.map(tower => {
    const living = tower.hp > 0;
    const damaged = living && tower.hp < tower.maxHp;
    const definition = TOWER_TYPES[tower.type];
    const upkeep = living ? definition.upkeep ?? 0 : 0;
    const unpowered = upkeep > 0 && tower.powered === false;
    if (damaged) damagedCount++;
    if (unpowered) unpoweredCount++;
    fixedUpkeep += upkeep;
    return {
      id: tower.id, type: tower.type, name: definition.name,
      x: tower.x, y: tower.y, level: tower.level, hp: tower.hp, maxHp: tower.maxHp,
      damaged, unpowered, upkeep,
      squad: tower.type === 'barracks' ? { ...squads.get(tower.id) } : null,
      rally: tower.rallyTarget ? { x: tower.rallyTarget.x, y: tower.rallyTarget.y } : null,
    };
  });
  // Finite node outputs can still overflow their aggregate in imported data.
  // Saturation is explicit report metadata; it does not alter the game's bank.
  const rawIncome = getResourceIncome(state), incomeCapped = !Number.isFinite(rawIncome);
  const income = incomeCapped ? Number.MAX_VALUE : rawIncome;
  return {
    summary: {
      towerCount: rows.length, damagedCount, unpoweredCount, income, incomeCapped, fixedUpkeep,
      netBeforeRepairs: income - fixedUpkeep, soldiersAlive, soldiersWaiting,
      nextGrowthIn: Math.max(0, state.flood.nextGrowthAt - state.elapsed),
      nextGrowthIncrement: (state.flood.growthStep + 1) / 10,
    },
    rows,
  };
}

function matchesQuery(row, query) {
  const column = row.x + 1, line = row.y + 1;
  return `${row.name} ${row.type} #${row.id} ${row.id} ${column},${line} ${column}, ${line} column${column} column ${column} row${line} row ${line} column ${column}, row ${line}`.toLowerCase().includes(query);
}

/** Filter/sort a captured report without mutating it; at most 64 copied rows escape. */
export function filterDefenseRoster(report, options = {}) {
  const type = options.type === 'all' || TYPES.has(options.type) ? options.type : 'all';
  const status = STATUSES.has(options.status) ? options.status : 'all';
  const sort = SORTS.has(options.sort) ? options.sort : 'position';
  const query = String(options.query ?? '').slice(0, 64).trim().replace(/\s+/g, ' ').toLowerCase();
  const matching = report.rows.filter(row => (type === 'all' || row.type === type)
    && (status === 'all' || status === 'damaged' && row.damaged || status === 'unpowered' && row.unpowered || status === 'squads' && row.squad !== null)
    && (!query || matchesQuery(row, query)));
  matching.sort(sort === 'health'
    ? (a, b) => a.hp / a.maxHp - b.hp / b.maxHp || positionOrder(a, b)
    : sort === 'type' ? (a, b) => lexical(a.name, b.name) || positionOrder(a, b) : positionOrder);
  const total = matching.length, pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const requestedPage = Number.isFinite(options.page) ? Math.floor(options.page) : 0;
  const page = Math.max(0, Math.min(pages - 1, requestedPage));
  return { rows: matching.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map(copyRow), total, page, pages, pageSize: PAGE_SIZE };
}
