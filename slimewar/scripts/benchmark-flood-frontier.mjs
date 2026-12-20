import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const options = new Set();
while (args[0]?.startsWith('--')) options.add(args.shift());
const fixturesOnly = options.has('--fixtures-only');
const floodSolver = options.has('--flood-solver');
const combined = options.has('--combined');
const [baselineInput, candidateInput, output] = args;
if (!baselineInput || !candidateInput || args.length > 3 || (combined && floodSolver)
    || [...options].some(option => !['--fixtures-only', '--flood-solver', '--combined'].includes(option))) {
  console.error('Usage: node scripts/benchmark-flood-frontier.mjs [--fixtures-only] [--flood-solver|--combined] BASELINE_ROOT CANDIDATE_ROOT [OUTPUT_JSON]');
  process.exit(2);
}
const baselineRoot = resolve(baselineInput);
const candidateRoot = resolve(candidateInput);
assert.notEqual(baselineRoot, candidateRoot);

const seed = 24681357;
const startingCoins = 2500;
const warmupPairs = 8;
const measuredPairs = 15;
const placements = [
  ['bolt', 5, 5], ['frost', 6, 5], ['mortar', 7, 5], ['barracks', 4, 6],
  ['barrier', 5, 6], ['arc', 6, 6], ['barracks', 7, 6], ['medic', 5, 7],
  ['relay', 6, 7], ['barrier', 7, 7],
];
const front = { x: 40, y: 30, width: 100, height: 40 };
const scenarios = [
  { name: 'native-1x', dense: false, bankedPoints: 0, secondsPerTick: 1 / 60, ticks: 30, expectedSpreads: 0 },
  { name: 'dense-1x', dense: true, bankedPoints: 0, secondsPerTick: 1 / 60, ticks: 30, expectedSpreads: 0 },
  { name: 'dense-catch-up', dense: true, bankedPoints: 0, secondsPerTick: 0.1, ticks: 15, expectedSpreads: 0 },
  { name: 'native-funded-catch-up', dense: false, bankedPoints: 2500, secondsPerTick: 0.1, ticks: 1, expectedSpreads: 5 },
  { name: 'dense-funded-catch-up', dense: true, bankedPoints: 2500, secondsPerTick: 0.1, ticks: 1, expectedSpreads: 5 },
  { name: 'dense-funded-burst', dense: true, bankedPoints: 10000, secondsPerTick: 0.1, ticks: 1, expectedSpreads: 20 },
];
const sha256 = value => createHash('sha256').update(value).digest('hex');

async function sourceFile(root, relativePath) {
  const path = join(root, relativePath);
  return { path, sha256: sha256(await readFile(path)) };
}

async function metadata(root) {
  const [engine, flood, packageJson] = await Promise.all([
    sourceFile(root, 'src/engine.js'),
    sourceFile(root, 'src/flood.js'),
    readFile(join(root, 'package.json'), 'utf8'),
  ]);
  const { name, version } = JSON.parse(packageJson);
  return { root, name, version, packageJsonSha256: sha256(packageJson), engine, flood };
}

async function load(root) {
  const source = await metadata(root);
  const [engine, flood] = await Promise.all([
    import(pathToFileURL(source.engine.path)),
    import(pathToFileURL(source.flood.path)),
  ]);
  return { source, engine, flood };
}

const [baseline, candidate] = await Promise.all([load(baselineRoot), load(candidateRoot)]);
assert.equal(baseline.source.name, 'slimewar');
assert.equal(baseline.source.name, candidate.source.name, 'Compare two versions of the same package.');
if (floodSolver) {
  assert.equal(baseline.source.engine.sha256, candidate.source.engine.sha256, 'Use the same engine to isolate the Flood solver work.');
} else {
  assert.notEqual(baseline.source.engine.sha256, candidate.source.engine.sha256, 'Compare two versions of the engine.');
}
if (floodSolver || combined) {
  assert.notEqual(baseline.source.flood.sha256, candidate.source.flood.sha256, 'Compare two versions of the Flood solver.');
} else {
  assert.equal(baseline.source.flood.sha256, candidate.source.flood.sha256, 'Use the same Flood solver in both engines to isolate frontier work.');
}

function fixture({ engine, flood }, { dense, bankedPoints }, probe) {
  const state = engine.createLevel(2, 'campaign', seed);
  if (probe) {
    state.flood.baseGeneration = 0;
    if (probe === 'stalled') {
      for (const [i, tile] of state.tiles.entries()) {
        if (tile.slime > 0) continue;
        const adjacent = [i - 1, i + 1, i - state.width, i + state.width];
        if (adjacent.some(index => state.tiles[index]?.slime > 0)) tile.terrain = 'rock';
      }
    }
  } else {
    state.coins = startingCoins;
    for (const [type, x, y] of placements) {
      assert.ok(engine.placeTower(state, type, x, y).ok, `Expected legal ${type} placement at ${x},${y}.`);
    }
  }
  if (dense) {
    for (let y = front.y; y < front.y + front.height; y++) {
      for (let x = front.x; x < front.x + front.width; x++) {
        const tile = state.tiles[y * state.width + x];
        assert.equal(tile.slime, 0, 'The synthetic front must not overlap existing Flood.');
        tile.terrain = 'grass';
        if (probe) tile.maxSlime = 100;
        tile.slime = tile.maxSlime;
        flood.setFloodDepth(state, tile, 15 + (x + y) % 11);
      }
    }
  }
  state.flood.expansionPoints = bankedPoints;
  assert.equal(state.tiles.length, 20_000);
  assert.equal(state.cheats.enabled, false);
  assert.ok(engine.startWave(state).ok && engine.validateState(state));
  return state;
}

// Run instrumented ticks only after timing so the Proxy cannot affect the samples.
function countReads(engine, state) {
  const tiles = state.tiles;
  let reads = 0;
  state.tiles = new Proxy(tiles, {
    get(target, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key)) reads++;
      return Reflect.get(target, key, receiver);
    },
  });
  engine.tick(state, 0.1);
  state.tiles = tiles;
  return reads;
}

function probeReads(mode) {
  const scenario = { dense: mode === 'dense', bankedPoints: 2500 };
  const before = fixture(baseline, scenario, mode);
  const after = fixture(candidate, scenario, mode);
  assert.deepEqual(after, before);
  const occupied = before.tiles.filter(tile => tile.slime > 0).length;
  const baselineTileReads = countReads(baseline.engine, before);
  const candidateTileReads = countReads(candidate.engine, after);
  assert.deepEqual(after, before, `Full game state after ${mode} tile read probe`);
  const spreadEvents = after.events.filter(event => event.type === 'spread').length;
  assert.equal(spreadEvents, mode === 'stalled' ? 0 : 5);
  return { mode, occupied, baselineTileReads, candidateTileReads, spreadEvents, sameFullState: true };
}

function summarize(state) {
  return {
    phase: state.phase,
    elapsed: state.elapsed,
    wave: state.wave,
    towers: state.towers.length,
    soldiers: state.soldiers.length,
    kills: state.kills,
    wetTiles: state.tiles.filter(tile => tile.slime > 0).length,
    homeHp: state.core.hp,
    floodHp: state.flood.hp,
    expansionPoints: state.flood.expansionPoints,
    spreadEvents: state.events.filter(event => event.type === 'spread').map(({ x, y }) => ({ x, y })),
  };
}

function time(engine, state, { secondsPerTick, ticks }) {
  const start = performance.now();
  for (let tick = 0; tick < ticks; tick++) engine.tick(state, secondsPerTick);
  return performance.now() - start;
}

function untimedTrace(initial, { name, secondsPerTick, ticks, expectedSpreads }) {
  const before = structuredClone(initial);
  const after = structuredClone(initial);
  const checkedTicks = fixturesOnly ? 1 : ticks;
  const hash = createHash('sha256');
  for (let tick = 0; tick < checkedTicks; tick++) {
    baseline.engine.tick(before, secondsPerTick);
    candidate.engine.tick(after, secondsPerTick);
    assert.deepEqual(after, before, `Full game state at ${name} tick ${tick + 1}`);
    assert.equal(after.phase, 'wave', 'Expected the entire sample to remain in active battle.');
    const serialized = JSON.stringify(after);
    assert.equal(serialized, JSON.stringify(before), `Serialized game state at ${name} tick ${tick + 1}`);
    hash.update(serialized).update('\n');
  }
  assert.ok(baseline.engine.validateState(before) && candidate.engine.validateState(after));
  const final = summarize(after);
  assert.equal(final.spreadEvents.length, expectedSpreads, `Unexpected spread count at ${name}.`);
  if (expectedSpreads > 0) {
    assert.equal(final.wetTiles - summarize(initial).wetTiles, expectedSpreads, `Expected all newly occupied tiles to persist at ${name}.`);
    assert.equal(final.expansionPoints, initial.flood.expansionPoints + initial.flood.baseGeneration * secondsPerTick - expectedSpreads * 500);
  }
  return { checkedTicks, final, finalStateSha256: sha256(JSON.stringify(after)), wholeStateTraceSha256: hash.digest('hex') };
}

function median(samples) {
  return samples.toSorted((a, b) => a - b)[Math.floor(samples.length / 2)];
}

const results = [];
for (const scenario of scenarios) {
  const { name, dense, ticks } = scenario;
  const initial = fixture(baseline, scenario);
  assert.deepEqual(fixture(candidate, scenario), initial, `Complete ${name} initial state parity.`);
  const start = summarize(initial);
  assert.equal(start.wetTiles, dense ? 4010 : 10);
  assert.equal(start.spreadEvents.length, 0);
  const trace = untimedTrace(initial, scenario);
  const rawPairs = [];
  for (let pair = 0; !fixturesOnly && pair < warmupPairs + measuredPairs; pair++) {
    const before = structuredClone(initial);
    const after = structuredClone(initial);
    const baselineFirst = pair % 2 === 0;
    let baselineMs;
    let candidateMs;
    if (baselineFirst) {
      baselineMs = time(baseline.engine, before, scenario);
      candidateMs = time(candidate.engine, after, scenario);
    } else {
      candidateMs = time(candidate.engine, after, scenario);
      baselineMs = time(baseline.engine, before, scenario);
    }
    assert.deepEqual(after, before, `Full game state after ${name} pair ${pair + 1}`);
    assert.equal(sha256(JSON.stringify(after)), trace.finalStateSha256, `Replay hash after ${name} pair ${pair + 1}`);
    if (pair >= warmupPairs) rawPairs.push({ baselineFirst, baselineBatchMs: baselineMs, candidateBatchMs: candidateMs });
  }
  const result = {
    ...scenario,
    initialStateSha256: sha256(JSON.stringify(initial)),
    before: start,
    after: trace.final,
    observedWetTileDelta: trace.final.wetTiles - start.wetTiles,
    observedExpansionPointsDelta: trace.final.expansionPoints - start.expansionPoints,
    observedSpreads: trace.final.spreadEvents.length,
    finalStateSha256: trace.finalStateSha256,
    completeStateMatched: true,
    untimedEveryTickParity: { ticks: trace.checkedTicks, sha256: trace.wholeStateTraceSha256 },
    rawPairs,
  };
  if (!fixturesOnly) {
    result.baselineMedianMsPerTick = median(rawPairs.map(pair => pair.baselineBatchMs / ticks));
    result.candidateMedianMsPerTick = median(rawPairs.map(pair => pair.candidateBatchMs / ticks));
    result.fasterPairs = rawPairs.filter(pair => pair.candidateBatchMs < pair.baselineBatchMs).length;
    result.timedPairFinalStateParity = true;
  }
  results.push(result);
}

const tileReads = combined ? ['sparse', 'dense', 'stalled'].map(probeReads) : undefined;
assert.deepEqual(await metadata(baselineRoot), baseline.source, 'Baseline sources changed during this comparison.');
assert.deepEqual(await metadata(candidateRoot), candidate.source, 'Candidate sources changed during this comparison.');
const report = {
  scope: 'Whole engine.tick calls on the current Node host. Setup, cloning, hashing, parity checks, rendering, browser scheduling, input and persistence are outside timing. Runtime GC can affect samples. No physical device or UI performance was measured.',
  comparison: combined ? 'combined' : floodSolver ? 'flood-solver' : 'engine-frontier',
  tileReads,
  node: process.version,
  host: { platform: process.platform, arch: process.arch, availableParallelism: availableParallelism() },
  baselineEngineSha256: baseline.source.engine.sha256,
  candidateEngineSha256: candidate.source.engine.sha256,
  baselineFloodSha256: baseline.source.flood.sha256,
  candidateFloodSha256: candidate.source.flood.sha256,
  completeStateMatched: results.every(result => result.completeStateMatched),
  sources: { baseline: baseline.source, candidate: candidate.source },
  fixture: {
    campaignLevel: 2, seed, startingCoins, buildPlacements: placements, tileCount: 20_000,
    denseFront: { ...front, depthDescription: 'Grass with depth 15 + (x + y) % 11. This is synthetic battle pressure on native campaign terrain outside the patch.' },
    fundedFixture: 'The funded scenarios start with 2500 or 10,000 points. Normal generation, terrain eligibility, target selection, water transfer and 500-point spending occur during one timed catch-up tick. Separate non-funded controls run at 1/60 and 0.1-second cadence.',
  },
  fixturesOnly,
  warmupPairs: fixturesOnly ? 0 : warmupPairs,
  measuredPairs: fixturesOnly ? 0 : measuredPairs,
  results,
};
const json = JSON.stringify(report, null, 2) + '\n';
if (output) await writeFile(resolve(output), json);
process.stdout.write(json);
