import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TOWER_TYPES, createLevel, createExpedition, placeTower, quoteTowerPlacement, suggestNearbyBuildSite,
  craftBarrierCharge, deployBarrierCharge, previewBarrierDeployment, startWave, tick, validateState,
} from '../src/engine.js';
import { createCustomExpedition } from '../src/expeditions.js';
import { decodeState, encodeState } from '../src/storage.js';
import { restoreState } from '../src/validate.js';

function rich(level = 2) {
  const state = createLevel(level); state.coins = 10000;
  for (let x = 20; x < 30; x++) Object.assign(state.tiles[20 * state.width + x], { terrain: 'grass', slime: 0, elevation: 0 });
  return state;
}
function equivalentFailure(state, type = 'bolt', x = 20, y = 20) {
  const before = structuredClone(state);
  const quote = quoteTowerPlacement(state, type, x, y);
  assert.equal(quote.ok, false); assert.deepEqual(state, before, 'quote is read-only');
  assert.deepEqual(placeTower(state, type, x, y), { ok: false, reason: quote.reason });
  assert.deepEqual(state, before, 'rejected commit is atomic');
  return quote;
}

test('all ten constructible defenses share read-only quote metadata and actual placement rules', () => {
  for (const [type, definition] of Object.entries(TOWER_TYPES).filter(([type]) => type !== 'ward')) {
    const state = rich(), before = structuredClone(state);
    const quote = quoteTowerPlacement(state, type, 20, 20);
    assert.deepEqual(quote, { ok: true, type, x: 20, y: 20, cost: definition.cost, range: definition.range, maxHp: definition.maxHp, affordable: true });
    assert.deepEqual(state, before);
    const result = placeTower(state, type, 20, 20);
    assert.equal(result.ok, true); assert.equal(result.tower.type, type);
    assert.equal(result.tower.hp, quote.maxHp); assert.equal(result.tower.spent, quote.cost);
    assert.equal(state.coins, before.coins - quote.cost); assert.equal(validateState(state), true);
  }
});

test('phase, type and coordinate failures preserve established placement messages', () => {
  const ended = rich(); ended.phase = 'won'; equivalentFailure(ended);
  for (const type of ['ward', 'missing', '__proto__', null]) equivalentFailure(rich(), type);
  const absent=rich(),before=structuredClone(absent),missing=quoteTowerPlacement(absent,undefined,20,20);
  assert.equal(missing.ok,false);assert.deepEqual(placeTower(absent,undefined,20,20),{ok:false,reason:missing.reason});assert.deepEqual(absent,before);
  for (const [x, y] of [[-1,20],[200,20],[20,-1],[20,100],[20.5,20],[NaN,20],[Infinity,20]]) equivalentFailure(rich(), 'bolt', x, y);
});

test('terrain, Flood, nodes and tower occupancy use the authoritative location checks', () => {
  for (const terrain of ['rock','water']) { const state = rich(); state.tiles[20*state.width+20].terrain=terrain;equivalentFailure(state); }
  const flooded=rich();flooded.tiles[20*flooded.width+20].slime=1;equivalentFailure(flooded);
  for (const key of ['core','flood','neutral']) {
    const state=rich(1),point=state[key];
    // Make the point clear so this isolates node reservation from the terrain/Flood rule.
    Object.assign(state.tiles[point.y*state.width+point.x],{terrain:'grass',slime:0});
    assert.match(equivalentFailure(state,'bolt',point.x,point.y).reason,/nodes clear/);
  }
  const occupied=rich();placeTower(occupied,'bolt',20,20);
  assert.match(equivalentFailure(occupied).reason,/occupies/);
});

test('unaffordable and identifier-exhausted quotes refuse commits without consuming anything', () => {
  const poor=rich();poor.coins=69;
  const quote=equivalentFailure(poor);assert.equal(quote.affordable,false);assert.equal(quote.cost,70);assert.equal(quote.range,3.05);assert.match(quote.reason,/70 resources/);
  for (const [type,key] of [['bolt','nextTowerId'],['barracks','nextSoldierId']]) {
    const state=rich();state[key]=Number.MAX_SAFE_INTEGER;
    assert.match(equivalentFailure(state,type).reason,/identifier history/);
  }
});

test('earned whole prices survive recovery and passive upkeep requires the exact balance', () => {
  const state = createLevel(1, 'campaign', 4);
  assert.equal(placeTower(state, 'bolt', 5, 3).ok, true);
  assert.equal(state.coins, 30);
  assert.equal(startWave(state).ok, true);
  for (let frame = 0; frame < 24; frame++) tick(state, 1 / 60);
  assert.ok(state.coins < 70 && 70 - state.coins < 1e-8);

  const restored = restoreState(decodeState(encodeState(state)));
  assert.ok(restored);
  assert.equal(restored.coins, state.coins);
  assert.equal(equivalentFailure({ ...restored, coins: 69.9999 }, 'bolt', 3, 2).affordable, false);
  const quote = quoteTowerPlacement(restored, 'bolt', 3, 2);
  assert.equal(quote.ok, true);
  assert.equal(quote.affordable, true);
  assert.equal(quote.cost, 70);
  assert.equal(placeTower(restored, 'bolt', 3, 2).ok, true);
  assert.equal(restored.coins, 0);
  assert.equal(restoreState(decodeState(encodeState(restored)))?.coins, 0);

  const upkeep = createLevel(1, 'campaign', 4);
  const barrier = placeTower(upkeep, 'barrier', 5, 3);
  assert.equal(barrier.ok, true);
  // Ten nodes together fund just under the barrier's one-point charge for this slice.
  for (const node of upkeep.resourceNodes) node.output = 1 - 5e-9;
  assert.equal(startWave(upkeep).ok, true);
  tick(upkeep, .1);
  assert.ok(upkeep.coins < 1 && 1 - upkeep.coins < 1e-8);
  assert.equal(barrier.tower.powered, false);
  assert.equal(validateState(upkeep), true);
});

test('expedition loadouts are checked before placement and ward construction stays foundry-only', () => {
  const profile=createCustomExpedition({region:1,objective:'destroy',allowedTowers:['bolt']});
  const state=createExpedition(profile,32);state.coins=10000;
  Object.assign(state.tiles[20*state.width+20],{terrain:'grass',slime:0});
  assert.equal(quoteTowerPlacement(state,'bolt',20,20).ok,true);
  assert.match(equivalentFailure(state,'relay').reason,/outside the expedition loadout/);
  assert.match(equivalentFailure(state,'ward').reason,/foundry charges/);
});

test('infinite-resource quoting never changes the bank or marks a practice run', () => {
  const state=createExpedition('breach-first-meadow',12);state.coins=0;
  Object.assign(state.cheats,{enabled:true,infiniteResources:true});
  Object.assign(state.tiles[20*state.width+20],{terrain:'grass',slime:0});
  const before=structuredClone(state),quote=quoteTowerPlacement(state,'bolt',20,20);
  assert.equal(quote.ok,true);assert.equal(quote.affordable,true);assert.equal(quote.cost,70);assert.deepEqual(state,before);
  assert.equal(placeTower(state,'bolt',20,20).ok,true);assert.equal(state.coins,1e9);assert.equal(state.usedCheats,true);
});

test('a stale successful quote cannot authorize a changed tile, bank, phase or loadout', () => {
  for (const change of [
    state=>{state.tiles[20*state.width+20].slime=20;},
    state=>{state.coins=0;},
    state=>{state.phase='lost';},
    state=>{placeTower(state,'barrier',20,20);},
  ]) {
    const state=rich(),quote=quoteTowerPlacement(state,'bolt',20,20);assert.equal(quote.ok,true);
    change(state);equivalentFailure(state);
  }
  const profile=createCustomExpedition({region:1,objective:'destroy',allowedTowers:['bolt','frost']});
  const state=createExpedition(profile);state.coins=10000;Object.assign(state.tiles[20*state.width+20],{terrain:'grass',slime:0});
  assert.equal(quoteTowerPlacement(state,'frost',20,20).ok,true);state.expedition.allowedTowers=['bolt'];equivalentFailure(state,'frost');
});

test('quote objects contain independent primitives and cannot discount or redirect a commit', () => {
  const state=rich(),quote=quoteTowerPlacement(state,'bolt',20,20);
  assert.ok(Object.values(quote).every(value=>value===null||typeof value!=='object'));
  quote.cost=0;quote.range=1000;quote.maxHp=1;quote.x=25;
  const result=placeTower(state,'bolt',20,20);assert.equal(result.ok,true);
  assert.equal(result.tower.x,20);assert.equal(result.tower.hp,100);assert.equal(result.tower.spent,70);assert.equal(state.coins,9930);
  const coordinate={x:20},type={type:'bolt'};
  const invalid=quoteTowerPlacement(state,type,coordinate,20);
  assert.equal(invalid.type,null);assert.equal(invalid.x,null);assert.equal(invalid.cost,null);assert.equal(invalid.range,0);
  assert.equal(quoteTowerPlacement(null,'bolt',20,20).ok,false);
});

function setBuildTerrain(state, x, y, terrain) {
  Object.assign(state.tiles[y * state.width + x], { terrain, slime: 0, elevation: 0 });
}

test('nearby build suggestions rank distance, row and column and return independent coordinates', () => {
  const state = rich();
  for (const [x, y] of [[20, 19], [19, 20], [21, 20], [20, 21], [20, 18], [19, 19], [21, 19]]) {
    setBuildTerrain(state, x, y, 'grass');
  }
  setBuildTerrain(state, 20, 20, 'rock');
  const before = structuredClone(state);
  const suggestion = suggestNearbyBuildSite(state, 'bolt', 20, 20);
  assert.deepEqual(suggestion, { x: 20, y: 19 });
  assert.equal(quoteTowerPlacement(state, 'bolt', suggestion.x, suggestion.y).ok, true);
  suggestion.x = 199;
  assert.deepEqual(state, before);
  assert.deepEqual(suggestNearbyBuildSite(state, 'bolt', 20, 20), { x: 20, y: 19 });

  setBuildTerrain(state, 20, 19, 'rock');
  assert.deepEqual(suggestNearbyBuildSite(state, 'bolt', 20, 20), { x: 19, y: 20 });
  for (const [x, y] of [[19, 20], [21, 20], [20, 21]]) setBuildTerrain(state, x, y, 'rock');
  assert.deepEqual(suggestNearbyBuildSite(state, 'bolt', 20, 20), { x: 20, y: 18 });
  setBuildTerrain(state, 20, 18, 'rock');
  assert.deepEqual(suggestNearbyBuildSite(state, 'bolt', 20, 20), { x: 19, y: 19 });

  setBuildTerrain(state, 20, 20, 'grass');
  assert.equal(suggestNearbyBuildSite(state, 'bolt', 20, 20), null);
  assert.equal(placeTower(state, 'bolt', 20, 20).ok, true);
  assert.deepEqual(suggestNearbyBuildSite(state, 'bolt', 20, 20), { x: 19, y: 19 });
});

test('nearby build suggestions clip the board and bound location probes', () => {
  const state = rich(), reads = [];
  let allocationReads = 0;
  const observed = {
    ...state,
    tiles: new Proxy(state.tiles, {
      get(tiles, key, receiver) {
        if (typeof key === 'string' && /^\d+$/.test(key)) reads.push(Number(key));
        return Reflect.get(tiles, key, receiver);
      },
    }),
    get nextTowerId() { allocationReads++; return state.nextTowerId; },
  };
  for (let y = 18; y <= 22; y++) {
    for (let x = 18; x <= 22; x++) {
      if (Math.abs(x - 20) + Math.abs(y - 20) <= 2) setBuildTerrain(state, x, y, 'rock');
    }
  }
  setBuildTerrain(state, 23, 20, 'grass');
  assert.equal(suggestNearbyBuildSite(observed, 'bolt', 20, 20), null);
  assert.equal(new Set(reads).size, 13);
  assert.equal(reads.length, 13);
  assert.ok(reads.every(index => Math.abs(index % state.width - 20) + Math.abs(Math.floor(index / state.width) - 20) <= 2));
  assert.ok(allocationReads <= 1);
  assert.equal(quoteTowerPlacement(state, 'bolt', 23, 20).ok, true);

  reads.length = 0;
  for (const [x, y] of [[0, 0], [1, 0], [0, 1], [2, 0], [1, 1], [0, 2]]) setBuildTerrain(state, x, y, 'rock');
  assert.equal(suggestNearbyBuildSite(observed, 'bolt', 0, 0), null);
  assert.deepEqual(reads, [0, 1, state.width, 2, state.width + 1, 2 * state.width]);

  reads.length = 0;
  assert.equal(suggestNearbyBuildSite(observed, 'bolt', -1, 0), null);
  assert.equal(suggestNearbyBuildSite(observed, 'bolt', 0.5, 0), null);
  assert.deepEqual(reads, []);
});

test('nearby build suggestions require live tower and ward commit prerequisites', () => {
  const state = rich();
  setBuildTerrain(state, 20, 20, 'water');
  setBuildTerrain(state, 20, 19, 'grass');
  state.coins = TOWER_TYPES.bolt.cost - 1;
  assert.equal(suggestNearbyBuildSite(state, 'bolt', 20, 20), null);
  state.coins++;
  assert.deepEqual(suggestNearbyBuildSite(state, 'bolt', 20, 20), { x: 20, y: 19 });
  assert.equal(suggestNearbyBuildSite(state, '__proto__', 20, 20), null);
  assert.equal(suggestNearbyBuildSite({ ...state, phase: 'lost' }, 'bolt', 20, 20), null);
  const profile = createCustomExpedition({ region: 1, objective: 'destroy', allowedTowers: ['bolt'] });
  const expedition = createExpedition(profile);
  setBuildTerrain(expedition, 20, 20, 'water');
  setBuildTerrain(expedition, 20, 19, 'grass');
  expedition.coins = TOWER_TYPES.relay.cost;
  assert.equal(suggestNearbyBuildSite(expedition, 'relay', 20, 20), null);
  assert.deepEqual(suggestNearbyBuildSite(expedition, 'bolt', 20, 20), { x: 20, y: 19 });
  state.coins = TOWER_TYPES.barracks.cost;
  assert.equal(suggestNearbyBuildSite({ ...state, nextSoldierId: Number.MAX_SAFE_INTEGER }, 'barracks', 20, 20), null);
  assert.equal(suggestNearbyBuildSite({ ...state, nextTowerId: Number.MAX_SAFE_INTEGER }, 'bolt', 20, 20), null);

  state.coins = TOWER_TYPES.foundry.cost + 50;
  const { ok, tower: foundry } = placeTower(state, 'foundry', 22, 20);
  assert.equal(ok, true);
  assert.equal(suggestNearbyBuildSite(state, 'ward', 20, 20, foundry.id), null);
  assert.equal(craftBarrierCharge(state, foundry.id).ok, true);
  assert.equal(state.coins, 0);
  assert.equal(suggestNearbyBuildSite(state, 'ward', 20, 20), null);
  assert.equal(suggestNearbyBuildSite(state, 'ward', 20, 20, foundry.id + 1), null);
  assert.equal(suggestNearbyBuildSite({ ...state, nextTowerId: Number.MAX_SAFE_INTEGER }, 'ward', 20, 20, foundry.id), null);
  assert.equal(suggestNearbyBuildSite({ ...state, towers: [{ ...foundry, hp: 0 }] }, 'ward', 20, 20, foundry.id), null);
  assert.equal(previewBarrierDeployment(state, foundry.id, 20, 20).ok, false);
  const before = structuredClone(state);
  const suggestion = suggestNearbyBuildSite(state, 'ward', 20, 20, foundry.id);
  assert.deepEqual(suggestion, { x: 20, y: 19 });
  const preview = previewBarrierDeployment(state, foundry.id, suggestion.x, suggestion.y);
  assert.equal(preview.ok, true);
  assert.deepEqual(state, before);
  const deployment = deployBarrierCharge(state, foundry.id, suggestion.x, suggestion.y);
  assert.equal(deployment.ok, true);
  assert.equal(deployment.tower.hp, preview.maxHp);
  assert.equal(foundry.charges, 0);
  assert.equal(state.coins, 0);
  assert.equal(validateState(state), true);
  assert.equal(suggestNearbyBuildSite(state, 'ward', 20, 20, foundry.id), null);
});
