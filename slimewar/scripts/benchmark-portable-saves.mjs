import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { crc32 } from 'node:zlib';

const [baselineInput, candidateInput, output] = process.argv.slice(2);
if (!baselineInput || !candidateInput || process.argv.length > 5) {
  console.error('Usage: node scripts/benchmark-portable-saves.mjs BASELINE_ROOT CANDIDATE_ROOT [OUTPUT_JSON]');
  process.exit(2);
}
const baselineRoot = resolve(baselineInput);
const candidateRoot = resolve(candidateInput);
assert.notEqual(baselineRoot, candidateRoot, 'Choose two actual Slimewar source trees.');

const seed = 24681357;
const startingCoins = 2500;
const warmupPairs = 6;
const measuredPairs = 15;
const placements = [
  ['bolt', 5, 5], ['frost', 6, 5], ['mortar', 7, 5], ['barracks', 4, 6],
  ['barrier', 5, 6], ['arc', 6, 6], ['barracks', 7, 6], ['medic', 5, 7],
  ['relay', 6, 7], ['barrier', 7, 7],
];
const front = { x: 40, y: 30, width: 100, height: 40 };
const scenarios = [
  { name: 'native-compact', dense: false, raw: false, operationsPerBatch: 3 },
  { name: 'dense-compact', dense: true, raw: false, operationsPerBatch: 3 },
  { name: 'native-raw-extension', dense: false, raw: true, operationsPerBatch: 1 },
];
const sha256 = value => createHash('sha256').update(value).digest('hex');

async function sourceFile(root, relativePath) {
  const path = join(root, relativePath);
  return { path, sha256: sha256(await readFile(path)) };
}

async function metadata(root) {
  const [portable, storage, engine, flood, validate, packageJson] = await Promise.all([
    sourceFile(root, 'src/portable.js'),
    sourceFile(root, 'src/storage.js'),
    sourceFile(root, 'src/engine.js'),
    sourceFile(root, 'src/flood.js'),
    sourceFile(root, 'src/validate.js'),
    readFile(join(root, 'package.json'), 'utf8'),
  ]);
  const { name, version } = JSON.parse(packageJson);
  return { root, name, version, packageJsonSha256: sha256(packageJson), portable, storage, engine, flood, validate };
}

async function load(root) {
  const source = await metadata(root);
  const [portable, engine, flood] = await Promise.all([
    import(pathToFileURL(source.portable.path)),
    import(pathToFileURL(source.engine.path)),
    import(pathToFileURL(source.flood.path)),
  ]);
  return { source, portable, engine, flood };
}

const [baseline, candidate] = await Promise.all([load(baselineRoot), load(candidateRoot)]);
assert.equal(baseline.source.name, 'slimewar');
assert.equal(baseline.source.name, candidate.source.name, 'Compare two versions of the same package.');
assert.notEqual(baseline.source.portable.sha256, candidate.source.portable.sha256, 'Compare two implementations of portable saves.');
for (const module of ['storage', 'engine', 'flood', 'validate']) {
  assert.equal(baseline.source[module].sha256, candidate.source[module].sha256, 'Keep ' + module + ' unchanged to isolate portable saves.');
}

function fixture({ engine, flood }, { dense, raw }) {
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
  if (raw) state.tiles.at(-1).benchmarkExtension = { 'note"\\details': '守望 🌊 — Flood', values: [1, null, true, false] };
  assert.equal(state.tiles.length, 20_000);
  assert.equal(state.phase, 'wave');
  assert.equal(state.cheats.enabled, false);
  assert.ok(engine.validateState(state));
  return state;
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

function codeMetadata(code) {
  const codeBytes = Buffer.from(code, 'utf8');
  const envelope = JSON.parse(code);
  const payloadBytes = Buffer.from(envelope.payload, 'utf8');
  assert.equal(envelope.format, 'slimewar-checkpoint');
  assert.equal(envelope.version, 1);
  assert.equal(envelope.checksum, crc32(payloadBytes).toString(16).padStart(8, '0'));
  const snapshot = JSON.parse(envelope.payload);
  return {
    encoding: snapshot.encoding, runCount: snapshot.runs?.length ?? null,
    codeBytes: codeBytes.length, codeSha256: sha256(codeBytes),
    payloadBytes: payloadBytes.length, payloadSha256: sha256(payloadBytes),
    checksum: envelope.checksum, checksumVerified: true,
  };
}

const results = [];
for (const scenario of scenarios) {
  const { name, raw, operationsPerBatch } = scenario;
  const initial = fixture(baseline, scenario);
  assert.deepEqual(fixture(candidate, scenario), initial, 'Complete initial state parity for ' + name);
  const inputCopy = structuredClone(initial);
  const baselineCode = baseline.portable.encodePortableSave(initial);
  const candidateCode = candidate.portable.encodePortableSave(initial);
  assert.equal(candidateCode, baselineCode, 'Identical portable code for ' + name);
  const transport = codeMetadata(candidateCode);
  assert.equal(transport.encoding, raw ? 'raw-v1' : 'tile-runs-v1');

  const baselineReadsCandidate = baseline.portable.decodePortableSave(candidateCode);
  const candidateReadsBaseline = candidate.portable.decodePortableSave(baselineCode);
  const expectedState = { ...initial, events: [] };
  assert.deepEqual(baselineReadsCandidate.state, expectedState);
  assert.deepEqual(candidateReadsBaseline.state, expectedState);
  assert.ok(baseline.engine.validateState(baselineReadsCandidate.state) && candidate.engine.validateState(candidateReadsBaseline.state));
  assert.deepEqual(candidateReadsBaseline.summary, baselineReadsCandidate.summary);
  assert.equal(candidateReadsBaseline.summary.bytes, transport.codeBytes);
  const expected = { state: expectedState, summary: baselineReadsCandidate.summary };

  const encode = paired(baseline.portable.encodePortableSave, candidate.portable.encodePortableSave, initial,
    initial, operationsPerBatch, (before, after) => {
      assert.equal(before, baselineCode);
      assert.equal(after, baselineCode);
    });
  const decode = paired(baseline.portable.decodePortableSave, candidate.portable.decodePortableSave, candidateCode,
    baselineCode, operationsPerBatch, (before, after) => {
      assert.deepEqual(before, expected);
      assert.deepEqual(after, expected);
    });
  assert.deepEqual(initial, inputCopy, 'Benchmark operations must preserve fixture state.');

  results.push({
    name, tileCount: initial.tiles.length, wetTileCount: initial.tiles.filter(tile => tile.slime > 0).length,
    ...transport, summary: candidateReadsBaseline.summary,
    completeStateMatched: true, identicalCodeBytes: true,
    crossRestore: { baselineReadsCandidate: true, candidateReadsBaseline: true },
    encode, decode,
  });
}
assert.deepEqual(await metadata(baselineRoot), baseline.source, 'Baseline sources changed during the comparison.');
assert.deepEqual(await metadata(candidateRoot), candidate.source, 'Candidate sources changed during the comparison.');
const report = {
  comparison: 'portable-saves',
  scope: 'Portable encode and decode calls on the current Node host. Encode includes the production self-read check. Internal copying, portable validation, CRC32 and possible runtime GC are included. Fixture setup, independent checksum checks, parity checks, hashing and persistence are outside timing. Device performance is unmeasured.',
  node: process.version,
  host: { platform: process.platform, arch: process.arch, availableParallelism: availableParallelism() },
  baselinePortableSha256: baseline.source.portable.sha256,
  candidatePortableSha256: candidate.source.portable.sha256,
  sources: { baseline: baseline.source, candidate: candidate.source },
  fixture: {
    campaignLevel: 2, seed, startingCoins, buildPlacements: placements, tileCount: 20_000, activeSeconds: 0.3,
    denseFront: { ...front, description: '4,000 grass cells with varied slime, slow and depth.' },
    rawExtension: 'A Unicode-bearing extension with an escaped key on the final native tile.',
  },
  warmupPairs, measuredPairs,
  completeStateMatched: results.every(result => result.completeStateMatched),
  identicalCodeBytes: results.every(result => result.identicalCodeBytes),
  checksumVerified: results.every(result => result.checksumVerified),
  results,
};
const json = JSON.stringify(report, null, 2) + '\n';
if (output) await writeFile(resolve(output), json);
process.stdout.write(json);
