// One tile spans two metres, one elevation/depth unit is one centimetre.
// Coordinates name tile centres. Time always comes from the battle clock.
import { getFloodDepth, getFloodSurface } from './flood.js';

export const GRAVITY=9.80665, TILE_METRES=2;
const AIR_DRAG=.16; // dv/dt = -k v - g, k in inverse seconds
const profiles=Object.freeze({
  bolt:{speed:22,muzzle:1.42},
  frost:{speed:14,muzzle:1.86},
  mortar:{speed:9,muzzle:1.65},
});
export const ballistic=type=>Object.hasOwn(profiles,type);
const floor=(state,x,y)=>state.tiles[y*state.width+x].elevation*.01;
const decay=t=>-Math.expm1(-AIR_DRAG*t);

export function launchShot(state,tower,target){
  return {type:tower.type,level:tower.level,fromX:tower.x,fromY:tower.y,x:target.x,y:target.y,
    start:floor(state,tower.x,tower.y),end:floor(state,target.x,target.y),age:0};
}

// The launcher sets its velocity to meet a fixed aim point at the end of
// flight. Integrating linear drag analytically avoids frame-rate drift.
export function flightTime(shot){
  const distance=TILE_METRES*Math.hypot(shot.x-shot.fromX,shot.y-shot.fromY);
  return Math.max(.12,distance/profiles[shot.type].speed) + (shot.type==='mortar' ? .72 : 0);
}
function heightAt(shot,t,fraction,duration){
  const z=shot.start+profiles[shot.type].muzzle;
  return z+(shot.end+.12-z)*fraction+GRAVITY/AIR_DRAG*(fraction*duration-t);
}
export function shotPosition(shot,time=shot.age){
  const duration=flightTime(shot),t=Math.min(duration,Math.max(0,time));
  const fraction=decay(t)/decay(duration);
  return {x:shot.fromX+(shot.x-shot.fromX)*fraction,y:shot.fromY+(shot.y-shot.fromY)*fraction,
    z:heightAt(shot,t,fraction,duration),fraction};
}

// Sweep each crossed column, including thin corner crossings. The arc is
// concave in horizontal progress, so its lowest point within a cell is at
// one of the two ends. Check live terrain, even after a mid-flight edit.
export function traceFlight(state,shot,seconds){
  const duration=flightTime(shot),finish=Math.min(duration,shot.age+seconds+1e-10);
  const dx=shot.x-shot.fromX,dy=shot.y-shot.fromY;
  const total=decay(duration),last=decay(finish)/total;
  let u=decay(shot.age)/total;
  let x=Math.floor(shot.fromX+.5+dx*u),y=Math.floor(shot.fromY+.5+dy*u);
  const sx=Math.sign(dx),sy=Math.sign(dy);
  const timeAt=f=>-Math.log1p(-total*f)/AIR_DRAG;
  const altitude=f=>heightAt(shot,timeAt(f),f,duration);
  while(u<last){
    const ux=dx?(x-shot.fromX+.5*sx)/dx:Infinity;
    const uy=dy?(y-shot.fromY+.5*sy)/dy:Infinity;
    const exit=Math.min(ux,uy,last);
    const tile=state.tiles[y*state.width+x];
    const ground=tile.elevation*.01;
    if(altitude(u)<=ground)return {tile,time:timeAt(u)};
    if(altitude(exit)<=ground){
      // Only refine an actual contact. This keeps armor expiry independent
      // of how the final frame straddles the hit.
      let low=u,high=exit;
      for(let i=0;i<26;i++){
        const mid=(low+high)/2;
        if(altitude(mid)>ground)low=mid;else high=mid;
      }
      return {tile,time:timeAt(high)};
    }
    if(exit>=last)break;
    if(ux<=uy)x+=sx;
    if(uy<=ux)y+=sy;
    u=exit;
  }
  return finish>=duration-1e-10?{tile:state.tiles[shot.y*state.width+shot.x],time:duration}:null;
}

// Integrate p = rho g h across each vertical face, up to the wall crest.
// Summed face loads model wear on the material, not net force on the wall.
export function wallLoad(state,wall){
  const ground=floor(state,wall.x,wall.y);
  let load=0;
  for(const [dx,dy] of [[0,-1],[1,0],[0,1],[-1,0]]){
    const x=wall.x+dx,y=wall.y+dy;
    if(x<0||y<0||x>=state.width||y>=state.height)continue;
    const adjacent=state.tiles[y*state.width+x],surface=getFloodSurface(state,adjacent);
    if(surface===null)continue;
    const bottom=Math.max(ground,adjacent.elevation*.01);
    const head=surface*.01-bottom,wet=Math.min(head,ground+1.75-bottom);
    if(wet>0)load+=1000*GRAVITY*TILE_METRES*wet*(head-wet/2);
  }
  return Math.min(load,Number.MAX_VALUE);
}

// Constant available power against grade and knee-deep fluid resistance.
// Descents are limited to the squad's normal running speed.
export function groundSpeed(state,soldier){
  const from=state.tiles[soldier.cellY*state.width+soldier.cellX];
  const to=state.tiles[soldier.waypoint.y*state.width+soldier.waypoint.x];
  const rise=Math.max(0,to.elevation-from.elevation)*.01;
  const grade=rise/Math.hypot(TILE_METRES,rise);
  const depth=Math.min(.6,Math.max(getFloodDepth(state,from),getFloodDepth(state,to))*.01);
  const resistance=90+75*GRAVITY*grade+depth*240;
  return 1.85*90/resistance;
}

export function validPhysics(state,definitions,maxTowerLevel=3){
  const record=state.physics;
  if(record===undefined)return true;
  if(record?.version!==1||!Array.isArray(record.shots)||record.shots.length>state.width*state.height
    ||(state.phase!=='wave'&&record.shots.length))return false;
  const cell=(x,y)=>Number.isInteger(x)&&Number.isInteger(y)&&x>=0&&x<state.width&&y>=0&&y<state.height;
  for(const s of record.shots){
    if(!s||typeof s.type!=='string'||!ballistic(s.type)||!Number.isInteger(s.level)||s.level<1||s.level>maxTowerLevel
      ||!cell(s.fromX,s.fromY)||!cell(s.x,s.y)||!Number.isFinite(s.start)||!Number.isFinite(s.end)
      ||Math.abs(s.start)>10||Math.abs(s.end)>10||!Number.isFinite(s.age)||s.age<0||s.age>=flightTime(s)
      ||Math.hypot(s.x-s.fromX,s.y-s.fromY)>definitions[s.type].range+(s.level-1)*.4+1e-8)return false;
  }
  return true;
}
