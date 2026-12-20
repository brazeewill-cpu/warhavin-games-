import test from 'node:test';
import assert from 'node:assert/strict';
import { createPointerController } from '../src/input.js';

const sample=(pointerId=1,x=0,y=0,extra={})=>({pointerId,x,y,pointerType:'mouse',button:0,buttons:1,isPrimary:true,...extra});
const release=(pointerId=1,x=0,y=0,extra={})=>sample(pointerId,x,y,{buttons:0,...extra});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} differs from ${b}`);

test('one thousand distinct rapid taps remain independent without a debounce or backlog',()=>{
  const input=createPointerController();
  for(let index=0;index<1000;index++){
    assert.equal(input.down(sample(index,index%200,10),{token:1}).accepted,true);
    assert.deepEqual(input.up(release(index,index%200,10),{token:1}).tap,{x:index%200,y:10});
  }
  const stats=input.getStats();assert.equal(stats.taps,1000);assert.equal(stats.activePointers,0);assert.equal(stats.peakPointers,1);assert.equal(stats.pendingPan,false);
});

test('ten thousand pan samples preserve every displacement including the final release',()=>{
  const input=createPointerController();input.down(sample(),{pan:true,token:'view'});
  let dx=0,dy=0;
  for(let index=1;index<=10000;index++){
    assert.equal(input.move(sample(1,index*.125,index*.05,{button:-1}),{token:'view'}).accepted,true);
    if(index%167===0){const result=input.flush({token:'view'});dx+=result.pan.x;dy+=result.pan.y;}
  }
  const result=input.up(release(1,1251,501),{token:'view'});dx+=result.pan.x;dy+=result.pan.y;
  near(dx,1251);near(dy,501);assert.equal(result.tap,null);assert.equal(result.preventDefault,true);
  assert.equal(input.flush().pan.x,0);assert.equal(input.active,false);assert.equal(input.getStats().moves,10000);
});

test('coalesced out-and-back motion remains a drag even when its final point is near the press',()=>{
  const input=createPointerController();input.down(sample());
  input.moveSamples([sample(1,20,0,{button:-1}),sample(1,0,0,{button:-1})]);
  assert.equal(input.up(release()).tap,null);
  input.down(sample());assert.deepEqual(input.up(release(1,6,0)).tap,{x:6,y:0},'the exact six-pixel threshold remains a tap');
  input.down(sample());assert.equal(input.up(release(1,6.01,0)).tap,null,'release-only displacement also detects a drag');
});

test('hover retains only the latest location and delivered snapshots do not mutate',()=>{
  const input=createPointerController();
  for(let index=0;index<10000;index++)input.move(sample(1,index,2*index,{button:-1,buttons:0}));
  const first=input.flush();assert.deepEqual(first.hover,{x:9999,y:19998});assert.equal(input.getStats().pendingHover,false);
  input.move(sample(1,4,5,{button:-1,buttons:0}));assert.deepEqual(first.hover,{x:9999,y:19998});
  assert.deepEqual(input.flush().hover,{x:4,y:5});assert.equal(input.flush().hover,null);
});

test('unrelated ups and lost captures do not erase the tracked primary gesture',()=>{
  const input=createPointerController();input.down(sample());input.move(sample(1,2,0));
  assert.equal(input.up(release(99,2,0)).tap,null);input.cancel(99);assert.equal(input.active,true);
  assert.deepEqual(input.up(release(1,2,0)).tap,{x:2,y:0});
});

test('multitouch captures secondary contacts and quarantines taps until every contact ends',()=>{
  const input=createPointerController();input.down(sample(1,1,1,{pointerType:'touch'}));
  const secondary=input.down(sample(2,3,3,{pointerType:'touch',isPrimary:false}));
  assert.equal(secondary.accepted,false);assert.equal(secondary.capture,true);assert.equal(input.getStats().gestureActive,false);
  assert.equal(input.up(release(1,1,1,{pointerType:'touch'})).tap,null);assert.equal(input.active,true);
  assert.equal(input.down(sample(3,2,2,{pointerType:'touch'})).accepted,false);
  input.up(release(2,3,3,{pointerType:'touch',isPrimary:false}));assert.equal(input.getStats().blocked,true);
  input.up(release(3,2,2,{pointerType:'touch'}));assert.equal(input.getStats().blocked,false);
  input.down(sample(4));assert.deepEqual(input.up(release(4)).tap,{x:0,y:0});
});

test('an initially nonprimary contact cannot build and recovers after release',()=>{
  const input=createPointerController();assert.equal(input.down(sample(7,0,0,{isPrimary:false})).capture,true);
  assert.equal(input.up(release(7,0,0,{isPrimary:false})).tap,null);
  assert.equal(input.down(sample(8)).accepted,true);assert.ok(input.up(release(8)).tap);
});

test('context revisions invalidate taps and stale pending camera motion',()=>{
  const input=createPointerController();input.down(sample(),{token:1});assert.equal(input.up(release(),{token:2}).tap,null);
  input.down(sample(),{pan:true,token:3});input.move(sample(1,3,4),{token:3});assert.deepEqual(input.flush({token:3}).pan,{x:3,y:4});
  input.move(sample(1,10,10),{token:3});assert.deepEqual(input.flush({token:4}).pan,{x:0,y:0});
  assert.equal(input.up(release(1,10,10),{token:4}).tap,null);
  input.down(sample(),{token:5});input.move(sample(1,1,1),{token:6});assert.equal(input.up(release(1,1,1),{token:6}).tap,null);
});

test('primary button release, chord changes and mismatched release buttons never activate',()=>{
  const input=createPointerController();assert.equal(input.down(sample(1,0,0,{button:2,buttons:2})).accepted,false);
  assert.equal(input.down(sample(1,0,0,{buttons:0})).accepted,false);
  input.down(sample());input.move(sample(1,1,1,{button:-1,buttons:3}));assert.equal(input.up(release(1,1,1)).tap,null);
  input.down(sample());input.move(sample(1,1,1,{button:-1,buttons:0}));assert.equal(input.up(release(1,1,1)).tap,null);
  input.down(sample());assert.equal(input.up(release(1,0,0,{button:2})).tap,null);
  input.down(sample());input.down(sample(1,0,0,{button:2,buttons:3}));
  assert.equal(input.up(release(1,0,0,{buttons:2})).tap,null,'a remaining secondary button cancels a release even without a move');
  input.down(sample());assert.equal(input.move(sample(1,1,1,{button:-1})).accepted,true);assert.ok(input.up(release(1,1,1)).tap);
});

test('cancellation drops queued motion and late ups cannot affect the next gesture',()=>{
  const input=createPointerController();input.down(sample(1),{pan:true});input.move(sample(1,100,0));input.cancel();
  assert.deepEqual(input.flush().pan,{x:0,y:0});assert.equal(input.up(release(1,100,0)).tap,null);
  input.down(sample(2));input.up(release(1));assert.ok(input.up(release(2)).tap);
  input.down(sample(3));input.cancel(3);assert.equal(input.up(release(3)).tap,null);
});

test('invalid coordinates, identifiers and overflowing deltas cannot commit or poison later input',()=>{
  const input=createPointerController();
  for(const bad of [undefined,null,sample(NaN),sample(-1),sample(1,Infinity,0),sample(1,0,NaN)])assert.equal(input.down(bad).accepted,false);
  input.down(sample());input.move(sample(1,NaN,0));assert.equal(input.up(release()).tap,null);
  input.down(sample());assert.equal(input.up(release(1,NaN,0)).tap,null);assert.equal(input.active,false);
  input.down(sample(),{pan:true});input.move(sample(1,1e308,0));input.move(sample(1,-1e308,0));assert.deepEqual(input.flush().pan,{x:0,y:0});assert.equal(input.up(release()).tap,null);
  assert.equal(input.down(sample(),null).accepted,false);assert.equal(input.down(sample(),{pan:'false'}).accepted,false);
  input.moveSamples(null);input.down(sample());assert.ok(input.up(release()).tap);
});

test('concurrent-contact overflow has bounded retention and a safe explicit reset',()=>{
  const input=createPointerController({maxPointers:2});
  for(let id=0;id<10000;id++)input.down(sample(id));
  assert.equal(input.getStats().activePointers,2);assert.equal(input.getStats().peakPointers,2);assert.equal(input.getStats().overflow,true);
  input.up(release(0));input.up(release(1));assert.equal(input.down(sample(10001)).accepted,false);
  input.cancel();input.down(sample(10002));assert.ok(input.up(release(10002)).tap);
});
