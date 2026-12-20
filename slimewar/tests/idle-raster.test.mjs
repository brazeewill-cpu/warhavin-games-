import test from 'node:test';
import assert from 'node:assert/strict';
import { createRenderer } from '../src/view.js';
import { createLevel, placeTower } from '../src/engine.js';
import { createCamera, configureCamera, focusCamera, panCamera } from '../src/camera.js';

function fixture(t, extra = {}) {
  let now = 0, builds = 0, fail = false;
  const images = [], previous = new Map();
  function replace(name,value) { previous.set(name,Object.getOwnPropertyDescriptor(globalThis,name));Object.defineProperty(globalThis,name,{configurable:true,value}); }
  const context = raster => new Proxy({
    measureText: text => ({width:String(text).length*6}),
    createImageData: (width,height) => ({data:new Uint8ClampedArray(width*height*4)}),
    putImageData(image) { if(fail){fail=false;throw Error('Injected raster failure');}if(raster){builds++;images.push(new Uint8ClampedArray(image.data));} },
  },{get:(target,key)=>key in target?target[key]:()=>{},set:(target,key,value)=>{target[key]=value;return true;}});
  const canvas = raster => {const target=context(raster);return{width:640,height:480,clientWidth:640,clientHeight:480,getContext:()=>target,getBoundingClientRect:()=>({width:640,height:480})};};
  replace('document',{createElement:()=>canvas(true)});replace('performance',{now:()=>now});replace('matchMedia',()=>({matches:false}));
  t.after(()=>{for(const[name,descriptor]of previous)if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];});
  const state=createLevel(2),camera=createCamera();configureCamera(camera,200,100,640,480);focusCamera(camera,80,40,6);
  const index=20*state.width+20;Object.assign(state.tiles[index],{terrain:'grass',slime:0,elevation:0});
  const renderer=createRenderer(canvas(false)),view={camera,effects:[],worldRevision:0,simulating:false,...extra};
  return {state,camera,renderer,view,index,images,get builds(){return builds;},draw(time=now,world=state){now=time;renderer.draw(world,view);},pixel:()=>images.at(-1).slice(index*4,index*4+4),fail(){fail=true;}};
}

test('tracked static overview keeps its pixels through repeated camera and hover paints', t => {
  const f=fixture(t),before=structuredClone(f.state);f.draw(0);const original=f.pixel();
  for(let index=1;index<=120;index++){panCamera(f.camera,index%2?3:-3,0);f.view.hover={x:index%200,y:index%100};f.draw(index*100);}
  assert.equal(f.builds,1);assert.equal(f.renderer.getStats().rasterBuilds,1);assert.deepEqual(f.pixel(),original);assert.deepEqual(f.state,before);
  const stats=f.renderer.getStats();stats.rasterBuilds=999;assert.equal(f.renderer.getStats().rasterBuilds,1);
});

test('discrete terrain and Flood edits rebuild immediately when their revision changes', t => {
  const f=fixture(t,{simulating:true});f.draw(0);const original=f.pixel();
  Object.assign(f.state.tiles[f.index],{terrain:'water'});f.view.worldRevision++;f.draw(1);
  assert.equal(f.builds,2);assert.notDeepEqual(f.pixel(),original);
  f.state.tiles[f.index].slime=50;f.view.worldRevision++;f.draw(2);assert.equal(f.builds,3);
  f.draw(99);assert.equal(f.builds,3,'active flags alone do not rebuild a world whose elapsed time is unchanged');
});

test('a dedicated map revision reuses background pixels through tower changes and refreshes terrain and run changes', t => {
  const f=fixture(t,{mapRevision:0,simulating:true,showHeights:true});
  f.draw(0);const original=f.pixel();
  assert.equal(placeTower(f.state,'bolt',20,20).ok,true);
  f.view.worldRevision++;f.draw(1);
  assert.equal(f.builds,1,'a successful build changes only the separate marker layer');
  assert.deepEqual(f.pixel(),original);

  f.state.tiles[f.index].elevation=20;
  f.view.worldRevision++;f.view.mapRevision++;f.draw(2);
  assert.equal(f.builds,2,'an elevation edit refreshes even during the throttle window');
  const raised=f.pixel();assert.notDeepEqual(raised,original);

  f.state.tiles[f.index].slime=50;f.state.elapsed=.05;
  f.draw(101);assert.equal(f.builds,2);assert.deepEqual(f.pixel(),raised);
  f.draw(102);assert.equal(f.builds,3);assert.notDeepEqual(f.pixel(),raised);
  f.state.tiles[f.index].slime=0;f.state.elapsed=.06;
  f.view.simulating=false;f.draw(103);assert.equal(f.builds,4);assert.deepEqual(f.pixel(),raised);

  const next=structuredClone(f.state);next.tiles[f.index].elevation=0;
  f.draw(103,next);
  assert.equal(f.builds,5,'a different run refreshes at the same elapsed time and revision');
  assert.deepEqual(f.pixel(),original);
});

test('simulation raster is throttled to 10 Hz without delaying the final paused world', t => {
  const f=fixture(t,{simulating:true});f.draw(0);const original=f.pixel();
  f.state.tiles[f.index].slime=50;f.state.elapsed=.05;f.draw(50);assert.equal(f.builds,1);assert.deepEqual(f.pixel(),original);
  f.state.elapsed=.099;f.draw(99);assert.equal(f.builds,1);
  f.state.elapsed=.1;f.draw(100);assert.equal(f.builds,2);assert.notDeepEqual(f.pixel(),original);
  f.state.tiles[f.index].slime=0;f.state.elapsed=.12;f.draw(120);assert.equal(f.builds,2);
  f.view.simulating=false;f.draw(121);assert.equal(f.builds,3);assert.deepEqual(f.pixel(),original);
  for(const time of[122,1000,10000])f.draw(time);assert.equal(f.builds,3);
});

test('identity, palette and height-layer changes invalidate even at the same instant', t => {
  const f=fixture(t);f.draw(0);f.draw(0,structuredClone(f.state));assert.equal(f.builds,2);
  f.draw(0);assert.equal(f.builds,3,'switching back to a different run also invalidates');
  f.view.palette='tritanopia';f.draw(0);assert.equal(f.builds,4);
  f.view.showHeights=true;f.draw(0);assert.equal(f.builds,5);
  f.draw(10000);assert.equal(f.builds,5);
});

test('direct callers without a finite revision retain the 100 ms legacy refresh policy', t => {
  const f=fixture(t);delete f.view.worldRevision;delete f.view.simulating;f.draw(0);
  f.draw(99);assert.equal(f.builds,1);f.draw(100);assert.equal(f.builds,2);
  f.draw(199);assert.equal(f.builds,2);f.draw(200);assert.equal(f.builds,3);
  f.view.worldRevision=0;f.draw(201);assert.equal(f.builds,4);f.draw(10000);assert.equal(f.builds,4);
  f.view.worldRevision=NaN;f.draw(10001);assert.equal(f.builds,5);f.draw(10101);assert.equal(f.builds,6);
});

test('detail paints and quality changes preserve the cumulative overview-build diagnostic', t => {
  const f=fixture(t);f.draw(0);assert.equal(f.renderer.getStats().rasterBuilds,1);
  focusCamera(f.camera,20.5,20.5,28);f.draw(500);assert.equal(f.renderer.getStats().mode,'detail');assert.equal(f.renderer.getStats().rasterBuilds,1);
  focusCamera(f.camera,80,40,6);f.renderer.resize(1080);f.draw(1000);assert.equal(f.renderer.getStats().mode,'overview');assert.equal(f.renderer.getStats().rasterBuilds,1);assert.equal(f.builds,1);
});

test('failed raster uploads do not claim a completed cache build', t => {
  const f=fixture(t);f.fail();assert.throws(()=>f.draw(0),/raster failure/);assert.equal(f.builds,0);assert.equal(f.renderer.getStats().rasterBuilds,0);
  f.draw(0);assert.equal(f.builds,1);assert.equal(f.renderer.getStats().rasterBuilds,1);
});
