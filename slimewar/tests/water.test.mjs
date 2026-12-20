import test from 'node:test';
import assert from 'node:assert/strict';
import { WATER_STEP, createWaterState, sampleWater, stepWater } from '../src/water.js';
const body = (extra = {}) => ({ x:3,y:.5,width:.8,height:.8,vx:0,vy:0,mass:.32,restitution:0,airDrag:0,...extra });
const world = (extra = {}) => ({ bounds:{left:0,top:0,right:12,bottom:8},gravity:9.81,water:{left:2,right:10,surface:3,bottom:8,density:1,drag:3,currentX:0,currentY:0},solids:[],...extra });
const make = (b={}, w={}) => createWaterState({body:body(b),world:world(w)});
const near = (a,b,tolerance=1e-9) => assert.ok(Math.abs(a-b)<tolerance,`${a} ≉ ${b}`);

test('submersion measures dry, partial, full and lateral overlap without inventing body parameters',()=>{
 const w=world();assert.equal(sampleWater(body(),w).submergedFraction,0);
 near(sampleWater(body({y:2.6}),w).submergedFraction,.5);
 near(sampleWater(body({y:4}),w).submergedFraction,1);
 near(sampleWater(body({x:1.6,y:4}),w).submergedFraction,.5);
 assert.equal(sampleWater(body({x:10.1,y:4}),w).surface,null);
 near(sampleWater(body(),w).bodyDensity,.5);
 assert.throws(()=>createWaterState({body:{x:1,y:1,width:1,height:1},world:w}),/Supply a finite body/);
});

test('gravity acts in dry space and dense bodies sink while light bodies float',()=>{
 const dry=stepWater(make({}, {water:null}),.25);assert.ok(dry.body.y>.5&&dry.body.vy>0);
 const wet=world({water:{...world().water,drag:4}});
 const light=stepWater(createWaterState({body:body({y:4}),world:wet}),1);
 const dense=stepWater(createWaterState({body:body({y:4,mass:1.28}),world:wet}),1);
 assert.ok(light.body.y<4);assert.ok(dense.body.y>4);
 const settled=stepWater(stepWater(make({y:4}),5),5);
 near(settled.submergedFraction,.5,.025);assert.ok(settled.body.y<3);
});

test('relative drag damps motion toward horizontal and vertical currents',()=>{
 const w=world({gravity:0,water:{...world().water,drag:4,currentX:.6,currentY:-.2}});
 const state=createWaterState({body:body({y:4,vx:2,vy:1}),world:w});
 const result=stepWater(state,1);
 assert.ok(Math.abs(result.body.vx-.6)<Math.abs(state.body.vx-.6));
 assert.ok(Math.abs(result.body.vy+.2)<Math.abs(state.body.vy+.2));
 assert.ok(result.body.x>state.body.x);
 const zeroDrag=stepWater(make({y:4,vx:.5},{gravity:0,water:{...world().water,drag:0,currentX:5}}),1);
 near(zeroDrag.body.vx,.5);
});

test('entry, full submersion, surface and exit transitions are observable',()=>{
 const w=world({gravity:0,water:{...world().water,drag:0}});
 const falling=stepWater(createWaterState({body:body({y:1,vy:3}),world:w}),1);
 assert.deepEqual(falling.events.map(e=>e.type),['enter','submerge']);
 const rising=stepWater(createWaterState({body:body({y:4,vy:-3}),world:w}),1);
 assert.deepEqual(rising.events.map(e=>e.type),['surface','exit']);
 assert.ok(falling.events.every(e=>Number.isFinite(e.time)&&e.submergedFraction>=0&&e.submergedFraction<=1));
 // Fast lateral motion still sees a thin water region between dry endpoints.
 const thin=world({gravity:0,water:{...world().water,left:4,right:4.1,drag:0}});
 const crossing=stepWater(createWaterState({body:body({x:1,y:4,width:.05,vx:100}),world:thin}),.08);
 assert.ok(crossing.events.some(e=>e.type==='enter')&&crossing.events.some(e=>e.type==='exit'));
});

test('swept collisions stop thin-solid tunneling and keep finite world bounds',()=>{
 const w=world({gravity:0,water:null,solids:[{x:5,y:0,width:.01,height:8}]});
 const blocked=stepWater(createWaterState({body:body({x:1,vx:1000}),world:w}),.1);
 near(blocked.body.x,4.2);assert.equal(blocked.body.vx,0);
 const floor=stepWater(make({vy:1000},{water:null}),1);
 near(floor.body.y,7.2);assert.equal(floor.body.vy,0);
 const bounded=stepWater(make({y:4},{gravity:0,water:{...world().water,drag:100,currentX:200,currentY:100}}),10);
 assert.ok(bounded.body.x>=0&&bounded.body.x+bounded.body.width<=12);
 assert.ok(bounded.body.y>=0&&bounded.body.y+bounded.body.height<=8);
 assert.ok(Object.values(bounded.body).every(Number.isFinite));
});

test('fixed ticks, split frames and JSON restoration produce the same trajectory',()=>{
 const original=make(), saved=JSON.parse(JSON.stringify(original));
 const whole=stepWater(original,2);let split=original;
 for(let i=0;i<120;i++)split=stepWater(split,1/60);
 assert.deepEqual(split.body,whole.body);assert.equal(split.ticks,whole.ticks);near(split.accumulator,whole.accumulator);
 const restored=stepWater(JSON.parse(JSON.stringify(stepWater(saved,.375))),.625);
 const direct=stepWater(original,1);assert.deepEqual(restored.body,direct.body);
 assert.deepEqual(original,saved);assert.deepEqual(stepWater(original,0),original);
 const waiting=stepWater(original,WATER_STEP/2);assert.deepEqual(waiting.body,original.body);assert.equal(waiting.ticks,0);
 assert.equal(stepWater(waiting,WATER_STEP/2).ticks,1);
});

test('invalid and over-budget operations fail without mutation or silent time loss',()=>{
 const state=make(), original=structuredClone(state);
 for(const seconds of [-1,11,NaN,Infinity])assert.throws(()=>stepWater(state,seconds),RangeError);
 assert.throws(()=>createWaterState({body:body({mass:0}),world:world()}),RangeError);
 assert.throws(()=>createWaterState({body:body(),world:world({solids:[{x:3,y:0,width:1,height:3}]})}),RangeError);
 assert.throws(()=>stepWater({...state,ticks:-1},1),RangeError);
 const fast=make({vx:1e8});const before=structuredClone(fast);assert.throws(()=>stepWater(fast,.1),/budget/);assert.deepEqual(fast,before);
 assert.deepEqual(state,original);
});
