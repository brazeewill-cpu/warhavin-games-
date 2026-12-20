import assert from 'node:assert/strict';
import { createLevel, placeTower, startWave, tick } from '../../src/engine.js';

export function contestedFlag() {
  // Replay the 0.82.0 six-second placement study up to its 560-second cutoff.
  const battle = createLevel(83, 'campaign', 73491);
  const moves = [[37, 76], [32, 82], [36, 77], [31, 80], [32, 80], [36, 78], [33, 81], [33, 80]];
  for (let step = 0; step < 5600; step++) {
    if (step % 60 === 0 && step / 60 < moves.length) {
      assert.ok(placeTower(battle, 'bolt', ...moves[step / 60]).ok);
    }
    if (!step) assert.ok(startWave(battle).ok);
    tick(battle, .1);
  }
  return battle;
}
