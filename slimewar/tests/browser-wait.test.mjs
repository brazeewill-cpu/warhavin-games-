import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { waitForAsync } = createRequire(import.meta.url)('../scripts/await-browser.cjs');

test('async false is polled until a resolved true instead of accepting its Promise',async()=>{
  let reads=0;
  const page={evaluate:async predicate=>{await Promise.resolve();reads++;return predicate(reads);}};
  assert.equal(await waitForAsync(page,n=>n>=3,{interval:0}),true);assert.equal(reads,3);
});
test('a permanently false condition times out without reporting success',async()=>{
  await assert.rejects(waitForAsync({evaluate:async()=>false},()=>false,{timeout:15,interval:1}),/Timed out/);
});
test('a stalled evaluator has a bounded deadline',async()=>{
  await assert.rejects(waitForAsync({evaluate:()=>new Promise(()=>{})},()=>false,{timeout:15}),/Timed out/);
});
test('predicate failures and invalid options remain visible',async()=>{
  await assert.rejects(waitForAsync({evaluate:async()=>{throw new Error('read failed');}},()=>true),/read failed/);
  await assert.rejects(waitForAsync({},()=>true,{timeout:0}),/Invalid/);
});
