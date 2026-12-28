import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TOWER_TYPES, createLevel, placeTower, quoteTowerUpgrade, upgradeTower, sellTower, startWave, tick,
  craftBarrierCharge, deployBarrierCharge, previewBarrierDeployment, quoteBarrierCharge, quoteTerrainEdit, applyTerrainEdit,
  addResourceNode, upgradeResourceNode, getCoverage, getPulseCooldown, previewPulse, usePurge,
  validateState,
} from '../src/engine.js';
import { decodeState, encodeState } from '../src/storage.js';
import { restoreState } from '../src/validate.js';

const cell = (state, x, y) => state.tiles[y * state.width + x];
const copy = state => JSON.parse(JSON.stringify(state));
const rich = level => { const state = createLevel(level); state.coins = 100000; return state; };
const quiet = state => { state.cheats.enabled = true; state.cheats.freezeFlood = true; return state; };
const terrain = () => {
  const state = rich(2);
  const placed = placeTower(state, 'terraform', 5, 5);
  assert.equal(placed.ok, true);
  return { state, tower: placed.tower || state.towers.at(-1) };
};

test('all 100 new levels have exactly 20,000 indexed tiles and the specified starting heights', () => {
  for (let level = 1; level <= 100; level++) {
    const state = createLevel(level);
    assert.equal(state.width, 200); assert.equal(state.height, 100); assert.equal(state.tiles.length, 20000);
    assert.ok(state.tiles.every((tile, index) => tile.x === index % 200 && tile.y === Math.floor(index / 200)
      && Number.isFinite(tile.elevation) && tile.elevation >= -1000 && tile.elevation <= 1000));
    assert.equal(cell(state, state.core.x, state.core.y).elevation, 100);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (dx || dy) assert.equal(cell(state, state.core.x + dx, state.core.y + dy).elevation, 0);
    }
    assert.equal(state.core.hp, 1000); assert.equal(state.flood.hp, 1000);
    assert.equal(state.objective.holdRequired, 30 + 5 * (level - 1));
    assert.equal(state.objective.type, level % 2 ? 'capture' : 'destroy');
  }
});

test('construction validates integer coordinates, clear ground and resources before charging', () => {
  const state = createLevel(2);
  for (const [type, x, y] of [['bolt', -1, 5], ['bolt', 5.5, 5], ['missing', 5, 5], ['bolt', state.core.x, state.core.y], ['bolt', state.flood.x, state.flood.y]]) {
    const before = JSON.stringify(state);
    assert.equal(placeTower(state, type, x, y).ok, false);
    assert.equal(JSON.stringify(state), before);
  }
  assert.equal(placeTower(state, 'bolt', 5, 5).ok, true);
  assert.equal(state.coins, 30); assert.equal(state.towers.length, 1);
  assert.equal(placeTower(state, 'bolt', 5, 5).ok, false);
  assert.equal(placeTower(state, 'mortar', 6, 5).ok, false);
  assert.equal(state.coins, 30);
});

test('new levels retain ten resource nodes and production only advances in active simulation', () => {
  const state = createLevel(2);
  assert.equal(state.resourceNodes.length, 10);
  assert.ok(state.resourceNodes.every(node => node.output === 10));
  tick(state, 5); assert.equal(state.coins, 100); assert.equal(state.elapsed, 0);
  quiet(state); assert.equal(startWave(state).ok, true); tick(state, 5);
  assert.ok(Math.abs(state.coins - 600) < 1e-6); assert.ok(Math.abs(state.elapsed - 5) < 1e-6);
});

test('a resource credit either adds a node or upgrades one output by exactly twenty percent', () => {
  const state = createLevel(2);
  assert.equal(addResourceNode(state).ok, false);
  state.defeatCredits = 2;
  assert.equal(upgradeResourceNode(state, state.resourceNodes[0].id).ok, true);
  assert.equal(state.resourceNodes[0].output, 12);
  assert.equal(addResourceNode(state).ok, true);
  assert.equal(state.resourceNodes.length, 11); assert.equal(state.resourceNodes.at(-1).output, 10);
  assert.equal(state.defeatCredits, 0);
});

test('ten cleared Flood cells earn one node credit without adding a per-kill coin payout', () => {
  const state = quiet(rich(2));
  for (const tile of state.tiles) tile.slime = 0;
  placeTower(state, 'bolt', 5, 5);
  for (const [x, y] of [[4,3],[5,3],[6,3],[7,3],[3,4],[4,4],[5,4],[6,4],[7,4],[3,5]]) {
    Object.assign(cell(state, x, y), { terrain: 'grass', slime: 1, maxSlime: 1 });
  }
  const before = state.coins; startWave(state); tick(state, 10);
  assert.equal(state.defeatCredits, 1);
  assert.ok(Math.abs(state.coins - before - 1000) < 1e-6);
});

test('Flood expands by one orthogonal tile only when its 500-point budget is available', () => {
  const state = createLevel(2); state.cheats.enabled = true; state.cheats.invincible = true;
  state.flood.baseGeneration = 0; startWave(state);
  const previous = new Set(state.tiles.filter(tile => tile.slime > 0).map(tile => `${tile.x},${tile.y}`));
  state.flood.expansionPoints = 499; tick(state, .1);
  assert.equal(state.tiles.filter(tile => tile.slime > 0).length, previous.size);
  state.flood.expansionPoints = 500; tick(state, .1);
  const newTiles = state.tiles.filter(tile => tile.slime > 0 && !previous.has(`${tile.x},${tile.y}`));
  assert.equal(newTiles.length, 1);
  const tile = newTiles[0];
  assert.ok([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => previous.has(`${tile.x + dx},${tile.y + dy}`)));
  assert.ok(state.flood.expansionPoints < 1e-6);
});

test('Flood growth adds 0.1, then 0.2, then 0.3 at fifteen-second active intervals', () => {
  const state = createLevel(2); state.flood.baseGeneration = 0;
  startWave(state); tick(state, 15);
  assert.ok(Math.abs(state.flood.growthMultiplier - 1.1) < 1e-6);
  tick(state, 15); assert.ok(Math.abs(state.flood.growthMultiplier - 1.3) < 1e-6);
  tick(state, 15); assert.ok(Math.abs(state.flood.growthMultiplier - 1.6) < 1e-6);
  assert.equal(state.phase, 'wave', 'automatic assaults do not impose a survival victory');
});

test('a barracks has exactly 25 fixed-health soldiers with five-second initial deployment intervals', () => {
  const state = quiet(rich(2)); placeTower(state, 'barracks', 5, 5);
  assert.equal(state.soldiers.length, 25);
  assert.ok(state.soldiers.every(soldier => soldier.hp === 100 && soldier.maxHp === 100));
  assert.equal(state.soldiers.filter(soldier => soldier.alive).length, 1);
  startWave(state);
  tick(state, 4.9); assert.equal(state.soldiers.filter(soldier => soldier.alive).length, 1);
  tick(state, .1); assert.equal(state.soldiers.filter(soldier => soldier.alive).length, 2);
  tick(state, 15); assert.equal(state.soldiers.filter(soldier => soldier.alive).length, 5);
  tick(state, 99.9); assert.equal(state.soldiers.filter(soldier => soldier.alive).length, 24);
  tick(state, .1); assert.ok(state.soldiers.every(soldier => soldier.alive));
});

test('soldier death respawns use independent one-hundred-second timers and keep their slots', () => {
  const state = quiet(rich(2)); placeTower(state, 'barracks', 5, 5); startWave(state); tick(state, 20);
  const first = state.soldiers[0], second = state.soldiers[1];
  Object.assign(first, { alive: false, deployed: true, hp: 0, respawnRemaining: 100 });
  Object.assign(second, { alive: false, deployed: true, hp: 0, respawnRemaining: 57 });
  const ids = state.soldiers.map(soldier => soldier.id);
  tick(state, 57); assert.equal(state.soldiers.find(soldier => soldier.id === first.id).alive, false); assert.equal(state.soldiers.find(soldier => soldier.id === second.id).alive, true);
  tick(state, 43); assert.equal(state.soldiers.find(soldier => soldier.id === first.id).alive, true);
  assert.deepEqual(state.soldiers.map(soldier => soldier.id), ids);
  assert.equal(state.soldiers.find(soldier => soldier.id === first.id).hp, 100); assert.equal(state.soldiers.find(soldier => soldier.id === second.id).hp, 100);
});

test('barracks upgrades improve firing rate without increasing soldier health', () => {
  function damage(level) {
    const state = quiet(rich(2)); placeTower(state, 'barracks', 5, 5);
    const tower = state.towers[0];
    for (let index = 1; index < level; index++) assert.equal(upgradeTower(state, tower.id).ok, true);
    for (const tile of state.tiles) tile.slime = 0;
    Object.assign(cell(state, 6, 5), { slime: 10000, maxSlime: 10000 });
    for (const soldier of state.soldiers.slice(1)) Object.assign(soldier, { alive: false, deployed: true, respawnRemaining: 1000 });
    startWave(state); tick(state, 2.4);
    assert.ok(state.soldiers.every(soldier => soldier.maxHp === 100));
    return 10000 - cell(state, 6, 5).slime;
  }
  assert.ok(damage(3) > damage(1));
});

test('an earned whole-price barracks upgrade quote matches spending after compact restore', () => {
  const state = createLevel(1, 'campaign', 4);
  assert.equal(startWave(state).ok, true);
  tick(state, .6);
  const placed = placeTower(state, 'barracks', 5, 3);
  assert.equal(placed.ok, true);
  const { id } = placed.tower;
  assert.equal(state.coins, 0);
  for (let frame = 0; frame < 104; frame++) tick(state, .016);
  const expected = { cost: 168, level: 1, nextLevel: 2, currentMaxHp: 150, nextMaxHp: 185,
    currentAttackInterval: 1.2, nextAttackInterval: 1 };
  const before = copy(state);
  const short = quoteTowerUpgrade(state, id);
  assert.deepEqual(short, { ...expected, ok: false, affordable: false, reason: 'You need 168 resources.' });
  assert.deepEqual(upgradeTower(state, id), { ok: false, reason: short.reason });
  assert.deepEqual(state, before);

  tick(state, .016);
  assert.ok(state.coins < 168 && 168 - state.coins < 1e-8);
  const snapshot = encodeState(state);
  assert.equal(snapshot.encoding, 'tile-runs-v1');
  const restored = restoreState(decodeState(snapshot));
  assert.ok(restored);
  assert.equal(restored.coins, state.coins);
  const restoredBefore = copy(restored);
  const quote = quoteTowerUpgrade(restored, id);
  assert.deepEqual(quote, { ...expected, ok: true, affordable: true });
  assert.deepEqual(restored, restoredBefore);
  const result = upgradeTower(restored, id);
  assert.equal(result.ok, true);
  assert.equal(result.tower.level, quote.nextLevel);
  assert.equal(result.tower.hp, quote.nextMaxHp);
  assert.equal(result.tower.maxHp, quote.nextMaxHp);
  assert.equal(result.tower.spent, placed.tower.spent + quote.cost);
  assert.equal(restored.coins, 0);
  assert.equal(quote.level, 1);
  const upgraded = copy(restored);
  assert.deepEqual(upgradeTower(restored, id), { ok: false, reason: 'You need 224 resources.' });
  assert.deepEqual(restored, upgraded);
});

test('a barracks quote matches the live attack interval and upgrades preserve all 25 soldier records', () => {
  const state = quiet(rich(2));
  const placed = placeTower(state, 'barracks', 5, 5);
  assert.equal(placed.ok, true);
  const { tower } = placed;
  assert.equal(startWave(state).ok, true);
  tick(state, 12);
  const [first, second, shooter, fourth, fifth] = state.soldiers;
  assert.deepEqual(state.soldiers.map(soldier => soldier.alive), [true, true, true, ...Array(22).fill(false)]);
  Object.assign(first, { alive: false, hp: 0, respawnRemaining: 100 });
  Object.assign(second, { alive: false, hp: 0, respawnRemaining: 57 });
  assert.ok(fourth.deploymentRemaining > 0 && fifth.deploymentRemaining > fourth.deploymentRemaining);
  shooter.hp = 63;
  tower.hp = 62;
  const squad = copy(state.soldiers);

  const quote = quoteTowerUpgrade(state, tower.id);
  assert.equal(upgradeTower(state, tower.id).ok, true);
  assert.deepEqual(state.soldiers, squad);
  assert.ok(state.soldiers.every(soldier => soldier.maxHp === 100));
  assert.equal(tower.hp, quote.nextMaxHp);
  const target = cell(state, 6, 5);
  Object.assign(target, { slime: 10000, maxSlime: 10000 });
  tick(state, .05);
  assert.equal(target.slime, 9986);
  assert.equal(shooter.attackCooldown, quote.nextAttackInterval);

  tower.hp = 0;
  assert.equal(validateState(state), true);
  const destroyed = copy(state);
  const refused = { ok: false, reason: 'Select a living defense.' };
  assert.deepEqual(quoteTowerUpgrade(state, tower.id), refused);
  assert.deepEqual(upgradeTower(state, tower.id), refused);
  assert.deepEqual(state, destroyed);
});

test('powered barriers start at 500 health and consume ten resources per active second', () => {
  const state = quiet(rich(2)); placeTower(state, 'barrier', 5, 5);
  const tower = state.towers[0]; assert.equal(tower.hp, 500); assert.equal(tower.maxHp, 500);
  const before = state.coins; startWave(state); tick(state, 1);
  assert.ok(Math.abs(state.coins - before - 90) < 1e-6);
  assert.equal(upgradeTower(state, tower.id).ok, true);
  assert.equal(tower.hp,535);
});

test('foundry charges cost fifty each, cap at one hundred, and deploy fixed-health prepaid wards', () => {
  const state = rich(2); placeTower(state, 'foundry', 5, 5); const foundry = state.towers[0];
  const before = state.coins; assert.equal(craftBarrierCharge(state, foundry.id, 100).ok, true);
  assert.equal(state.coins, before - 5000); assert.equal(foundry.charges, 100);
  const full = JSON.stringify(state); assert.equal(craftBarrierCharge(state, foundry.id, 1).ok, false); assert.equal(JSON.stringify(state), full);
  assert.equal(deployBarrierCharge(state, foundry.id, state.core.x, state.core.y).ok, false); assert.equal(foundry.charges, 100);
  assert.equal(deployBarrierCharge(state, foundry.id, 6, 5).ok, true);
  const ward = state.towers.at(-1); assert.equal(ward.type, 'ward'); assert.equal(ward.hp, 500); assert.equal(foundry.charges, 99);
  assert.equal(state.coins, before - 5000, 'deployment does not charge a second time');
});

test('ward deployment previews preserve stock and match a prepaid deployment after restore', () => {
  const state = createLevel(2);
  state.coins = 230;
  const foundry = placeTower(state, 'foundry', 5, 5).tower;
  assert.ok(foundry);
  assert.equal(craftBarrierCharge(state, foundry.id).charges, 1);
  assert.equal(state.coins, 0);
  const snapshot = encodeState(state);
  assert.equal(snapshot.encoding, 'tile-runs-v1');
  const restored = restoreState(decodeState(snapshot));
  assert.ok(restored);
  const before = structuredClone(restored);
  const rock = restored.tiles.find(tile => tile.terrain === 'rock');
  const wetGrass = restored.tiles.find(tile => tile.terrain === 'grass' && tile.slime > 0);
  assert.ok(rock && wetGrass);
  const blocked = [
    [NaN, 5, 'Choose a tile inside the map.'],
    [-1, 5, 'Choose a tile inside the map.'],
    [rock.x, rock.y, 'Choose clear grass outside the Flood.'],
    [wetGrass.x, wetGrass.y, 'Choose clear grass outside the Flood.'],
    [restored.core.x, restored.core.y, 'Keep the base and objective nodes clear.'],
    [5, 5, 'A tower already occupies that tile.'],
  ];
  for (const [x, y, reason] of blocked) {
    assert.deepEqual(previewBarrierDeployment(restored, foundry.id, x, y),
      { ok: false, x: Number.isInteger(x) ? x : null, y, reason, charges: 1, maxHp: 500 });
    assert.deepEqual(deployBarrierCharge(restored, foundry.id, x, y), { ok: false, reason });
  }
  const preview = previewBarrierDeployment(restored, foundry.id, 6, 5);
  assert.deepEqual(preview, { ok: true, x: 6, y: 5, reason: null, charges: 1, maxHp: 500 });
  assert.deepEqual(restored, before);

  const expectedWard = { id: restored.nextTowerId, type: 'ward', x: 6, y: 5, level: 1,
    hp: preview.maxHp, maxHp: preview.maxHp, cooldown: 0, spent: 50, powered: true };
  assert.deepEqual(deployBarrierCharge(restored, foundry.id, 6, 5), { ok: true, tower: expectedWard });
  assert.equal(restored.coins, 0);
  assert.equal(restored.towers[0].charges, 0);
  const committed = restoreState(decodeState(encodeState(restored)));
  assert.ok(committed);
  assert.deepEqual(committed.towers.at(-1), expectedWard);
  assert.equal(committed.towers[0].charges, 0);
  assert.equal(committed.coins, 0);
});

test('ward deployment previews match denial precedence and exhausted identifiers', () => {
  const state = rich(2);
  const foundry = placeTower(state, 'foundry', 5, 5).tower;
  const needCharge = 'A foundry needs at least one stored charge.';
  function assertDenial(candidate, id, x, reason, charges) {
    const before = structuredClone(candidate);
    assert.deepEqual(previewBarrierDeployment(candidate, id, x, 5), { ok: false, x, y: 5, reason, charges, maxHp: 500 });
    assert.deepEqual(deployBarrierCharge(candidate, id, x, 5), { ok: false, reason });
    assert.deepEqual(candidate, before);
  }
  assertDenial(state, foundry.id, -1, needCharge, 0);
  assertDenial(state, foundry.id + 1, -1, needCharge, null);
  assert.equal(craftBarrierCharge(state, foundry.id).charges, 1);
  assertDenial({ ...state, phase: 'lost' }, foundry.id, -1, needCharge, 1);
  assertDenial({ ...state, towers: [{ ...foundry, hp: 0 }] }, foundry.id, -1, needCharge, null);
  const restricted = { ...state, mode: 'expedition', expedition: { allowedTowers: ['bolt'] } };
  assertDenial(restricted, foundry.id, -1, 'Foundry barriers are outside this expedition loadout.', 1);

  const snapshot = encodeState({ ...state, nextTowerId: Number.MAX_SAFE_INTEGER });
  const exhausted = restoreState(decodeState(snapshot));
  assert.ok(exhausted, 'an exhausted identifier counter is a valid record');
  assertDenial(exhausted, foundry.id, 5, 'A tower already occupies that tile.', 1);
  assertDenial(exhausted, foundry.id, 6, 'The defense identifier history is invalid or exhausted. Reload a valid checkpoint.', 1);
});

test('foundry quotes and crafting agree at an earned whole price after compact restore', () => {
  const state = createLevel(1, 'campaign', 4);
  assert.equal(startWave(state).ok, true);
  tick(state, .8);
  const placed = placeTower(state, 'foundry', 5, 3);
  assert.equal(placed.ok, true);
  const { id } = placed.tower;
  assert.equal(state.coins, 0);
  for (let cycle = 0; cycle < 9; cycle++) {
    for (const frame of [.014, .019, .017]) tick(state, frame);
  }
  tick(state, .014);
  tick(state, .019);
  const short = { ok: false, cost: 50, affordable: false, remainingSpace: 100, reason: 'You need 50 resources.' };
  const before = copy(state);
  assert.deepEqual(quoteBarrierCharge(state, id), short);
  assert.deepEqual(craftBarrierCharge(state, id), { ok: false, reason: short.reason });
  assert.deepEqual(state, before);

  tick(state, .017);
  assert.ok(state.coins < 50 && 50 - state.coins < 1e-8);
  const snapshot = encodeState(state);
  assert.equal(snapshot.encoding, 'tile-runs-v1');
  const restored = restoreState(decodeState(snapshot));
  assert.ok(restored);
  assert.equal(restored.coins, state.coins);
  const restoredBefore = copy(restored);
  const quote = quoteBarrierCharge(restored, id);
  assert.deepEqual(quote, { ok: true, cost: 50, affordable: true, remainingSpace: 100 });
  assert.deepEqual(restored, restoredBefore);
  const result = craftBarrierCharge(restored, id);
  assert.equal(result.ok, true);
  assert.equal(result.cost, quote.cost);
  assert.equal(result.charges, 1);
  assert.equal(restored.coins, 0);
  assert.equal(quote.remainingSpace, 100);
  assert.equal(craftBarrierCharge(restored, id).ok, false);
  const saved = restoreState(decodeState(encodeState(restored)));
  assert.equal(saved.coins, 0);
  assert.equal(saved.towers[0].charges, 1);
});

test('foundry quotes enforce whole batches and storage capacity before spending', () => {
  const state = rich(2);
  const { ok, tower } = placeTower(state, 'foundry', 5, 5);
  assert.equal(ok, true);
  assert.equal(craftBarrierCharge(state, tower.id, 89).ok, true);
  state.coins = 499.9999;
  const short = copy(state);
  const quote = quoteBarrierCharge(state, tower.id, 10);
  assert.deepEqual(quote, { ok: false, cost: 500, affordable: false, remainingSpace: 11, reason: 'You need 500 resources.' });
  assert.deepEqual(craftBarrierCharge(state, tower.id, 10), { ok: false, reason: quote.reason });
  assert.deepEqual(state, short);

  state.coins = 550;
  assert.deepEqual(quoteBarrierCharge(state, tower.id, 10), { ok: true, cost: 500, affordable: true, remainingSpace: 11 });
  assert.equal(craftBarrierCharge(state, tower.id, 10).charges, 99);
  assert.equal(state.coins, 50);
  const at99 = copy(state);
  const capacityError = 'Choose a whole batch within the 100-charge limit.';
  assert.deepEqual(quoteBarrierCharge(state, tower.id, 10), { ok: false, remainingSpace: 1, reason: capacityError });
  assert.deepEqual(craftBarrierCharge(state, tower.id, 10), { ok: false, reason: capacityError });
  assert.deepEqual(state, at99);
  assert.deepEqual(quoteBarrierCharge(state, tower.id), { ok: true, cost: 50, affordable: true, remainingSpace: 1 });
  assert.equal(craftBarrierCharge(state, tower.id).charges, 100);
  assert.equal(state.coins, 0);
  const at100 = copy(state);
  assert.deepEqual(quoteBarrierCharge(state, tower.id), { ok: false, remainingSpace: 0, reason: capacityError });
  assert.deepEqual(craftBarrierCharge(state, tower.id), { ok: false, reason: capacityError });
  assert.deepEqual(state, at100);
  assert.equal(validateState(state), true);
});

test('capture requires a continuous friendly hold, resets on contest, and wins after the required duration', () => {
  const state = quiet(rich(1)); for (const tile of state.tiles) tile.slime = 0;
  placeTower(state, 'bolt', 5, 5); startWave(state); tick(state, 29);
  assert.equal(state.phase, 'wave'); assert.ok(state.objective.holdTime > 28.9);
  cell(state, state.neutral.x, state.neutral.y).slime = 100; tick(state, .1);
  assert.equal(state.objective.holdTime, 0);
  cell(state, state.neutral.x, state.neutral.y).slime = 0; tick(state, 30);
  assert.equal(state.phase, 'won');
});

test('destroy objectives complete by damaging the 1,000-health central node', () => {
  const state = quiet(rich(2)); for (const tile of state.tiles) tile.slime = 0;
  state.flood.hp = 1; placeTower(state, 'bolt', 10, 0); startWave(state); tick(state, .1);
  assert.equal(state.flood.maxHp, 1000); assert.equal(state.phase, 'won');
});

test('home destruction and eighty-percent Flood coverage each end a level in defeat', () => {
  const home = createLevel(2); startWave(home); home.core.hp = 0; tick(home, .1);
  assert.equal(home.phase, 'lost');
  const overwhelmed = createLevel(2); startWave(overwhelmed);
  for (const tile of overwhelmed.tiles) if (tile.terrain === 'grass') tile.slime = tile.maxSlime;
  assert.ok(getCoverage(overwhelmed) >= 80); tick(overwhelmed, .1);
  assert.equal(overwhelmed.phase, 'lost');
});

function finalSourceShot(type = 'bolt') {
  const state = rich(2);
  for (const tile of state.tiles) { tile.terrain = 'grass'; tile.slime = 0; }
  state.flood.depths = {}; state.flood.baseGeneration = 0; state.flood.hp = 1;
  Object.assign(cell(state, state.flood.x, state.flood.y), { slime: 1, maxSlime: 1000 });
  state.flood.depths[state.flood.y * state.width + state.flood.x] = 100;
  assert.equal(placeTower(state, type, 11, 2).ok, true);
  assert.equal(startWave(state).ok, true);
  return state;
}

test('source victory is retained when later contact would otherwise destroy the home', () => {
  const state = finalSourceShot();
  state.core.hp = .1;
  Object.assign(cell(state, 5, 7), { slime: 1, maxSlime: 100 });
  state.flood.depths[7 * state.width + 5] = 200;
  assert.equal(validateState(state), true);
  tick(state, .1);
  assert.equal(state.phase, 'won'); assert.equal(state.winReason, 'source');
  assert.equal(state.flood.hp, 0); assert.equal(state.core.hp, .1);
  assert.equal(state.lossReason, undefined);
  const completed = copy(state); tick(state, 60); assert.deepEqual(state, completed);
});

test('source victory stops later upkeep, fire, soldiers and Flood timers in the same step', () => {
  const state = finalSourceShot();
  const wall = placeTower(state, 'barrier', 9, 5).tower; wall.powered = false;
  const later = placeTower(state, 'bolt', 15, 0).tower;
  assert.equal(placeTower(state, 'barracks', 5, 5).ok, true);
  state.soldiers[0].waypoint = { x: 6, y: 5 };
  Object.assign(cell(state, 16, 0), { slime: 100, maxSlime: 100, slow: 2 });
  state.flood.depths[16] = 100;
  state.elapsed = state.waveTime = 14.95;
  const coins = state.coins, soldiers = copy(state.soldiers), water = copy(state.flood.waterRemainder);
  assert.equal(validateState(state), true);
  tick(state, .1);
  assert.equal(state.phase, 'won');
  assert.ok(Math.abs(state.coins - coins - 10) < 1e-6, 'income before the winning hit remains, later upkeep does not run');
  assert.equal(wall.powered, false); assert.equal(later.cooldown, 0);
  assert.equal(cell(state, 16, 0).slime, 100); assert.equal(cell(state, 16, 0).slow, 2);
  assert.deepEqual(state.soldiers, soldiers);
  assert.equal(state.flood.growthStep, 0); assert.equal(state.flood.growthMultiplier, 1);
  assert.deepEqual(state.flood.waterRemainder, water);
  assert.equal(state.events.filter(event => event.type === 'shot').length, 1);
});

test('source victory stops remaining splash damage after the winning hit', () => {
  const state = finalSourceShot('frost');
  Object.assign(cell(state, 12, 0), { slime: 100, maxSlime: 100 });
  state.flood.depths[12] = 100;
  tick(state, .1);
  assert.equal(state.phase, 'won'); assert.equal(state.flood.hp, 0);
  assert.equal(cell(state, 12, 0).slime, 100);
  assert.equal(cell(state, 12, 0).slow, 0);
});

test('source victory from a soldier stops its later contact damage and other soldier updates', () => {
  const state = finalSourceShot();
  sellTower(state, state.towers[0].id);
  assert.equal(placeTower(state, 'barracks', 11, 2).ok, true);
  const soldier = state.soldiers[0];
  Object.assign(soldier, { x: 11, y: 1, cellX: 11, cellY: 1 });
  Object.assign(cell(state, 10, 1), { slime: 100, maxSlime: 100 });
  state.flood.depths[state.width + 10] = 100;
  const later = copy(state.soldiers.slice(1));
  tick(state, .1);
  assert.equal(state.phase, 'won'); assert.equal(state.flood.hp, 0);
  assert.equal(soldier.hp, 100);
  assert.deepEqual(state.soldiers.slice(1), later);
});

test('terrain changes preview exact aggregate cost and commit both directions at inclusive bounds', () => {
  const { state, tower } = terrain(); const positions = [{ x: 199, y: 99 }, { x: 199, y: 0 }];
  const before = state.coins; const quote = quoteTerrainEdit(state, tower.id, positions, -1000);
  assert.equal(quote.ok, true); assert.equal(quote.cost, 6000); assert.equal(state.coins, before);
  assert.equal(applyTerrainEdit(state, tower.id, positions, -1000, quote.transactionId).ok, true);
  assert.equal(cell(state, 199, 99).elevation, -1000); assert.equal(cell(state, 199, 0).elevation, -1000);
  assert.equal(state.coins, before - 6000);
  const up = quoteTerrainEdit(state, tower.id, positions, 2000);
  assert.equal(up.cost, 12000); assert.equal(applyTerrainEdit(state, tower.id, positions, 2000, up.transactionId).ok, true);
  assert.equal(cell(state, 199, 99).elevation, 1000);
});

test('terrain invalid input, insufficient funds and height bounds reject without any mutation', () => {
  const { state, tower } = terrain();
  for (const [positions, delta] of [[[], 10], [[{ x: -1, y: 0 }], 10], [[{ x: 1.5, y: 1 }], 10], [[{ x: 199, y: 99 }, { x: 199, y: 99 }], 10], [[{ x: 199, y: 99 }], 11], [[{ x: 199, y: 99 }], 1010]]) {
    const before = JSON.stringify(state);
    assert.equal(applyTerrainEdit(state, tower.id, positions, delta, `${tower.id}:1`).ok, false);
    assert.equal(JSON.stringify(state), before);
  }
  state.coins = 29; const before = JSON.stringify(state); const positions = [{ x: 199, y: 99 }];
  const quote = quoteTerrainEdit(state, tower.id, positions, 10); assert.equal(quote.affordable, false);
  assert.equal(applyTerrainEdit(state, tower.id, positions, 10, quote.transactionId).ok, false);
  assert.equal(JSON.stringify(state), before);
});

test('terrain confirmations are idempotent after save/load and stale IDs never charge again', () => {
  const { state, tower } = terrain(); const positions = [{ x: 199, y: 99 }];
  const first = quoteTerrainEdit(state, tower.id, positions, 10);
  assert.equal(applyTerrainEdit(state, tower.id, positions, 10, first.transactionId).ok, true);
  const restored = copy(state), after = JSON.stringify(restored);
  assert.equal(applyTerrainEdit(restored, tower.id, positions, 10, first.transactionId).replayed, true);
  assert.equal(JSON.stringify(restored), after);
  const second = quoteTerrainEdit(restored, tower.id, positions, 10); applyTerrainEdit(restored, tower.id, positions, 10, second.transactionId);
  const newer = JSON.stringify(restored);
  assert.equal(applyTerrainEdit(restored, tower.id, positions, 10, first.transactionId).ok, false);
  assert.equal(JSON.stringify(restored), newer);
});

test('fixed commands and JSON restoration produce the same deterministic next simulation', () => {
  const state = rich(2); placeTower(state, 'barracks', 5, 5); placeTower(state, 'bolt', 6, 5); startWave(state); tick(state, 3.7);
  const restored = copy(state); tick(state, 2.3); tick(restored, 2.3);
  assert.deepEqual(restored, state); assert.ok(Number.isFinite(getCoverage(state)));
  assert.equal(TOWER_TYPES.barrier.maxHp, 500);
  const towerId = state.towers[0].id; assert.equal(sellTower(state, towerId).ok, true);
  assert.ok(state.soldiers.every(soldier => soldier.towerId !== towerId));
});

test('Frost buys time by preventing a chilled cell from propagating until its slow expires', () => {
  const state = rich(2);
  state.flood.baseGeneration = 0; state.flood.expansionPoints = 500;
  state.tiles.forEach(tile => { tile.slime = 0; });
  const tower = placeTower(state, 'frost', 6, 5).tower;
  Object.assign(cell(state, 5, 5), { slime: 100, maxSlime: 100 });
  // This fixture injects a new Flood cell; physical volume is independent of HP.
  state.flood.depths = { [5 * state.width + 5]: 100 };
  startWave(state); tick(state, .1);
  assert.ok(cell(state, 5, 5).slow > 3);
  assert.equal(state.tiles.filter(tile => tile.slime > 0).length, 1);
  assert.equal(state.flood.expansionPoints, 500);
  sellTower(state, tower.id); tick(state, 4);
  assert.equal(state.tiles.filter(tile => tile.slime > 0).length, 2);
  assert.equal(state.flood.expansionPoints, 0);
});

test('terrain edits preflight read-only state and roll back unexpected event failures', () => {
  const { state, tower } = terrain(), points = [{ x: 6, y: 5 }, { x: 7, y: 5 }];
  let quote = quoteTerrainEdit(state, tower.id, points, 10);
  Object.freeze(cell(state, 7, 5));
  let before = JSON.stringify(state);
  assert.equal(applyTerrainEdit(state, tower.id, points, 10, quote.transactionId).ok, false);
  assert.equal(JSON.stringify(state), before);
  const next = terrain(); quote = quoteTerrainEdit(next.state, next.tower.id, points, 10);
  next.state.events.push = () => { throw new Error('simulated write failure'); };
  before = JSON.stringify(next.state);
  assert.equal(applyTerrainEdit(next.state, next.tower.id, points, 10, quote.transactionId).ok, false);
  assert.equal(JSON.stringify(next.state), before);
});


test('Nature pulse clears nearby territory without damaging the Flood node and enforces its cooldown',()=>{const state=rich(2);startWave(state);const hp=state.flood.hp;assert.equal(usePurge(state,state.flood.x,state.flood.y).ok,true);assert.equal(state.flood.hp,hp);assert.ok(state.purgeCooldown>0);assert.equal(usePurge(state,5,5).ok,false);});

test('Nature pulse preview copies the cast footprint and excludes the Flood core after restore', () => {
  const state = createLevel(1, 'tutorial', 4);
  const { x: sourceX, y: sourceY } = state.flood;
  const x = sourceX - 2, y = sourceY;
  const outside = cell(state, sourceX, sourceY + 1);
  outside.slime = outside.maxSlime = 30;
  assert.equal(startWave(state).ok, true);

  const before = structuredClone(state);
  const footprint = state.tiles.filter(tile => Math.hypot(tile.x - x, tile.y - y) <= 2.2
    && (tile.x !== sourceX || tile.y !== sourceY));
  const point = ({ x, y }) => ({ x, y });
  const expected = { x, y, radius: 2.2, tiles: footprint.map(point), affected: footprint.filter(tile => tile.slime > 0).map(point) };
  assert.ok(expected.affected.length > 0);
  const preview = previewPulse(state, x, y);
  assert.deepEqual(preview, expected);
  preview.tiles[0].x = -1;
  preview.affected[0].y = -1;
  assert.deepEqual(state, before);

  const restored = restoreState(decodeState(encodeState(state)));
  assert.ok(restored);
  assert.deepEqual(previewPulse(restored, x, y), expected);
  assert.deepEqual(usePurge(restored, x, y), { ok: true, affected: expected.affected.length, cleared: expected.affected.length });
  const changed = restored.tiles.filter((tile, index) => tile.slime !== before.tiles[index].slime).map(point);
  assert.deepEqual(changed, expected.affected);
  assert.equal(restored.flood.hp, before.flood.hp);
  assert.equal(cell(restored, sourceX, sourceY).slime, cell(before, sourceX, sourceY).slime);
  assert.equal(cell(restored, outside.x, outside.y).slime, outside.slime);
});

test('Nature pulse preview clips an empty map corner and skips tile reads for ineligible casts', () => {
  const state = createLevel(1, 'tutorial', 4);
  const x = state.width - 1, y = state.height - 1;
  const reads = [];
  state.tiles = new Proxy(state.tiles, {
    get(tiles, key) {
      if (typeof key === 'string' && /^\d+$/.test(key)) reads.push(Number(key));
      return Reflect.get(tiles, key);
    },
  });
  assert.equal(previewPulse(state, x, y), null);
  assert.equal(startWave(state).ok, true);
  reads.length = 0;
  for (const [column, row] of [[-1, y], [x, y + 1], [x - .5, y]]) {
    assert.equal(previewPulse(state, column, row), null);
  }
  state.purgeCooldown = 1;
  assert.equal(previewPulse(state, x, y), null);
  state.purgeCooldown = 0;
  state.phase = 'lost';
  assert.equal(previewPulse(state, x, y), null);
  state.phase = 'wave';
  state.defeatCredits = -1;
  assert.equal(previewPulse(state, x, y), null);
  state.defeatCredits = 0;
  assert.deepEqual(reads, []);

  assert.deepEqual(previewPulse(state, x, y), {
    x, y, radius: 2.2, affected: [],
    tiles: [{ x, y: y - 2 }, { x: x - 1, y: y - 1 }, { x, y: y - 1 }, { x: x - 2, y }, { x: x - 1, y }, { x, y }],
  });
  assert.ok(reads.length <= 9);
  assert.ok(reads.every(index => index % state.width >= x - 2 && Math.floor(index / state.width) >= y - 2));
  assert.deepEqual(usePurge(state, x, y), { ok: true, affected: 0, cleared: 0 }, 'an empty area is still a legal cast');
  assert.equal(getPulseCooldown(state), 25);
});

test('Nature pulse counts live hits separately from clears even with saturated totals', () => {
  const state = createLevel(2, 'campaign', 4);
  startWave(state);
  state.kills = state.cleared = Number.MAX_SAFE_INTEGER;
  cell(state, 199, 99).slime = cell(state, 199, 99).maxSlime = 1e9 + 1;
  cell(state, 198, 99).slime = cell(state, 198, 99).maxSlime = 1;
  assert.deepEqual(usePurge(state, 199, 99), { ok: true, affected: 2, cleared: 1 });
  assert.equal(cell(state, 199, 99).slime, 1);
  assert.equal(state.cleared, Number.MAX_SAFE_INTEGER);
});

test('Nature pulse recharges at exact wave rollover after mixed intervals and checkpoint restore', () => {
  const state = createLevel(2, 'campaign', 4);
  const { x, y, hp } = state.flood;
  assert.equal(startWave(state).ok, true);
  assert.equal(usePurge(state, x, y).ok, true);

  for (let pair = 0; pair < 250; pair++) {
    tick(state, .017);
    tick(state, .083);
  }
  assert.ok(Math.abs(state.elapsed - 25) < 1e-8);
  assert.equal(state.wave, 2);
  assert.equal(state.purgeCooldown, 0);

  const restored = restoreState(decodeState(encodeState(state)));
  assert.ok(restored);
  assert.equal(restored.purgeCooldown, 0);
  assert.equal(usePurge(restored, x, y).ok, true);
  assert.equal(restored.flood.hp, hp);

  const legacy = restoreState(decodeState(encodeState({ ...state, purgeCooldown: 1e-13 })));
  assert.ok(legacy);
  assert.equal(getPulseCooldown(legacy), 0);
  assert.equal(legacy.purgeCooldown, 1e-13);
  assert.equal(usePurge(legacy, x, y).ok, true);
  assert.equal(legacy.flood.hp, hp);

  restored.purgeCooldown = .01;
  assert.equal(getPulseCooldown(restored), .01);
  assert.equal(usePurge(restored, x, y).ok, false);
  assert.equal(restored.purgeCooldown, .01);
});
