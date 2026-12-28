import { legacyGame } from './fixtures/legacy-squad.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import{createHash}from'node:crypto';import * as game from '../src/engine.js';import{encodeState,decodeState}from'../src/storage.js';
export function scenario(game){
 const s=game.createLevel(21,'campaign',534);s.coins=10000;
 const positions=[['arc',71,22],['medic',73,22],['relay',73,21],['barracks',72,21],['foundry',74,22],['terraform',72,24]];
 for(const[type,x,y]of positions){const result=game.placeTower(s,type,x,y);if(!result.ok)throw Error(result.reason);}
 game.setTargetPriority(s,1,'weakest');if(!game.setBarracksRally(s,4,{x:73,y:20}).ok)throw Error('Rally fixture failed');
 game.craftBarrierCharge(s,5,9);const pts=[{x:190,y:90},{x:191,y:90}],q=game.quoteTerrainEdit(s,6,pts,10);game.applyTerrainEdit(s,6,pts,10,q.transactionId);
 s.towers[0].hp=60;s.soldiers[0].hp=40;game.startWave(s);game.tick(s,1.2);s.events=[];s.session={speed:2,paused:true};s.checkpointAt=1794096000000;return s;
}

const stable=v=>Array.isArray(v)?v.map(stable):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,stable(v[k])])):v;
const hash=v=>createHash('sha256').update(JSON.stringify(stable(v))).digest('hex');
// Fingerprints executed with original 0.5.0 commit30012b6e8197038582ab1c118cff4a398588a670.
test('0.5 regional support battle retains its original full-state fingerprint',()=>{assert.equal(hash(scenario(legacyGame)),'33ca250286cf72a01b2cda1eae0a7bc02a64fe34123d4ac5e018ecc49143b3ea');});
test('0.5 support, tactical orders and terrain survive compact recovery identically',()=>{const s=decodeState(encodeState(scenario(legacyGame)));game.tick(s,.3);assert.ok(game.validateState(s));assert.equal(hash(s),'d1008e1d3b0174a45fda4877038e58fe1e0a28f8cf925475b006157bff80a21d');});
