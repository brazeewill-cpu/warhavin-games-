import { builder, modelFor } from './models.js';
import { getFloodDepth } from './flood.js';
import { shotPosition, TILE_METRES } from './physics.js';

// A seven-tile cutaway limits the cost of orbiting even on a full 20,000-tile
// battlefield. Terrain and actors are read from the paused simulation.
export function battlefieldScene(state, focus){
  const clamp=(n,lo,hi)=>Math.min(hi,Math.max(lo,n));
  const col=clamp(Math.round(focus.x),3,state.width-4);
  const row=clamp(Math.round(focus.y),3,state.height-4);
  const inside=p=>p&&Math.abs(p.x-col)<=3.5&&Math.abs(p.y-row)<=3.5;
  const tileAt=p=>state.tiles[Math.round(p.y)*state.width+Math.round(p.x)];
  const level=tile=>tile.elevation*.01;
  const triangles=[],instances=[],ground=builder(triangles);
  const local=p=>[(p.x-col)*TILE_METRES,(row-p.y)*TILE_METRES];
  const units=new Map();
  let low=Infinity,high=-Infinity,wet=0;
  const key=p=>p.y*state.width+p.x;
  function instance(type,p,z,scale){
    const mesh=modelFor(type);
    instances.push({mesh,origin:[...local(p),z],scale});
    high=Math.max(high,z+mesh.height*scale);
  }
  for(const t of state.towers)if(inside(t))units.set(key(t),t.type);
  for(const [type,p] of [['home',state.core],['neutral',state.neutral],['flood',state.flood]]){
    if(inside(p)&&p.hp!==0)units.set(key(p),type);
  }
  const cells=[];
  for(let y=row-3;y<=row+3;y++)for(let x=col-3;x<=col+3;x++){
    const tile=state.tiles[y*state.width+x];
    low=Math.min(low,level(tile));cells.push(tile);
  }
  const base=low-1;
  ground.box([0,0,base+.11],[14.08,14.08,.22],'#1c3944');
  ground.box([0,0,base+.26],[14,14,.08],'#ce944e');
  const meadow=['#8cbb6e','#94c774','#83b769','#a1ca77','#8dc574'];
  for(const tile of cells){
    const [x,y]=local(tile),z=level(tile);
    high=Math.max(high,z);
    const variant=(tile.x*179+tile.y*457+tile.x*tile.y*13)%31;
    const color=tile.terrain==='water'?'#3d9fb6':tile.terrain==='rock'?'#89938d':meadow[variant%5];
    const depth=z-.22-(base+.3);
    ground.box([x,y,z-.22-depth/2],[1.997,1.997,depth],'#966a4f');
    ground.box([x,y,z-.11],[1.986,1.986,.22],color);
    const type=units.get(key(tile));
    if(tile.slime>0){
      wet++;
      // A shallow visible film for nearly dry cells and a display cap
      // keep the source and defenses readable even at extreme depths.
      const liquid=clamp(getFloodDepth(state,tile)*.01,.04,.85);
      ground.box([x,y,z+liquid/2],[1.99,1.99,liquid],tile.slow>0?'#7dd7e0':'#80bd41');
      high=Math.max(high,z+liquid);
      if(!type&&variant%3===0)instance('slime',tile,z+liquid,.7);
    }
    if(type){
      const lift=type==='flood'?clamp(getFloodDepth(state,tile)*.01,.04,.85):.01;
      ground.post(x,y,z+lift,z+lift+.025,.93,.93,'#49724d',10);
      instance(type,tile,z+lift+.025,1);
    }else if(!tile.slime){
      if(tile.terrain==='rock')instance('rock',tile,z,.9);
      else if(tile.terrain==='water'&&variant%3===0)instance('water',tile,z,.86);
      else if(tile.terrain==='grass'&&variant%4===0)instance('grass',tile,z,.54);
    }
  }
  const positions=new Set();
  for(const s of state.soldiers){
    if(!s.alive||!inside(s))continue;
    const tile=tileAt(s);
    // Co-located guards share one miniature, as they do on the map.
    if(!tile||positions.has(key(tile)))continue;
    positions.add(key(tile));instance('soldier',s,level(tile),.64);
  }
  for(const shot of state.physics?.shots||[]){
    const p=shotPosition(shot);
    if(!inside(p))continue;
    ground.ball([...local(p),p.z],[.15,.15,.15],'#ffb232',6,4);
    high=Math.max(high,p.z+.15);
  }
  return {base,height:high,radius:10.5,triangles,instances,
    description:`Columns ${col-2}–${col+4} · Rows ${row-2}–${row+4} · ${wet} Flood tiles`};
}
