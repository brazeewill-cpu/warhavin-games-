import { shotPosition, TILE_METRES } from './physics.js';
import { createMiniatures } from './model-renderer.js';
import { configureCamera, screenToWorld, worldToScreen } from './camera.js';
import { sourceReturnSeconds } from './inspection.js';
import { getFloodDepth } from './flood.js';
import { CAPTURE_RADIUS, PULSE_RADIUS, TOWER_TYPES } from './engine.js';
import { SOLDIER_PATROL_RANGE } from './navigation.js';
import { CAMPAIGN_REGIONS } from './campaign.js';

const COLORS = {
  grass: [177, 204, 160], water: [93, 156, 175], rock: [117, 132, 137],
  high: [196, 175, 118], low: [112, 164, 183], flood: [157, 218, 83],
  blueFlood: [92, 179, 225], violetFlood: [197, 118, 187],
};
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const signed = value => value > 0 ? `+${value}` : String(value);
const REGION_TERRAINS = CAMPAIGN_REGIONS.map((region, index) => ({
  ...region.colors, id: region.id,
  detailGrass: index ? Array.from({ length: 5 }, (_, variant) => `rgb(${region.colors.grass.map(value => clamp(value + variant * 3 - 3, 0, 255)).join(',')})`)
    : ['#bfd2ad', '#c7d9b4', '#c1d5ad', '#cbdcba', '#c4d6b2'],
  detailWater: index ? `rgb(${region.colors.water.join(',')})` : '#77b4c5',
  detailRock: index ? `rgb(${region.colors.rock.join(',')})` : '#9aa69b',
}));
const REGIONAL_BY_ID = new Map(REGION_TERRAINS.map(terrain => [terrain.id, terrain]));
const regionTerrain = state => REGIONAL_BY_ID.get(state.mission?.regionId) || REGION_TERRAINS[0];

function rect(context, x, y, width, height, radius, fill) {
  context.fillStyle = fill; context.beginPath();
  context.roundRect(x, y, width, height, radius); context.fill();
}
function circle(context, x, y, radius, fill) {
  context.fillStyle = fill; context.beginPath(); context.arc(x, y, radius, 0, Math.PI * 2); context.fill();
}
function line(context, points, color, width = 2) {
  context.strokeStyle = color; context.lineWidth = width; context.lineCap = 'round'; context.lineJoin = 'round';
  context.beginPath(); for (let i = 0; i < points.length; i++) context[i ? 'lineTo' : 'moveTo'](...points[i]); context.stroke();
}
function label(context, text, x, y, { fill = '#102c39', color = '#fffdf1', size = 11 } = {}) {
  context.font = `700 ${size}px system-ui, sans-serif`; context.textAlign = 'center'; context.textBaseline = 'middle';
  const width = context.measureText(text).width + 10;
  rect(context, x - width / 2, y - size / 2 - 3, width, size + 6, 4, fill);
  context.fillStyle = color; context.fillText(text, x, y + .5);
}
function health(context, x, y, width, amount, maximum, color = '#9dda53') {
  const ratio = maximum > 0 ? clamp(amount / maximum, 0, 1) : 0;
  rect(context, x - width / 2, y, width, 4, 2, '#102c3966');
  if (ratio > 0) rect(context, x - width / 2, y, width * ratio, 4, 2, color);
}

/** All symbols are original vector shapes drawn in CSS pixels, with no assets to download. */
function tower(context, item, x, y, cell, selected, ghost = false) {
  const scale = cell / 34;
  context.save(); context.translate(x, y); context.scale(scale, scale);
  if (selected) {
    circle(context, 0, 0, 17, '#fffde8');
    context.strokeStyle = '#173847'; context.lineWidth = 2; context.beginPath(); context.arc(0, 0, 17, 0, Math.PI * 2); context.stroke();
  }
  context.fillStyle = '#102c3930'; context.beginPath(); context.ellipse(1, 10, 14, 6, 0, 0, Math.PI * 2); context.fill();
  if (item.type === 'barrier' || item.type === 'ward') {
    const wood = item.type === 'ward' ? '#72b8c5' : '#c4a578';
    for (let i = -1; i <= 1; i++) {
      rect(context, i * 10 - 3, -12, 7, 24, 2, wood);
      line(context, [[i * 10 - 2, -12], [i * 10 + .5, -17], [i * 10 + 3, -12]], wood, 3);
    }
    rect(context, -15, -5, 30, 4, 1, '#234653'); rect(context, -15, 6, 30, 4, 1, '#234653');
    if (item.powered === false) line(context, [[-11, -13], [11, 13]], '#fdf1df', 3);
  } else {
    rect(context, -13, -1, 26, 15, 5, '#40636a');
    rect(context, -14, -4, 28, 12, 5, '#d9dfbd');
    if (item.type === 'bolt') {
      circle(context, 0, -6, 10, '#3d8e8a');
      line(context, [[0, -6], [10, -17]], '#173c49', 9); circle(context, 10, -17, 4, '#9ce2b1');
    } else if (item.type === 'frost') {
      context.beginPath(); context.moveTo(0, -25); context.lineTo(10, -10); context.lineTo(4, 1); context.lineTo(-5, 1); context.lineTo(-10, -10); context.closePath();
      context.fillStyle = '#8ad4e5'; context.fill(); line(context, [[0, -24], [0, -1]], '#e8fbff', 2);
    } else if (item.type === 'mortar') {
      circle(context, 0, -5, 11, '#d48d54');
      context.save(); context.rotate(.45); rect(context, -6, -24, 12, 24, 3, '#294952'); rect(context, -8, -26, 16, 7, 2, '#e9ad68'); context.restore();
    } else if (item.type === 'barracks') {
      rect(context, -12, -17, 24, 22, 2, '#d5c498');
      context.beginPath(); context.moveTo(-16, -15); context.lineTo(0, -28); context.lineTo(16, -15); context.closePath(); context.fillStyle = '#315a60'; context.fill();
      rect(context, -4, -6, 8, 12, 3, '#183b48');
      for (let i = 0; i < 5; i++) circle(context, -10 + i * 5, 11, 1.5, '#254e57');
    } else if (item.type === 'foundry') {
      rect(context, -12, -15, 24, 20, 3, '#4a797c');
      circle(context, 0, -7, 7, '#142f3a'); circle(context, 0, -7, 4, '#b2e47f');
      line(context, [[-10, -13], [-10, -24], [10, -24], [10, -13]], '#b8ccad', 4);
      if (cell >= 26) label(context, String(item.charges ?? 0), 0, 14, { size: 8 });
    } else if (item.type === 'terraform') {
      line(context, [[-7, -4], [-7, -27], [13, -27]], '#bba66a', 6);
      line(context, [[12, -27], [12, -13]], '#254753', 1.5);
      rect(context, 7, -14, 10, 7, 2, '#f0c376');
      line(context, [[-10, -3], [5, -3]], '#47696a', 2);
    } else if (item.type === 'arc') {
      rect(context, -11, -14, 7, 19, 2, '#746092');
      rect(context, 5, -14, 7, 19, 2, '#746092');
      circle(context, -7.5, -17, 5, '#cbb8e9'); circle(context, 8.5, -17, 5, '#cbb8e9');
      line(context, [[-7, -18], [-2, -24], [1, -16], [7, -22]], '#fff0a0', 2.5);
      rect(context, -5, -4, 10, 8, 2, '#423f67');
    } else if (item.type === 'medic') {
      rect(context, -12, -20, 24, 25, 5, '#3f8c7b');
      rect(context, -4, -17, 8, 19, 1, '#fffbea');
      rect(context, -9, -11, 18, 7, 1, '#fffbea');
      line(context, [[-14, 3], [-19, 3], [-19, -3]], '#a6dbbd', 2.5);
    } else if (item.type === 'relay') {
      const online = item.powered !== false;
      line(context, [[-9, 4], [0, -24], [9, 4]], '#476776', 4);
      line(context, [[-5, -4], [5, -4]], '#bddfe0', 2);
      circle(context, 0, -24, 4, online ? '#bde7ea' : '#8c9c99');
      context.strokeStyle = online ? '#4595a4' : '#8c9c99'; context.lineWidth = 2;
      for (const radius of online ? [8, 13] : []) {
        context.beginPath(); context.arc(0, -24, radius, -.6, .6); context.stroke();
        context.beginPath(); context.arc(0, -24, radius, Math.PI - .6, Math.PI + .6); context.stroke();
      }
      if (!online) line(context, [[-7, -20], [7, -6]], '#fff6e4', 2.5);
    }
  }
  context.restore();
  if (!ghost) health(context, x, y + cell * .43, Math.min(30, cell * .8), item.hp, item.maxHp ?? item.hp);
}

function node(context, x, y, cell, kind, hp, maxHp) {
  const radius = Math.min(22, cell * .55);
  context.save(); context.translate(x, y);
  context.fillStyle = '#102c3933'; context.beginPath(); context.ellipse(1, radius * .65, radius, radius * .45, 0, 0, Math.PI * 2); context.fill();
  if (kind === 'home') {
    circle(context, 0, 0, radius, '#f3ecca'); circle(context, 0, -2, radius * .78, '#214856');
    context.fillStyle = '#a8e8c7'; context.beginPath(); context.moveTo(0, -radius * .9); context.lineTo(radius * .35, -radius * .25); context.lineTo(0, radius * .5); context.lineTo(-radius * .35, -radius * .25); context.closePath(); context.fill();
    line(context, [[0, -radius * .6], [0, radius * .2]], '#e8fff1', 1.5);
  } else if (kind === 'flood') {
    circle(context, 0, -2, radius, '#517d3d'); circle(context, -1, -5, radius * .85, '#b4e46f');
    circle(context, -radius * .3, -radius * .3, radius * .12, '#153542'); circle(context, radius * .3, -radius * .3, radius * .12, '#153542');
    line(context, [[-radius * .15, radius * .15], [radius * .15, radius * .15]], '#274532', 2);
  } else {
    circle(context, 0, 6, radius * .8, '#f5eccf'); line(context, [[0, 7], [0, -radius]], '#61715e', 3);
    context.beginPath(); context.moveTo(1, -radius); context.lineTo(radius, -radius * .7); context.lineTo(1, -radius * .25); context.closePath(); context.fillStyle = '#f1c76e'; context.fill();
  }
  context.restore();
  if (kind !== 'neutral') health(context, x, y + radius + 4, radius * 2, hp, maxHp);
}

function visibleBounds(state, camera) {
  const halfWidth = camera.viewportWidth / (camera.zoom * 2), halfHeight = camera.viewportHeight / (camera.zoom * 2);
  return {
    minX: Math.max(0, Math.floor(camera.x - halfWidth) - 1), maxX: Math.min(state.width - 1, Math.floor(camera.x + halfWidth) + 1),
    minY: Math.max(0, Math.floor(camera.y - halfHeight) - 1), maxY: Math.min(state.height - 1, Math.floor(camera.y + halfHeight) + 1),
  };
}
const inBounds = (item, bounds) => item.x >= bounds.minX && item.x <= bounds.maxX && item.y >= bounds.minY && item.y <= bounds.maxY;
const onBoard = (state, point) => Number.isInteger(point?.x) && Number.isInteger(point?.y)
  && point.x >= 0 && point.y >= 0 && point.x < state.width && point.y < state.height;
const sameTile = (first, second) => first.x === second.x && first.y === second.y;
const towerColor = item => item.type === 'arc' ? '#76538f' : item.type === 'medic' ? '#277d69'
  : item.type === 'relay' ? item.powered === false ? '#7c8987' : '#287f96' : '#244c59';

function rally(context, point, cell, overview = false) {
  if (overview) { label(context, 'R', point.x, point.y, { fill: '#77512c', size: 9 }); return; }
  circle(context, point.x, point.y + cell * .15, Math.max(4, cell * .28), '#fff4d4c9');
  line(context, [[point.x, point.y + cell * .25], [point.x, point.y - cell * .38]], '#714e2b', 2);
  context.fillStyle = '#f0ba58'; context.beginPath();
  context.moveTo(point.x + 1, point.y - cell * .38);
  context.lineTo(point.x + cell * .31, point.y - cell * .24);
  context.lineTo(point.x + 1, point.y - cell * .10); context.closePath(); context.fill();
}

/** A proposal is view-only data; malformed payloads never reach Canvas methods. */
function validBuildPlan(state, plan) {
  return !!plan && typeof plan === 'object' && !Array.isArray(plan)
    && typeof plan.type === 'string' && Object.hasOwn(TOWER_TYPES, plan.type) && plan.type !== 'ward'
    && Number.isInteger(plan.x) && Number.isInteger(plan.y)
    && plan.x >= 0 && plan.y >= 0 && plan.x < state.width && plan.y < state.height
    && Number.isFinite(plan.range) && plan.range >= 0 && plan.range <= 8
    && Number.isFinite(plan.cost) && plan.cost >= 0
    && typeof plan.ok === 'boolean' && typeof plan.affordable === 'boolean';
}

const MAX_PULSE_TILES = 13; // Integer tile centers within the pulse radius.
function validPulsePreview(state, preview) {
  if (!onBoard(state, preview) || preview.radius !== PULSE_RADIUS || !Array.isArray(preview.tiles)
      || !Array.isArray(preview.affected) || preview.tiles.length > MAX_PULSE_TILES
      || preview.affected.length > preview.tiles.length) return false;
  for (const tile of preview.tiles) {
    if (!onBoard(state, tile) || Math.hypot(tile.x - preview.x, tile.y - preview.y) > preview.radius
        || (tile.x === state.flood?.x && tile.y === state.flood?.y)) return false;
  }
  for (const tile of preview.affected) {
    if (!onBoard(state, tile) || !preview.tiles.some(point => sameTile(point, tile))) return false;
  }
  return true;
}

const MAX_RALLY_TILES = (2 * SOLDIER_PATROL_RANGE + 1) ** 2;
function validRallyPreview(state, preview) {
  if (!onBoard(state, preview) || typeof preview.ok !== 'boolean' || !Array.isArray(preview.path)) return false;
  const { path } = preview;
  if (!preview.ok) return path.length === 0;
  if (!path.length || path.length > MAX_RALLY_TILES || !onBoard(state, path[0])) return false;
  const origin = path[0];
  let previous = origin;
  for (let index = 1; index < path.length; index++) {
    const point = path[index];
    if (!onBoard(state, point) || Math.hypot(point.x - origin.x, point.y - origin.y) > SOLDIER_PATROL_RANGE
        || Math.abs(point.x - previous.x) + Math.abs(point.y - previous.y) !== 1) return false;
    previous = point;
  }
  return sameTile(previous, preview);
}

function validWardPreview(state, preview) {
  return !!preview && typeof preview === 'object' && !Array.isArray(preview)
    && onBoard(state, preview) && typeof preview.ok === 'boolean'
    && Number.isInteger(preview.charges) && preview.charges >= 0 && preview.charges <= 100
    && (!preview.ok || preview.charges > 0)
    && preview.maxHp === TOWER_TYPES.ward.maxHp
    && (preview.reason == null || typeof preview.reason === 'string');
}

export function createRenderer(canvas) {
  const miniature = createMiniatures();
  const context = canvas.getContext('2d', { alpha: false });
  const reducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  let quality = 720, logicalWidth = 640, logicalHeight = 480;
  const columnLeft = [], rowTop = [];
  let raster = null, rasterContext = null, pixels = null, rasterState = null, rasterTime = -Infinity, rasterPalette = '';
  let rasterBuilds = 0, rasterTracked = false, rasterRevision = null, rasterElapsed = null;
  let stats = { mode: 'detail', visitedTiles: 0, overviewPixels: 0, backingPixels: 0, buildPlanVisible: 0, targetMarkerVisible: 0, pulsePreviewVisible: 0, rallyPreviewVisible: 0, wardPreviewVisible: 0, suggestedBuildSiteVisible: 0, rasterBuilds: 0 };

  function resize(qualityHeight = quality) {
    quality = clamp(Number(qualityHeight) || 720, 144, 1080);
    const bounds = canvas.getBoundingClientRect();
    logicalWidth = Math.max(1, bounds.width || canvas.clientWidth || 640);
    logicalHeight = Math.max(1, bounds.height || canvas.clientHeight || 480);
    const height = Math.round(quality), width = Math.max(1, Math.min(4096, Math.round(height * logicalWidth / logicalHeight)));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    context.setTransform(width / logicalWidth, 0, 0, height / logicalHeight, 0, 0);
    return { width: logicalWidth, height: logicalHeight };
  }

  function drawTargetMarker(state, point, camera) {
    if (!onBoard(state, point)) return 0;
    const { x, y } = worldToScreen(camera, { x: point.x + .5, y: point.y + .5 });
    const halfTile = camera.zoom / 2;
    if (x + halfTile <= 0 || y + halfTile <= 0 || x - halfTile >= logicalWidth || y - halfTile >= logicalHeight) return 0;
    const radius = clamp(camera.zoom * .48, 9, 24), tickEnd = radius + 4;
    context.save();
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.moveTo(x - tickEnd, y); context.lineTo(x - radius, y);
    context.moveTo(x + radius, y); context.lineTo(x + tickEnd, y);
    context.moveTo(x, y - tickEnd); context.lineTo(x, y - radius);
    context.moveTo(x, y + radius); context.lineTo(x, y + tickEnd);
    context.strokeStyle = '#173c4b'; context.lineWidth = 4; context.stroke();
    context.strokeStyle = '#fffdf1'; context.lineWidth = 2; context.stroke();
    context.restore();
    return 1;
  }

  function projectSuggestedBuildSite(state, point, camera) {
    if (!point || typeof point !== 'object' || Array.isArray(point) || !onBoard(state, point)) return null;
    const center = worldToScreen(camera, { x: point.x + .5, y: point.y + .5 });
    const origin = worldToScreen(camera, { x: 0, y: 0 });
    const size = clamp(camera.zoom * .34, 4, 14), extent = size + 2;
    const width = state.width * camera.zoom, height = state.height * camera.zoom;
    if (Math.min(center.x + extent, origin.x + width) <= 0
        || Math.min(center.y + extent, origin.y + height) <= 0
        || Math.max(center.x - extent, origin.x) >= logicalWidth
        || Math.max(center.y - extent, origin.y) >= logicalHeight) return null;
    return { ...center, size, origin, width, height };
  }

  function drawSuggestedBuildSite(point) {
    if (!point) return 0;
    const { x, y, size, origin, width, height } = point;
    context.save();context.beginPath();context.rect(origin.x, origin.y, width, height);context.clip();
    context.setLineDash([]);context.lineJoin = 'round';
    context.beginPath();context.moveTo(x, y - size);context.lineTo(x + size, y);
    context.lineTo(x, y + size);context.lineTo(x - size, y);context.closePath();
    // An open diamond remains distinct from blocked rectangles and filled rally flags.
    context.strokeStyle = '#fffdf1';context.lineWidth = 4;context.stroke();
    context.strokeStyle = '#174f7a';context.lineWidth = 2;context.stroke();context.restore();
    return 1;
  }

  function drawPulsePreview(state, preview, camera) {
    if (!validPulsePreview(state, preview)) return 0;
    const cell = camera.zoom, radius = preview.radius * cell, outlineWidth = clamp(cell * .32, 1, 3);
    const ringExtent = radius + outlineWidth / 2, extent = Math.max(ringExtent, radius + cell / 2);
    const center = worldToScreen(camera, { x: preview.x + .5, y: preview.y + .5 });
    const visible = (x, y, width) => x + width > 0 && y + width > 0 && x < logicalWidth && y < logicalHeight;
    if (!visible(center.x - extent, center.y - extent, 2 * extent)) return 0;
    const origin = worldToScreen(camera, { x: 0, y: 0 });
    const inset = Math.min(2, cell * .13), size = cell - 2 * inset;
    context.save();
    context.beginPath();
    context.rect(origin.x, origin.y, state.width * cell, state.height * cell);
    context.clip();
    let drawn = 0;
    context.fillStyle = '#fffdf12e';
    for (const tile of preview.tiles) {
      const point = worldToScreen(camera, tile);
      if (!visible(point.x, point.y, cell)) continue;
      context.fillRect(point.x, point.y, cell, cell);
      drawn = 1;
    }
    for (const tile of preview.affected) {
      const point = worldToScreen(camera, tile);
      if (!visible(point.x, point.y, cell)) continue;
      context.strokeStyle = '#173c4b'; context.lineWidth = clamp(cell * .16, 1, 3);
      context.strokeRect(point.x + inset, point.y + inset, size, size);
      context.strokeStyle = '#fffdf1'; context.lineWidth = clamp(cell * .08, .6, 1.5);
      context.strokeRect(point.x + inset, point.y + inset, size, size);
    }
    if (visible(center.x - ringExtent, center.y - ringExtent, 2 * ringExtent)) {
      if (!preview.affected.length) {
        const dash = clamp(cell * .35, 2, 4);
        context.setLineDash([dash, dash * .75]);
      }
      context.beginPath(); context.arc(center.x, center.y, radius, 0, Math.PI * 2);
      context.strokeStyle = '#173c4b'; context.lineWidth = outlineWidth; context.stroke();
      context.strokeStyle = '#fffdf1'; context.lineWidth = outlineWidth / 2; context.stroke();
      drawn = 1;
    }
    context.restore();
    return drawn;
  }

  function drawRallyPreview(state, preview, camera) {
    if (!validRallyPreview(state, preview)) return 0;
    const cell = camera.zoom, routeWidth = clamp(cell * .21, 1.5, 5), size = clamp(cell * .29, 3, 10);
    const project = tile => worldToScreen(camera, { x: tile.x + .5, y: tile.y + .5 });
    const points = preview.path.map(tile => { const { x, y } = project(tile); return [x, y]; });
    const { x, y } = project(preview);
    const intersects = (left, top, right, bottom, margin) => right + margin > 0 && bottom + margin > 0
      && left - margin < logicalWidth && top - margin < logicalHeight;
    const routeVisible = points.some(([endX, endY], index) => {
      if (!index) return false;
      const [startX, startY] = points[index - 1];
      return intersects(Math.min(startX, endX), Math.min(startY, endY),
        Math.max(startX, endX), Math.max(startY, endY), routeWidth / 2);
    });
    const endpointVisible = intersects(x, y, x, y, size + 2);
    if (!routeVisible && !endpointVisible) return 0;
    const origin = worldToScreen(camera, { x: 0, y: 0 });
    context.save();
    context.beginPath();
    context.rect(origin.x, origin.y, state.width * cell, state.height * cell);
    context.clip();
    if (routeVisible) {
      line(context, points, '#453429', routeWidth);
      line(context, points, '#fff1bb', routeWidth / 2);
    }
    if (endpointVisible) {
      context.beginPath();
      if (preview.ok) {
        context.moveTo(x, y - size); context.lineTo(x + size, y); context.lineTo(x, y + size);
        context.lineTo(x - size, y); context.closePath();
        context.fillStyle = '#ffe193'; context.fill();
        context.strokeStyle = '#453429'; context.lineWidth = 1.5; context.stroke();
      } else {
        context.moveTo(x - size, y - size); context.lineTo(x + size, y + size);
        context.moveTo(x + size, y - size); context.lineTo(x - size, y + size);
        context.lineCap = 'round';
        context.strokeStyle = '#651f30'; context.lineWidth = 4; context.stroke();
        context.strokeStyle = '#fffdf1'; context.lineWidth = 1.5; context.stroke();
      }
    }
    context.restore();
    return 1;
  }

  function buildPlan(state, view, camera, overview = false) {
    const plan = view.buildPlan;
    if (!validBuildPlan(state, plan)) return 0;
    const point = worldToScreen(camera, { x: plan.x + .5, y: plan.y + .5 });
    const ready = plan.ok && plan.affordable;
    const color = ready ? view.palette && view.palette !== 'default' ? '#174f7a' : '#185b53' : '#7d2938';
    const cell = camera.zoom, reach = overview ? 22 : Math.max(cell * plan.range, cell, 36);
    if (point.x + reach < 0 || point.y + reach < 0 || point.x - reach > logicalWidth || point.y - reach > logicalHeight) return 0;
    context.save();
    if (overview) {
      context.setLineDash([3, 2]); context.strokeStyle = '#fffdf1'; context.lineWidth = 3;
      context.strokeRect(point.x - 5, point.y - 5, 10, 10);
      context.strokeStyle = color; context.lineWidth = 1.5;
      context.strokeRect(point.x - 5, point.y - 5, 10, 10);
      context.setLineDash([]);
      label(context, ready ? '✓ P' : '× P', point.x, point.y - 15, { fill: color, size: 10 });
    } else {
      if (plan.range > 0) {
        context.setLineDash([6, 4]); context.strokeStyle = color; context.lineWidth = 2;
        context.fillStyle = ready ? '#fffdf11a' : '#7d293814';
        context.beginPath(); context.arc(point.x, point.y, cell * plan.range, 0, Math.PI * 2); context.fill(); context.stroke();
      }
      context.setLineDash([]); context.globalAlpha = .45;
      tower(context, { type: plan.type, powered: true, charges: 0 }, point.x, point.y, cell, false, true);
      context.globalAlpha = 1; context.setLineDash([5, 3]);
      context.strokeStyle = '#fffdf1'; context.lineWidth = 4;
      context.strokeRect(point.x - cell / 2 + 1, point.y - cell / 2 + 1, cell - 2, cell - 2);
      context.strokeStyle = color; context.lineWidth = 2;
      context.strokeRect(point.x - cell / 2 + 1, point.y - cell / 2 + 1, cell - 2, cell - 2);
      context.setLineDash([]);
      label(context, ready ? '✓ PLAN' : '× BLOCKED', point.x, point.y + cell * .7 + 9, { fill: color, size: 10 });
    }
    context.restore();
    return 1;
  }

  function drawWardPreview(state, view, camera, overview = false) {
    const preview = view.wardPreview;
    if (!validWardPreview(state, preview)) return 0;
    const cell = camera.zoom, halfTile = cell / 2;
    const point = worldToScreen(camera, { x: preview.x + .5, y: preview.y + .5 });
    if (point.x + halfTile <= 0 || point.y + halfTile <= 0
        || point.x - halfTile >= logicalWidth || point.y - halfTile >= logicalHeight) return 0;
    const color = preview.ok ? view.palette && view.palette !== 'default' ? '#174f7a' : '#185b53' : '#7d2938';
    const size = overview ? 10 : cell - 2;
    context.save();
    if (preview.ok && !overview) {
      context.globalAlpha = .5;
      tower(context, { type: 'ward', powered: true }, point.x, point.y, cell, false, true);
      context.globalAlpha = 1;
    }
    context.setLineDash(preview.ok ? [] : overview ? [3, 2] : [5, 3]);
    context.strokeStyle = '#fffdf1'; context.lineWidth = overview ? 3 : 4;
    context.strokeRect(point.x - size / 2, point.y - size / 2, size, size);
    context.strokeStyle = color; context.lineWidth = overview ? 1.5 : 2;
    context.strokeRect(point.x - size / 2, point.y - size / 2, size, size);
    context.setLineDash([]);
    if (!preview.ok) {
      const cross = overview ? 3 : cell * .27;
      const points = [[point.x - cross, point.y - cross], [point.x + cross, point.y + cross]];
      line(context, points, '#fffdf1', overview ? 3 : 4);
      line(context, points, color, overview ? 1.5 : 2);
      const opposite = [[point.x + cross, point.y - cross], [point.x - cross, point.y + cross]];
      line(context, opposite, '#fffdf1', overview ? 3 : 4);
      line(context, opposite, color, overview ? 1.5 : 2);
    }
    label(context, overview ? preview.ok ? '✓ W' : '× W' : preview.ok ? '✓ WARD · 500 HP' : '× BLOCKED',
      point.x, point.y + (overview ? -15 : cell * .7 + 9), { fill: color, size: 10 });
    context.restore();
    return 1;
  }

  function overview(state, view, camera) {
    const clock = globalThis.performance?.now?.() ?? Date.now();
    const terrain = regionTerrain(state), palette = `${terrain.id}:${view.palette || 'default'}:${Boolean(view.showHeights)}`;
    if (!raster || raster.width !== state.width || raster.height !== state.height) {
      raster = document.createElement('canvas'); raster.width = state.width; raster.height = state.height;
      rasterContext = raster.getContext('2d'); pixels = rasterContext.createImageData(state.width, state.height); rasterState = null;
    }
    // Towers and objective markers are drawn over the map pixels.
    const revision = Number.isFinite(view.mapRevision) ? view.mapRevision : view.worldRevision;
    const tracked = Number.isFinite(revision);
    const changed = rasterState !== state || palette !== rasterPalette || tracked !== rasterTracked;
    // Discrete edits invalidate immediately. During simulation, only the raster
    // is capped at 10 Hz; markers still follow each successful Canvas paint.
    const refresh = tracked
      ? !Object.is(revision, rasterRevision) || !Object.is(state.elapsed, rasterElapsed) && (view.simulating !== true || clock - rasterTime >= 100)
      : clock - rasterTime >= 100;
    if (changed || refresh) {
      const floodColor = view.palette === 'tritanopia' ? COLORS.violetFlood : view.palette && view.palette !== 'default' ? COLORS.blueFlood : COLORS.flood;
      for (let index = 0; index < state.tiles.length; index++) {
        const tile = state.tiles[index]; let color = terrain[tile.terrain] || terrain.grass;
        if (view.showHeights && tile.elevation) color = tile.elevation > 0 ? COLORS.high : COLORS.low;
        if (tile.slime > 0) color = floodColor;
        const offset = index * 4; pixels.data[offset] = color[0]; pixels.data[offset + 1] = color[1]; pixels.data[offset + 2] = color[2]; pixels.data[offset + 3] = 255;
      }
      rasterContext.putImageData(pixels, 0, 0); rasterBuilds++; rasterTime = clock; rasterState = state; rasterPalette = palette;
      rasterTracked = tracked; rasterRevision = tracked ? revision : null; rasterElapsed = state.elapsed;
    }
    const origin = worldToScreen(camera, { x: 0, y: 0 });
    context.save(); context.imageSmoothingEnabled = false;
    context.drawImage(raster, origin.x, origin.y, state.width * camera.zoom, state.height * camera.zoom); context.restore();
    const pulsePreviewVisible = drawPulsePreview(state, view.pulsePreview, camera);
    const marker = (item, text, fill) => {
      if (!item) return; const point = worldToScreen(camera, { x: item.x + .5, y: item.y + .5 });
      label(context, text, point.x, point.y, { fill, size: 10 });
    };
    for (const item of state.towers || []) {
      const point = worldToScreen(camera, { x: item.x + .5, y: item.y + .5 });
      if (point.x < -8 || point.y < -8 || point.x > logicalWidth + 8 || point.y > logicalHeight + 8) continue;
      context.fillStyle = towerColor(item); context.fillRect(point.x - 2, point.y - 2, 4, 4);
      if (item.type === 'medic') {
        context.fillRect(point.x - 1, point.y - 4, 2, 8); context.fillRect(point.x - 4, point.y - 1, 8, 2);
      } else if (item.type === 'arc') {
        line(context, [[point.x - 3, point.y - 3], [point.x + 3, point.y + 3]], '#76538f', 2);
      } else if (item.type === 'relay') {
        context.strokeStyle = towerColor(item); context.lineWidth = 1.5; context.beginPath(); context.arc(point.x, point.y, 4, 0, Math.PI * 2); context.stroke();
      }
      if (item.id === view.selectedTower && Number.isFinite(item.rallyTarget?.x) && Number.isFinite(item.rallyTarget?.y)) {
        const target = worldToScreen(camera, { x: item.rallyTarget.x + .5, y: item.rallyTarget.y + .5 });
        if (target.x >= 0 && target.y >= 0 && target.x <= logicalWidth && target.y <= logicalHeight) rally(context, target, camera.zoom, true);
      }
    }
    marker(state.neutral, 'N', '#9b7137'); marker(state.flood?.hp > 0 ? state.flood : null, 'F', '#426d31');
    if(sourceReturnSeconds(state)!==null)marker(state.flood,'R','#826b55');
    marker(state.core, 'H', '#173c4b');
    const rallyPreviewVisible = drawRallyPreview(state, view.rallyPreview, camera);
    const wardPreviewVisible = drawWardPreview(state, view, camera, true);
    const suggestedSite = projectSuggestedBuildSite(state, view.suggestedBuildSite, camera);
    if (view.hover && (!rallyPreviewVisible || !sameTile(view.hover, view.rallyPreview))
        && (!wardPreviewVisible || !sameTile(view.hover, view.wardPreview))
        && (!suggestedSite || !sameTile(view.hover, view.suggestedBuildSite))) marker(view.hover, '+', '#274e5a');
    const targetMarkerVisible = drawTargetMarker(state, view.targetPreviewPoint, camera);
    label(context, `OVERVIEW · ${state.tiles.length.toLocaleString()} TILES`, logicalWidth / 2, 18);
    const buildPlanVisible = buildPlan(state, view, camera, true);
    const suggestedBuildSiteVisible = drawSuggestedBuildSite(suggestedSite);
    stats = { mode: 'overview', visitedTiles: state.tiles.length, overviewPixels: raster.width * raster.height, backingPixels: canvas.width * canvas.height, buildPlanVisible, targetMarkerVisible, pulsePreviewVisible, rallyPreviewVisible, wardPreviewVisible, suggestedBuildSiteVisible, rasterBuilds };
  }

  function draw(state, view = {}) {
    stats.buildPlanVisible = 0;
    stats.targetMarkerVisible = 0;
    stats.pulsePreviewVisible = 0;
    stats.rallyPreviewVisible = 0;
    stats.wardPreviewVisible = 0;
    stats.suggestedBuildSiteVisible = 0;
    if (!state || !view.camera) return;
    const bounds = canvas.getBoundingClientRect();
    if (Math.abs(bounds.width - logicalWidth) > .5 || Math.abs(bounds.height - logicalHeight) > .5) resize();
    const camera = view.camera;
    if (camera.viewportWidth !== logicalWidth || camera.viewportHeight !== logicalHeight || camera.width !== state.width || camera.height !== state.height) {
      configureCamera(camera, state.width, state.height, logicalWidth, logicalHeight);
    }
    context.setTransform(canvas.width / logicalWidth, 0, 0, canvas.height / logicalHeight, 0, 0);
    const terrain = regionTerrain(state);
    context.fillStyle = terrain === REGION_TERRAINS[0] ? '#b8cdb1' : terrain.detailGrass[2]; context.fillRect(0, 0, logicalWidth, logicalHeight);
    if (camera.zoom < 8) { overview(state, view, camera); return; }

    const visible = visibleBounds(state, camera), cell = camera.zoom, floodColor = view.palette === 'tritanopia' ? '#c777bc' : view.palette && view.palette !== 'default' ? '#63b7dc' : '#a3d857';
    // Each column shares one screen x and each row one screen y. Project
    // from world coordinates on every paint to avoid fractional zoom drift.
    for (let x = visible.minX; x <= visible.maxX; x++) {
      columnLeft[x - visible.minX] = worldToScreen(camera, { x, y: visible.minY }).x;
    }
    for (let y = visible.minY; y <= visible.maxY; y++) {
      rowTop[y - visible.minY] = worldToScreen(camera, { x: visible.minX, y }).y;
    }
    // Keep accessible palettes and tactical elevation labels unobstructed.
    const models = view.models && !view.showHeights && cell >= 16;
    const naturalFlood = models && (!view.palette || view.palette === 'default');
    let visited = 0;
    for (let y = visible.minY; y <= visible.maxY; y++) for (let x = visible.minX; x <= visible.maxX; x++) {
      const tile = state.tiles[y * state.width + x]; visited++;
      const left = columnLeft[x - visible.minX], top = rowTop[y - visible.minY];
      const variant = (x * 17 + y * 31) % 5;
      context.fillStyle = tile.terrain === 'water' ? terrain.detailWater : tile.terrain === 'rock' ? terrain.detailRock : terrain.detailGrass[variant];
      context.fillRect(left, top, cell + .3, cell + .3);
      context.strokeStyle = '#264d3c15'; context.lineWidth = 1; context.strokeRect(left + .5, top + .5, cell - 1, cell - 1);
      const decoration = (x * 179 + y * 457 + x * y * 13) % 31;
      if (models && tile.slime <= 0 && (tile.terrain === 'rock' || tile.terrain === 'water' && decoration < 5 || decoration === 1)) {
        const size = tile.terrain === 'grass' ? .46 : .86;
        miniature(context, tile.terrain, left + cell / 2, top + cell * .64, cell * size);
      } else if (tile.terrain === 'water' && cell >= 16) line(context, [[left + cell * .2, top + cell * .5], [left + cell * .65, top + cell * .5]], '#d1ebdf', 1.5);
      if (!models && tile.terrain === 'rock' && cell >= 16) {
        context.fillStyle = '#687e7d'; context.beginPath(); context.moveTo(left + cell * .15, top + cell * .7); context.lineTo(left + cell * .3, top + cell * .2); context.lineTo(left + cell * .7, top + cell * .25); context.lineTo(left + cell * .85, top + cell * .65); context.closePath(); context.fill();
      }
      if (view.showHeights && tile.elevation) {
        context.fillStyle = tile.elevation > 0 ? '#c49f4f40' : '#467fb847'; context.fillRect(left, top, cell, cell);
      }
      if (tile.slime > 0) {
        rect(context, left + 1, top + 1, cell - 2, cell - 2, Math.min(9, cell * .25), tile.slow > 0 ? '#c1e3e4' : floodColor);
        if (naturalFlood && tile.slow <= 0 && (x + y) % 3 === 0 && (x !== state.flood.x || y !== state.flood.y)) {
          miniature(context, 'slime', left + cell / 2, top + cell * .65, cell * .84);
        } else if (cell >= 24 && (x + y) % 3 === 0) {
          circle(context, left + cell * .36, top + cell * .43, cell * .06, '#284535'); circle(context, left + cell * .64, top + cell * .43, cell * .06, '#284535');
          line(context, [[left + cell * .44, top + cell * .63], [left + cell * .56, top + cell * .63]], '#41623b', 1.5);
        }
      }
      if (view.showHeights && cell >= 22) label(context, signed(tile.elevation ?? 0), left + cell / 2, top + cell - 7, { fill: '#fffcefdf', color: '#244453', size: Math.min(10, cell * .26) });
      if (view.showHeights && cell >= 36 && tile.slime > 0) label(context, `W${Math.round(getFloodDepth(state,tile))}`, left + cell / 2, top + 7, { fill: '#183b3de8', size: 9 });
    }
    const pulsePreviewVisible = drawPulsePreview(state, view.pulsePreview, camera);
    const position = item => worldToScreen(camera, { x: item.x + .5, y: item.y + .5 });
    const inspected = view.selectedTower == null ? null : state.towers?.find(item => item.id === view.selectedTower);
    if (inspected) {
      const definition = TOWER_TYPES[inspected.type], patrol = inspected.type === 'barracks';
      const radius = patrol ? SOLDIER_PATROL_RANGE : definition?.range > 0 ? definition.range + (inspected.level - 1) * .4 : 0;
      if (radius > 0 && !(inspected.type === 'relay' && inspected.powered === false) && inspected.x + radius >= visible.minX && inspected.x - radius <= visible.maxX
          && inspected.y + radius >= visible.minY && inspected.y - radius <= visible.maxY) {
        const p = position(inspected); context.save(); context.setLineDash(patrol ? [5, 5] : [3, 4]);
        context.strokeStyle = towerColor(inspected); context.lineWidth = 1.5; context.fillStyle = `${towerColor(inspected)}0b`;
        context.beginPath(); context.arc(p.x, p.y, cell * radius, 0, Math.PI * 2); context.fill(); context.stroke(); context.restore();
      }
      if (patrol && Number.isFinite(inspected.rallyTarget?.x) && Number.isFinite(inspected.rallyTarget?.y) && inBounds(inspected.rallyTarget, visible)) {
        const p = position(inspected.rallyTarget); rally(context, p, cell);
      }
    }
    if (state.neutral && inBounds(state.neutral, visible)) {
      const p = position(state.neutral); context.setLineDash([4, 5]);
      context.strokeStyle = '#fff6d5'; context.lineWidth = 2; context.beginPath(); context.arc(p.x, p.y, cell * CAPTURE_RADIUS, 0, Math.PI * 2); context.stroke(); context.setLineDash([]);
      if (models) miniature(context, 'neutral', p.x, p.y + cell * .22, cell);
      else node(context, p.x, p.y, cell, 'neutral');
    }
    for (const item of state.towers || []) if (inBounds(item, visible)) {
      const p = position(item), selected = item.id === view.selectedTower;
      if (models) {
        if (selected) {
          circle(context, p.x, p.y, cell * .54, '#153949');
          circle(context, p.x, p.y, cell * .49, '#ffefb2');
        }
        miniature(context, item.type, p.x, p.y + cell * .22, cell * .95);
        if (item.powered === false) {
          line(context, [[p.x-cell*.34,p.y-cell*.35],[p.x+cell*.34,p.y+cell*.3]], '#963e31', 4);
          line(context, [[p.x-cell*.34,p.y-cell*.35],[p.x+cell*.34,p.y+cell*.3]], '#fffce8', 2);
        }
        if (cell >= 26 && item.type === 'foundry') label(context, String(item.charges ?? 0), p.x, p.y+cell*.25, {size:9});
        health(context, p.x, p.y + cell * .43, Math.min(30, cell * .8), item.hp, item.maxHp ?? item.hp);
      } else tower(context, item, p.x, p.y, cell, selected);
    }
    for (const soldier of state.soldiers || []) if (soldier.alive && inBounds(soldier, visible)) {
      const p = position(soldier), radius = Math.max(3, cell * .13);
      if (models) miniature(context, 'soldier', p.x, p.y + cell * .13, cell * .57);
      else { circle(context, p.x, p.y, radius + 1, '#eef6d5'); circle(context, p.x, p.y, radius, '#275864'); }
      if (cell >= 24) health(context, p.x, p.y + radius + 3, Math.min(18, cell * .5), soldier.hp, 100);
    }
    function drawBase(item, kind, modeled) {
      const p = position(item);
      if (modeled) {
        miniature(context, kind, p.x, p.y + cell * .23, cell * 1.18);
        health(context, p.x, p.y + cell * .5, Math.min(44, cell), item.hp, item.maxHp ?? 1000);
      } else node(context, p.x, p.y, cell, kind, item.hp, item.maxHp ?? 1000);
    }
    if (state.core && inBounds(state.core, visible)) drawBase(state.core, 'home', models);
    if (state.flood?.hp > 0 && inBounds(state.flood, visible)) drawBase(state.flood, 'flood', naturalFlood);
    const returnSeconds=sourceReturnSeconds(state);
    if(returnSeconds!==null&&inBounds(state.flood,visible)){
      const p=position(state.flood);circle(context,p.x,p.y,Math.min(20,cell*.5),'#e8dfc9');
      label(context,returnSeconds?`${returnSeconds}s`:'R',p.x,p.y,{fill:'#826b55',size:11});
    }

    function drawSelection(item, index) {
      const p = worldToScreen(camera, item), tile = state.tiles[index], after = tile.elevation + (Number.isFinite(view.delta) ? view.delta : 0), invalid = after < -1000 || after > 1000;
      context.strokeStyle = '#fffceb'; context.lineWidth = 4; context.strokeRect(p.x + 2, p.y + 2, cell - 4, cell - 4);
      context.strokeStyle = invalid ? '#ab3f42' : '#173e4d'; context.lineWidth = 1.5; context.strokeRect(p.x + 3, p.y + 3, cell - 6, cell - 6);
      if (cell >= 20) label(context, `${invalid ? '! ' : '→'}${signed(after)}`, p.x + cell / 2, p.y + 7, { fill: invalid ? '#a13c41' : '#153d4b', size: 9 });
    }
    // The live index is authoritative, even before the list catches up with a clear.
    const keys = view.selectionKeys;
    if (keys?.has) {
      if (keys.size !== 0) {
        for (let y = visible.minY; y <= visible.maxY; y++) for (let x = visible.minX; x <= visible.maxX; x++) {
          const index = y * state.width + x;
          if (keys.has(index)) drawSelection({ x, y }, index);
        }
      }
    } else if (view.selectedTiles) {
      const selected = new Set();
      for (const item of view.selectedTiles) {
        if (!onBoard(state, item) || !inBounds(item, visible)) continue;
        const index = item.y * state.width + item.x;
        if (selected.has(index)) continue;
        selected.add(index);
        drawSelection(item, index);
      }
    }
    const rallyPreviewVisible = drawRallyPreview(state, view.rallyPreview, camera);
    const wardPreviewVisible = drawWardPreview(state, view, camera);
    const suggestedSite = projectSuggestedBuildSite(state, view.suggestedBuildSite, camera);
    if (view.hover && inBounds(view.hover, visible) && (!rallyPreviewVisible || !sameTile(view.hover, view.rallyPreview))
        && (!wardPreviewVisible || !sameTile(view.hover, view.wardPreview))
        && (!suggestedSite || !sameTile(view.hover, view.suggestedBuildSite))) {
      const p = worldToScreen(camera, view.hover); context.setLineDash([5, 3]); context.strokeStyle = '#173c4b'; context.lineWidth = 2; context.strokeRect(p.x + 1, p.y + 1, cell - 2, cell - 2); context.setLineDash([]);
    }
    let visibleShots = 0;
    if (state.physics && !view.reducedMotion && !reducedMotion?.matches) {
      for (const shot of state.physics.shots) {
        if (Math.max(shot.x, shot.fromX) < visible.minX || Math.min(shot.x, shot.fromX) > visible.maxX
            || Math.max(shot.y, shot.fromY) < visible.minY || Math.min(shot.y, shot.fromY) > visible.maxY) continue;
        const point = shotPosition(shot), p = position(point);
        // Project height above the line between the two ground levels.
        const grade = shot.start + (shot.end - shot.start) * point.fraction;
        const lift = Math.max(0, point.z - grade) * cell / TILE_METRES;
        const r = Math.max(2, cell * (shot.type === 'mortar' ? .15 : .1));
        circle(context, p.x, p.y, r, '#0a253865');
        circle(context, p.x, p.y-lift, r+1, '#112e3c');
        circle(context, p.x, p.y-lift, r, shot.type === 'mortar' ? '#ff9349' : shot.type === 'frost' ? '#67e3ff' : '#ffea70');
        circle(context, p.x-r*.3, p.y-lift-r*.3, r*.35, '#fffee5');
        visibleShots++;
      }
    }
    if (!view.hideFlashes && !view.reducedMotion && !reducedMotion?.matches) for (const effect of view.effects || []) {
      if (!Number.isFinite(effect?.x) || !Number.isFinite(effect?.y) || !inBounds(effect, visible)) continue;
      const p = position(effect);
      if (Number.isFinite(effect.fromX) && Number.isFinite(effect.fromY)) {
        const from = position({ x: effect.fromX, y: effect.fromY });
        if (!Number.isFinite(from.x) || !Number.isFinite(from.y)) continue;
        if (effect.type === 'repair') {
          line(context, [[from.x, from.y], [p.x, p.y]], '#94e4bf', 2);
          line(context, [[p.x - 4, p.y], [p.x + 4, p.y]], '#effff2', 2);
          line(context, [[p.x, p.y - 4], [p.x, p.y + 4]], '#effff2', 2);
        } else if (effect.towerType === 'arc') {
          const dx = p.x - from.x, dy = p.y - from.y, length = Math.hypot(dx, dy) || 1;
          const bend = Math.min(5, length * .12), mx = (from.x + p.x) / 2, my = (from.y + p.y) / 2;
          line(context, [[from.x, from.y], [mx - dy / length * bend, my + dx / length * bend], [mx + dy / length * bend, my - dx / length * bend], [p.x, p.y]], '#e2d5ff', 2.5);
        } else line(context, [[from.x, from.y], [p.x, p.y]], '#fff6a4', 2);
      } else circle(context, p.x, p.y, Math.min(cell * .4, 10), '#fff2a470');
    }
    const buildPlanVisible = buildPlan(state, view, camera);
    const targetMarkerVisible = drawTargetMarker(state, view.targetPreviewPoint, camera);
    const suggestedBuildSiteVisible = drawSuggestedBuildSite(suggestedSite);
    stats = { mode: 'detail', models: !!models, visibleShots, visitedTiles: visited, overviewPixels: raster ? raster.width * raster.height : 0, backingPixels: canvas.width * canvas.height, buildPlanVisible, targetMarkerVisible, pulsePreviewVisible, rallyPreviewVisible, wardPreviewVisible, suggestedBuildSiteVisible, rasterBuilds };
  }

  resize();
  return { draw, resize, getStats: () => ({ ...stats }) };
}
