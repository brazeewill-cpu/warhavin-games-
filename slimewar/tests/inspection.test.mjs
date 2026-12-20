import test from 'node:test';
import assert from 'node:assert/strict';
import { createTileReport, createLandmarkTargets, formatFloodCoverage } from '../src/inspection.js';
import { getFloodDepth, getFloodSurface } from '../src/flood.js';
import { soldierEdge } from '../src/navigation.js';

const fixture = (width = 8, height = 7) => ({
  width, height,
  tiles: Array.from({ length: width * height }, (_, index) => ({ x: index % width, y: Math.floor(index / width), terrain: 'grass', elevation: 0, slime: 0, maxSlime: 26, slow: 0 })),
  core: { x: 1, y: 1, hp: 1000, maxHp: 1000 },
  flood: { x: 6, y: 5, hp: 1000, maxHp: 1000, depths: {} },
  neutral: { x: 4, y: 2 },
  objective: { type: 'capture', holdTime: 0, holdRequired: 30, contested: false, captured: false },
  towers: [], soldiers: [],
});
const tile = (state, x, y) => state.tiles[y * state.width + x];
const point = { x: 3, y: 3 };
const tower = (extra = {}) => ({ id: 12, x: 3, y: 3, type: 'bolt', level: 1, hp: 80, maxHp: 100, ...extra });

test('an ordinary tile reports its actual coordinates and four open paths without changing the game', () => {
  const state = fixture(), before = structuredClone(state), report = createTileReport(state, point);
  assert.deepEqual({ x: report.x, y: report.y, column: report.column, row: report.row, terrain: report.terrain, elevation: report.elevation }, { x: 3, y: 3, column: 4, row: 4, terrain: 'grass', elevation: 0 });
  assert.equal(report.node, null); assert.equal(report.nodeHealth, null); assert.equal(report.objective, null);
  assert.deepEqual(report.flood, { health: 0, maxHealth: 26, depth: 0, surface: null });
  assert.equal(report.defense, null); assert.deepEqual(report.soldiers, { alive: 0, injured: 0 });
  assert.deepEqual(report.paths.map(path => [path.direction, path.x, path.y]), [['west', 2, 3], ['east', 4, 3], ['north', 3, 2], ['south', 3, 4]]);
  assert.equal(report.openPaths, 4); assert.equal(report.totalPaths, 4);
  assert.match(report.description, /Column 4, row 4, grass, height 0/);
  assert.match(report.description, /4 of 4 neighboring soldier paths open; maximum step 10\./);
  assert.doesNotMatch(report.description, /Enter/); assert.deepEqual(state, before);
});

test('path facts and reasons use the actual grass, water, rock and cliff movement rules', () => {
  const state = fixture(); tile(state, 3, 3).elevation = 20;
  tile(state, 2, 3).elevation = 10; tile(state, 4, 3).elevation = 31;
  tile(state, 3, 2).terrain = 'water'; tile(state, 3, 4).terrain = 'rock';
  const report = createTileReport(state, point);
  assert.equal(report.openPaths, 1); assert.equal(report.totalPaths, 4);
  for (const path of report.paths) {
    const actual = soldierEdge(state, point, path); assert.equal(path.open, actual.ok); assert.equal(path.reason, actual.reason);
  }
  assert.match(report.paths[0].reason, /descent of 10/);
  assert.match(report.paths[1].reason, /Height changes over 10/);
  assert.match(report.paths[2].reason, /grass on both sides/);
  assert.match(report.paths[3].reason, /grass on both sides/);
});

test('map edges retain four bounded direction rows and count only inside neighbors', () => {
  const state = fixture(), report = createTileReport(state, { x: 0, y: 0 });
  assert.equal(report.paths.length, 4); assert.equal(report.totalPaths, 2); assert.equal(report.openPaths, 2);
  assert.deepEqual(report.paths.filter(path => !path.inside).map(path => [path.direction, path.open, path.reason]), [['west', false, 'Outside the map.'], ['north', false, 'Outside the map.']]);
  assert.match(report.description, /2 of 2 neighboring soldier paths open; maximum step 10/);
});

test('Flood health and water depth remain independent exact copied facts', () => {
  const state = fixture(), wet = tile(state, 3, 3);
  Object.assign(wet, { elevation: 20, slime: 18.25, maxSlime: 80.5 }); state.flood.depths[3 * state.width + 3] = 7.5;
  const report = createTileReport(state, point);
  assert.deepEqual(report.flood, { health: 18.25, maxHealth: 80.5, depth: 7.5, surface: 27.5 });
  assert.equal(report.flood.depth, getFloodDepth(state, wet)); assert.equal(report.flood.surface, getFloodSurface(state, wet));
  assert.match(report.description, /Flood occupied, 19 health, water depth 7.5, surface height 27.5/);
});

test('dry and tiny-depth tiles preserve the water model null-surface semantics', () => {
  const state = fixture(), index = 3 * state.width + 3;
  state.flood.depths[index] = 100;
  let report = createTileReport(state, point); assert.equal(report.flood.depth, 0); assert.equal(report.flood.surface, null);
  tile(state, 3, 3).slime = 10; state.flood.depths[index] = 1e-10;
  report = createTileReport(state, point); assert.equal(report.flood.depth, 1e-10); assert.equal(report.flood.surface, null);
  assert.match(report.description, /no wet surface/);
});

test('legacy occupied tiles use implicit depth without initializing or migrating the save', () => {
  const state = fixture(); tile(state, 3, 3).slime = 4; tile(state, 3, 3).elevation = -10;
  delete state.flood.depths; const before = structuredClone(state), report = createTileReport(state, point);
  assert.equal(report.flood.depth, 100); assert.equal(report.flood.surface, 90); assert.deepEqual(state, before);
  state.flood.depths = {}; assert.equal(createTileReport(state, point).flood.depth, 0);
});

test('home and neutral reports use actual saved node positions and objective flags', () => {
  const state = fixture(); state.core = { x: 3, y: 3, hp: 215.25, maxHp: 1000 };
  let report = createTileReport(state, point); assert.equal(report.node, 'home'); assert.deepEqual(report.nodeHealth, { hp: 215.25, maxHp: 1000 }); assert.equal(report.objective, null);
  assert.match(report.description, /Home base: 216 \/ 1,000 health/);
  state.neutral = { ...point }; state.core.x = 1; state.core.y = 1;
  Object.assign(state.objective, { holdTime: 12.75, holdRequired: 47.5, contested: true, captured: true });
  report = createTileReport(state, point); assert.equal(report.node, 'neutral'); assert.equal(report.nodeHealth, null);
  assert.deepEqual(report.objective, { type: 'capture', holdTime: 12.75, holdRequired: 47.5, contested: true, captured: true });
  assert.match(report.description, /Neutral node/); assert.match(report.description, /12.75 \/ 47.5 active seconds; contested/);
});

test('destroy-source health and source-tile Flood health are reported separately', () => {
  const state = fixture(); state.objective.type = 'destroy'; state.neutral = null;
  Object.assign(state.flood, { x: 3, y: 3, hp: 555.5 }); tile(state, 3, 3).slime = 1000; tile(state, 3, 3).maxSlime = 1000;
  const report = createTileReport(state, point);
  assert.equal(report.node, 'source'); assert.deepEqual(report.nodeHealth, { hp: 555.5, maxHp: 1000 });
  assert.equal(report.flood.health, 1000); assert.equal(report.objective.type, 'destroy'); assert.match(report.description, /Objective: destroy the Flood source/);
});

test('survival inspection targets the actual home and handles endless time without inventing a flag', () => {
  const state = fixture(); state.objective.type = 'survive'; state.objective.holdRequired = 120; state.neutral = null;
  let report = createTileReport(state, state.core); assert.equal(report.objective.type, 'survive'); assert.match(report.description, /survive for 120 active seconds/);
  state.expedition = { endless: true }; state.objective.holdRequired = 0;
  report = createTileReport(state, state.core); assert.match(report.description, /survive as long as possible/);
  assert.equal(createTileReport(state, state.flood).objective, null);
});

test('soldier counts match rounded live positions and the fixed 100-HP injury rule', () => {
  const state = fixture(); state.soldiers = [
    { alive: true, x: 3.49, y: 3.49, cellX: 4, cellY: 4, hp: 100 },
    { alive: true, x: 2.51, y: 2.51, cellX: 2, cellY: 2, hp: 99 },
    { alive: true, x: 3.5, y: 3.5, cellX: 3, cellY: 3, hp: 20 },
    { alive: false, x: 3, y: 3, hp: 0 }, { alive: false, deployed: false, x: 3, y: 3, hp: 100 },
  ];
  const report = createTileReport(state, point); assert.deepEqual(report.soldiers, { alive: 2, injured: 1 });
  assert.match(report.description, /2 soldiers alive, 1 injured/);
});

test('defender facts keep first-match identity and explicit unknown or offline supply', () => {
  const state = fixture(); state.towers = [tower(), tower({ id: 99, hp: 1 })];
  let report = createTileReport(state, point);
  assert.deepEqual(report.defense, { id: 12, type: 'bolt', name: 'Sprout cannon', level: 1, hp: 80, maxHp: 100, powered: null });
  state.towers[0] = tower({ type: 'barrier', hp: 0, maxHp: 500, powered: false });
  report = createTileReport(state, point); assert.equal(report.defense.hp, 0); assert.equal(report.defense.powered, false); assert.match(report.description, /without supply/);
  state.towers[0].powered = true; assert.match(createTileReport(state, point).description, /supplied/);
});

test('reports retain no nested game references or shared future result objects', () => {
  const state = fixture(); state.neutral = { ...point }; state.towers.push(tower()); state.soldiers.push({ alive: true, x: 3, y: 3, hp: 70 });
  const before = structuredClone(state), original = createTileReport(state, point), report = createTileReport(state, point);
  report.flood.depth = 99; report.objective.holdTime = 99; report.defense.hp = 99; report.soldiers.alive = 99; report.paths[0].open = false; report.paths.push({});
  assert.deepEqual(state, before); assert.deepEqual(createTileReport(state, point), original);
  const home = createTileReport(state, state.core); home.nodeHealth.hp = 0; assert.equal(state.core.hp, 1000);
});

test('invalid points and absent cells are refused before reports or map traversal', () => {
  const state = fixture();
  for (const value of [null, undefined, {}, { x: '3', y: 3 }, { x: NaN, y: 3 }, { x: Infinity, y: 3 }, { x: -1, y: 3 }, { x: 3.1, y: 3 }, { x: 8, y: 3 }, { x: 3, y: 7 }]) assert.equal(createTileReport(state, value), null);
  assert.equal(createTileReport(null, point), null); assert.equal(createTileReport({ width: 8, height: 7 }, point), null);
  state.tiles[3 * state.width + 3] = null; assert.equal(createTileReport(state, point), null);
});

test('landmarks copy three actual saved targets for capture, destroy and survival', () => {
  const state = fixture(), before = structuredClone(state);
  let targets = createLandmarkTargets(state);
  assert.deepEqual(targets, [{ id: 'home', label: 'Home base', point: { x: 1, y: 1 } }, { id: 'objective', label: 'Objective', point: { x: 4, y: 2 } }, { id: 'source', label: 'Flood source', point: { x: 6, y: 5 } }]);
  targets[0].point.x = 0; targets[1].label = 'Changed'; targets.push({}); assert.deepEqual(state, before); assert.equal(createLandmarkTargets(state).length, 3);
  state.objective.type = 'destroy'; targets = createLandmarkTargets(state); assert.deepEqual(targets[1].point, { x: state.flood.x, y: state.flood.y }); assert.notEqual(targets[1].point, state.flood);
  state.objective.type = 'survive'; targets = createLandmarkTargets(state); assert.deepEqual(targets[1].point, { x: state.core.x, y: state.core.y }); assert.notEqual(targets[1].point, state.core);
});

test('unavailable or invalid landmarks remain null rather than falling back to a catalog', () => {
  const state = fixture(); state.neutral = null; assert.equal(createLandmarkTargets(state)[1].point, null);
  state.core.x = -1; state.flood.y = state.height; let targets = createLandmarkTargets(state);
  assert.equal(targets[0].point, null); assert.equal(targets[2].point, null);
  targets = createLandmarkTargets(null); assert.equal(targets.length, 3); assert.ok(targets.every(target => target.point === null));
});

test('coincident legacy nodes preserve activation precedence while objective identity stays independent', () => {
  const state = fixture(); state.neutral = { ...point }; Object.assign(state.flood, point); state.objective.type = 'destroy';
  let report = createTileReport(state, point); assert.equal(report.node, 'neutral'); assert.equal(report.nodeHealth, null); assert.equal(report.objective.type, 'destroy');
  Object.assign(state.core, point); report = createTileReport(state, point); assert.equal(report.node, 'home'); assert.equal(report.objective.type, 'destroy'); assert.deepEqual(report.nodeHealth, { hp: 1000, maxHp: 1000 });
});

test('a 20,000-cell report uses only fixed indexed neighbors and never scans the map', () => {
  const state = fixture(200, 100), reads = [];
  state.tiles = new Proxy(state.tiles, { get(target, key, receiver) {
    if (typeof key === 'symbol' || ['map', 'filter', 'find', 'some', 'every', 'reduce', 'forEach', 'entries', 'values', 'keys'].includes(key)) throw Error('Inspection must not scan the map');
    if (/^\d+$/.test(key)) reads.push(Number(key));
    return Reflect.get(target, key, receiver);
  } });
  const report = createTileReport(state, point); assert.equal(report.paths.length, 4); assert.equal(reads.length, 9);
  assert.deepEqual([...new Set(reads)].sort((a, b) => a - b), [403, 602, 603, 604, 803]);
  const count = reads.length; assert.equal(createLandmarkTargets(state).length, 3); assert.equal(reads.length, count);
});

test('large co-located armies produce aggregate counts and a constant-sized report', () => {
  const state = fixture(); state.towers = Array.from({ length: 10_000 }, (_, index) => tower({ id: index + 1 }));
  state.soldiers = Array.from({ length: 10_000 }, () => ({ alive: true, x: 3, y: 3, hp: 99 }));
  const report = createTileReport(state, point); assert.deepEqual(report.soldiers, { alive: 10_000, injured: 10_000 }); assert.equal(report.defense.id, 1);
  assert.deepEqual(Object.values(report).filter(Array.isArray).map(list => list.length), [4]); assert.ok(JSON.stringify(report).length < 2500);
});

test('live capture hints include diagonal Flood and exclude distant and non-capture tiles', () => {
  const state = fixture();
  assert.match(createTileReport(state, point).description, /Inside the capture zone/);
  tile(state, point.x, point.y).slime = 8;
  assert.equal(state.objective.contested, false);
  assert.match(createTileReport(state, point).description, /Flood on this tile contests the flag/);
  const outside = { x: 2, y: 2 };
  tile(state, outside.x, outside.y).slime = 8;
  assert.doesNotMatch(createTileReport(state, outside).description, /contests the flag|capture zone/);
  state.objective.type = 'destroy';
  assert.doesNotMatch(createTileReport(state, point).description, /contests the flag|capture zone/);
});

test('coverage text stays below the defeat threshold for every valid meadow size', () => {
  for (let grass = 1; grass <= 20_000; grass++) {
    const lastSafe = (Math.ceil(4 * grass / 5) - 1) / grass * 100;
    for (const digits of [0, 1]) assert.ok(parseFloat(formatFloodCoverage(lastSafe, digits)) < 80);
  }
  assert.equal(formatFloodCoverage(7999 / 10000 * 100), '79.99%');
  assert.equal(formatFloodCoverage(15999 / 19999 * 100, 1), '79.999%');
  assert.equal(formatFloodCoverage(80), '80%');
  assert.equal(formatFloodCoverage(80, 1), '80.0%');
  assert.equal(formatFloodCoverage(0), '0%');
  assert.equal(formatFloodCoverage(.005, 1), '0.01%');
  assert.equal(formatFloodCoverage(12.75), '13%');
  assert.equal(formatFloodCoverage(12.75, 1), '12.8%');
  assert.equal(formatFloodCoverage(NaN), 'Unavailable');
});
