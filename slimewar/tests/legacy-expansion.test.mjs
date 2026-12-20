import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {decodeState,encodeState} from '../src/storage.js';
import {restoreState} from '../src/validate.js';
import {tick,validateState,createLevel} from '../src/engine.js';
const fixture=JSON.parse(await readFile(new URL('./fixtures/legacy-0.4.json',import.meta.url),'utf8'));
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const stable=value=>Array.isArray(value)?value.map(stable):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])])):value;

test('a genuine 0.4 save restores its exact battlefield and populated defenses',()=>{
  assert.equal(fixture.provenance.commit,'b01f1ff8596fb4630ece1c3894710c298933b59d');
  const state=restoreState(decodeState(fixture.snapshot));assert.ok(state);
  assert.equal(state.mission,undefined,'legacy metadata is not invented on restore');
  assert.deepEqual(state.core,fixture.expected.home);assert.equal(state.flood.x,fixture.expected.flood.x);assert.equal(state.flood.y,fixture.expected.flood.y);
  assert.equal(hash(state.tiles),fixture.expected.tileSha256);assert.equal(state.coins,fixture.expected.coins);assert.equal(state.elapsed,fixture.expected.elapsed);
  assert.equal(state.towers.length,fixture.expected.towers);assert.equal(state.soldiers.length,fixture.expected.soldiers);
  assert.equal(state.towers.find(t=>t.type==='foundry').charges,fixture.expected.charges);
  assert.equal(state.tiles[90*200+190].elevation,20);assert.equal(state.session.speed,2);
  assert.deepEqual(decodeState(encodeState(state)),state);
  const fresh=createLevel(42);assert.notDeepEqual([fresh.core.x,fresh.core.y],[state.core.x,state.core.y],'new regional layout does not replace the legacy battlefield');
});

test('restored 0.4 gameplay advances identically to its original committed engine',()=>{
  const state=restoreState(decodeState(fixture.snapshot));tick(state,fixture.expected.afterStepSeconds);
  assert.equal(validateState(state),true);
  assert.equal(hash(stable(state)),fixture.expected.afterStepSha256,'full state, RNG, liquid, economy and soldiers preserve legacy semantics');
});
