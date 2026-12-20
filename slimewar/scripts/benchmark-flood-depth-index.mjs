import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const [baselineInput, candidateInput, output] = args;
if (!baselineInput || args.length > 3) {
  console.error('Usage: node scripts/benchmark-flood-depth-index.mjs BASELINE_FLOOD [CANDIDATE_FLOOD] [OUTPUT_JSON]');
  process.exit(2);
}
const baselinePath = resolve(baselineInput);
const candidatePath = resolve(candidateInput ?? fileURLToPath(new URL('../src/flood.js', import.meta.url)));
assert.notEqual(baselinePath, candidatePath, 'Choose two actual Flood solver files.');
const warmups = 8;
const rounds = 15;
const callsPerRound = 30;
const secondsPerCall = 0.1;
const generatedPointsPerCall = 10;
const sha256 = text => createHash('sha256').update(text).digest('hex');

async function sourceMetadata(path) {
  return { path, sha256: sha256(await readFile(path)) };
}

const baselineSource = await sourceMetadata(baselinePath);
const candidateSource = await sourceMetadata(candidatePath);
assert.notEqual(baselineSource.sha256, candidateSource.sha256);
const baseline = await import(pathToFileURL(baselinePath));
const candidate = await import(pathToFileURL(candidatePath));
const baselineEngine = await import(pathToFileURL(join(dirname(baselinePath), 'engine.js')));
const candidateEngine = await import(pathToFileURL(join(dirname(candidatePath), 'engine.js')));

function fixture(frontWidth, frontHeight) {
  const state = baselineEngine.createLevel(2);
  for (let y = 30; y < 30 + frontHeight; y++) {
    for (let x = 40; x < 40 + frontWidth; x++) {
      const tile = state.tiles[y * state.width + x];
      tile.terrain = 'grass';
      tile.slime = tile.maxSlime;
      baseline.setFloodDepth(state, tile, 15 + (x + y) % 11);
    }
  }
  assert.equal(state.tiles.length, 20_000);
  assert.equal(state.tiles.filter(tile => tile.slime > 0).length, 10 + frontWidth * frontHeight);
  assert.ok(state.flood.depths, 'These fixtures need stored depths.');
  assert.ok(baselineEngine.validateState(state) && candidateEngine.validateState(state));
  return state;
}

function advance(solver, state) {
  solver.advanceFloodWater(state, secondsPerCall, generatedPointsPerCall);
}

function probe(solver, initial) {
  const state = structuredClone(initial);
  const { tiles, flood } = state;
  const indexedTileReads = { total: 0, gridValidation: 0, relaxation: 0 };
  const tileProperties = { x: 0, y: 0, slime: 0 };
  let storedDepthReads = 0;
  const tileHandler = {
    get(target, key, receiver) {
      if (Object.hasOwn(tileProperties, key) && new Error().stack.includes('at assertGrid (')) tileProperties[key]++;
      return Reflect.get(target, key, receiver);
    },
  };
  state.flood = new Proxy(flood, {
    get(target, key, receiver) {
      if (key === 'depths' && new Error().stack.includes('at assertGrid (')) storedDepthReads++;
      return Reflect.get(target, key, receiver);
    },
  });
  state.tiles = new Proxy(tiles.map(tile => new Proxy(tile, tileHandler)), {
    get(target, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key)) {
        const stack = new Error().stack;
        indexedTileReads.total++;
        if (stack.includes('at assertGrid (')) {
          assert.equal(Number(key), indexedTileReads.gridValidation, 'Expected grid reads in linear tile order.');
          indexedTileReads.gridValidation++;
        }
        if (stack.includes('at relax (')) indexedTileReads.relaxation++;
      }
      return Reflect.get(target, key, receiver);
    },
  });
  advance(solver, state);
  state.tiles = tiles;
  state.flood = flood;
  return { state, indexedTileReads, tileProperties, storedDepthReads };
}

function time(solver, state) {
  const start = performance.now();
  for (let call = 0; call < callsPerRound; call++) advance(solver, state);
  return (performance.now() - start) / callsPerRound;
}

const median = samples => samples.toSorted((a, b) => a - b)[Math.floor(samples.length / 2)];
const configurations = [
  { name: 'sparse-course', width: 0, height: 0 },
  { name: 'wet-front-1010', width: 50, height: 20 },
  { name: 'wet-front-4010', width: 100, height: 40 },
];
const trials = [];
for (const { name, width, height } of configurations) {
  const initial = fixture(width, height);
  const beforeSamplesMs = [];
  const afterSamplesMs = [];
  let finalStateSha256;
  for (let round = 0; round < warmups + rounds; round++) {
    const before = structuredClone(initial);
    const after = structuredClone(initial);
    let beforeMs;
    let afterMs;
    if (round % 2 === 0) {
      beforeMs = time(baseline, before);
      afterMs = time(candidate, after);
    } else {
      afterMs = time(candidate, after);
      beforeMs = time(baseline, before);
    }
    assert.deepEqual(after, before, `Complete state parity after ${name}, batch ${round + 1}`);
    assert.ok(baselineEngine.validateState(before) && candidateEngine.validateState(after));
    if (round >= warmups) {
      beforeSamplesMs.push(beforeMs);
      afterSamplesMs.push(afterMs);
    }
    if (round === warmups + rounds - 1) {
      finalStateSha256 = sha256(JSON.stringify(after));
      assert.equal(finalStateSha256, sha256(JSON.stringify(before)), `Final serialized state parity for ${name}`);
    }
  }
  trials.push({ name, initial, beforeSamplesMs, afterSamplesMs, finalStateSha256 });
}

// Probe after timing to keep Proxy instrumentation out of every timed batch.
const results = [];
for (const { name, initial, beforeSamplesMs, afterSamplesMs, finalStateSha256 } of trials) {
  const before = probe(baseline, initial);
  const after = probe(candidate, initial);
  const reference = structuredClone(initial);
  advance(baseline, reference);
  assert.deepEqual(before.state, reference);
  assert.deepEqual(after.state, reference);
  assert.equal(before.indexedTileReads.gridValidation, 20_000);
  assert.ok(before.indexedTileReads.relaxation > 0);
  assert.deepEqual(after.indexedTileReads, before.indexedTileReads, 'Indexed reads should agree in every category.');
  const { width, height } = initial;
  const cells = before.indexedTileReads.gridValidation;
  const wetCells = initial.tiles.filter(tile => tile.slime > 0).length;
  // The baseline rechecks occupancy and re-reads both coordinates per wet tile.
  assert.deepEqual(before.tileProperties, { x: cells + wetCells, y: cells + wetCells, slime: 2 * cells + wetCells });
  assert.deepEqual(after.tileProperties, { x: cells, y: cells, slime: 2 * cells });
  // Each solve reads depths once in validateFloodWater. Accumulation reads it
  // twice per wet tile in the baseline and once for the whole grid in the candidate.
  assert.equal(before.storedDepthReads, 1 + 2 * wetCells);
  assert.equal(after.storedDepthReads, 2);
  results.push({
    fixture: name,
    wetCells,
    gridDimensions: { width, height, cells },
    gridValidationTilePropertyReads: {
      before: before.tileProperties,
      after: after.tileProperties,
    },
    gridValidationStoredDepthReads: { before: before.storedDepthReads, after: after.storedDepthReads },
    beforeTileReads: before.indexedTileReads.total,
    afterTileReads: after.indexedTileReads.total,
    beforeGridValidationTileReads: before.indexedTileReads.gridValidation,
    afterGridValidationTileReads: after.indexedTileReads.gridValidation,
    beforeRelaxationTileReads: before.indexedTileReads.relaxation,
    afterRelaxationTileReads: after.indexedTileReads.relaxation,
    beforeMedianMsPerCall: median(beforeSamplesMs),
    afterMedianMsPerCall: median(afterSamplesMs),
    beforeSamplesMs,
    afterSamplesMs,
    fasterPairs: beforeSamplesMs.filter((ms, index) => afterSamplesMs[index] < ms).length,
    probeAndTimedFullStateParity: true,
    finalStateSha256,
  });
}
assert.deepEqual(await sourceMetadata(baselinePath), baselineSource, 'Baseline solver changed during the benchmark.');
assert.deepEqual(await sourceMetadata(candidatePath), candidateSource, 'Candidate solver changed during the benchmark.');

const report = {
  scope: 'Controlled Node comparison of real advanceFloodWater calls. Timings include solver work and possible runtime GC. Setup, cloning, read probes, comparisons and rendering are outside timing. Device performance is unmeasured.',
  node: process.version,
  baselineSource,
  candidateSource,
  gridValidationPropertyProbe: 'Untimed Proxy accesses whose stacks contain assertGrid, including calls to validateFloodWater. Property read counts describe observed JavaScript operations and cannot estimate machine instructions.',
  warmups,
  rounds,
  callsPerRound,
  secondsPerCall,
  generatedPointsPerCall,
  fixtures: {
    'sparse-course': 'The native level 2 course with 10 initially occupied cells.',
    'wet-front-1010': 'The native level 2 course plus a separate 50 by 20 front with mixed depths.',
    'wet-front-4010': 'The native level 2 course plus a separate 100 by 40 front with mixed depths.',
  },
  results,
};
const json = JSON.stringify(report, null, 2) + '\n';
if (output) await writeFile(resolve(output), json);
process.stdout.write(json);
