import test from 'node:test';
import assert from 'node:assert/strict';
import { getMission } from '../src/campaign.js';
import { frameMission, createCamera, configureCamera, screenToWorld, worldToScreen, panCamera,
  zoomCamera, resetCamera, focusCamera, followCamera } from '../src/camera.js';

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} ≈ ${expected}`);

test('tile and screen coordinates round-trip on phone, landscape and desktop viewports', () => {
  for (const [width, height] of [[360, 420], [800, 360], [1200, 700]]) {
    const camera = createCamera(); configureCamera(camera, 200, 100, width, height);
    for (const zoom of [camera.minZoom, 14, 28, 96]) {
      zoomCamera(camera, zoom);
      for (const point of [{ x: .5, y: .5 }, { x: 199.5, y: 99.5 }, { x: 70.25, y: 42.75 }]) {
        const result = screenToWorld(camera, worldToScreen(camera, point));
        close(result.x, point.x); close(result.y, point.y);
      }
    }
  }
});

test('panning moves the scene with the drag and clamps every edge', () => {
  const camera = createCamera();
  panCamera(camera, 56, 28); close(camera.x, 98); close(camera.y, 49);
  panCamera(camera, 100000, 100000);
  close(camera.x, camera.viewportWidth / camera.zoom / 2);
  close(camera.y, camera.viewportHeight / camera.zoom / 2);
  panCamera(camera, -200000, -200000);
  close(camera.x, 200 - camera.viewportWidth / camera.zoom / 2);
  close(camera.y, 100 - camera.viewportHeight / camera.zoom / 2);
});

test('zoom preserves an interior anchor, respects limits, and overview fits both dimensions', () => {
  const camera = createCamera(), anchor = { x: 175, y: 110 };
  const before = screenToWorld(camera, anchor); zoomCamera(camera, 60, anchor);
  const after = screenToWorld(camera, anchor); close(after.x, before.x); close(after.y, before.y);
  zoomCamera(camera, 10000); assert.equal(camera.zoom, 96);
  resetCamera(camera); assert.equal(camera.zoom, 3); assert.equal(camera.x, 100); assert.equal(camera.y, 50);
  const topLeft = worldToScreen(camera, { x: 0, y: 0 });
  const bottomRight = worldToScreen(camera, { x: 200, y: 100 });
  assert.ok(topLeft.x >= 0 && topLeft.y >= 0);
  assert.ok(bottomRight.x <= camera.viewportWidth && bottomRight.y <= camera.viewportHeight);
});

test('focus and rotation retain the intended area while respecting world boundaries', () => {
  const camera = createCamera(); focusCamera(camera, 199.5, 99.5);
  const point = worldToScreen(camera, { x: 199.5, y: 99.5 });
  assert.ok(point.x > 0 && point.x < camera.viewportWidth);
  assert.ok(point.y > 0 && point.y < camera.viewportHeight);
  configureCamera(camera, 200, 100, 360, 800);
  assert.ok(camera.x <= 200 - 360 / (2 * camera.zoom));
  assert.ok(camera.y <= 100 - 800 / (2 * camera.zoom));
  const tiny = createCamera(1, 1); resetCamera(tiny);
  close(tiny.x, .5); close(tiny.y, .5); assert.ok(tiny.minZoom <= tiny.maxZoom);
});

test('follow is frame-rate independent, freezes at zero time and snaps for reduced motion', () => {
  const a = createCamera(), b = createCamera();
  const target = { x: 70, y: 25 };
  followCamera(a, target, .5, { smoothing: .2 });
  for (let step = 0; step < 10; step++) followCamera(b, target, .05, { smoothing: .2 });
  close(a.x, b.x); close(a.y, b.y);
  const before = { ...a }; followCamera(a, target, 0); assert.deepEqual(a, before);
  followCamera(a, target, 0, { reducedMotion: true }); close(a.x, 70); close(a.y, 25);
  followCamera(b, target, 0, { smoothing: 0 }); close(b.x, 70); close(b.y, 25);
});

test('invalid input is rejected before mutating the camera', () => {
  const camera = createCamera(), before = { ...camera };
  for (const operation of [
    () => configureCamera(camera, 200, 100, 0, 400),
    () => configureCamera(camera, Infinity, 100, 300, 400),
    () => panCamera(camera, NaN, 0), () => zoomCamera(camera, Infinity),
    () => zoomCamera(camera, 40, { x: 20, y: NaN }),
    () => focusCamera(camera, 5, NaN), () => followCamera(camera, { x: 4, y: 5 }, -1),
    () => followCamera(camera, { x: 4, y: 5 }, .1, { smoothing: NaN }),
  ]) { assert.throws(operation, RangeError); assert.deepEqual(camera, before); }
  assert.throws(() => createCamera(-1, 100), RangeError);
  assert.throws(() => screenToWorld(camera, { x: Infinity, y: 0 }), RangeError);
});

test('all 100 opening views contain the full home, Flood and applicable flag tiles', () => {
  const camera = createCamera();
  for (let level = 1; level <= 100; level++) {
    const mission = getMission(level);
    const { home: core, flood, neutral } = mission;
    for (const [width, height] of [[254,333],[294,333],[364,410],[522,179.1875],[466,298],[860,480]]) {
      configureCamera(camera, 200, 100, width, height);
      frameMission(camera, { mission, core, flood, neutral });
      assert.ok(camera.zoom >= 8, 'the opening supports direct tile input');
      for (const tile of [core, flood, neutral].filter(Boolean)) {
        const {x,y} = worldToScreen(camera, tile);
        assert.ok(x >= -1e-8 && y >= -1e-8 && x + camera.zoom <= width + 1e-8 &&
          y + camera.zoom <= height + 1e-8, 'level ' + level + ' at ' + width + ' × ' + height);
      }
    }
  }
});

test('opening framing preserves the original portrait position and legacy home view', () => {
  const camera = createCamera();
  const mission = getMission(1);
  configureCamera(camera, 200, 100, 364, 410);
  frameMission(camera, { mission, core: mission.home, flood: mission.flood, neutral: mission.neutral });
  close(camera.x, 7); close(camera.y, 205/26); close(camera.zoom, 26);
  frameMission(camera, { core: {x: 51, y: 32}, flood: {x: 192, y: 91} });
  close(camera.x, 52); close(camera.y, 31); close(camera.zoom, 26);
});

test('framing a later region follows actual saved nodes at the edge of the world', () => {
  const camera = createCamera();
  configureCamera(camera, 200, 100, 390, 240);
  frameMission(camera, { mission: getMission(11), core: {x: 191,y: 99}, flood: {x: 199,y: 95} });
  close(camera.zoom, 24);
  close(camera.x, 200 - 195/24); close(camera.y, 95);
});
