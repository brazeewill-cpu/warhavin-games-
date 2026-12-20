import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [baselineInput, candidateInput, output] = process.argv.slice(2);
if (!baselineInput || !candidateInput || process.argv.length > 5) {
  console.error('Usage: node scripts/benchmark-checkpoint-validation.mjs BASELINE_ROOT CANDIDATE_ROOT [OUTPUT_JSON]');
  process.exit(2);
}
const baselineRoot = resolve(baselineInput);
const candidateRoot = resolve(candidateInput);
assert.notEqual(baselineRoot, candidateRoot, 'Choose two actual Slimewar source trees.');

const seed = 24681357;
const startingCoins = 2500;
const checkpointAt = 1794700000000;
const warmupPairs = 6;
const measuredPairs = 15;
const placements = [
  ['bolt', 5, 5], ['frost', 6, 5], ['mortar', 7, 5], ['barracks', 4, 6],
  ['barrier', 5, 6], ['arc', 6, 6], ['barracks', 7, 6], ['medic', 5, 7],
  ['relay', 6, 7], ['barrier', 7, 7],
];
const front = { x: 40, y: 30, width: 100, height: 40 };
const scenarios = [
  { name: 'native-checkpoint', dense: false, operationsPerBatch: 10 },
  { name: 'dense-checkpoint', dense: true, operationsPerBatch: 10 },
];
const sha256 = value => createHash('sha256').update(value).digest('hex');

async function sourceFile(root, relativePath) {
  const path = join(root, relativePath);
  return { path, sha256: sha256(await readFile(path)) };
}

async function metadata(root) {
  const [storage, engine, flood, checkpoints, packageJson] = await Promise.all([
    sourceFile(root, 'src/storage.js'),
    sourceFile(root, 'src/engine.js'),
    sourceFile(root, 'src/flood.js'),
    sourceFile(root, 'src/checkpoints.js'),
    readFile(join(root, 'package.json'), 'utf8'),
  ]);
  const { name, version } = JSON.parse(packageJson);
  return { root, name, version, packageJsonSha256: sha256(packageJson), storage, engine, flood, checkpoints };
}

async function load(root) {
  const source = await metadata(root);
  const [storage, engine, flood] = await Promise.all([
    import(pathToFileURL(source.storage.path)),
    import(pathToFileURL(source.engine.path)),
    import(pathToFileURL(source.flood.path)),
  ]);
  return { source, storage, engine, flood };
}

const [baseline, candidate] = await Promise.all([load(baselineRoot), load(candidateRoot)]);
assert.equal(baseline.source.name, 'slimewar');
assert.equal(baseline.source.name, candidate.source.name, 'Compare two versions of the same package.');
assert.notEqual(baseline.source.engine.sha256, candidate.source.engine.sha256, 'Compare two versions of engine validation.');
for (const module of ['storage', 'flood', 'checkpoints']) {
  assert.equal(baseline.source[module].sha256, candidate.source[module].sha256, 'Keep ' + module + ' unchanged to isolate engine validation.');
}

function fixture({ engine, flood }, { dense }) {
  const state = engine.createLevel(2, 'campaign', seed);
  state.coins = startingCoins;
  for (const [type, x, y] of placements) {
    assert.ok(engine.placeTower(state, type, x, y).ok, 'Expected legal ' + type + ' placement at ' + x + ',' + y);
  }
  if (dense) {
    for (let y = front.y; y < front.y + front.height; y++) {
      for (let x = front.x; x < front.x + front.width; x++) {
        const tile = state.tiles[y * state.width + x];
        assert.equal(tile.slime, 0, 'The synthetic front must not overlap existing Flood.');
        tile.terrain = 'grass';
        tile.slime = tile.maxSlime - ((x + y) % 11) / 4;
        tile.slow = ((x + y) % 11) * 0.04;
        flood.setFloodDepth(state, tile, 15 + (x + y) % 11);
      }
    }
  }
  assert.ok(engine.startWave(state).ok);
  engine.tick(state, 0.3);
  assert.equal(state.tiles.length, 20_000);
  assert.equal(state.phase, 'wave');
  assert.equal(state.cheats.enabled, false);
  assert.ok(engine.validateState(state));
  return state;
}

function checkpointState(state) {
  return { ...state, session: { speed: 1, paused: false }, checkpointAt, events: [] };
}

function checkpointPreparer({ engine, storage }) {
  return state => {
    if (!engine.validateState(state)) throw new TypeError('The checkpoint fixture must be a valid game state.');
    return storage.encodeState(checkpointState(state));
  };
}

function time(operation, input, operationsPerBatch) {
  let value;
  const start = performance.now();
  for (let op = 0; op < operationsPerBatch; op++) value = operation(input);
  return { batchMs: performance.now() - start, value };
}

function median(values) {
  return values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];
}

function paired(beforeFn, afterFn, beforeInput, afterInput, operationsPerBatch, verify) {
  const rawPairs = [];
  for (let pair = 0; pair < warmupPairs + measuredPairs; pair++) {
    let before, after;
    const baselineFirst = pair % 2 === 0;
    if (baselineFirst) {
      before = time(beforeFn, beforeInput, operationsPerBatch);
      after = time(afterFn, afterInput, operationsPerBatch);
    } else {
      after = time(afterFn, afterInput, operationsPerBatch);
      before = time(beforeFn, beforeInput, operationsPerBatch);
    }
    verify(before.value, after.value);
    if (pair >= warmupPairs) {
      rawPairs.push({ baselineFirst, baselineBatchMs: before.batchMs, candidateBatchMs: after.batchMs });
    }
  }
  return {
    operationsPerBatch, rawPairs,
    baselineMedianMsPerOperation: median(rawPairs.map(pair => pair.baselineBatchMs / operationsPerBatch)),
    candidateMedianMsPerOperation: median(rawPairs.map(pair => pair.candidateBatchMs / operationsPerBatch)),
    fasterPairs: rawPairs.filter(pair => pair.candidateBatchMs < pair.baselineBatchMs).length,
  };
}

const prepareBaseline = checkpointPreparer(baseline);
const prepareCandidate = checkpointPreparer(candidate);
const results = [];
for (const scenario of scenarios) {
  const { name, operationsPerBatch } = scenario;
  const initial = fixture(baseline, scenario);
  assert.deepEqual(fixture(candidate, scenario), initial, 'Complete initial state parity for ' + name);
  const inputCopy = structuredClone(initial);
  const expectedState = checkpointState(initial);
  const baselineSnapshot = prepareBaseline(initial);
  const candidateSnapshot = prepareCandidate(initial);
  const baselinePayload = JSON.stringify(baselineSnapshot);
  const candidatePayload = JSON.stringify(candidateSnapshot);
  assert.equal(candidatePayload, baselinePayload, 'Identical checkpoint transport for ' + name);
  assert.equal(candidateSnapshot.encoding, 'tile-runs-v1');

  const baselineReadsCandidate = baseline.storage.decodeState(JSON.parse(candidatePayload));
  const candidateReadsBaseline = candidate.storage.decodeState(JSON.parse(baselinePayload));
  assert.deepEqual(baselineReadsCandidate, expectedState);
  assert.deepEqual(candidateReadsBaseline, expectedState);
  assert.ok(baseline.engine.validateState(baselineReadsCandidate) && candidate.engine.validateState(candidateReadsBaseline));

  const validation = paired(baseline.engine.validateState, candidate.engine.validateState, initial, initial,
    operationsPerBatch, (before, after) => {
      assert.equal(before, true);
      assert.equal(after, true);
    });
  const checkpoint = paired(prepareBaseline, prepareCandidate, initial, initial,
    operationsPerBatch, (before, after) => {
      assert.equal(JSON.stringify(before), baselinePayload);
      assert.equal(JSON.stringify(after), baselinePayload);
    });
  assert.deepEqual(initial, inputCopy, 'Preparing checkpoints must preserve fixture state.');

  results.push({
    name, tileCount: initial.tiles.length, wetTileCount: initial.tiles.filter(tile => tile.slime > 0).length,
    encoding: candidateSnapshot.encoding, runCount: candidateSnapshot.runs.length,
    transportBytes: Buffer.byteLength(candidatePayload, 'utf8'), transportSha256: sha256(candidatePayload),
    completeStateMatched: true, identicalTransportBytes: true,
    crossRestore: { baselineReadsCandidate: true, candidateReadsBaseline: true },
    validation, checkpoint,
  });
}
assert.deepEqual(await metadata(baselineRoot), baseline.source, 'Baseline sources changed during the comparison.');
assert.deepEqual(await metadata(candidateRoot), candidate.source, 'Candidate sources changed during the comparison.');
const report = {
  comparison: 'checkpoint-validation',
  scope: 'validateState and checkpoint preparation on the current Node host. Preparation validates the live fixture, supplies fixed session and checkpoint metadata, clears transient events in the snapshot and calls the real encodeState. Internal copying and possible runtime GC are included. Fixture setup, external JSON transport conversion, parity checks, hashing, scheduling and persistence are outside timing. Device performance is unmeasured.',
  node: process.version,
  host: { platform: process.platform, arch: process.arch, availableParallelism: availableParallelism() },
  baselineEngineSha256: baseline.source.engine.sha256,
  candidateEngineSha256: candidate.source.engine.sha256,
  sources: { baseline: baseline.source, candidate: candidate.source },
  fixture: {
    campaignLevel: 2, seed, startingCoins, buildPlacements: placements, tileCount: 20_000, activeSeconds: 0.3,
    denseFront: { ...front, description: '4,000 grass cells with varied slime, slow and depth.' },
    checkpointAt, session: { speed: 1, paused: false }, transientEventsCleared: true,
  },
  warmupPairs, measuredPairs,
  completeStateMatched: results.every(result => result.completeStateMatched),
  identicalTransportBytes: results.every(result => result.identicalTransportBytes),
  results,
};
const json = JSON.stringify(report, null, 2) + '\n';
if (output) await writeFile(resolve(output), json);
process.stdout.write(json);
