import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TOWER_TYPES, createLevel, placeTower, upgradeTower, sellTower, startWave, tick, validateState,
  setTargetPriority, setBarracksRally, previewTowerTarget,
} from '../src/engine.js';
import { encodeState, decodeState } from '../src/storage.js';

const cell=(state,x,y)=>state.tiles[y*state.width+x];
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,`${a} != ${b}`);
const copy=value=>JSON.parse(JSON.stringify(value));
function quiet(){
  const state=createLevel(2);state.coins=100000;
  for(const tile of state.tiles)Object.assign(tile,{terrain:'grass',slime:0,slow:0,elevation:0});
  cell(state,state.core.x,state.core.y).elevation=100;
  state.flood.hp=0;state.flood.baseGeneration=0;state.flood.depths={};
  for(const node of state.resourceNodes)node.output=0;
  Object.assign(state.cheats,{enabled:true,freezeFlood:true});
  return state;
}
function build(state,type,x,y){const result=placeTower(state,type,x,y);assert.equal(result.ok,true,result.reason);return result.tower;}
function wet(state,x,y,hp=1000){Object.assign(cell(state,x,y),{slime:hp,maxSlime:hp});state.flood.depths[y*state.width+x]=100;}
function begin(state){assert.equal(startWave(state).ok,true);}

test('new regional levels retain exact campaign health, heights, timers and valid metadata',()=>{
  const homes=new Set(),regions=new Set();
  for(let level=1;level<=100;level++){
    const state=createLevel(level);assert.equal(validateState(state),true);
    assert.equal(state.mission.level,level);regions.add(state.mission.regionId);homes.add(`${state.core.x},${state.core.y}`);
    assert.equal(state.tiles.length,20000);assert.equal(state.core.hp,1000);assert.equal(state.flood.hp,1000);
    assert.equal(state.objective.holdRequired,30+5*(level-1));assert.equal(state.tiles.filter(t=>t.elevation!==0).length,1);
    assert.equal(cell(state,state.core.x,state.core.y).elevation,100);
  }
  assert.equal(regions.size,10);assert.ok(homes.size>=9);
});

test('Storm coil chains once through three distinct nearby cells with falling damage',()=>{
  const state=quiet(),tower=build(state,'arc',20,20);
  for(const x of[21,23,25,27,29])wet(state,x,20);
  begin(state);tick(state,.1);
  for(const[x,damage]of[[21,28],[23,18.2],[25,11.83],[27,0],[29,0]])close(cell(state,x,20).slime,1000-damage);
  const shots=state.events.filter(e=>e.type==='shot'&&e.towerType==='arc');assert.equal(shots.length,3);
  assert.deepEqual(shots.map(e=>[e.fromX,e.x]),[[tower.x,21],[21,23],[23,25]]);
});

test('upgraded Storm coil reaches five targets without revisiting and stops a disconnected chain',()=>{
  const state=quiet(),tower=build(state,'arc',20,20);
  upgradeTower(state,tower.id);upgradeTower(state,tower.id);
  for(const x of[21,23,25,27,29,32])wet(state,x,20,10000);
  begin(state);tick(state,.1);
  for(const[index,x]of[21,23,25,27,29].entries())close(cell(state,x,20).slime,10000-58.8*.65**index);
  assert.equal(cell(state,32,20).slime,10000);assert.equal(state.events.filter(e=>e.towerType==='arc'&&e.type==='shot').length,5);
  assert.equal(upgradeTower(state,tower.id).ok,true);
  assert.equal(tower.level,4);
});

test('a winning Storm chain stops at the source without later hits or contact',()=>{
  const state=quiet();state.flood.hp=1;wet(state,state.flood.x,state.flood.y,1);
  wet(state,12,0,100);const tower=build(state,'arc',11,2);setTargetPriority(state,tower.id,'source');
  state.core.hp=.1;wet(state,5,7,200);
  state.cheats.freezeFlood=false;begin(state);tick(state,.1);
  assert.equal(state.phase,'won');assert.equal(state.core.hp,.1);assert.equal(cell(state,12,0).slime,100);
  assert.equal(state.events.filter(e=>e.type==='shot'&&e.towerType==='arc').length,1);
});

test('target priorities select home pressure, strongest, weakest and an in-range source deterministically',()=>{
  for(const[priority,x]of[['home',21],['strongest',22],['weakest',23]]){
    const state=quiet(),tower=build(state,'bolt',20,20);
    wet(state,21,20,30);wet(state,22,20,100);wet(state,23,20,10);
    assert.equal(setTargetPriority(state,tower.id,priority).ok,true);begin(state);tick(state,.1);
    assert.equal(state.events.find(e=>e.type==='shot').x,x);
  }
  const state=quiet(),tower=build(state,'bolt',20,20);Object.assign(state.flood,{x:22,y:20,hp:500});
  wet(state,22,20,500);wet(state,21,20,1);setTargetPriority(state,tower.id,'source');begin(state);tick(state,.1);
  assert.equal(state.flood.hp,478);assert.equal(cell(state,21,20).slime,1);
});

test('invalid targeting and rally commands are atomic and ended levels reject changes',()=>{
  const state=quiet(),tower=build(state,'bolt',20,20),barracks=build(state,'barracks',24,20);
  for(const change of[()=>setTargetPriority(state,tower.id,'unsupported'),()=>setTargetPriority(state,barracks.id,'home'),()=>setBarracksRally(state,tower.id,{x:21,y:20}),()=>setBarracksRally(state,barracks.id,{x:24.5,y:20}),()=>setBarracksRally(state,barracks.id,{x:30,y:20})]){
    const before=copy(state);assert.equal(change().ok,false);assert.deepEqual(state,before);
  }
  state.phase='won';const before=copy(state);assert.equal(setTargetPriority(state,tower.id,'source').ok,false);assert.equal(setBarracksRally(state,barracks.id,null).ok,false);assert.deepEqual(state,before);
});

test('Mender station repairs only actual missing defender health and pays the exact healed amount',()=>{
  const state=quiet(),medic=build(state,'medic',20,20),bolt=build(state,'bolt',21,20),wall=build(state,'barrier',20,21),barracks=build(state,'barracks',22,20);
  medic.hp=100;bolt.hp=99;wall.hp=490;state.soldiers[0].hp=50;state.soldiers[1].hp=0;state.core.hp=900;
  const before=state.coins;begin(state);tick(state,.1);
  assert.equal(bolt.hp,100);assert.equal(wall.hp,500);assert.equal(state.soldiers[0].hp,68);
  assert.equal(medic.hp,100);assert.equal(state.core.hp,900);assert.equal(state.soldiers[1].alive,false);assert.equal(state.soldiers[1].hp,0);
  close(state.coins,before-11.6-.1*10); // Existing supplied wall upkeep is separate.
  assert.equal(state.events.filter(e=>e.type==='repair').length,3);
  assert.equal(state.soldiers.filter(s=>s.towerId===barracks.id).length,25);
});

test('Mender station never charges for full or unaffordable repairs',()=>{
  const state=quiet(),medic=build(state,'medic',20,20),bolt=build(state,'bolt',21,20);
  begin(state);const full=state.coins;tick(state,.1);assert.equal(state.coins,full);
  bolt.hp=50;medic.cooldown=0;state.coins=0;tick(state,.1);assert.equal(bolt.hp,50);assert.equal(state.coins,0);
  medic.cooldown=0;state.coins=7.2;tick(state,.1);assert.equal(bolt.hp,68);close(state.coins,0);
});

test('upgraded Mender pulse repairs five recipients within its expanded radius',()=>{
  const state=quiet(),medic=build(state,'medic',20,20);upgradeTower(state,medic.id);upgradeTower(state,medic.id);
  const walls=[[21,20],[20,21],[19,20],[20,19],[21,21],[19,19]].map(([x,y])=>{const t=build(state,'barrier',x,y);t.hp=100;return t;});
  begin(state);tick(state,.1);assert.equal(walls.filter(t=>t.hp===136).length,5);assert.equal(walls.filter(t=>t.hp===100).length,1);
  assert.equal(state.events.filter(e=>e.type==='repair').length,5);
});

test('Signal spires charge upkeep and apply only the strongest local attack-rate boost',()=>{
  const state=quiet(),bolt=build(state,'bolt',20,20),a=build(state,'relay',21,20),b=build(state,'relay',19,20);
  const barracks=build(state,'barracks',20,22);upgradeTower(state,b.id);upgradeTower(state,b.id);
  bolt.cooldown=1;state.soldiers[0].attackCooldown=1;const before=state.coins;begin(state);tick(state,.1);
  close(bolt.cooldown,.865);close(state.soldiers[0].attackCooldown,.865);close(state.coins,before-2.4);
  assert.equal(a.powered,true);assert.equal(b.powered,true);
  sellTower(state,a.id);sellTower(state,b.id);tick(state,.1);close(bolt.cooldown,.765);
  assert.equal(state.soldiers.filter(s=>s.towerId===barracks.id).length,25);
});

test('unfunded, destroyed and out-of-range relays provide no residual boost',()=>{
  const state=quiet(),bolt=build(state,'bolt',20,20),relay=build(state,'relay',21,20);
  bolt.cooldown=1;state.coins=0;begin(state);tick(state,.1);assert.equal(relay.powered,false);close(bolt.cooldown,.9);
  state.coins=100;relay.hp=0;tick(state,.1);assert.equal(relay.powered,false);close(bolt.cooldown,.8);
  state.coins=1000;const far=build(state,'relay',30,30);tick(state,.1);assert.equal(far.powered,true);close(bolt.cooldown,.7);
});

test('support buckets find nearby units and relays on bucket and world boundaries',()=>{
  const state=quiet(),bolt=build(state,'bolt',8,8),relay=build(state,'relay',7,8),medic=build(state,'medic',7,7);
  bolt.hp=80;bolt.cooldown=1;begin(state);tick(state,.1);assert.equal(relay.powered,true);close(bolt.cooldown,.885);assert.equal(bolt.hp,98);
  assert.ok(state.events.some(e=>e.type==='repair'&&e.x===8&&e.y===8));
  const edge=quiet(),edgeBolt=build(edge,'bolt',0,1);build(edge,'relay',0,2);edgeBolt.cooldown=1;begin(edge);tick(edge,.1);close(edgeBolt.cooldown,.885);
});

test('barracks rally follows reachable grass and waits at its goal without snapping',()=>{
  const state=quiet(),tower=build(state,'barracks',20,20),point={x:22,y:20};
  assert.equal(setBarracksRally(state,tower.id,point).ok,true);point.x=30;assert.equal(tower.rallyTarget.x,22);
  begin(state);tick(state,.2);assert.ok(state.soldiers[0].x>20&&state.soldiers[0].x<21);
  tick(state,2);assert.equal(state.soldiers[0].cellX,22);assert.equal(state.soldiers[0].cellY,20);assert.equal(state.soldiers[0].waypoint,null);
  assert.equal(setBarracksRally(state,tower.id,null).ok,true);assert.equal(tower.rallyTarget,null);
});

test('rally refuses cliffs and dynamic cliff edits preserve resumable movement',()=>{
  const state=quiet(),tower=build(state,'barracks',20,20);cell(state,21,20).elevation=100;
  const before=copy(state);assert.equal(setBarracksRally(state,tower.id,{x:21,y:20}).ok,false);assert.deepEqual(state,before);
  cell(state,21,20).elevation=0;setBarracksRally(state,tower.id,{x:21,y:20});begin(state);tick(state,.2);
  const x=state.soldiers[0].x;cell(state,21,20).elevation=100;tick(state,.1);
  assert.ok(state.soldiers[0].x<x);assert.ok(state.soldiers[0].x>=20);assert.equal(validateState(state),true);
});

test('new tactical fields and all three defenses survive compact saves; malformed optional fields reject',()=>{
  const state=quiet(),arc=build(state,'arc',20,20),barracks=build(state,'barracks',25,25);build(state,'medic',22,22);build(state,'relay',23,23);
  setTargetPriority(state,arc.id,'strongest');setBarracksRally(state,barracks.id,{x:26,y:25});
  const restored=decodeState(encodeState(state));assert.equal(validateState(restored),true);assert.deepEqual(restored,state);
  for(const mutate of[s=>{s.mission.chapter=11;},s=>{s.towers[0].targetPriority='bogus';},s=>{s.towers[1].rallyTarget={x:40,y:25};},s=>{s.towers[3].powered='yes';}]){
    const bad=copy(state);mutate(bad);assert.equal(validateState(bad),false);
  }
  delete restored.mission;for(const tower of restored.towers){delete tower.targetPriority;delete tower.rallyTarget;}
  assert.equal(validateState(restored),true);
});


test('priority ties and unavailable source targeting fall back to home pressure consistently',()=>{
  for(const priority of['home','strongest','weakest','source']){
    const state=quiet(),tower=build(state,'bolt',20,20);wet(state,21,20,100);wet(state,20,21,100);
    setTargetPriority(state,tower.id,priority);begin(state);tick(state,.1);
    const shot=state.events.find(e=>e.type==='shot');assert.deepEqual([shot.x,shot.y],[20,21]);
  }
});

test('target preview matches the first live shot for every priority without mutating the battle', () => {
  for (const [priority, x, health, kind] of [
    ['home', 21, 30, 'flood'],
    ['strongest', 22, 100, 'flood'],
    ['weakest', 23, 10, 'flood'],
    ['source', 22, 500, 'source'],
  ]) {
    const state = quiet(), tower = build(state, 'bolt', 20, 20);
    wet(state, 21, 20, 30);
    wet(state, 22, 20, 100);
    wet(state, 23, 20, 10);
    if (kind === 'source') {
      Object.assign(state.flood, { x, y: 20, hp: health });
      wet(state, x, 20, health);
    }
    assert.ok(setTargetPriority(state, tower.id, priority).ok);
    begin(state);
    const before = structuredClone(state);
    const preview = previewTowerTarget(state, tower.id);
    assert.deepEqual(preview, {
      priority,
      range: TOWER_TYPES.bolt.range,
      target: { x, y: 20, kind, health },
      fallback: null,
      primaryDamage: Math.min(health, TOWER_TYPES.bolt.damage),
    });
    assert.deepEqual(state, before, priority);

    tick(state, .1);
    const shot = state.events.find(event => event.type === 'shot');
    assert.deepEqual([shot.x, shot.y], [preview.target.x, preview.target.y], priority);
    assert.equal(preview.target.health, health, 'a preview keeps the health it saw before the shot');
  }
});

test('target preview uses upgraded range and preserves source fallback across compact restore', () => {
  const state = quiet(), tower = build(state, 'bolt', 20, 20);
  const source = { x: 23, y: 22 };
  Object.assign(state.flood, { ...source, hp: 500 });
  wet(state, source.x, source.y, 500);
  wet(state, 21, 20, 60);
  assert.ok(setTargetPriority(state, tower.id, 'source').ok);
  const first = previewTowerTarget(state, tower.id);
  assert.deepEqual(first.target, { x: 21, y: 20, kind: 'flood', health: 60 });
  assert.equal(first.fallback, 'source-out-of-range');
  assert.ok(upgradeTower(state, tower.id).ok);
  assert.equal(previewTowerTarget(state, tower.id).fallback, 'source-out-of-range');
  assert.ok(upgradeTower(state, tower.id).ok);

  const funded = previewTowerTarget(state, tower.id);
  close(funded.range, TOWER_TYPES.bolt.range + .8);
  assert.deepEqual(funded.target, { ...source, kind: 'source', health: 500 });
  assert.equal(funded.fallback, null);
  const snapshot = encodeState(state);
  assert.equal(snapshot.encoding, 'tile-runs-v1');
  const restored = decodeState(snapshot);
  assert.ok(validateState(restored));
  assert.deepEqual(previewTowerTarget(restored, tower.id), funded);
  begin(restored);
  tick(restored, .1);
  const shot = restored.events.find(event => event.type === 'shot');
  assert.deepEqual([shot.x, shot.y], [source.x, source.y]);

  restored.flood.hp = 0;
  cell(restored, source.x, source.y).slime = 0;
  delete restored.flood.depths[source.y * restored.width + source.x];
  const reloaded = decodeState(encodeState(restored));
  assert.ok(validateState(reloaded));
  const fallback = previewTowerTarget(reloaded, tower.id);
  assert.deepEqual(fallback.target, first.target);
  assert.equal(fallback.fallback, 'source-defeated');

  // Older checkpoints can still carry slime in the defeated source cell.
  wet(reloaded, source.x, source.y, 50);
  const legacy = decodeState(encodeState(reloaded));
  assert.ok(validateState(legacy));
  assert.deepEqual(previewTowerTarget(legacy, tower.id), {
    priority: 'source', range: funded.range,
    target: { ...source, kind: 'source', health: 0 }, fallback: null, primaryDamage: 0,
  });
});

test('target preview reads only the selected tower neighborhood and skips ineligible defenses', () => {
  const state = quiet(), tower = build(state, 'arc', 198, 98);
  const support = build(state, 'medic', 196, 97);
  assert.ok(upgradeTower(state, tower.id).ok);
  assert.ok(upgradeTower(state, tower.id).ok);
  begin(state);
  const tiles = state.tiles;
  let reads = 0;
  state.tiles = new Proxy(tiles, {
    get(target, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key)) {
        const index = Number(key), x = index % state.width, y = Math.floor(index / state.width);
        assert.ok(x >= 194 && x <= 199 && y >= 94 && y <= 99, `target preview read remote tile ${x},${y}`);
        reads++;
      }
      return Reflect.get(target, key, receiver);
    },
  });

  const empty = previewTowerTarget(state, tower.id);
  assert.deepEqual(empty, { priority: 'home', range: 4.4, target: null, fallback: null, primaryDamage: null });
  assert.ok(reads > 0 && reads <= 36, `${reads} indexed reads exceed the clipped neighborhood`);
  reads = 0;
  assert.equal(previewTowerTarget(state, support.id), null);
  assert.equal(previewTowerTarget(state, state.nextTowerId), null);
  tower.hp = 0;
  assert.equal(previewTowerTarget(state, tower.id), null);
  tower.hp = tower.maxHp;
  tower.level = 12;
  assert.equal(previewTowerTarget(state, tower.id), null);
  tower.level = 3;
  state.phase = 'lost';
  assert.equal(previewTowerTarget(state, tower.id), null);
  assert.equal(reads, 0);
});
