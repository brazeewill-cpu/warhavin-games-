// Original meshes use right-handed coordinates. Z is up and the front faces -Y.
// All consumers (the board, turntable and glTF export) share the same triangles.
import { buildDefense } from './defense-models.js';
import { buildWorld } from './world-models.js';

export const MODEL_NAMES = Object.freeze({
  home:'Home citadel', flood:'Flood core', neutral:'Capture flag', soldier:'Grove guard', slime:'Flood',
  bolt:'Sprout cannon', frost:'Frost beacon', mortar:'Ember mortar', barracks:'Grove barracks',
  barrier:'Root barrier', ward:'Anti-Flood ward', foundry:'Barrier foundry', terraform:'Terrain works',
  arc:'Storm coil', medic:'Mender station', relay:'Signal spire', grass:'Meadow', rock:'Outcrop', water:'Pond',
});
const world = new Set(['home','flood','neutral','soldier','slime','grass','rock','water']);
const cache = new Map();
const cross = ([a,b,c],[d,e,f]) => [b*f-c*e,c*d-a*f,a*e-b*d];
const unit = v => { const length=Math.hypot(...v); return v.map(n=>n/length); };
const difference = (a,b) => a.map((v,i)=>v-b[i]);
const circle = (sides,point) => Array.from({length:sides},(_,i)=>point(i*2*Math.PI/sides));

export function builder(triangles) {
  function face(points,color) {
    const [a]=points;
    for(let i=2;i<points.length;i++){
      const b=points[i-1],c=points[i];
      const normal=unit(cross(difference(b,a),difference(c,a)));
      if(!normal.every(Number.isFinite))throw new RangeError('Degenerate model face');
      triangles.push({a,b,c,normal,color});
    }
  }
  function band(low,high,color) {
    const count=Math.max(low.length,high.length);
    for(let i=0;i<count;i++){
      const j=(i+1)%count;
      if(low.length===1)face([low[0],high[j],high[i]],color);
      else if(high.length===1)face([low[i],low[j],high[0]],color);
      else face([low[i],low[j],high[j],high[i]],color);
    }
  }
  function solid(low,high,color) {
    band(low,high,color);
    if(low.length>1)face(low.reverse(),color);
    if(high.length>1)face(high,color);
  }
  function box([x,y,z],[w,d,h],color,yaw=0) {
    const cos=Math.cos(yaw),sin=Math.sin(yaw);
    const layer=height=>[[-1,-1],[1,-1],[1,1],[-1,1]].map(([u,v])=>
      [x+(u*w*cos-v*d*sin)/2,y+(v*d*cos+u*w*sin)/2,height]);
    solid(layer(z-h/2),layer(z+h/2),color);
  }
  function rod(start,end,r1,r2,color,sides=10) {
    const axis=unit(difference(end,start));
    const u=unit(cross(Math.abs(axis[2])>.95?[0,1,0]:[0,0,1],axis)),v=cross(axis,u);
    const ring=(center,r)=>r===0?[center]:circle(sides,t=>
      center.map((c,i)=>c+r*(Math.cos(t)*u[i]+Math.sin(t)*v[i])));
    solid(ring(start,r1),ring(end,r2),color);
  }
  function post(x,y,z1,z2,...rest){rod([x,y,z1],[x,y,z2],...rest);}
  function ball([x,y,z],[rx,ry,rz],color,sides=10,rings=6) {
    let low=[[x,y,z-rz]];
    for(let i=1;i<=rings;i++){
      const a=Math.PI*(i/rings-.5),r=Math.cos(a);
      const next=i===rings?[[x,y,z+rz]]:circle(sides,t=>
        [x+rx*r*Math.cos(t),y+ry*r*Math.sin(t),z+rz*Math.sin(a)]);
      band(low,next,color);low=next;
    }
  }
  return {face,box,rod,post,ball};
}

export function modelFor(type) {
  if(!Object.hasOwn(MODEL_NAMES,type))throw new RangeError('Unknown model');
  if(!cache.has(type)){
    const triangles=[];
    (world.has(type)?buildWorld:buildDefense)(builder(triangles),type);
    let height=0,base=Infinity,radius=0;
    for(const {a,b,c} of triangles)for(const [x,y,z] of [a,b,c]){
      base=Math.min(base,z); height=Math.max(height,z);radius=Math.max(radius,Math.hypot(x,y));
    }
    cache.set(type,{type,triangles,height,base,radius});
  }
  return cache.get(type);
}
