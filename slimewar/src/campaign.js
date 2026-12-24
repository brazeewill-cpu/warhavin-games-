/** Original campaign regions. Pure deterministic content; no mutable game state. */
const WIDTH=200,HEIGHT=100;
const clampLevel=value=>Math.max(1,Math.min(100,Math.floor(Number(value)||1)));
const mod=(value,divisor)=>(value%divisor+divisor)%divisor;
const point=(x,y)=>Object.freeze({x,y});
const rotate=({x,y},turn)=>turn===1?{x:-y,y:x}:turn===2?{x:-x,y:-y}:turn===3?{x:y,y:-x}:{x,y};

const campaignLevel = value => Number.isInteger(value) && value >= 1 && value <= 100;

/** Campaign and replay destinations derive only from legal completed levels.
 * Replay navigation wraps through completed missions and excludes the current
 * mission. Invalid current levels start at the first completed mission.
 */
export function getCampaignContinuation(completed, currentLevel) {
  const finished = new Set(Array.isArray(completed) ? completed.filter(campaignLevel) : []);
  const replayLevels = [...finished].sort((a, b) => a - b);
  let next = 1;
  while (next <= 100 && finished.has(next)) next++;
  const current = campaignLevel(currentLevel) ? currentLevel : null;
  const nextReplayLevel = replayLevels.find(level => current === null || level > current)
    ?? replayLevels.find(level => level !== current) ?? null;
  return {
    completedCount: finished.size,
    allCompleted: next > 100,
    nextCampaignLevel: next <= 100 ? next : null,
    nextReplayLevel,
  };
}

/** Legacy saves may have no initial seed; never derive one from mutable RNG state. */
export function getKnownRunSeed(state) {
  const seed = state?.seed;
  return Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff ? seed : null;
}

/** Campaign permissions use completed levels and the first unfinished mission.
 * Preserve a loaded campaign/replay's current mission without letting tutorial
 * or expedition practice open a campaign level. Inputs are never modified.
 */
export function canPlayCampaignLevel(level, completed, currentRun = null) {
  if (!campaignLevel(level)) return false;
  const finished = new Set(Array.isArray(completed) ? completed.filter(campaignLevel) : []);
  if (finished.has(level)) return true;
  let next = 1;
  while (next <= 100 && finished.has(next)) next++;
  if (level === next) return true;
  return !!currentRun && ['campaign', 'replay'].includes(currentRun.mode) && currentRun.level === level;
}

const definitions=[
  ['first-meadow','First Meadow','meadow',5,8,
    'Learn to hold clear ground around the home. Open grass gives every defense room to work.',
    ['Dewline','First Watch','Orchard Signal','North Orchard','Briar Standard','Old Mill Approach','Meadow Lantern','The Long Watch','Green Horizon','Meadow Gate'],
    [[177,204,160],[93,156,175],[117,132,137]]],
  ['silverwater','Silverwater Crossings','canals',34,18,
    'Canal bands funnel ground movement through bridges. Protect the crossings before extending the line.',
    ['Silver Reach','Canal Mouth','Bridgekeeper','Split Current','Willow Crossing','Two Banks','Lockhouse Flag','Spillway Advance','The Last Footbridge','Silverwater Gate'],
    [[166,202,169],[82,157,180],[125,143,143]]],
  ['quarry-spine','Quarry Spine','quarry',72,22,
    'Stone seams divide the field into lanes. Use the cut passages to concentrate fire and keep soldiers moving.',
    ['Stonecut Trail','Quarry Face','Survey Standard','Narrow Cut','Slate Watch','Hammer Lane','Ridge Marker','Deep Quarry','The Stone Span','Quarry Gate'],
    [[176,194,158],[100,150,173],[132,132,143]]],
  ['reedfen','Reedfen Pools','pools',122,18,
    'Pools leave pockets of buildable ground. Keep a connected route through the wetland and cover exposed corners.',
    ['Reedlight','Fen Edge','Poolside Standard','Marsh Passage','Heron Watch','Stillwater Front','Reedbed Flag','Sinking Shore','The Dry Island','Reedfen Gate'],
    [[154,190,151],[88,151,146],[119,141,129]]],
  ['causeway','Sunken Causeway','causeway',176,24,
    'Broad water belts make the remaining causeways valuable. Layer defenses along the dry connections.',
    ['Dry Stone Road','Sunken Arch','Causeway Signal','Broken Span','Island Watch','Flooded Avenue','Roadside Standard','Distant Pier','The Narrow Road','Causeway Gate'],
    [[188,199,160],[100,165,178],[135,148,142]]],
  ['glass-dunes','Glass Dunes','dunes',178,66,
    'Rock crescents interrupt the open dunes. Cover their gaps and leave room for reinforcements to turn.',
    ['Amber Verge','Glassbank','Dune Standard','Windcut Gap','Sandglass Watch','Crescent Line','Amber Signal','Buried Road','The Open Gap','Glass Dunes Gate'],
    [[204,199,149],[116,168,175],[167,148,130]]],
  ['rootmaze','Rootmaze','groves',132,76,
    'Dense stone groves create alternating lanes. Guard the intersections instead of spreading defenses too thin.',
    ['Tangled Edge','Root Passage','Grove Standard','Crossroot','Moss Watch','Hidden Lane','Rootbound Flag','Branching Front','The Inner Grove','Rootmaze Gate'],
    [[151,183,145],[90,151,151],[115,136,115]]],
  ['cinder-reach','Cinder Reach','rifts',82,78,
    'Long rock rifts force detours around their ends. Hold the cleared breach and support towers on both sides.',
    ['Ash Verge','Cinder Cut','Ember Standard','Blackstone Front','Sootwatch','Rift Crossing','Ashen Flag','The Split Field','Last Ember','Cinder Gate'],
    [[179,186,145],[108,148,166],[143,125,121]]],
  ['frost-basin','Frost Basin','basin',38,72,
    'Water-filled basins surround the dry routes. Keep your firing line connected as pressure builds.',
    ['Pale Shore','Icewater Bend','Basin Standard','Whitebank','Winter Watch','The Cold Crossing','Snowlight Flag','Basin Rim','Last Thaw','Frost Basin Gate'],
    [[193,211,190],[125,175,195],[151,164,168]]],
  ['last-grove','Last Grove','citadel',102,48,
    'Concentric stone works frame the final approaches. Use the open gates and maintain overlapping fields of fire.',
    ['Outer Ring','First Rampart','Citadel Standard','Second Gate','Final Watch','Inner Ring','Last Standard','Core Approach','The Hundredth Dawn','Heart of the Grove'],
    [[165,196,157],[94,161,169],[129,147,132]]],
];

/** Region palette colors are optional rendering data, never simulation rules. */
export const CAMPAIGN_REGIONS=Object.freeze(definitions.map((entry,index)=>Object.freeze({
  id:entry[0],name:entry[1],chapter:index+1,layout:entry[2],briefing:entry[5],
  colors:Object.freeze({grass:Object.freeze(entry[7][0]),water:Object.freeze(entry[7][1]),rock:Object.freeze(entry[7][2])}),
})));
const jitter=[[0,0],[1,0],[0,1],[-1,0],[0,-1],[2,1],[-2,-1],[1,-2],[-1,2],[0,0]];
const profiles=Object.freeze(Array.from({length:100},(_,index)=>{
  const level=index+1,regionIndex=Math.floor(index/10),within=index%10,definition=definitions[regionIndex];
  const orientation=regionIndex===0?0:(regionIndex+within)%4;
  const home=regionIndex===0?point(5,8):point(definition[3]+jitter[within][0],definition[4]+jitter[within][1]);
  const at=(x,y)=>{const offset=rotate({x,y},orientation);return point(home.x+offset.x,home.y+offset.y);};
  const flood=at(6,-8),neutral=level%2?at(1,-4):null;
  const holdRequired=30+5*(level-1),objective=level%2?`Capture the neutral node and hold it continuously for ${holdRequired} active seconds.`:'Destroy the central Flood node.';
  return Object.freeze({
    id:`campaign-${String(level).padStart(3,'0')}`,level,chapter:regionIndex+1,
    regionId:definition[0],regionName:definition[1],layout:definition[2],
    title:definition[6][within],briefing:`${definition[5]} ${objective}`,
    home,flood,neutral,orientation,
    route:Object.freeze([at(0,0),at(0,-4),at(1,-4),at(6,-4),at(6,-8)]),
  });
}));

const assaultArmor=Object.freeze([
  Object.freeze({ damagePercent:50, until:9 }),
  Object.freeze({ damagePercent:40, until:10 }),
  Object.freeze({ damagePercent:30, until:10 }),
  Object.freeze({ damagePercent:20, until:12 }),
  Object.freeze({ damagePercent:10, until:25 }),
]);

/** Opening protection applies to new destroy missions in chapters six through ten. */
export function getAssaultArmorProfile(level) {
  if(!campaignLevel(level)||level<52||level%2!==0)return null;
  return assaultArmor[Math.floor((level-1)/10)-5];
}

/** The original campaign accepts/coerces levels into the inclusive 1–100 range. */
export function getMission(level=1){return profiles[clampLevel(level)-1];}

/** Exact original ten-cell wedge, rotated and translated for a regional mission. */
export function floodSeeds(profile){
  const seeds=[];
  for(let y=0;y<4;y++)for(let x=-3+y;x<=0;x++){
    const offset=rotate({x,y},profile.orientation);
    seeds.push({x:profile.flood.x+offset.x,y:profile.flood.y+offset.y});
  }
  return seeds;
}

function near(point,x,y,radius){return Math.hypot(x-point.x,y-point.y)<=radius;}
function onRoute(profile,x,y){
  for(let index=1;index<profile.route.length;index++){
    const a=profile.route[index-1],b=profile.route[index];
    if(a.x===b.x&&x===a.x&&y>=Math.min(a.y,b.y)&&y<=Math.max(a.y,b.y)
      ||a.y===b.y&&y===a.y&&x>=Math.min(a.x,b.x)&&x<=Math.max(a.x,b.x))return true;
  }
  return false;
}
function local(profile,x,y){return rotate({x:x-profile.home.x,y:y-profile.home.y},(4-profile.orientation)%4);}
function protectedGround(profile,x,y){
  if(near(profile.home,x,y,2)||profile.neutral&&near(profile.neutral,x,y,2)||onRoute(profile,x,y))return true;
  const p=local(profile,x,y);
  // Protect the full original encounter box, not only occupied seed cells.
  return p.x>=3&&p.x<=6&&p.y>=-8&&p.y<=-5;
}

/**
 * One terrain decision per pre-existing RNG sample. This function never draws
 * extra randomness, so map generation and subsequent simulation stay seeded.
 */
export function missionTerrain(profile,x,y,roll){
  if(!Number.isInteger(x)||!Number.isInteger(y)||x<0||y<0||x>=WIDTH||y>=HEIGHT)throw new RangeError('Campaign terrain coordinates must be inside the map.');
  if(!Number.isFinite(roll)||roll<0||roll>=1)throw new RangeError('Use one random sample from zero up to one.');
  if(profile.chapter===1){
    // Preserve every first-region tile from the verified original generator.
    const clear=near(profile.home,x,y,2)||profile.neutral&&near(profile.neutral,x,y,2)||x>=8&&x<=11&&y<=3;
    return !clear&&x%2&&y%2&&roll<.22?roll<.1?'water':'rock':'grass';
  }
  if(protectedGround(profile,x,y))return 'grass';
  const {x:u,y:v}=local(profile,x,y);
  switch(profile.layout){
    case 'canals':
      if(mod(v+3,18)<2&&mod(u,17)>1)return 'water';
      break;
    case 'quarry':
      if(mod(u-3,14)<2&&mod(v+1,11)>1)return 'rock';
      break;
    case 'pools':{
      const dx=mod(u+4,18)-4,dy=mod(v+3,14)-3;
      if(dx*dx/16+dy*dy/9<=1)return 'water';
      break;
    }
    case 'causeway':
      if(mod(v+5,24)<7&&mod(u+1,21)>2)return 'water';
      break;
    case 'dunes':{
      const dx=mod(u+6,22)-6,dy=mod(v+5,18)-5,radius=dx*dx+dy*dy;
      if(radius>=16&&radius<=30&&dx>0)return 'rock';
      break;
    }
    case 'groves':
      if(mod(u+3,12)<4&&mod(v+3,12)<4)return 'rock';
      break;
    case 'rifts':
      if(mod(u+v+5,20)<3&&mod(v,17)>2)return 'rock';
      break;
    case 'basin':{
      const dx=mod(u+5,20)-5,dy=mod(v+5,20)-5;
      if(Math.abs(dx)+Math.abs(dy)<=5)return 'water';
      break;
    }
    case 'citadel':{
      const ring=Math.max(Math.abs(u-2),Math.abs(v+3));
      if((ring===5||ring===11||ring===19)&&Math.abs(u-2)>1&&Math.abs(v+3)>1)return 'rock';
      break;
    }
  }
  // Scattered isolated obstacles make spaces outside the authored lanes useful.
  return x%2&&y%2&&roll<.12?roll<.045?'water':'rock':'grass';
}
