// Camera positions are measured in tile units; zoom is CSS pixels per tile.
const clamp = (value, minimum, maximum) => Math.max(minimum, Math.min(maximum, value));
const finite = (value, name) => {
  if (!Number.isFinite(value)) throw new RangeError(`${name} must be finite.`);
  return value;
};
const positive = (value, name) => {
  if (finite(value, name) <= 0) throw new RangeError(`${name} must be positive.`);
  return value;
};
const readPoint = (point, name = 'point') => ({
  x: finite(point?.x, `${name}.x`), y: finite(point?.y, `${name}.y`),
});
function validateCamera(camera) {
  for (const key of ['width', 'height', 'viewportWidth', 'viewportHeight', 'zoom', 'minZoom', 'maxZoom']) positive(camera?.[key], `camera.${key}`);
  finite(camera.x, 'camera.x'); finite(camera.y, 'camera.y');
  if (camera.minZoom > camera.maxZoom) throw new RangeError('The camera zoom limits are reversed.');
}
const boundedCenter = (value, span, viewport, zoom) => {
  const halfView = viewport / (2 * zoom);
  return halfView >= span / 2 ? span / 2 : clamp(value, halfView, span - halfView);
};
function position(camera, x, y, zoom = camera.zoom) {
  camera.x = boundedCenter(x, camera.width, camera.viewportWidth, zoom);
  camera.y = boundedCenter(y, camera.height, camera.viewportHeight, zoom);
  return camera;
}

export function createCamera(width = 200, height = 100) {
  positive(width, 'width'); positive(height, 'height');
  const camera = { width, height, x: width / 2, y: height / 2, zoom: 28,
    minZoom: 1, maxZoom: 96, viewportWidth: 600, viewportHeight: 480 };
  return configureCamera(camera, width, height, 600, 480);
}

/** Resize without recentering an already valid view or losing its zoom. */
export function configureCamera(camera, width, height, viewportWidth, viewportHeight) {
  validateCamera(camera);
  for (const [name, value] of Object.entries({ width, height, viewportWidth, viewportHeight })) positive(value, name);
  const minZoom = positive(Math.min(viewportWidth / width, viewportHeight / height, camera.maxZoom), 'fit zoom');
  const zoom = clamp(camera.zoom, minZoom, camera.maxZoom);
  const x = boundedCenter(camera.x, width, viewportWidth, zoom);
  const y = boundedCenter(camera.y, height, viewportHeight, zoom);
  Object.assign(camera, { width, height, viewportWidth, viewportHeight, minZoom, zoom, x, y });
  return camera;
}

export function screenToWorld(camera, screenPoint) {
  validateCamera(camera); const point = readPoint(screenPoint, 'screen');
  return {
    x: finite(camera.x + (point.x - camera.viewportWidth / 2) / camera.zoom, 'world.x'),
    y: finite(camera.y + (point.y - camera.viewportHeight / 2) / camera.zoom, 'world.y'),
  };
}

export function worldToScreen(camera, worldPoint) {
  validateCamera(camera); const point = readPoint(worldPoint, 'world');
  return {
    x: finite((point.x - camera.x) * camera.zoom + camera.viewportWidth / 2, 'screen.x'),
    y: finite((point.y - camera.y) * camera.zoom + camera.viewportHeight / 2, 'screen.y'),
  };
}

/** Positive drag distances move the scene right/down and the camera left/up. */
export function panCamera(camera, dx, dy) {
  validateCamera(camera); finite(dx, 'dx'); finite(dy, 'dy');
  return position(camera, camera.x - dx / camera.zoom, camera.y - dy / camera.zoom);
}

/** Preserve the world under an anchor unless an edge constraint prevents it. */
export function zoomCamera(camera, newZoom, anchor) {
  validateCamera(camera); finite(newZoom, 'zoom');
  const screen = readPoint(anchor ?? { x: camera.viewportWidth / 2, y: camera.viewportHeight / 2 }, 'anchor');
  const world = screenToWorld(camera, screen), zoom = clamp(newZoom, camera.minZoom, camera.maxZoom);
  const x = world.x - (screen.x - camera.viewportWidth / 2) / zoom;
  const y = world.y - (screen.y - camera.viewportHeight / 2) / zoom;
  camera.zoom = zoom;
  return position(camera, x, y, zoom);
}

export function resetCamera(camera) {
  validateCamera(camera);
  camera.zoom = camera.minZoom;
  return position(camera, camera.width / 2, camera.height / 2);
}

export function focusCamera(camera, xWorld, yWorld, zoom = 28) {
  validateCamera(camera); finite(xWorld, 'x'); finite(yWorld, 'y'); finite(zoom, 'zoom');
  camera.zoom = clamp(zoom, camera.minZoom, camera.maxZoom);
  return position(camera, xWorld, yWorld);
}

/** Frame the saved landmarks for a new battle or an untouched opening view. */
export function frameMission(camera, { mission, core, flood, neutral }) {
  const { viewportWidth: width, viewportHeight: height } = camera;
  // Legacy saves can have distant, unrelated bases. Retain their home view.
  if (!mission) return focusCamera(camera, core.x + 1, core.y - 1, Math.min(40, width / 14));
  const first = mission.chapter === 1;
  const padding = first ? 1 : 2.5;
  const nodes = [core, flood, neutral].filter(Boolean);
  const minX = Math.min(...nodes.map(point => point.x)) - padding;
  const maxX = Math.max(...nodes.map(point => point.x)) + 1 + padding;
  const minY = Math.min(...nodes.map(point => point.y)) - padding;
  const maxY = Math.max(...nodes.map(point => point.y)) + 1 + padding;
  const zoom = Math.min(40, width / Math.max(first ? 14 : 0, maxX - minX), height / (maxY - minY));
  // Keep First Meadow's familiar home position wherever all landmarks fit.
  const x = first ? clamp(core.x + 1, maxX - width / (2 * zoom), minX + width / (2 * zoom)) : (minX + maxX) / 2;
  const y = first ? clamp(core.y - 1, maxY - height / (2 * zoom), minY + height / (2 * zoom)) : (minY + maxY) / 2;
  return focusCamera(camera, x, y, zoom);
}

/** A time constant gives equal results across update rates for fixed targets. */
export function followCamera(camera, targetWorld, dt, { reducedMotion = false, smoothing = .15 } = {}) {
  validateCamera(camera); const target = readPoint(targetWorld, 'target');
  if (finite(dt, 'dt') < 0 || finite(smoothing, 'smoothing') < 0) throw new RangeError('Follow time and smoothing cannot be negative.');
  const x = boundedCenter(target.x, camera.width, camera.viewportWidth, camera.zoom);
  const y = boundedCenter(target.y, camera.height, camera.viewportHeight, camera.zoom);
  const alpha = reducedMotion || smoothing === 0 ? 1 : -Math.expm1(-dt / smoothing);
  return position(camera, camera.x + (x - camera.x) * alpha, camera.y + (y - camera.y) * alpha);
}
