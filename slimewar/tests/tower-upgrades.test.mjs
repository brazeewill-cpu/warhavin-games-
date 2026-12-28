import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TOWER_TYPES, MAX_TOWER_LEVEL, createLevel, placeTower, quoteTowerUpgrade, upgradeTower,
  craftBarrierCharge, deployBarrierCharge, towerStats, sellTower, validateState, startWave,
  tick, setPhysicalCombat, setTargetPriority, previewTowerTarget,
} from '../src/engine.js';
import { encodeState, decodeState } from '../src/storage.js';
import { encodePortableSave, decodePortableSave } from '../src/portable.js';
import { restoreState } from '../src/validate.js';

function game() {
  const state=createLevel(2);
  state.coins=100000;
  return state;
}
function build(state,type,x,y){
  const result=placeTower(state,type,x,y);
  assert.ok(result.ok,result.reason);
  return result.tower;
}
function maximize(state,tower){
  for(let i=0;i<10;i++)assert.ok(upgradeTower(state,tower.id).ok);
  return tower;
}

test('all 11 defense types accept ten separately priced upgrades and survive both save formats',()=>{
  const state=game();
  assert.equal(MAX_TOWER_LEVEL,11);
  let x=20;
  for(const type of Object.keys(TOWER_TYPES))if(type!=='ward')build(state,type,x++,20);
  const forge=state.towers.find(t=>t.type==='foundry');
  assert.ok(craftBarrierCharge(state,forge.id,100).ok);
  assert.ok(deployBarrierCharge(state,forge.id,x,20).ok);
  assert.equal(state.towers.length,11);
  const squad=structuredClone(state.soldiers);
  for(const t of state.towers){
    const opening=t.maxHp;
    for(let level=1;level<=10;level++){
      const q=quoteTowerUpgrade(state,t.id);
      assert.equal(q.level,level);
      assert.equal(q.nextLevel,level+1);
      assert.equal(q.cost,Math.round(TOWER_TYPES[t.type].cost*(.7+level*.35)));
      const before=towerStats(t), spent=t.spent, bank=state.coins;
      t.hp=1;
      state.coins=q.cost-1;
      assert.equal(upgradeTower(state,t.id).ok,false);
      assert.deepEqual([t.hp,t.spent,t.level,state.coins],[1,spent,level,q.cost-1]);
      state.coins=bank;
      assert.ok(upgradeTower(state,t.id).ok);
      assert.equal(state.coins,bank-q.cost);
      assert.equal(t.spent,spent+q.cost);
      assert.equal(t.maxHp,opening+35*level);
      assert.equal(t.hp,t.maxHp);
      const after=towerStats(t);
      assert.notDeepEqual(after,before);
      if(after.interval)assert.ok(after.interval>0 && after.interval<before.interval);
      if(after.armor)assert.equal(after.armor,4*level);
    }
    const bank=state.coins;
    assert.equal(quoteTowerUpgrade(state,t.id).ok,false);
    assert.equal(upgradeTower(state,t.id).ok,false);
    assert.equal(state.coins,bank);
    assert.equal(t.level,11);
  }
  assert.equal(forge.charges,99);
  assert.equal(forge.maxCharges,100);
  assert.deepEqual(state.soldiers,squad);
  assert.equal(squad.length,5);
  const local=restoreState(decodeState(encodeState(state)));
  const portable=decodePortableSave(encodePortableSave(state)).state;
  for(const restored of [local,portable]){
    assert.deepEqual(restored.towers,state.towers);
    assert.deepEqual(restored.soldiers,squad);
  }
  for(const t of local.towers.slice())assert.equal(sellTower(local,t.id).refund,Math.floor(t.spent*.6));
  state.towers[0].level=12;
  assert.equal(validateState(state),false);
});

test('max relay reaches across support buckets and max mender repairs at extended range',()=>{
  const s=game();
  const bolt=build(s,'bolt',9,20);
  maximize(s,build(s,'relay',16,20));
  maximize(s,build(s,'medic',9,27));
  bolt.cooldown=1;bolt.hp=1;
  assert.ok(startWave(s).ok);
  tick(s,.1);
  assert.ok(Math.abs(bolt.cooldown-.785)<1e-8);
  assert.equal(bolt.hp,bolt.maxHp);
});

test('level 11 ballistic shots preserve preview, flight and impact through reload',()=>{
  const s=game();
  assert.ok(setPhysicalCombat(s,true).ok);
  const bolt=maximize(s,build(s,'bolt',14,0));
  assert.ok(setTargetPriority(s,bolt.id,'source').ok);
  const preview=previewTowerTarget(s,bolt.id);
  assert.equal(preview.range,7.05);
  assert.equal(preview.primaryDamage,143);
  assert.ok(startWave(s).ok);
  tick(s,.1);
  assert.equal(s.physics.shots[0].level,11);
  const loaded=decodePortableSave(encodePortableSave(s)).state;
  tick(loaded,preview.trajectory.seconds);
  assert.equal(loaded.flood.hp,s.flood.hp-143);
});

test('armor reduces actual contact damage by 40 percent for each utility defense',()=>{
  for(const type of ['foundry','terraform','barrier','ward']){
    const s=game();
    const t=type==='ward'?build(s,'foundry',21,20):build(s,type,20,20);
    if(type==='ward')assert.ok(craftBarrierCharge(s,t.id).ok);
    const target=type==='ward'?deployBarrierCharge(s,t.id,20,20).tower:t;
    maximize(s,target);
    const tile=s.tiles[20*s.width+20];
    Object.assign(tile,{slime:100,maxSlime:100});
    s.flood.depths[20*s.width+20]=100;
    assert.ok(startWave(s).ok);
    tick(s,.1);
    const wear=(type==='ward'||type==='barrier'?8:13)*s.damageScale*.1*.6;
    assert.ok(Math.abs(target.maxHp-target.hp-wear)<1e-7,type);
  }
});

test('a fully upgraded Storm coil chains to thirteen separate targets',()=>{
  const s=game();
  maximize(s,build(s,'arc',20,20));
  Object.assign(s.cheats,{enabled:true,freezeFlood:true});
  for(let i=1;i<=14;i++){
    const t=s.tiles[20*s.width+20+i];
    Object.assign(t,{terrain:'grass',slime:1000,maxSlime:1000});
    s.flood.depths[t.y*s.width+t.x]=100;
  }
  assert.ok(startWave(s).ok);
  tick(s,.1);
  const hits=s.events.filter(e=>e.type==='shot'&&e.towerType==='arc');
  assert.equal(hits.length,13);
  assert.equal(new Set(hits.map(e=>e.x)).size,13);
});

test('maximum barracks retain the five soldiers and fire on a positive 0.40 second interval',()=>{
  const s=game();
  maximize(s,build(s,'barracks',20,20));
  Object.assign(s.cheats,{enabled:true,freezeFlood:true});
  const i=20*s.width+21;
  Object.assign(s.tiles[i],{terrain:'grass',slime:1000,maxSlime:1000});
  s.flood.depths[i]=100;
  assert.ok(startWave(s).ok);
  tick(s,.05);
  assert.equal(s.soldiers[0].attackCooldown,.4);
  assert.equal(s.tiles[i].slime,986);
  assert.equal(s.soldiers.length,5);
});
