import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const [baselineInput, candidateInput, output] = process.argv.slice(2);
if (!baselineInput || process.argv.length > 5) {
  console.error('Usage: node scripts/benchmark-flood-contact.mjs BASELINE_ENGINE [CANDIDATE_ENGINE] [OUTPUT_JSON]');
  process.exit(2);
}
const baselinePath = resolve(baselineInput);
const candidatePath = resolve(candidateInput ?? fileURLToPath(new URL('../src/engine.js', import.meta.url)));
assert.notEqual(baselinePath, candidatePath, 'Choose two actual engine files.');
const baseline = await import(pathToFileURL(baselinePath));
const candidate = await import(pathToFileURL(candidatePath));
const warmups = 4, rounds = 15, ticksPerRound = 30, tickSeconds = 0.1;
const hash = text => createHash('sha256').update(text).digest('hex');

function fixture(count) {
  const state = baseline.createLevel(2, 'campaign', 24681357);
  state.coins = 1e9;
  for (const tile of state.tiles) Object.assign(tile, { terrain: 'grass', elevation: 0, slime: 0, slow: 0 });
  state.tiles[state.core.y * state.width + state.core.x].elevation = 100;
  state.flood.depths = {};
  state.flood.baseGeneration = 0;
  Object.assign(state.cheats, { enabled: true, instantBuild: true, freezeFlood: false, invincible: false });
  for (let i = 0; i < count; i++) {
    const x = 40 + i % 50 * 3, y = 20 + Math.floor(i / 50) * 3;
    assert.equal(baseline.placeTower(state, 'barracks', x, y).ok, true);
    const index = y * state.width + x - 1;
    Object.assign(state.tiles[index], { slime: 1e6, maxSlime: 1e6 });
    state.flood.depths[index] = 100;
  }
  assert.equal(baseline.startWave(state).ok, true);
  state.events = [];
  assert.ok(baseline.validateState(state) && candidate.validateState(state));
  assert.equal(state.soldiers.filter(soldier => soldier.alive).length, count * (baseline.BARRACKS_CAPACITY ?? 5));
  return state;
}

async function engineMetadata(path) {
  const source = await readFile(path, 'utf8'), lines = source.split('\n');
  const soldierStart = lines.findIndex(line => line.startsWith('function updateSoldier('));
  const contactStart = lines.findIndex((line, index) => index > soldierStart && line.includes("if (!cheat(state, 'freezeFlood') && !cheat(state, 'invincible')"));
  const soldierEnd = lines.findIndex((line, index) => index > contactStart && line === '}');
  assert.ok(soldierStart >= 0 && contactStart > soldierStart && soldierEnd > contactStart, 'Identify the soldier contact span in both engines.');
  return { path, sha256: hash(source), firstContactLine: contactStart + 1, lastContactLine: soldierEnd };
}

function probe(engine, metadata, initial) {
  const state = structuredClone(initial), tiles = state.tiles;
  let tileReads = 0, soldierContactReads = 0;
  state.tiles = new Proxy(tiles, {
    get(target, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key)) {
        tileReads++;
        const match = new Error().stack.match(/at (?:Module\.)?updateSoldier \([^\n]*:(\d+):\d+\)/);
        const line = match ? Number(match[1]) : -1;
        if (line >= metadata.firstContactLine && line <= metadata.lastContactLine) soldierContactReads++;
      }
      return Reflect.get(target, key, receiver);
    },
  });
  engine.tick(state, tickSeconds);
  state.tiles = tiles;
  return { state, tileReads, soldierContactReads };
}

function time(engine, state) {
  const begin = performance.now();
  for (let tick = 0; tick < ticksPerRound; tick++) engine.tick(state, tickSeconds);
  return (performance.now() - begin) / ticksPerRound;
}
const median = values => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];
const baselineSource = await engineMetadata(baselinePath), candidateSource = await engineMetadata(candidatePath);
assert.notEqual(baselineSource.sha256, candidateSource.sha256);
const results = [];
for (const barracks of [50, 200]) {
  const initial = fixture(barracks);
  const before = probe(baseline, baselineSource, initial), after = probe(candidate, candidateSource, initial);
  const uninstrumented = structuredClone(initial);
  baseline.tick(uninstrumented, tickSeconds);
  assert.deepEqual(before.state, uninstrumented);
  assert.deepEqual(after.state, uninstrumented);
  assert.ok(before.soldierContactReads > after.soldierContactReads && after.soldierContactReads > 0);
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
    assert.equal(b.soldiers.filter(s => s.alive).length, barracks * (baseline.BARRACKS_CAPACITY ?? 5));
    if (round >= warmups) {
      beforeSamplesMs.push(aMs);
      afterSamplesMs.push(bMs);
    }
  }
  results.push({
    barracks, soldiers: barracks * (baseline.BARRACKS_CAPACITY ?? 5),
    beforeTileReads: before.tileReads, afterTileReads: after.tileReads,
    beforeSoldierContactReads: before.soldierContactReads, afterSoldierContactReads: after.soldierContactReads,
    beforeMedianMsPerTick: median(beforeSamplesMs), afterMedianMsPerTick: median(afterSamplesMs),
    beforeSamplesMs, afterSamplesMs, probeAndTimedFullStateParity: true,
  });
}
const report = {
  scope: 'Controlled Node engine comparison with active soldier attacks and incoming Flood damage. Includes tick work and possible runtime GC. Excludes setup, cloning, probes, comparisons and rendering. Device performance is unmeasured.',
  node: process.version, baselineSource, candidateSource, warmups, rounds, ticksPerRound, tickSeconds,
  fixture: '20,000 tiles, zero Flood generation, separate barracks with five live soldiers each and a nearby million-HP Flood cell.',
  results,
};
const json = JSON.stringify(report, null, 2) + '\n';
if (output) await writeFile(resolve(output), json);
process.stdout.write(json);
