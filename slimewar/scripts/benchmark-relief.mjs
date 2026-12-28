// Run from a Slimewar checkout. Pass a second checkout path for pixel parity.
// This measures CPU rendering only. No browser compositing or device timings.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function measure(root) {
  const load = name => import(pathToFileURL(resolve(root, 'src', name + '.js')));
  const { createLevel } = await load('engine');
  const { battlefieldOverview } = await load('diorama');
  const { createModelSurface } = await load('model-renderer');
  let frame;
  const context = {
    createImageData: (w, h) => ({data: new Uint8ClampedArray(w*h*4)}),
    putImageData(image) { frame = image.data; },
  };
  const paint = createModelSurface({width:480, getContext:()=>context});
  const digests = [];
  for (const variant of ['campaign', 'dense', 'extreme']) {
    const state = createLevel(100);
    // Synthetic rendering snapshots only. Never advance or persist them.
    if (variant !== 'campaign') {
      for (const [i, tile] of state.tiles.entries()) {
        tile.elevation = variant === 'dense' ? ((i%21)-10)*10 : ((tile.x+tile.y)%2 ? 1000 : -1000);
        tile.slime = i%4 ? 1 : 0;
        state.flood.depths[i] = tile.slime ? 100 : 0;
      }
    }
    const start = performance.now();
    const scene = battlefieldOverview(state);
    const buildMs = performance.now()-start;
    const times = [], hash = createHash('sha256');
    for (let step=0; step<12; step++) {
      frame = null;
      const before = performance.now();
      paint(scene, step*Math.PI/6, .8);
      times.push(performance.now()-before);
      assert.ok(frame?.includes(255));
      hash.update(frame);
    }
    times.sort((a,b)=>a-b);
    const sha256 = hash.digest('hex');
    digests.push(sha256);
    console.log(JSON.stringify({root, variant, triangles:scene.triangles.length, sha256,
      buildMs:Math.round(buildMs), medianPaintMs:Math.round((times[5]+times[6])/2),
      maxPaintMs:Math.round(times[11])}));
  }
  return digests;
}

const current = await measure(process.cwd());
if (process.argv[2]) assert.deepEqual(current, await measure(process.argv[2]));
