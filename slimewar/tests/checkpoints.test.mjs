import test from 'node:test';
import assert from 'node:assert/strict';
import { createCheckpointScheduler } from '../src/checkpoints.js';
import { createSaveStore } from '../src/storage.js';
import { createLevel } from '../src/engine.js';

function gate() { let resolve, reject; const promise = new Promise((yes,no) => { resolve=yes; reject=no; }); return {promise,resolve,reject}; }
const settle = async () => { for(let i=0;i<6;i++) await Promise.resolve(); };
function clock() {
  let time=0,id=0;const timers=new Map();
  return { now:()=>time, setTimer:(fn,delay)=>{const key=++id;timers.set(key,{fn,at:time+delay});return key;},clearTimer:key=>timers.delete(key),
    count:()=>timers.size,
    async advance(ms){const target=time+ms;for(;;){const next=[...timers].filter(([,v])=>v.at<=target).sort((a,b)=>a[1].at-b[1].at)[0];if(!next)break;time=next[1].at;timers.delete(next[0]);next[1].fn();await settle();}time=target;await settle();},
  };
}

test('one thousand immediate requests share one lazy capture and one durable write',async()=>{
  const timer=clock(),writes=[];let value=0,captures=0;
  const scheduler=createCheckpointScheduler({...timer,write:snapshot=>{writes.push(structuredClone(snapshot));return{ok:true,durable:true};}});
  const requests=[];for(let i=1;i<=1000;i++){value=i;requests.push(scheduler.request(()=>{captures++;return{value};},{tag:i}));}
  assert.equal(new Set(requests).size,1);assert.equal(captures,0);assert.equal(timer.count(),1);
  const flushed=scheduler.flush();assert.equal(flushed,requests[0]);assert.equal(captures,1,'flush captures synchronously');
  const result=await flushed;assert.equal(result.ok,true);assert.equal(result.tag,1000);assert.deepEqual(writes,[{value:1000}]);
  assert.equal(scheduler.getStats().coalesced,999);assert.equal(scheduler.getStats().maxPending,1);assert.equal(scheduler.getStats().maxInFlight,1);
  assert.equal(timer.count(),0);
});

test('a slow writer retains only the newest queued factory and never overlaps writes',async()=>{
  const timer=clock(),first=gate(),writes=[];let concurrent=0,maximum=0,value=0;
  const scheduler=createCheckpointScheduler({...timer,write:async snapshot=>{maximum=Math.max(maximum,++concurrent);writes.push(snapshot);if(writes.length===1)await first.promise;concurrent--;return{ok:true};}});
  const initial=scheduler.request(()=>({value}),{urgent:true});let latest;
  for(let i=1;i<=1000;i++){value=i;const next=scheduler.request(()=>({value}));if(latest)assert.equal(next,latest);latest=next;}
  assert.equal(scheduler.getStats().captures,1);assert.equal(scheduler.getStats().pending,1);assert.equal(timer.count(),0);
  const flushed=scheduler.flush();assert.equal(flushed,latest);first.resolve();await initial;await flushed;
  assert.deepEqual(writes,[{value:0},{value:1000}]);assert.equal(maximum,1);assert.equal(scheduler.getStats().pending,0);
});

test('continuous input cannot postpone checkpoints beyond maxWait when storage is free',async()=>{
  const timer=clock(),at=[];let value=0;
  const scheduler=createCheckpointScheduler({...timer,delay:75,maxWait:100,write:snapshot=>{at.push({time:timer.now(),value:snapshot});}});
  for(let i=0;i<50;i++){scheduler.request(()=>value);value++;await timer.advance(20);}
  await scheduler.flush();
  assert.equal(at.length,10);assert.deepEqual(at.map(item=>item.time),Array.from({length:10},(_,i)=>(i+1)*100));
  assert.equal(at.at(-1).value,50);assert.equal(scheduler.getStats().captures,10);
});

test('urgent capture is synchronous and a finished write does not force early delayed work',async()=>{
  const timer=clock(),writes=[];
  const scheduler=createCheckpointScheduler({...timer,write:snapshot=>{writes.push(snapshot);return{ok:true};}});
  const first=scheduler.request(()=>1,{urgent:true});assert.deepEqual(writes,[1]);
  const second=scheduler.request(()=>2);await first;assert.deepEqual(writes,[1]);await timer.advance(74);assert.deepEqual(writes,[1]);
  await timer.advance(1);await second;assert.deepEqual(writes,[1,2]);
});

test('invalidation cancels queued factories, suppresses stale feedback and waits for old storage',async()=>{
  const timer=clock(),first=gate(),feedback=[],writes=[];let canceledCapture=false,barrierDone=false;
  const scheduler=createCheckpointScheduler({...timer,onSettled:result=>feedback.push(result.tag),write:async value=>{writes.push(value);if(value==='old')await first.promise;return{ok:true};}});
  const old=scheduler.request(()=>'old',{tag:'old',urgent:true});const queued=scheduler.request(()=>{canceledCapture=true;return'canceled';});
  const barrier=scheduler.invalidate().then(()=>{barrierDone=true;});assert.equal((await queued).canceled,true);assert.equal(barrierDone,false);
  const latest=scheduler.request(()=>'new',{tag:'new',urgent:true});first.resolve();await old;await barrier;await latest;
  assert.deepEqual(writes,['old','new']);assert.deepEqual(feedback,['new']);assert.equal(canceledCapture,false);assert.equal(barrierDone,true);
});

test('a fenced clear completes before new-run snapshots, with only the latest queued reset retained',async()=>{
  const timer=clock(),first=gate(),clear=gate(),order=[];
  const scheduler=createCheckpointScheduler({...timer,write:async value=>{order.push('write '+value);if(value==='old')await first.promise;return{ok:true};}});
  scheduler.request(()=>'old',{urgent:true});
  const superseded=scheduler.invalidate({after:()=>order.push('wrong clear')});
  const boundary=scheduler.invalidate({after:async()=>{order.push('clear start');await clear.promise;order.push('clear end');}});
  assert.equal((await superseded).canceled,true);const latest=scheduler.request(()=>'new',{urgent:true});const flushed=scheduler.flush();
  first.resolve();await settle();assert.deepEqual(order,['write old','clear start']);clear.resolve();await boundary;await latest;await flushed;
  assert.deepEqual(order,['write old','clear start','clear end','write new']);
  assert.equal(scheduler.getStats().maxQueuedResets,1);assert.equal(scheduler.getStats().maxInFlight,1);
});

test('failed saves reject without poisoning the next latest checkpoint or claiming success',async()=>{
  const timer=clock(),outcomes=[];let failure=true;
  const scheduler=createCheckpointScheduler({...timer,onSettled:result=>outcomes.push(result.ok),write:()=>{if(failure)throw new Error('quota');return{ok:true,durable:true};}});
  const first=scheduler.request(()=>1);await assert.rejects(scheduler.flush(),/quota/);await assert.rejects(first,/quota/);
  assert.equal(scheduler.getStats().failed,1);failure=false;const next=scheduler.request(()=>2);await scheduler.flush();await next;
  assert.deepEqual(outcomes,[false,true]);assert.equal(scheduler.getStats().lastError,null);assert.equal(scheduler.getStats().completed,1);
});

test('invalid factories and explicit nondurable results cannot masquerade as successful saves',async()=>{
  const timer=clock(),scheduler=createCheckpointScheduler({...timer,write:()=>({ok:true,durable:false})});
  assert.throws(()=>scheduler.request(null),/factory/);
  await assert.rejects(scheduler.request(()=>1,{urgent:true}),/persistence/);
  await assert.rejects(scheduler.request(()=>{throw new Error('snapshot');},{urgent:true}),/snapshot/);
  assert.equal(scheduler.getStats().failed,2);assert.equal(scheduler.getStats().completed,0);
});

test('observer failures do not corrupt durable writes or strand the next batch',async()=>{
  const timer=clock(),writes=[];
  const scheduler=createCheckpointScheduler({...timer,onSettled:()=>{throw new Error('view detached');},write:value=>{writes.push(value);return{ok:true};}});
  assert.equal((await scheduler.request(()=>1,{urgent:true})).ok,true);assert.equal((await scheduler.request(()=>2,{urgent:true})).ok,true);
  assert.deepEqual(writes,[1,2]);assert.equal(scheduler.getStats().observerErrors,2);assert.equal(scheduler.getStats().failed,0);
});

test('close flushes its latest batch, is idempotent and rejects further requests',async()=>{
  const timer=clock(),writes=[],scheduler=createCheckpointScheduler({...timer,write:value=>writes.push(value)});
  const pending=scheduler.request(()=>42),closed=scheduler.close();assert.equal(scheduler.close(),closed);
  assert.throws(()=>scheduler.request(()=>9),/closed/);assert.equal((await pending).ok,true);await closed;
  assert.deepEqual(writes,[42]);assert.equal(scheduler.getStats().closed,true);assert.equal(timer.count(),0);
});

test('close without flushing cancels queued captures but waits for an already active operation',async()=>{
  const timer=clock(),first=gate(),writes=[];
  const scheduler=createCheckpointScheduler({...timer,write:async value=>{writes.push(value);await first.promise;}});
  scheduler.request(()=>1,{urgent:true});const queued=scheduler.request(()=>2);const closed=scheduler.close({flush:false});
  assert.equal((await queued).canceled,true);assert.equal(scheduler.getStats().closed,false);first.resolve();await closed;
  assert.deepEqual(writes,[1]);assert.equal(scheduler.getStats().closed,true);assert.equal(timer.count(),0);
});

test('configuration rejects nonsensical timing and missing callbacks before scheduling anything',()=>{
  for(const options of [{},{write:()=>{},delay:-1},{write:()=>{},delay:10,maxWait:5},{write:()=>{},maxWait:Infinity},{write:()=>{},now:42}])assert.throws(()=>createCheckpointScheduler(options));
});

test('real twenty-thousand-tile snapshots stay immutable and explicit manual saves remain independent',async()=>{
  const timer=clock(),values=new Map(),writes=[];
  const store=createSaveStore({name:'test',durable:true,get:async key=>values.get(key),set:async(key,value)=>{values.set(key,value);writes.push(key);}});
  const state=createLevel(1),scheduler=createCheckpointScheduler({...timer,write: snapshot=>store.saveAuto(snapshot)});
  for(let i=0;i<1000;i++){state.coins=i;scheduler.request(()=>state);}
  const flush=scheduler.flush();state.coins=2000;const slotOne=store.saveSlot(0,state);state.coins=3000;const slotTwo=store.saveSlot(1,state);
  await Promise.all([flush,slotOne,slotTwo]);
  assert.equal((await store.loadAuto()).coins,999);assert.equal((await store.loadSlot(0)).coins,2000);assert.equal((await store.loadSlot(1)).coins,3000);
  assert.equal((await store.loadAuto()).tiles.length,20000);assert.equal(writes.filter(key=>key==='auto').length,1);
  assert.equal(scheduler.getStats().captures,1);await scheduler.close();await store.close();
});

test('async observer rejection and malformed writer feedback cannot escape or strand the scheduler',async()=>{
  const timer=clock();let bad=true;
  const scheduler=createCheckpointScheduler({...timer,onSettled:async()=>{throw new Error('observer rejected');},write:()=>bad?{get ok(){throw new Error('invalid feedback');}}:{ok:true}});
  await assert.rejects(scheduler.request(()=>1,{urgent:true}),/invalid feedback/);bad=false;
  assert.equal((await scheduler.request(()=>2,{urgent:true})).ok,true);await settle();assert.equal(scheduler.getStats().observerErrors,2);
  await assert.rejects(scheduler.request(async()=>3,{urgent:true}),/synchronous snapshots/);
  assert.equal(scheduler.getStats().inFlight,0);
});

test('observer-triggered invalidation changes the caller-visible generation result',async()=>{
  let scheduler;
  scheduler=createCheckpointScheduler({write:()=>({ok:true}),onSettled:()=>scheduler.invalidate()});
  const result=await scheduler.request(()=>1,{urgent:true});assert.equal(result.current,false);
  assert.equal(result.generation,0);assert.equal(scheduler.getStats().generation,1);
});
