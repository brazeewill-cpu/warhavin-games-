// Reproduce pre-0.90.22 placement inputs for recorded simulation fingerprints.
// Retain the original identifiers and counters as well as the original slots.
import * as engine from '../../src/engine.js';
export function placeLegacyTower(state,type,x,y){
  const first=state.soldiers.length;
  const result=engine.placeTower(state,type,x,y);
  if(result.ok && type==='barracks'){
    const removed=state.soldiers.splice(first+5);
    state.nextSoldierId-=removed.length;
  }
  return result;
}
export const legacyGame={...engine,placeTower:placeLegacyTower};
