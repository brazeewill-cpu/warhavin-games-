import test from 'node:test';
import assert from 'node:assert/strict';
import { createRenderer } from '../src/view.js';
import { createFloodReport } from '../src/inspection.js';
import { createLevel, createExpedition, startWave, tick, PULSE_RADIUS, TOWER_TYPES } from '../src/engine.js';
import { createCamera, configureCamera, focusCamera, resetCamera, worldToScreen } from '../src/camera.js';

const normalize = value => value?.getContext ? '<canvas>' : value;
function mockCanvas(calls) {
  const styles = {}, stack = [];
  const context = new Proxy({
    save() { stack.push({ ...styles }); calls.push(['save']); },
    restore() { Object.keys(styles).forEach(key => delete styles[key]); Object.assign(styles, stack.pop()); calls.push(['restore']); },
    measureText(text) { return { width: String(text).length * 6 }; },
    createImageData(width, height) { return { data: new Uint8ClampedArray(width * height * 4) }; },
  }, {
    get(target, key) {
      if (key in target) return target[key];
      if (key in styles) return styles[key];
      return (...values) => {
        for (const value of values) if (typeof value === 'number') assert.ok(Number.isFinite(value), `${String(key)} receives finite coordinates`);
        calls.push([key, ...values.map(normalize)]);
      };
    },
    set(_target, key, value) { styles[key] = value; return true; },
  });
  return { width:640, height:480, clientWidth:640, clientHeight:480,
    getContext:() => context, getBoundingClientRect:() => ({width:640,height:480}) };
}
function fixture(t, options={}) {
  const calls = [], previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const previousMedia = Object.getOwnPropertyDescriptor(globalThis, 'matchMedia');
  const media = { matches:false };
  Object.defineProperty(globalThis, 'document', { configurable:true, value:{createElement:() => mockCanvas([])} });
  Object.defineProperty(globalThis, 'matchMedia', { configurable:true, value:() => media });
  t.after(() => {
    if (previousDocument) Object.defineProperty(globalThis, 'document', previousDocument); else delete globalThis.document;
    if (previousMedia) Object.defineProperty(globalThis, 'matchMedia', previousMedia); else delete globalThis.matchMedia;
  });
  const state = createLevel(2), camera = createCamera();
  configureCamera(camera,200,100,640,480);focusCamera(camera,20.5,20.5,28);
  if (options.overview) resetCamera(camera);
  const renderer = createRenderer(mockCanvas(calls));calls.length=0;
  const view = { camera, effects:[], ...options.view };
  const draw = plan => { calls.length=0;renderer.draw(state,{...view,buildPlan:plan});return structuredClone(calls); };
  return {state,camera,renderer,view,media,calls,draw};
}
const proposal = (extra={}) => ({type:'bolt',x:20,y:20,range:3.05,ok:true,affordable:true,cost:70,...extra});
const texts = calls => calls.filter(call => call[0]==='fillText').map(call => call[1]);
const hasStatus = calls => texts(calls).some(text => /PLAN|BLOCKED|[✓×] P$/.test(text));

test('detail rendering skips empty selection lookups and preserves indexed terrain precedence', t => {
  const f = fixture(t);
  const baseline = f.draw();
  const point = { x:20, y:20 };
  f.view.selectedTiles = [point, point, null, { x:199, y:99 }];
  f.view.delta = 10;
  const legacy = f.draw();
  assert.deepEqual(texts(legacy).filter(text => text.startsWith('→')), ['→+10']);
  let probes = 0;
  const keys = f.view.selectionKeys = new class extends Map {
    has(index) { probes++; return super.has(index); }
  }();
  assert.deepEqual(f.draw(), baseline, 'an empty index overrides a stale list');
  assert.equal(probes, 0);
  keys.set(point.y * f.state.width + point.x, point);
  assert.deepEqual(f.draw(), legacy);
  keys.clear();
  probes = 0;
  assert.deepEqual(f.draw(), baseline);
  assert.equal(probes, 0);
});

test('offscreen tower IDs are read for a selected range only when inspecting a tower', t => {
  const f = fixture(t, { view:{ selectedTower:null } });
  const baseline = f.draw();
  let reads = 0;
  f.state.towers.push({ get id() { reads++; return 11; }, x:34, y:20, type:'bolt', level:1 });
  assert.deepEqual(f.draw(), baseline);
  assert.equal(reads, 0);
  f.view.selectedTower = 11;
  const point = worldToScreen(f.camera, { x:34.5, y:20.5 });
  assert.ok(f.draw().some(c => c[0]==='arc' && c[1]===point.x && c[2]===point.y && c[3]===28*3.05));
});

test('detail tiles share validated axis projections and follow fractional camera changes exactly', t => {
  const f = fixture(t);
  let validations = 0;
  f.view.camera = new Proxy(f.camera, {
    get(camera, key) { if (key === 'minZoom') validations++; return camera[key]; },
  });
  for (const [cx,cy,zoom] of [[75.35,45.2,8.1], [10.3,14.85,31.5], [198,98,25.125]]) {
    focusCamera(f.camera,cx,cy,zoom);
    validations = 0;
    const tiles = f.draw().filter(c => c[0] === 'fillRect' && c[3] === zoom + .3);
    assert.equal(tiles.length, f.renderer.getStats().visitedTiles);
    const minX = Math.max(0, Math.floor(f.camera.x - 320 / zoom) - 1);
    const minY = Math.max(0, Math.floor(f.camera.y - 240 / zoom) - 1);
    const maxX = Math.min(199, Math.floor(f.camera.x + 320 / zoom) + 1);
    const maxY = Math.min(99, Math.floor(f.camera.y + 240 / zoom) + 1);
    const width = maxX - minX + 1, height = maxY - minY + 1;
    assert.equal(tiles.length, width * height);
    assert.ok(validations <= 2 * (width + height + 3), 'validate the two axes and visible nodes only');
    for (const [i,call] of tiles.entries()) {
      const point = worldToScreen(f.camera, { x:minX + i % width, y:minY + Math.floor(i / width) });
      assert.equal(call[1], point.x);
      assert.equal(call[2], point.y);
    }
  }
  f.camera.minZoom = NaN;
  assert.throws(() => f.draw(), /camera\.minZoom/);
});

test('an absent or null plan preserves the existing drawing and game state', t => {
  const f=fixture(t),before=structuredClone(f.state);
  const absent=f.draw(undefined);assert.deepEqual(f.draw(null),absent);
  assert.equal(hasStatus(absent),false);assert.equal(f.renderer.getStats().buildPlanVisible,0);
  assert.deepEqual(f.state,before);
});

test('detail plan positions its footprint and exact range in world coordinates without building', t => {
  const f=fixture(t),before=structuredClone(f.state),point=worldToScreen(f.camera,{x:20.5,y:20.5});
  const calls=f.draw(proposal());
  assert.ok(calls.some(c=>c[0]==='arc'&&c[1]===point.x&&c[2]===point.y&&c[3]===28*3.05));
  assert.ok(calls.some(c=>c[0]==='strokeRect'&&c[1]===point.x-13&&c[2]===point.y-13&&c[3]===26&&c[4]===26));
  assert.ok(texts(calls).includes('✓ PLAN'));assert.equal(f.renderer.getStats().buildPlanVisible,1);
  assert.deepEqual(f.state,before);assert.equal(f.state.towers.length,0);
  const stats=f.renderer.getStats();stats.buildPlanVisible=99;assert.equal(f.renderer.getStats().buildPlanVisible,1);
});

test('all constructible ghost types render, including zero-range utility defenses', t => {
  const f=fixture(t);
  for(const [type,definition] of Object.entries(TOWER_TYPES)) {
    if(type==='ward')continue;
    const calls=f.draw(proposal({type,range:definition.range,cost:definition.cost}));
    assert.equal(f.renderer.getStats().buildPlanVisible,1,type);assert.ok(texts(calls).includes('✓ PLAN'),type);
    if(definition.range===0)assert.equal(calls.some(c=>c[0]==='arc'&&c[1]===320&&c[2]===240&&c[3]===0),false);
  }
});

test('blocked and unaffordable proposals use a cross and explicit text rather than color alone', t => {
  const f=fixture(t);
  for(const change of [{ok:false},{affordable:false},{ok:false,affordable:false}]) {
    const calls=f.draw(proposal(change));assert.ok(texts(calls).includes('× BLOCKED'));
    assert.equal(texts(calls).includes('✓ PLAN'),false);assert.equal(f.renderer.getStats().buildPlanVisible,1);
  }
});

test('overview retains a coordinate-correct plan marker and existing raster workload', t => {
  const f=fixture(t,{overview:true}),before=structuredClone(f.state),baseline=f.draw(undefined);
  const oldStats=f.renderer.getStats(),point=worldToScreen(f.camera,{x:20.5,y:20.5});
  const calls=f.draw(proposal());assert.ok(calls.some(c=>c[0]==='fillText'&&c[1]==='✓ P'&&c[2]===point.x&&c[3]===point.y-14.5));
  const stats=f.renderer.getStats();assert.equal(stats.mode,'overview');assert.equal(stats.buildPlanVisible,1);
  for(const key of ['visitedTiles','overviewPixels','backingPixels'])assert.equal(stats[key],oldStats[key]);
  assert.equal(hasStatus(baseline),false);assert.deepEqual(f.state,before);
  assert.ok(texts(f.draw(proposal({ok:false}))).includes('× P'));
});

test('malformed and unsupported view payloads are ignored without changing drawing', t => {
  const f=fixture(t),baseline=f.draw(undefined);
  const changes=[{type:'ward'},{type:'__proto__'},{type:{}},{x:-1},{x:200},{x:.5},{y:100},{y:NaN},
    {range:-1},{range:8.1},{range:Infinity},{cost:-1},{cost:NaN},{ok:'yes'},{affordable:1}];
  for(const plan of [false,[],...changes.map(change=>proposal(change))]) {
    assert.deepEqual(f.draw(plan),baseline);assert.equal(f.renderer.getStats().buildPlanVisible,0);
  }
});

test('offscreen proposals are culled while a visible range edge is retained', t => {
  const f=fixture(t),baseline=f.draw(undefined);
  assert.deepEqual(f.draw(proposal({x:199,y:99})),baseline);assert.equal(f.renderer.getStats().buildPlanVisible,0);
  const edge=f.draw(proposal({x:32}));assert.equal(f.renderer.getStats().buildPlanVisible,1);
  assert.ok(edge.some(c=>c[0]==='arc'&&c[3]===28*3.05));
  f.renderer.draw(null,f.view);assert.equal(f.renderer.getStats().buildPlanVisible,0);
});

test('static proposals remain visible with flashes and motion disabled across palettes', t => {
  const f=fixture(t);f.media.matches=true;f.view.hideFlashes=true;f.view.reducedMotion=true;
  for(const palette of ['default','deuteranopia','protanopia','tritanopia']) {
    f.view.palette=palette;const calls=f.draw(proposal());
    assert.ok(texts(calls).includes('✓ PLAN'));assert.equal(f.renderer.getStats().buildPlanVisible,1);
  }
});

test('target markers use projected tile centers without extra reads or raster builds', t => {
  const f = fixture(t, { view: { mapRevision: 0, reducedMotion: true, hideFlashes: true } });
  const before = structuredClone(f.state), tiles = f.state.tiles;
  const target = { x: 20, y: 20 };
  let reads = 0;
  f.media.matches = true;
  f.state.tiles = new Proxy(tiles, {
    get(board, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key)) reads++;
      return Reflect.get(board, key, receiver);
    },
  });
  for (const mode of ['detail', 'overview']) {
    if (mode === 'overview') resetCamera(f.camera);
    f.view.targetPreviewPoint = null;
    f.draw();
    reads = 0;
    f.draw();
    const readsWithoutMarker = reads;
    const rasterBuilds = f.renderer.getStats().rasterBuilds;
    const center = worldToScreen(f.camera, { x: target.x + .5, y: target.y + .5 });
    f.view.targetPreviewPoint = target;
    reads = 0;
    const calls = f.draw();

    assert.ok(calls.some(([op, x, y]) => op === 'arc' && x === center.x && y === center.y));
    assert.ok(calls.some(([op, x, y]) => op === 'moveTo' && x > center.x && y === center.y));
    assert.equal(f.renderer.getStats().targetMarkerVisible, 1, mode);
    assert.equal(f.renderer.getStats().mode, mode);
    assert.equal(reads, readsWithoutMarker, mode);
    assert.equal(f.renderer.getStats().rasterBuilds, rasterBuilds, mode);
    if (mode === 'overview') assert.equal(reads, 0);
    assert.deepEqual(f.view.targetPreviewPoint, { x: 20, y: 20 });
  }
  f.state.tiles = tiles;
  assert.deepEqual(f.state, before);
});

test('invalid and offscreen target markers are culled and clear the visibility diagnostic', t => {
  const f = fixture(t), baseline = f.draw();
  for (const point of [null, false, [], { x: -1, y: 20 }, { x: 20, y: 100 },
    { x: 20.5, y: 20 }, { x: 20, y: NaN }, { x: 199, y: 99 }]) {
    f.view.targetPreviewPoint = point;
    assert.deepEqual(f.draw(), baseline);
    assert.equal(f.renderer.getStats().targetMarkerVisible, 0);
  }
  f.view.targetPreviewPoint = { x: 20, y: 20 };
  f.draw();
  const stats = f.renderer.getStats();
  assert.equal(stats.targetMarkerVisible, 1);
  stats.targetMarkerVisible = 99;
  assert.equal(f.renderer.getStats().targetMarkerVisible, 1);
  f.renderer.draw(null, f.view);
  assert.equal(f.renderer.getStats().targetMarkerVisible, 0);
});

const pulse = (extra = {}) => ({ x: 20, y: 20, radius: PULSE_RADIUS,
  tiles: [{ x: 20, y: 20 }, { x: 20, y: 21 }], affected: [{ x: 20, y: 20 }], ...extra });
const rectangle = (calls, op, x, y, width, height) => calls.filter(call =>
  call[0] === op && call[1] === x && call[2] === y && call[3] === width && call[4] === height);

test('pulse previews project the radius and affected tiles without extra terrain work', t => {
  const f = fixture(t, { view: { mapRevision: 0, reducedMotion: true, hideFlashes: true } });
  Object.assign(f.state.flood, { x: 21, y: 20 });
  const before = structuredClone(f.state), tiles = f.state.tiles;
  let reads = 0;
  f.media.matches = true;
  f.state.tiles = new Proxy(tiles, {
    get(board, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key)) reads++;
      return Reflect.get(board, key, receiver);
    },
  });
  for (const mode of ['detail', 'overview']) {
    if (mode === 'overview') resetCamera(f.camera);
    f.view.pulsePreview = null;
    f.draw();
    reads = 0;
    f.draw();
    const readsWithoutPreview = reads, rasterBuilds = f.renderer.getStats().rasterBuilds;
    const aim = pulse(), cell = f.camera.zoom, inset = Math.min(2, cell * .13), size = cell - 2 * inset;
    const center = worldToScreen(f.camera, { x: aim.x + .5, y: aim.y + .5 });
    const hit = worldToScreen(f.camera, aim.affected[0]), dry = worldToScreen(f.camera, aim.tiles[1]);
    const core = worldToScreen(f.camera, f.state.flood);
    f.view.pulsePreview = aim;
    reads = 0;
    const calls = f.draw(), stats = f.renderer.getStats();

    const ring = calls.findIndex(([op, x, y, radius]) => op === 'arc' && x === center.x && y === center.y && radius === cell * PULSE_RADIUS);
    const floodCore = mode === 'detail'
      ? calls.findIndex(([op, x, y]) => op === 'translate' && x === core.x + cell / 2 && y === core.y + cell / 2)
      : calls.findIndex(([op, title]) => op === 'fillText' && title === 'F');
    assert.ok(ring >= 0 && floodCore > ring);
    assert.ok(calls.some(([op]) => op === 'clip'));
    assert.equal(rectangle(calls, 'fillRect', dry.x, dry.y, cell, cell).length, 1);
    assert.equal(rectangle(calls, 'fillRect', core.x, core.y, cell, cell).length, 0);
    assert.equal(rectangle(calls, 'strokeRect', hit.x + inset, hit.y + inset, size, size).length, 2);
    assert.equal(rectangle(calls, 'strokeRect', dry.x + inset, dry.y + inset, size, size).length, 0);
    assert.equal(stats.pulsePreviewVisible, 1, mode);
    assert.equal(stats.mode, mode);
    assert.equal(reads, readsWithoutPreview, mode);
    assert.equal(stats.rasterBuilds, rasterBuilds, mode);
    if (mode === 'overview') assert.equal(reads, 0);
    assert.deepEqual(aim, pulse());
  }
  f.state.tiles = tiles;
  assert.deepEqual(f.state, before);
});

test('empty pulse previews are dashed and malformed or offscreen previews are culled', t => {
  const f = fixture(t);
  Object.assign(f.state.flood, { x: 21, y: 20 });
  const baseline = f.draw();
  for (const preview of [null, {}, pulse({ radius: Infinity }), pulse({ x: -1 }), pulse({ y: 100 }),
    pulse({ tiles: Array(14).fill({ x: 20, y: 20 }) }), pulse({ tiles: Array(2) }),
    pulse({ tiles: [{ x: 21, y: 20 }], affected: [] }), pulse({ affected: [{ x: 19, y: 20 }] }),
    pulse({ x: 199, y: 99, tiles: [{ x: 199, y: 99 }], affected: [] })]) {
    f.view.pulsePreview = preview;
    assert.deepEqual(f.draw(), baseline);
    assert.equal(f.renderer.getStats().pulsePreviewVisible, 0);
  }
  f.view.pulsePreview = pulse({ affected: [] });
  assert.ok(f.draw().some(([op, gaps]) => op === 'setLineDash' && gaps[0] === 4 && gaps[1] === 3));
  assert.equal(f.renderer.getStats().pulsePreviewVisible, 1);
  f.renderer.draw(null, f.view);
  assert.equal(f.renderer.getStats().pulsePreviewVisible, 0);
});

const rallyPreview = (extra = {}) => ({ ok: true, x: 22, y: 20,
  path: [{ x: 20, y: 20 }, { x: 20, y: 21 }, { x: 21, y: 21 }, { x: 22, y: 21 }, { x: 22, y: 20 }], ...extra });
const tileCenter = (camera, tile) => worldToScreen(camera, { x: tile.x + .5, y: tile.y + .5 });

test('rally routes follow projected tile centers in both views without extra terrain work', t => {
  const f = fixture(t, { view: { mapRevision: 0, reducedMotion: true, hideFlashes: true } });
  const preview = rallyPreview(), before = structuredClone(f.state), tiles = f.state.tiles;
  let reads = 0;
  f.media.matches = true;
  f.state.tiles = new Proxy(tiles, {
    get(board, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key)) reads++;
      return Reflect.get(board, key, receiver);
    },
  });
  f.view.hover = { x: preview.x, y: preview.y };
  for (const mode of ['detail', 'overview']) {
    if (mode === 'overview') resetCamera(f.camera);
    f.view.rallyPreview = null;
    f.draw();
    reads = 0;
    const baseline = f.draw(), readsWithoutPreview = reads, rasterBuilds = f.renderer.getStats().rasterBuilds;
    f.view.rallyPreview = preview;
    reads = 0;
    const calls = f.draw(), stats = f.renderer.getStats();
    const traced = preview.path.map((tile, index) => {
      const { x, y } = tileCenter(f.camera, tile);
      return [index ? 'lineTo' : 'moveTo', x, y];
    });
    const [first, ...steps] = traced;
    const start = calls.findIndex(([op, x, y]) => op === first[0] && x === first[1] && y === first[2]);
    const endpoint = tileCenter(f.camera, preview), size = Math.min(10, Math.max(3, f.camera.zoom * .29));
    assert.ok(start >= 0);
    assert.deepEqual(calls.slice(start + 1, start + traced.length), steps);
    assert.ok(calls.some(([op, x, y]) => op === 'moveTo' && x === endpoint.x && y === endpoint.y - size));
    assert.equal(stats.mode, mode);
    assert.equal(stats.rallyPreviewVisible, 1, mode);
    assert.equal(reads, readsWithoutPreview, mode);
    assert.equal(stats.rasterBuilds, rasterBuilds, mode);
    if (mode === 'overview') {
      assert.equal(reads, 0);
      assert.ok(texts(baseline).includes('+'));
      assert.ok(!texts(calls).includes('+'));
    }
  }
  f.state.tiles = tiles;
  assert.deepEqual(f.state, before);
  assert.deepEqual(preview, rallyPreview());
});

test('rally previews mark blocked tiles and clip or cull routes at the viewport edge', t => {
  const f = fixture(t);
  const baseline = f.draw();
  for (const preview of [null, {}, rallyPreview({ ok: null }), rallyPreview({ x: -1 }), rallyPreview({ y: 100 }),
    rallyPreview({ path: null }), rallyPreview({ path: [] }), rallyPreview({ path: Array(2) }),
    rallyPreview({ path: Array(82).fill({ x: 22, y: 20 }) }), rallyPreview({ x: 23 }),
    rallyPreview({ path: [{ x: 21, y: 19 }, { x: 22, y: 20 }] }), rallyPreview({ ok: false }),
    rallyPreview({ ok: false, x: 199, y: 99, path: [] })]) {
    f.view.rallyPreview = preview;
    assert.deepEqual(f.draw(), baseline);
    assert.equal(f.renderer.getStats().rallyPreviewVisible, 0);
  }

  const xShape = (calls, point, size) => calls.some(([op, x, y], index) => op === 'moveTo'
    && x === point.x - size && y === point.y - size && calls[index + 1]?.[0] === 'lineTo'
    && calls[index + 1]?.[1] === point.x + size && calls[index + 1]?.[2] === point.y + size);
  const blocked = rallyPreview({ ok: false, path: [], reason: 'Unreachable.' });
  f.view.rallyPreview = blocked;
  assert.ok(xShape(f.draw(), tileCenter(f.camera, blocked), f.camera.zoom * .29));
  assert.equal(f.renderer.getStats().rallyPreviewVisible, 1);

  focusCamera(f.camera, 15.5, 20.5, 96);
  const path = [17, 18, 19, 20].map(x => ({ x, y: 20 }));
  f.view.rallyPreview = rallyPreview({ x: 20, path });
  const start = tileCenter(f.camera, path[0]), end = tileCenter(f.camera, path.at(-1)), partial = f.draw();
  assert.ok(end.x > f.camera.viewportWidth + 12);
  assert.ok(partial.some(([op, x, y]) => op === 'moveTo' && x === start.x && y === start.y));
  assert.ok(!partial.some(([op, x, y]) => op === 'moveTo' && x === end.x && y === end.y - 10));
  assert.equal(f.renderer.getStats().rallyPreviewVisible, 1);

  resetCamera(f.camera);
  f.view.rallyPreview = { ...blocked, x: 0 };
  const edge = tileCenter(f.camera, f.view.rallyPreview), board = worldToScreen(f.camera, { x: 0, y: 0 });
  const clipped = f.draw();
  assert.ok(edge.x - 3 < board.x);
  const boardRect = clipped.findIndex(([op, x, y, w, h]) => op === 'rect' && x === board.x && y === board.y
    && w === f.state.width * f.camera.zoom && h === f.state.height * f.camera.zoom);
  assert.ok(boardRect >= 0 && clipped[boardRect + 1][0] === 'clip');
  assert.ok(xShape(clipped, edge, 3));
  assert.equal(f.renderer.getStats().rallyPreviewVisible, 1);
  f.renderer.draw(null, f.view);
  assert.equal(f.renderer.getStats().rallyPreviewVisible, 0);
});

const wardPreview = (extra = {}) => ({ ok: true, x: 20, y: 20, reason: null, charges: 3, maxHp: 500, ...extra });

test('ward previews retain their projected footprint without board reads, raster work or generic hover overlap', t => {
  const f = fixture(t, { view: { mapRevision: 0, reducedMotion: true, hideFlashes: true } });
  const before = structuredClone(f.state), tiles = f.state.tiles;
  const preview = wardPreview();
  let reads = 0;
  f.media.matches = true;
  f.state.tiles = new Proxy(tiles, {
    get(board, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key)) reads++;
      return Reflect.get(board, key, receiver);
    },
  });
  f.view.hover = { x: preview.x, y: preview.y };
  for (const mode of ['detail', 'overview']) {
    if (mode === 'overview') resetCamera(f.camera);
    f.view.wardPreview = null;
    f.draw();reads = 0;
    const baseline = f.draw(), readsWithoutPreview = reads, oldStats = f.renderer.getStats();
    f.view.wardPreview = preview;
    reads = 0;
    const calls = f.draw(), stats = f.renderer.getStats(), point = tileCenter(f.camera, preview);
    const size = mode === 'overview' ? 10 : f.camera.zoom - 2;
    assert.equal(rectangle(calls, 'strokeRect', point.x - size / 2, point.y - size / 2, size, size).length, 2, mode);
    assert.equal(stats.mode, mode);assert.equal(stats.wardPreviewVisible, 1, mode);
    assert.equal(reads, readsWithoutPreview, mode);
    for (const key of ['rasterBuilds', 'visitedTiles', 'overviewPixels', 'backingPixels']) assert.equal(stats[key], oldStats[key], `${mode}: ${key}`);
    if (mode === 'detail') {
      assert.ok(calls.some(([op, x, y]) => op === 'translate' && x === point.x && y === point.y), 'ward ghost uses the aim center');
      assert.ok(texts(calls).includes('✓ WARD · 500 HP'));
      assert.equal(rectangle(baseline, 'strokeRect', point.x - size / 2, point.y - size / 2, size, size).length, 1);
    } else {
      assert.equal(reads, 0);assert.ok(texts(calls).includes('✓ W'));
      assert.ok(texts(baseline).includes('+'));assert.ok(!texts(calls).includes('+'));
    }
  }
  f.state.tiles = tiles;
  assert.deepEqual(f.state, before);assert.deepEqual(preview, wardPreview());
});

test('blocked ward previews show an explicit cross and distinct outline in both views', t => {
  const f = fixture(t, { view: { mapRevision: 0 } });
  const preview = wardPreview({ ok: false, charges: 0, reason: 'No stored charges.' });
  f.view.wardPreview = preview;f.view.hover = { x: preview.x, y: preview.y };
  for (const mode of ['detail', 'overview']) {
    if (mode === 'overview') resetCamera(f.camera);
    const calls = f.draw(), point = tileCenter(f.camera, preview);
    const size = mode === 'overview' ? 3 : f.camera.zoom * .27;
    assert.ok(calls.some(([op, x, y], index) => op === 'moveTo'
      && x === point.x - size && y === point.y - size && calls[index + 1]?.[0] === 'lineTo'
      && calls[index + 1]?.[1] === point.x + size && calls[index + 1]?.[2] === point.y + size), mode);
    assert.ok(calls.some(([op, gaps]) => op === 'setLineDash' && gaps.length === 2), mode);
    assert.ok(texts(calls).includes(mode === 'overview' ? '× W' : '× BLOCKED'));
    assert.ok(!texts(calls).includes('+'));assert.equal(f.renderer.getStats().wardPreviewVisible, 1, mode);
  }
});

test('absent and malformed ward preview payloads preserve existing drawing in both views', t => {
  const f = fixture(t, { view: { mapRevision: 0, hover: { x: 20, y: 20 } } });
  for (const mode of ['detail', 'overview']) {
    if (mode === 'overview') resetCamera(f.camera);
    f.view.wardPreview = undefined;
    const baseline = f.draw();
    for (const preview of [null, false, [], {}, wardPreview({ x: -1 }), wardPreview({ x: 200 }),
      wardPreview({ x: .5 }), wardPreview({ y: 100 }), wardPreview({ y: NaN }), wardPreview({ ok: 1 }),
      wardPreview({ charges: -1 }), wardPreview({ charges: 0 }), wardPreview({ charges: .5 }),
      wardPreview({ charges: 101 }), wardPreview({ maxHp: Infinity }), wardPreview({ maxHp: 499 }),
      wardPreview({ reason: {} })]) {
      f.view.wardPreview = preview;
      assert.deepEqual(f.draw(), baseline, mode);assert.equal(f.renderer.getStats().wardPreviewVisible, 0, mode);
    }
  }
});

test('ward preview culling uses the actual tile footprint and resets its visibility diagnostic', t => {
  const f = fixture(t), baseline = f.draw();
  for (const preview of [wardPreview({ x: 199, y: 99 }), wardPreview({ x: 32 })]) {
    f.view.wardPreview = preview;
    assert.deepEqual(f.draw(), baseline);assert.equal(f.renderer.getStats().wardPreviewVisible, 0);
  }
  f.view.wardPreview = wardPreview({ x: 31 });
  assert.ok(texts(f.draw()).includes('✓ WARD · 500 HP'));
  assert.equal(f.renderer.getStats().wardPreviewVisible, 1, 'partially visible tile is retained');
  const stats = f.renderer.getStats();stats.wardPreviewVisible = 99;
  assert.equal(f.renderer.getStats().wardPreviewVisible, 1);
  focusCamera(f.camera, 45.8, 34.3, 7);
  f.view.wardPreview = null;const overviewBaseline = f.draw();
  f.view.wardPreview = wardPreview({ x: 199, y: 99 });
  assert.deepEqual(f.draw(), overviewBaseline);assert.equal(f.renderer.getStats().mode, 'overview');
  assert.equal(f.renderer.getStats().wardPreviewVisible, 0);
  f.view.wardPreview = wardPreview();f.draw();assert.equal(f.renderer.getStats().wardPreviewVisible, 1);
  f.renderer.draw(null, f.view);assert.equal(f.renderer.getStats().wardPreviewVisible, 0);
});

function suggestedDiamond(calls, camera, point) {
  const center = tileCenter(camera, point), size = Math.max(4, Math.min(14, camera.zoom * .34));
  const start = calls.findIndex(([op, x, y]) => op === 'moveTo' && x === center.x && y === center.y - size);
  assert.ok(start >= 0, 'suggested site has its own projected diamond');
  assert.deepEqual(calls.slice(start, start + 7), [
    ['moveTo', center.x, center.y - size], ['lineTo', center.x + size, center.y],
    ['lineTo', center.x, center.y + size], ['lineTo', center.x - size, center.y],
    ['closePath'], ['stroke'], ['stroke'],
  ], 'the diamond has a double outline and an open interior');
  return start;
}

test('suggested build sites project open diamonds without board reads, raster builds or matching hover overlap', t => {
  const f = fixture(t, { view: { mapRevision: 0, reducedMotion: true, hideFlashes: true } });
  const point = Object.freeze({ x: 20, y: 20 }), before = structuredClone(f.state), tiles = f.state.tiles;
  let reads = 0;
  f.media.matches = true;f.view.hover = point;
  f.state.tiles = new Proxy(tiles, {
    get(board, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key)) reads++;
      return Reflect.get(board, key, receiver);
    },
  });
  for (const mode of ['detail', 'overview']) {
    if (mode === 'overview') resetCamera(f.camera);
    f.view.suggestedBuildSite = null;f.draw();reads = 0;
    const baseline = f.draw(), readsWithoutMarker = reads, oldStats = f.renderer.getStats();
    f.view.suggestedBuildSite = point;reads = 0;
    const calls = f.draw(), stats = f.renderer.getStats();
    suggestedDiamond(calls, f.camera, point);
    assert.equal(stats.suggestedBuildSiteVisible, 1, mode);assert.equal(stats.mode, mode);
    assert.equal(reads, readsWithoutMarker, mode);
    for (const key of ['rasterBuilds', 'visitedTiles', 'overviewPixels', 'backingPixels']) assert.equal(stats[key], oldStats[key], `${mode}: ${key}`);
    if (mode === 'overview') {
      assert.equal(reads, 0);assert.ok(texts(baseline).includes('+'));assert.ok(!texts(calls).includes('+'));
    } else {
      const center = tileCenter(f.camera, point), size = f.camera.zoom - 2;
      assert.equal(rectangle(baseline, 'strokeRect', center.x - size / 2, center.y - size / 2, size, size).length, 1);
      assert.equal(rectangle(calls, 'strokeRect', center.x - size / 2, center.y - size / 2, size, size).length, 0);
    }
  }
  f.state.tiles = tiles;assert.deepEqual(f.state, before);assert.deepEqual(point, { x: 20, y: 20 });
});

test('invalid and offscreen suggested build sites are ignored and clear their visibility diagnostic', t => {
  const f = fixture(t, { view: { mapRevision: 0, hover: { x: 20, y: 20 } } });
  const array = Object.assign([], { x: 20, y: 20 });
  const callable = Object.assign(() => {}, { x: 20, y: 20 });
  for (const mode of ['detail', 'overview']) {
    if (mode === 'overview') focusCamera(f.camera, 45.8, 34.3, 7);
    f.view.suggestedBuildSite = undefined;const baseline = f.draw();
    for (const point of [null, false, [], array, callable, {}, { x: -1, y: 20 }, { x: 200, y: 20 },
      { x: 20, y: 100 }, { x: 20.5, y: 20 }, { x: '20', y: 20 }, { x: Infinity, y: 20 },
      { x: 20, y: NaN }, { x: 199, y: 99 }]) {
      f.view.suggestedBuildSite = point;
      assert.deepEqual(f.draw(), baseline, mode);assert.equal(f.renderer.getStats().suggestedBuildSiteVisible, 0, mode);
    }
  }
  f.view.suggestedBuildSite = { x: 20, y: 20 };f.draw();
  const stats = f.renderer.getStats();assert.equal(stats.suggestedBuildSiteVisible, 1);
  stats.suggestedBuildSiteVisible = 99;assert.equal(f.renderer.getStats().suggestedBuildSiteVisible, 1);
  f.renderer.draw(null, f.view);assert.equal(f.renderer.getStats().suggestedBuildSiteVisible, 0);
});

test('suggested build sites clip to map edges and stay distinct above blocked tower and ward drafts', t => {
  const f = fixture(t, { overview: true, view: { mapRevision: 0, suggestedBuildSite: { x: 0, y: 0 } } });
  const point = f.view.suggestedBuildSite, center = tileCenter(f.camera, point);
  const origin = worldToScreen(f.camera, { x: 0, y: 0 });
  assert.ok(center.x - 4 < origin.x && center.y - 4 < origin.y);
  const calls = f.draw(proposal({ ok: false, x: 1, y: 0 })), start = suggestedDiamond(calls, f.camera, point);
  const clip = calls.findIndex(([op, x, y, width, height]) => op === 'rect' && x === origin.x && y === origin.y
    && width === f.state.width * f.camera.zoom && height === f.state.height * f.camera.zoom);
  assert.ok(clip >= 0 && calls[clip + 1]?.[0] === 'clip' && clip < start);
  const blockedLabel = calls.findIndex(([op, text]) => op === 'fillText' && text === '× P');
  assert.ok(blockedLabel >= 0 && blockedLabel < start, 'suggestion remains visible over the blocked proposal label');
  assert.equal(f.renderer.getStats().buildPlanVisible, 1);assert.equal(f.renderer.getStats().suggestedBuildSiteVisible, 1);

  focusCamera(f.camera, 20.8, 20.5, 28);
  f.view.suggestedBuildSite = { x: 32, y: 20 };
  assert.ok(tileCenter(f.camera, f.view.suggestedBuildSite).x > f.camera.viewportWidth);
  suggestedDiamond(f.draw(), f.camera, f.view.suggestedBuildSite);
  assert.equal(f.renderer.getStats().suggestedBuildSiteVisible, 1, 'partially visible diamond is retained');
  focusCamera(f.camera, 20.5, 20.5, 28);f.draw();
  assert.equal(f.renderer.getStats().suggestedBuildSiteVisible, 0, 'fully offscreen diamond is culled');

  f.view.suggestedBuildSite = { x: 20, y: 21 };f.view.wardPreview = wardPreview({ ok: false, reason: 'Blocked.' });
  const ward = f.draw(), diamond = suggestedDiamond(ward, f.camera, f.view.suggestedBuildSite);
  assert.ok(texts(ward).includes('× BLOCKED'));assert.equal(f.renderer.getStats().wardPreviewVisible, 1);
  assert.ok(ward.findIndex(([op, text]) => op === 'fillText' && text === '× BLOCKED') < diamond);
  assert.equal(f.renderer.getStats().suggestedBuildSiteVisible, 1);
});

test('the map and survival readout agree at a 60 Hz countdown boundary and on retirement', t => {
  const { state, camera, draw } = fixture(t);
  Object.assign(state, createExpedition('endless-first-meadow'));
  startWave(state);
  const { x, y } = state.flood;
  const index = y * state.width + x;
  state.flood.hp = state.tiles[index].slime = 0;
  delete state.flood.depths[index];
  state.expedition.regrowthRemaining = 20;
  focusCamera(camera, x + .5, y + .5, 28);
  for (let i = 0; i < 59; i++) tick(state, 1 / 60);
  assert.ok(texts(draw()).includes('20s'));
  tick(state, 1 / 60);
  assert.equal(createFloodReport(state).countdown, 'Source reforms in 19s');
  assert.deepEqual(texts(draw()).filter(label => /^\d+s$/.test(label)), ['19s']);
  state.phase = 'lost';
  assert.equal(createFloodReport(state).countdown, null);
  assert.ok(!texts(draw()).some(label => /^\d+s$/.test(label)));
});
