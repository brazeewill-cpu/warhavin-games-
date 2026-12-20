import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const [baselineInput, candidateInput, output] = args;
if (!baselineInput || args.length > 3) {
  console.error('Usage: node scripts/benchmark-flood-transfer.mjs BASELINE_FLOOD [CANDIDATE_FLOOD] [OUTPUT_JSON]');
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
  const { tiles } = state;
  const { depths } = state.flood;
  const indexedTileReads = { total: 0, gridValidation: 0, relaxation: 0 };
  const relaxEdge = { wetEdgeAttempts: 0, depthReads: 0, depthWrites: 0 };
  const isIndex = key => typeof key === 'string' && /^\d+$/.test(key);
  state.flood.depths = new Proxy(depths, {
    get(target, key, receiver) {
      if (isIndex(key) && new Error().stack.includes('at relaxEdge (')) relaxEdge.depthReads++;
      return Reflect.get(target, key, receiver);
    },
    set(target, key, value, receiver) {
      if (isIndex(key) && new Error().stack.includes('at relaxEdge (')) relaxEdge.depthWrites++;
      return Reflect.set(target, key, value, receiver);
    },
  });
  state.tiles = new Proxy(tiles, {
    get(target, key, receiver) {
      const value = Reflect.get(target, key, receiver);
      if (isIndex(key)) {
        const stack = new Error().stack;
        indexedTileReads.total++;
        if (stack.includes('at assertGrid (')) {
          assert.equal(Number(key), indexedTileReads.gridValidation, 'Expected grid reads in linear tile order.');
          indexedTileReads.gridValidation++;
        }
        if (stack.includes('at relax (')) indexedTileReads.relaxation++;
        if (stack.includes('at relaxEdge (') && value.slime > 0) relaxEdge.wetEdgeAttempts++;
      }
      return value;
    },
  });
  advance(solver, state);
  state.tiles = tiles;
  state.flood.depths = depths;
  return { state, indexedTileReads, relaxEdge };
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
const candidateReusesDepth = (await readFile(candidatePath, 'utf8')).includes('const afterEastDepth =');
const baselineReusesDepth = (await readFile(baselinePath, 'utf8')).includes('const afterEastDepth =');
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
  const { wetEdgeAttempts, depthWrites } = before.relaxEdge;
  assert.ok(wetEdgeAttempts > 0 && depthWrites > 0);
  assert.equal(depthWrites % 2, 0, 'A positive transfer writes two depths.');
  assert.equal(after.relaxEdge.wetEdgeAttempts, wetEdgeAttempts);
  assert.equal(after.relaxEdge.depthWrites, depthWrites);
  const shares = initial.tiles.filter((tile, index, tiles) =>
    tile.slime > 0 && tile.x + 1 < width && tile.y + 1 < height
    && tiles[index + 1].slime > 0 && tiles[index + width].slime > 0).length * 3;
  const previousReads = 2 * wetEdgeAttempts - (baselineReusesDepth ? shares : 0);
  assert.ok(before.relaxEdge.depthReads === previousReads
    || before.relaxEdge.depthReads === 3 * wetEdgeAttempts + depthWrites / 2);
  assert.equal(after.relaxEdge.depthReads, 2 * wetEdgeAttempts - (candidateReusesDepth ? shares : 0));
  results.push({
    fixture: name,
    wetCells,
    gridDimensions: { width, height, cells },
    relaxEdge: { before: before.relaxEdge, after: after.relaxEdge },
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

const staleDepthState = fixture(0, 0);
const dryIndices = [];
for (const [index, tile] of staleDepthState.tiles.entries()) {
  if (tile.slime > 0) continue;
  staleDepthState.flood.depths[index] = 20;
  dryIndices.push(index);
  if (dryIndices.length === 3) break;
}
assert.equal(dryIndices.length, 3);
const staleDepthCandidate = structuredClone(staleDepthState);
advance(baseline, staleDepthState);
advance(candidate, staleDepthCandidate);
assert.deepEqual(staleDepthCandidate, staleDepthState);
for (const index of dryIndices) assert.ok(!Object.hasOwn(staleDepthCandidate.flood.depths, index));

assert.deepEqual(await sourceMetadata(baselinePath), baselineSource, 'Baseline solver changed during the benchmark.');
assert.deepEqual(await sourceMetadata(candidatePath), candidateSource, 'Candidate solver changed during the benchmark.');

const report = {
  scope: 'Controlled Node comparison of real advanceFloodWater calls. Timings include solver work and possible runtime GC. Setup, cloning, read probes, comparisons and rendering are outside timing. Device performance is unmeasured.',
  node: process.version,
  baselineSource,
  candidateSource,
  relaxEdgeDepthProbe: 'Untimed Proxy counts of numeric depth table reads and writes under relaxEdge. A wet edge attempt is an edge lookup with an occupied neighbor. These counts describe observed JavaScript property operations.',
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
  staleDepthProbe: { prunedDryIndices: dryIndices, fullStateParity: true },
  results,
};
const json = JSON.stringify(report, null, 2) + '\n';
if (output) await writeFile(resolve(output), json);
process.stdout.write(json);
