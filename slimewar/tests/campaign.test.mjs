import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { CAMPAIGN_REGIONS, getMission, missionTerrain, floodSeeds } from '../src/campaign.js';
import { createExpedition, createLevel, placeTower, quoteTowerPlacement, TOWER_TYPES, validateState } from '../src/engine.js';
import { createCustomExpedition } from '../src/expeditions.js';
import { FLOOD_WATER, getFloodDepth } from '../src/flood.js';
import { decodeState, encodeState } from '../src/storage.js';
import { restoreState } from '../src/validate.js';

const WIDTH=200,HEIGHT=100,index=(x,y)=>y*WIDTH+x;
function draw(level){
  const mission=getMission(level),tiles=new Array(WIDTH*HEIGHT);
  // A deterministic independent sampler exercises the content API without
  // borrowing simulation state or its RNG implementation.
  for(let y=0;y<HEIGHT;y++)for(let x=0;x<WIDTH;x++){
    const roll=((Math.imul(index(x,y)+1,1103515245)+Math.imul(level,12345))>>>0)/4294967296;
    tiles[index(x,y)]=missionTerrain(mission,x,y,roll);
  }
  return tiles;
}
function reaches(tiles,origin,destinations){
  const targets=new Set(destinations.map(p=>index(p.x,p.y)));
  const queue=[index(origin.x,origin.y)],seen=new Uint8Array(tiles.length);seen[queue[0]]=1;
  for(let cursor=0;cursor<queue.length&&targets.size;cursor++){
    const current=queue[cursor],x=current%WIDTH,y=Math.floor(current/WIDTH);targets.delete(current);
    for(const next of[x>0?current-1:-1,x+1<WIDTH?current+1:-1,y>0?current-WIDTH:-1,y+1<HEIGHT?current+WIDTH:-1]){
      if(next<0||seen[next]||tiles[next]!=='grass')continue;
      seen[next]=1;queue.push(next);
    }
  }
  return targets.size===0;
}

test('one hundred original mission profiles form ten immutable regions',()=>{
  assert.equal(CAMPAIGN_REGIONS.length,10);
  assert.equal(new Set(CAMPAIGN_REGIONS.map(r=>r.id)).size,10);
  assert.equal(new Set(CAMPAIGN_REGIONS.map(r=>r.layout)).size,10);
  const titles=new Set(),ids=new Set(),laterEncounters=new Set();
  for(let level=1;level<=100;level++){
    const mission=getMission(level);titles.add(mission.title);ids.add(mission.id);
    assert.equal(mission.level,level);assert.equal(mission.chapter,Math.floor((level-1)/10)+1);
    assert.equal(mission.regionId,CAMPAIGN_REGIONS[mission.chapter-1].id);
    assert.ok(mission.title.length>=5&&mission.briefing.length>=80);
    assert.equal(mission.neutral!==null,Boolean(level%2));
    assert.ok(Object.isFrozen(mission)&&Object.isFrozen(mission.home)&&Object.isFrozen(mission.route));
    assert.ok(mission.home.x>=2&&mission.home.x<WIDTH-2&&mission.home.y>=2&&mission.home.y<HEIGHT-2);
    for(const p of[mission.flood,...mission.route,...(mission.neutral?[mission.neutral]:[])]){
      assert.ok(Number.isInteger(p.x)&&Number.isInteger(p.y));
      assert.ok(p.x>=0&&p.x<WIDTH&&p.y>=0&&p.y<HEIGHT);
    }
    if(level>10)laterEncounters.add(JSON.stringify([mission.home,mission.flood,mission.orientation]));
  }
  assert.equal(titles.size,100);assert.equal(ids.size,100);assert.equal(laterEncounters.size,90);
  assert.equal(getMission(-10),getMission(1));assert.equal(getMission(1000),getMission(100));
  assert.equal(getMission('12.9'),getMission(12));
});

test('all mission maps keep ten clear seed cells and reachable source/objective routes',()=>{
  for(let level=1;level<=100;level++){
    const profile=getMission(level),tiles=draw(level),seeds=floodSeeds(profile);
    assert.equal(tiles.length,20000);assert.ok(tiles.every(t=>['grass','water','rock'].includes(t)));
    assert.equal(seeds.length,10);assert.equal(new Set(seeds.map(p=>index(p.x,p.y))).size,10);
    assert.equal(seeds.filter(p=>p.x===profile.flood.x&&p.y===profile.flood.y).length,1);
    for(const p of[profile.home,...seeds,...(profile.neutral?[profile.neutral]:[])]){
      assert.ok(p.x>=0&&p.x<WIDTH&&p.y>=0&&p.y<HEIGHT,`level${level} seed bounds`);
      assert.equal(tiles[index(p.x,p.y)],'grass',`level${level} protects encounter ground`);
    }
    // The home itself is +100 in simulation and cannot be a soldier shortcut.
    // Its adjacent clear ground must connect without crossing the home tile.
    tiles[index(profile.home.x,profile.home.y)]='rock';
    assert.ok(reaches(tiles,{x:profile.home.x+1,y:profile.home.y},[profile.flood,...(profile.neutral?[profile.neutral]:[])]),`level${level} connects required nodes without crossing the raised home`);
  }
});

test('the first ten missions preserve every original terrain rule and seed coordinate',()=>{
  for(let level=1;level<=10;level++){
    const profile=getMission(level);
    assert.deepEqual(profile.home,{x:5,y:8});assert.deepEqual(profile.flood,{x:11,y:0});
    assert.deepEqual(profile.neutral,level%2?{x:6,y:4}:null);
    const expectedSeeds=[];for(let y=0;y<4;y++)for(let x=8+y;x<12;x++)expectedSeeds.push({x,y});
    assert.deepEqual(floodSeeds(profile),expectedSeeds);
    for(let y=0;y<HEIGHT;y++)for(let x=0;x<WIDTH;x++)for(const roll of[0,.099999,.1,.219999,.22,.999999]){
      const protectedGround=Math.hypot(x-5,y-8)<=2||level%2&&Math.hypot(x-6,y-4)<=2||x>=8&&x<=11&&y<=3;
      const expected=!protectedGround&&x%2&&y%2&&roll<.22?roll<.1?'water':'rock':'grass';
      assert.equal(missionTerrain(profile,x,y,roll),expected);
    }
  }
});

test('later regions contain authored obstacles and deterministic distinct terrain',()=>{
  const hashes=new Set();
  for(let chapter=1;chapter<=10;chapter++){
    const level=(chapter-1)*10+1,map=draw(level),again=draw(level);
    assert.deepEqual(map,again);
    hashes.add(createHash('sha256').update(map.join(',')).digest('hex'));
    assert.ok(map.filter(t=>t!=='grass').length>100);
    const region=CAMPAIGN_REGIONS[chapter-1];
    for(const color of Object.values(region.colors)){
      assert.ok(Object.isFrozen(color));assert.equal(color.length,3);assert.ok(color.every(c=>Number.isInteger(c)&&c>=0&&c<=255));
    }
  }
  assert.equal(hashes.size,10);
});

test('content calls cannot mutate cached mission data and reject invalid map input',()=>{
  const mission=getMission(29),seeds=floodSeeds(mission),before=JSON.stringify(mission);
  seeds[0].x=-1;assert.equal(JSON.stringify(mission),before);
  assert.notEqual(floodSeeds(mission)[0].x,-1);
  assert.throws(()=>{mission.home.x=0;},TypeError);
  for(const [x,y,roll]of[[-1,0,.5],[200,0,.5],[0,100,.5],[.5,0,.5],[0,0,-1],[0,0,1],[0,0,NaN]])assert.throws(()=>missionTerrain(mission,x,y,roll),RangeError);
});

const squaredGap=(a,b)=>(a.x-b.x)**2+(a.y-b.y)**2;
const wetCells=state=>state.tiles.filter(tile=>tile.slime>0);
const originalWetCells=level=>floodSeeds(getMission(level)).map(({x,y})=>index(x,y)).sort((a,b)=>a-b);
function legalSourcePads(state,type){
  return state.tiles.filter(tile=>Math.hypot(tile.x-state.flood.x,tile.y-state.flood.y)<=TOWER_TYPES[type].range
    &&quoteTowerPlacement(state,type,tile.x,tile.y).ok);
}

test('early Destroy, Capture, tutorial and expeditions keep the original opening Flood wedge',()=>{
  const seed=0xffffffff;
  const states=[
    createLevel(2,'campaign',seed),createLevel(50,'replay',seed),createLevel(99,'campaign',seed),
    createLevel(100,'tutorial',seed),createExpedition('breach-last-grove',seed),
    createExpedition(createCustomExpedition({region:10,objective:'destroy'}),seed),
  ];
  for(const state of states){
    assert.deepEqual(wetCells(state).map(({x,y})=>index(x,y)),originalWetCells(state.level));
    assert.equal(state.flood.hp,1000);
    assert.ok(wetCells(state).every(tile=>getFloodDepth(state,tile)===FLOOD_WATER.initialDepth));
    assert.equal(validateState(state),true);
  }
  const capture=states[2];
  assert.equal(capture.objective.holdRequired,520);
  assert.equal(capture.tiles[index(capture.neutral.x,capture.neutral.y)].slime,0);
});

test('late Destroy openings reserve legal cannons and retain wider mortar positions across seeds',()=>{
  const seeds=[0,42,73491,0xffffffff];
  const cases=[[52,5,5],[62,5,5],[72,8,3],[82,8,3],[92,TOWER_TYPES.bolt.range**2,2],[100,TOWER_TYPES.bolt.range**2,2]];
  for(const [level,radiusSquared,minimum] of cases)for(const seed of seeds){
    const state=createLevel(level,'campaign',seed),baseline=createLevel(level,'tutorial',seed),where=`level ${level} seed ${seed}`;
    const wet=wetCells(state),original=originalWetCells(level),indices=new Set(wet.map(({x,y})=>index(x,y)));
    const extra=wet.filter(({x,y})=>baseline.tiles[index(x,y)].slime===0);
    assert.ok(extra.length>0,where);
    assert.ok(original.every(cell=>indices.has(cell)),where);
    assert.ok(extra.every(tile=>tile.terrain==='grass'&&squaredGap(tile,state.flood)<=radiusSquared
      &&tile.slime===26*state.difficultyScale&&getFloodDepth(state,tile)===FLOOD_WATER.initialDepth),where);
    assert.equal(state.randomState,baseline.randomState,where);
    assert.equal(state.flood.baseGeneration,baseline.flood.baseGeneration,where);
    assert.equal(state.flood.hp,1000,where);assert.equal(state.coins,100,where);
    const cannons=legalSourcePads(state,'bolt');
    assert.ok(cannons.length>=minimum&&cannons.length<legalSourcePads(baseline,'bolt').length,where);
    if(level>=92)assert.equal(cannons.length,2,where);
    assert.ok(legalSourcePads({...state,coins:TOWER_TYPES.mortar.cost},'mortar')
      .some(tile=>squaredGap(tile,state.flood)>TOWER_TYPES.bolt.range**2),where);
    assert.equal(validateState(state),true,where);
  }
});

test('screened replays match new campaign maps and old late checkpoints retain their original placements',()=>{
  const level=100,seed=42;
  const fresh=createLevel(level,'campaign',seed),replay=createLevel(level,'replay',seed);
  assert.deepEqual(replay,{...fresh,mode:'replay'});
  // Tutorial uses the exact original generator even on this late layout.
  const legacy={...createLevel(level,'tutorial',seed),mode:'campaign'};
  assert.deepEqual(wetCells(legacy).map(({x,y})=>index(x,y)),originalWetCells(level));
  assert.ok(legalSourcePads(legacy,'bolt').length>legalSourcePads(fresh,'bolt').length);
  for(const opening of [legacy,fresh]){
    const restored=restoreState(decodeState(encodeState(opening)));
    assert.deepEqual(restored,opening);
    const [site]=legalSourcePads(restored,'bolt');
    assert.equal(placeTower(restored,'bolt',site.x,site.y).ok,true);
    assert.equal(restored.coins,30);
    assert.equal(validateState(restored),true);
  }
});
