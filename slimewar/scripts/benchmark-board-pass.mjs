import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const [baselineInput, candidateInput, output] = process.argv.slice(2);
if (!baselineInput || process.argv.length > 5) {
  console.error('Usage: node scripts/benchmark-board-pass.mjs BASELINE_ENGINE [CANDIDATE_ENGINE] [OUTPUT_JSON]');
  process.exit(2);
}
const baselinePath = resolve(baselineInput);
const candidatePath = resolve(candidateInput ?? fileURLToPath(new URL('../src/engine.js', import.meta.url)));
assert.notEqual(baselinePath, candidatePath, 'Choose two actual engine files.');
const warmups = 4, rounds = 15, ticksPerRound = 30, tickSeconds = 0.1;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

function fixture(barracks) {
  const state = baseline.createLevel(2, 'campaign', 24681357);
  if (barracks === 0) {
    Object.assign(state.cheats, { enabled: true, freezeFlood: true });
  } else {
    state.coins = 1e9;
    for (const tile of state.tiles) Object.assign(tile, { terrain: 'grass', elevation: 0, slime: 0, slow: 0 });
    state.tiles[state.core.y * state.width + state.core.x].elevation = 100;
    state.flood.depths = {};
    state.flood.baseGeneration = 0;
    Object.assign(state.cheats, { enabled: true, instantBuild: true, freezeFlood: false, invincible: false });
    for (let i = 0; i < barracks; i++) {
      const x = 40 + i % 50 * 3, y = 20 + Math.floor(i / 50) * 3;
      assert.equal(baseline.placeTower(state, 'barracks', x, y).ok, true);
      const index = y * state.width + x - 1;
      Object.assign(state.tiles[index], { slime: 1e6, maxSlime: 1e6 });
      state.flood.depths[index] = 100;
    }
  }
  for (let i = 0; i < state.tiles.length; i += 32) state.tiles[i].slow = 0.15 + (i % 7) * 0.125;
  assert.equal(baseline.startWave(state).ok, true);
  state.events = [];
  assert.ok(baseline.validateState(state) && candidate.validateState(state));
  assert.equal(state.tiles.length, 20_000);
  assert.equal(state.soldiers.filter(soldier => soldier.alive).length, barracks * (baseline.BARRACKS_CAPACITY ?? 5));
  return state;
}

async function engineMetadata(path) {
  const source = await readFile(path, 'utf8'), lines = source.split('\n');
  const stepStart = lines.findIndex(line => line.startsWith('function scanBoard(') || line.startsWith('function step('));
  const stepEnd = lines.findIndex((line, index) => index > stepStart && line.startsWith('export function tick('));
  const timerLines = lines.flatMap((line, index) => {
    if (lines[stepStart].startsWith('function scanBoard(') && index >= lines.findIndex(line => line.startsWith('function step('))) return [];
    const timerRead = line.includes('for (const tile of state.tiles)') || line.trim() === 'const tile = tiles[index];';
    return index > stepStart && index < stepEnd && timerRead ? [index + 1] : [];
  });
  assert.ok(stepStart >= 0 && stepEnd > stepStart);
  assert.equal(timerLines.length, 1, 'Identify the full timer pass inside step.');
  return { path, sha256: hash(source), timerLoopLine: timerLines[0], timerFunction: lines[stepStart].startsWith('function scanBoard(') ? 'scanBoard' : 'step' };
}

function probe(engine, metadata, initial) {
  const state = structuredClone(initial), tiles = state.tiles;
  let reads = 0, stepPassReads = 0, separateCoverageReads = 0;
  state.tiles = new Proxy(tiles, {
    get(target, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key)) {
        reads++;
        const stack = new Error().stack;
        if (stack.includes('at getCoverage (')) separateCoverageReads++;
        const match = stack.match(new RegExp('at ' + metadata.timerFunction + ' \\([^\\n]*:(\\d+):\\d+\\)'));
        if (match && Number(match[1]) === metadata.timerLoopLine) stepPassReads++;
      }
      return Reflect.get(target, key, receiver);
    },
  });
  engine.tick(state, tickSeconds);
  state.tiles = tiles;
  return {
    state, reads, stepPassReads, separateCoverageReads,
    timerCoverageReads: stepPassReads + separateCoverageReads,
  };
}

function time(engine, state) {
  const begin = performance.now();
  for (let tick = 0; tick < ticksPerRound; tick++) engine.tick(state, tickSeconds);
  return (performance.now() - begin) / ticksPerRound;
}
const median = values => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];
const baselineSource = await engineMetadata(baselinePath), candidateSource = await engineMetadata(candidatePath);
assert.notEqual(baselineSource.sha256, candidateSource.sha256);
const baseline = await import(pathToFileURL(baselinePath));
const candidate = await import(pathToFileURL(candidatePath));
const results = [];
for (const [name, barracks] of [['quiet-frozen', 0], ['dense-combat', 200]]) {
  const initial = fixture(barracks);
  const before = probe(baseline, baselineSource, initial), after = probe(candidate, candidateSource, initial);
  const uninstrumented = structuredClone(initial);
  baseline.tick(uninstrumented, tickSeconds);
  assert.deepEqual(before.state, uninstrumented);
  assert.deepEqual(after.state, uninstrumented);
  assert.equal(before.stepPassReads, initial.tiles.length);
  assert.equal(before.separateCoverageReads, initial.tiles.length);
  // Freeze still needs its timer pass. Live combat can collect timers during water validation.
  assert.ok(after.stepPassReads === initial.tiles.length || (barracks > 0 && after.stepPassReads === 0));
  assert.equal(after.separateCoverageReads, 0);
  assert.equal(before.reads - after.reads, before.timerCoverageReads - after.timerCoverageReads);

  const beforeSamplesMs = [], afterSamplesMs = [];
  for (let round = 0; round < warmups + rounds; round++) {
    const a = structuredClone(initial), b = structuredClone(initial);
    let aMs, bMs;
    if (round % 2 === 0) {
      aMs = time(baseline, a);
      bMs = time(candidate, b);
    } else {
      bMs = time(candidate, b);
      aMs = time(baseline, a);
    }
    assert.deepEqual(a, b);
    assert.ok(baseline.validateState(a) && candidate.validateState(b));
    assert.equal(b.phase, 'wave', 'Every timed tick must run an active step.');
    assert.equal(b.soldiers.filter(soldier => soldier.alive).length, barracks * (baseline.BARRACKS_CAPACITY ?? 5));
    if (round >= warmups) {
      beforeSamplesMs.push(aMs);
      afterSamplesMs.push(bMs);
    }
  }
  results.push({
    fixture: name, barracks, soldiers: barracks * (baseline.BARRACKS_CAPACITY ?? 5),
    beforeTileReads: before.reads, afterTileReads: after.reads,
    beforeTimerCoverageTileReads: before.timerCoverageReads,
    afterTimerCoverageTileReads: after.timerCoverageReads,
    beforeSeparateCoverageTileReads: before.separateCoverageReads,
    afterSeparateCoverageTileReads: after.separateCoverageReads,
    beforeMedianMsPerTick: median(beforeSamplesMs), afterMedianMsPerTick: median(afterSamplesMs),
    beforeSamplesMs, afterSamplesMs, probeAndTimedFullStateParity: true,
  });
}
assert.deepEqual(await engineMetadata(baselinePath), baselineSource, 'Baseline source changed during the benchmark.');
assert.deepEqual(await engineMetadata(candidatePath), candidateSource, 'Candidate source changed during the benchmark.');
const report = {
  scope: 'Controlled Node engine comparison with frozen quiet waves and live dense combat. Timings include tick work and possible runtime GC. Setup, cloning, read probes, comparisons and rendering are outside timing. Device performance is unmeasured.',
  node: process.version, baselineSource, candidateSource, warmups, rounds, ticksPerRound, tickSeconds,
  fixtures: {
    'quiet-frozen': '20,000 tiles with Freeze Flood enabled, no defenders and active slow timers.',
    'dense-combat': '20,000 tiles, zero Flood generation, 200 barracks, 1,000 soldiers trading damage with nearby million-HP Flood cells.',
  },
  results,
};
const json = JSON.stringify(report, null, 2) + '\n';
if (output) await writeFile(resolve(output), json);
process.stdout.write(json);
