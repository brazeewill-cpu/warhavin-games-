/**
 * Compare actual engine modules without rewriting their source:
 * node scripts/benchmark-soldiers.mjs /absolute/baseline/engine.js \
 *   [/absolute/candidate/engine.js] [/absolute/output.json]
 *
 * Setup and cloning are excluded from timing. This intentionally isolates parent
 * lookup with dead/respawning soldiers: it is not a live-combat or device FPS test.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
if (!args[0] || args.length > 3 || args.includes('--help')) {
  console.log('Usage: node scripts/benchmark-soldiers.mjs BASELINE_ENGINE [CANDIDATE_ENGINE] [OUTPUT_JSON]');
  process.exit(args.includes('--help') ? 0 : 1);
}
const baselinePath = path.resolve(args[0]);
const candidatePath = args[1] ? path.resolve(args[1]) : fileURLToPath(new URL('../src/engine.js', import.meta.url));
const fingerprint = async filename => createHash('sha256').update(await readFile(filename)).digest('hex');
const baselineHash = await fingerprint(baselinePath), candidateHash = await fingerprint(candidatePath);
const baseline = await import(pathToFileURL(baselinePath));
const candidate = await import(pathToFileURL(candidatePath));
const warmups = 5, samples = 15, seconds = .1;

function fixture(count) {
  const state = baseline.createLevel(2); state.coins = 1e9;
  Object.assign(state.cheats, { enabled: true, freezeFlood: true, invincible: true });
  for (const tile of state.tiles) {
    if (state.towers.length === count) break;
    if (tile.terrain !== 'grass' || tile.slime > 0
      || tile.x === state.core.x && tile.y === state.core.y
      || tile.x === state.flood.x && tile.y === state.flood.y) continue;
    assert.equal(baseline.placeTower(state, 'barracks', tile.x, tile.y).ok, true);
  }
  assert.equal(state.towers.length, count);
  for (const soldier of state.soldiers) Object.assign(soldier, {
    alive: false, deployed: true, hp: 0, respawnRemaining: 100, deploymentRemaining: 0,
  });
  assert.equal(baseline.startWave(state).ok, true);
  state.events = [];
  assert.equal(baseline.validateState(state), true);
  assert.equal(candidate.validateState(state), true);
  return state;
}

function summary(values) {
  const ordered = [...values].sort((a, b) => a - b);
  return {
    meanMs: values.reduce((total, value) => total + value, 0) / values.length,
    medianMs: ordered[Math.floor(ordered.length / 2)],
    p95Ms: ordered[Math.ceil(ordered.length * .95) - 1], samplesMs: values,
  };
}
const results = [];
for (const count of [100, 500, 1000, 2000]) {
  const base = fixture(count);
  const runs = [
    { name: 'baseline', engine: baseline, state: structuredClone(base), times: [] },
    { name: 'candidate', engine: candidate, state: structuredClone(base), times: [] },
  ];
  for (const run of runs) for (let i = 0; i < warmups; i++) run.engine.tick(run.state, seconds);
  for (let i = 0; i < samples; i++) {
    // Alternate the timed order so one module does not always run first.
    for (const run of i % 2 ? [...runs].reverse() : runs) {
      const start = performance.now(); run.engine.tick(run.state, seconds);
      run.times.push(performance.now() - start);
    }
  }
  assert.deepEqual(runs[1].state, runs[0].state, `full-state parity for ${count} barracks`);
  results.push({ barracks: count, soldiers: base.soldiers.length,
    baseline: summary(runs[0].times), candidate: summary(runs[1].times), matchingState: true });
}
const report = {
  node: process.version, platform: process.platform, architecture: process.arch,
  baselineEngine: baselinePath, candidateEngine: candidatePath,
  baselineEngineSha256: baselineHash, candidateEngineSha256: candidateHash,
  fixture: '20,000-tile level 2; frozen Flood/invincibility; all soldiers dead/deployed with 100-second respawns',
  warmups, samples, tickSeconds: seconds, setupIncluded: false, deviceExecution: false, results,
};
const serialized = JSON.stringify(report, null, 2) + '\n';
if (args[2]) await writeFile(path.resolve(args[2]), serialized);
process.stdout.write(serialized);
