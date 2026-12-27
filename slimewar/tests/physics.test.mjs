import test from 'node:test';
import assert from 'node:assert/strict';
import { GRAVITY, flightTime, traceFlight, launchShot, shotPosition, wallLoad } from '../src/physics.js';

function field(){
  return {width:9,height:9,tiles:Array.from({length:81},(_,i)=>({x:i%9,y:Math.floor(i/9),elevation:0,slime:0})),flood:{depths:{}}};
}
const close=(a,b,tolerance=1e-8)=>assert.ok(Math.abs(a-b)<tolerance,`${a} vs ${b}`);

test('flight satisfies gravity and linear drag in metres, ending on the elevated target',()=>{
  const state=field();
  state.tiles[3].elevation=90;
  const shot=launchShot(state,{type:'mortar',level:1,x:0,y:0},state.tiles[3]);
  const duration=flightTime(shot);
  const h=.0001,mid=duration/2;
  const a=shotPosition(shot,mid-h),b=shotPosition(shot,mid),c=shotPosition(shot,mid+h);
  for(const axis of ['x','z']){
    const velocity=(c[axis]-a[axis])/(2*h),acceleration=(a[axis]-2*b[axis]+c[axis])/(h*h);
    close(acceleration,-.16*velocity-(axis==='z'?GRAVITY:0),.00001);
  }
  assert.ok(b.z>2);
  assert.ok(b.fraction>.5,'drag reduces speed through flight');
  close(shotPosition(shot,duration).z,1.02);
  close(shotPosition(shot,duration).x,3);
});

test('per-cell sweep catches ridges in every direction even across a long frame',()=>{
  for(const [x,y] of [[0,4],[4,0],[8,4],[4,8],[1,1],[1,7],[7,1],[7,7],[8,2],[0,6]]){
    const state=field(),shot=launchShot(state,{type:'mortar',level:3,x:4,y:4},{x,y});
    const duration=flightTime(shot);
    assert.equal(traceFlight(state,shot,duration).tile,state.tiles[9*y+x]);
    const middle=shotPosition(shot,duration*.47);
    const ridge=state.tiles[9*Math.round(middle.y)+Math.round(middle.x)];
    ridge.elevation=600;
    assert.equal(traceFlight(state,shot,duration).tile,ridge);
    let impact=null;
    for(let i=0;i<120&&!impact;i++){
      shot.age=i*duration/120;
      impact=traceFlight(state,shot,duration/120)?.tile;
    }
    assert.equal(impact,ridge);
  }
});

test('integrated fluid load respects the wetted wall height and the higher of the two footings',()=>{
  const state=field(),wall=state.tiles[0],water=state.tiles[1];
  water.slime=50;
  const load=depth=>{state.flood.depths[1]=depth;return wallLoad(state,wall);};
  close(load(0),0);
  close(load(100),1000*GRAVITY);
  close(load(50),load(100)/4);
  close(load(200),1000*GRAVITY*2*1.75*(2-1.75/2));
  assert.equal(load(Number.MAX_VALUE),Number.MAX_VALUE);
  wall.elevation=100;
  close(load(100),0);
  water.elevation=150;
  close(load(100),1000*GRAVITY);
});
