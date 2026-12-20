import test from 'node:test';
import assert from 'node:assert/strict';
import { createLevel, placeTower, startWave, tick } from '../src/engine.js';
import { decodeState, encodeState } from '../src/storage.js';
import { validState, restoreState } from '../src/validate.js';
test('restore boundary accepts genuine populated gameplay and JSON restoration',()=>{const state=createLevel(50);state.coins=1000;placeTower(state,'barracks',5,5);startWave(state);tick(state,1);assert.equal(validState(state),true);assert.equal(validState(JSON.parse(JSON.stringify(state))),true);});
test('restore boundary rejects incomplete and malformed grid state before simulation',()=>{assert.equal(validState(null),false);for(const mutate of[s=>{s.core.x=5.5;},s=>{s.tiles.pop();},s=>{s.resourceNodes=[];},s=>{s.tiles[0].elevation=-1001;},s=>{s.flood.nextGrowthAt=NaN;},s=>{delete s.events;}]){const state=createLevel(1);mutate(state);assert.equal(validState(state),false);}});
test('recovery discards malformed transient effects without changing saved gameplay',()=>{
  const saved=createLevel(3);saved.events=[null,{type:42},{type:'shot',x:NaN}];
  const restored=restoreState(saved);
  assert.ok(restored);assert.deepEqual(restored.events,[]);assert.equal(saved.events.length,3);
  assert.equal(restored.tiles,saved.tiles);assert.equal(restored.coins,saved.coins);
  assert.equal(restoreState({...saved,width:1}),null);
});

test('compact recovery requires one defense per cell and a named defense type', () => {
  const state = createLevel(1, 'campaign', 42);
  state.coins = 1000;
  const first = placeTower(state, 'bolt', 5, 5);
  const second = placeTower(state, 'frost', 6, 5);
  assert.ok(first.ok && second.ok);
  const roundTrip = value => decodeState(JSON.parse(JSON.stringify(encodeState(value))));
  assert.ok(restoreState(roundTrip(state)));

  first.tower.type = ['bolt'];
  assert.equal(restoreState(roundTrip(state)), null);
  first.tower.type = 'bolt';

  second.tower.x = first.tower.x;
  assert.equal(restoreState(roundTrip(state)), null);
  second.tower.x = 6;
  assert.ok(restoreState(roundTrip(state)));
});
