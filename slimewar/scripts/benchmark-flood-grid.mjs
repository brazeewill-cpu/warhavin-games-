import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const [baselineInput, candidateInput, output] = args;
if (!baselineInput || args.length > 3) {
  console.error('Usage: node scripts/benchmark-flood-grid.mjs BASELINE_FLOOD [CANDIDATE_FLOOD] [OUTPUT_JSON]');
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

async function readSource(path) {
  const source = await readFile(path, 'utf8');
  return { source, metadata: { path, sha256: createHash('sha256').update(source).digest('hex') } };
}

function gridScan(source) {
  const match = source.match(/^function assertGrid\(state(?:, collectBoard = false)?\) \{\n([\s\S]*?)^\}/m);
  assert.ok(match, 'Expected the source of assertGrid.');
  return match[1].replace(/^\s*\/\/.*$/gm, '');
}

function matchSource(scan, pattern) {
  const match = scan.match(pattern);
  assert.ok(match, `Expected assertGrid source to match ${pattern}.`);
  return match[0];
}

const { source: beforeSource, metadata: baselineSource } = await readSource(baselinePath);
const { source: afterSource, metadata: candidateSource } = await readSource(candidatePath);
assert.notEqual(baselineSource.sha256, candidateSource.sha256);
const beforeScan = gridScan(beforeSource);
const afterScan = gridScan(afterSource);
const gridCoordinateScan = {
  description: 'Source expression evaluations for the expected coordinates in a complete valid assertGrid scan. These counts do not estimate machine instructions.',
  baselineLoop: matchSource(beforeScan, /for \(let index = 0; index < state\.tiles\.length; index\+\+\)/),
  baselineChecks: matchSource(beforeScan, /tile\.x !== index % state\.width \|\| tile\.y !== Math\.floor\(index \/ state\.width\)/),
  candidateRows: matchSource(afterScan, /for \(let y = 0; y < height; y\+\+\)/),
  candidateColumns: matchSource(afterScan, /for \(let x = 0; x < width; x\+\+, index\+\+\)/),
  candidateChecks: matchSource(afterScan, /tile\.x !== x \|\| tile\.y !== y/),
};
assert.doesNotMatch(afterScan, /[%/]|Math\.floor/, 'Candidate scan should lack coordinate remainder and division expressions.');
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
  assert.ok(baselineEngine.validateState(state) && candidateEngine.validateState(state));
  return state;
}

function advance(solver, state) {
  solver.advanceFloodWater(state, secondsPerCall, generatedPointsPerCall);
}

function probe(solver, initial) {
  const state = structuredClone(initial);
  const tiles = state.tiles;
  const reads = { total: 0, gridValidation: 0, relaxation: 0 };
  state.tiles = new Proxy(tiles, {
    get(target, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key)) {
        const stack = new Error().stack;
        reads.total++;
        if (stack.includes('at assertGrid (')) {
          assert.equal(Number(key), reads.gridValidation, 'Expected grid reads in linear tile order.');
          reads.gridValidation++;
        }
        if (stack.includes('at relax (')) reads.relaxation++;
      }
      return Reflect.get(target, key, receiver);
    },
  });
  advance(solver, state);
  state.tiles = tiles;
  return { state, reads };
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
  }
  trials.push({ name, initial, beforeSamplesMs, afterSamplesMs });
}

// Probe after timing to keep Proxy instrumentation out of every timed batch.
const results = [];
for (const { name, initial, beforeSamplesMs, afterSamplesMs } of trials) {
  const before = probe(baseline, initial);
  const after = probe(candidate, initial);
  const reference = structuredClone(initial);
  advance(baseline, reference);
  assert.deepEqual(before.state, reference);
  assert.deepEqual(after.state, reference);
  assert.equal(before.reads.gridValidation, 20_000);
  assert.ok(before.reads.relaxation > 0);
  assert.deepEqual(after.reads, before.reads, 'Indexed reads should agree in every category.');
  const { width, height } = initial;
  const cells = before.reads.gridValidation;
  results.push({
    fixture: name,
    wetCells: initial.tiles.filter(tile => tile.slime > 0).length,
    gridDimensions: { width, height, cells },
    coordinateOperationsFromSource: {
      before: { remainders: cells, divisions: cells, floors: cells, columnIncrements: 0, rowIncrements: 0 },
      after: { remainders: 0, divisions: 0, floors: 0, columnIncrements: cells, rowIncrements: height },
    },
    beforeTileReads: before.reads.total,
    afterTileReads: after.reads.total,
    beforeGridValidationTileReads: before.reads.gridValidation,
    afterGridValidationTileReads: after.reads.gridValidation,
    beforeRelaxationTileReads: before.reads.relaxation,
    afterRelaxationTileReads: after.reads.relaxation,
    beforeMedianMsPerCall: median(beforeSamplesMs),
    afterMedianMsPerCall: median(afterSamplesMs),
    beforeSamplesMs,
    afterSamplesMs,
    fasterPairs: beforeSamplesMs.filter((ms, index) => afterSamplesMs[index] < ms).length,
    probeAndTimedFullStateParity: true,
  });
}
assert.deepEqual((await readSource(baselinePath)).metadata, baselineSource, 'Baseline solver changed during the benchmark.');
assert.deepEqual((await readSource(candidatePath)).metadata, candidateSource, 'Candidate solver changed during the benchmark.');

const report = {
  scope: 'Controlled Node comparison of real advanceFloodWater calls. Timings include solver work and possible runtime GC. Setup, cloning, read probes, comparisons and rendering are outside timing. Device performance is unmeasured.',
  node: process.version,
  baselineSource,
  candidateSource,
  gridCoordinateScan,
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
