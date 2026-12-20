/** A lightweight rectangular-body water solver for a 2D side-section, not Flood's tile simulation. */
export const WATER_STEP = 1 / 120;
const EPS = 1e-10;
const finite = (...values) => values.every(Number.isFinite);
const overlap = (a, b) => a.x < b.x + b.width - EPS && a.x + a.width > b.x + EPS && a.y < b.y + b.height - EPS && a.y + a.height > b.y + EPS;
const rect = value => value && finite(value.x, value.y, value.width, value.height) && value.width > 0 && value.height > 0;

function validate(body, world) {
  if (!rect(body) || !finite(body.vx, body.vy, body.mass, body.restitution, body.airDrag)
      || body.mass <= 0 || body.restitution < 0 || body.restitution > 1 || body.airDrag < 0) throw new RangeError('Supply a finite body with positive dimensions/mass, restitution 0–1 and nonnegative air drag.');
  const b = world?.bounds, w = world?.water;
  if (!b || !finite(b.left, b.top, b.right, b.bottom, world.gravity) || b.left >= b.right || b.top >= b.bottom || world.gravity < 0) throw new RangeError('Supply finite world bounds and nonnegative gravity.');
  if (body.x < b.left - EPS || body.y < b.top - EPS || body.x + body.width > b.right + EPS || body.y + body.height > b.bottom + EPS) throw new RangeError('The body must start inside the world.');
  if (w !== null && (!w || !finite(w.left, w.right, w.surface, w.bottom, w.density, w.drag, w.currentX, w.currentY)
      || w.left >= w.right || w.surface >= w.bottom || w.density <= 0 || w.drag < 0)) throw new RangeError('Supply a finite water rectangle, positive density and nonnegative drag, or null for dry space.');
  if (!Array.isArray(world.solids) || world.solids.some(s => !rect(s) || overlap(body, s))) throw new RangeError('Solids must be rectangles that do not overlap the starting body.');
  const ratio = w ? w.density * body.width * body.height / body.mass : 0;
  if (!finite(ratio, body.mass / (body.width * body.height), world.gravity * (1 + ratio))) throw new RangeError('Physical parameters exceed representable precision.');
}

function measure(body, world) {
  const w = world.water;
  const horizontal = w ? Math.max(0, Math.min(body.x + body.width, w.right) - Math.max(body.x, w.left)) : 0;
  const vertical = w ? Math.max(0, Math.min(body.y + body.height, w.bottom) - Math.max(body.y, w.surface)) : 0;
  return { submergedFraction: Math.max(0, Math.min(1, horizontal * vertical / (body.width * body.height))),
    surface: horizontal > EPS ? w.surface : null, depth: horizontal > EPS ? w.bottom - w.surface : 0,
    bodyDensity: body.mass / (body.width * body.height) };
}

export function sampleWater(body, world) { validate(body, world); return measure(body, world); }

/** Inputs are copied. All dimensions, gravity, density and motion parameters are caller supplied. */
export function createWaterState({ body, world }) {
  validate(body, world);
  // Keep the physics record serializable even when a caller owns extra actor metadata.
  const pick = (value, keys) => Object.fromEntries(keys.map(key => [key, value[key]]));
  const dimensions = ['x', 'y', 'width', 'height'];
  return { schema: 'slimewar-water-1', ticks: 0, time: 0, accumulator: 0,
    body: pick(body, [...dimensions, 'vx', 'vy', 'mass', 'restitution', 'airDrag']),
    world: { bounds: pick(world.bounds, ['left', 'top', 'right', 'bottom']), gravity: world.gravity,
      water: world.water === null ? null : pick(world.water, ['left', 'right', 'surface', 'bottom', 'density', 'drag', 'currentX', 'currentY']),
      solids: world.solids.map(solid => pick(solid, dimensions)) },
    submergedFraction: measure(body, world).submergedFraction, events: [] };
}

// Sweep each axis so even fast motion cannot pass through a thin solid or a world boundary.
function move(body, world, axis, distance) {
  if (!distance) return;
  const horizontal = axis === 'x', size = horizontal ? 'width' : 'height';
  const other = horizontal ? 'y' : 'x', otherSize = horizontal ? 'height' : 'width';
  const b = world.bounds, velocity = horizontal ? 'vx' : 'vy';
  const low = horizontal ? b.left : b.top, high = (horizontal ? b.right : b.bottom) - body[size];
  const from = body[axis], requested = from + distance;
  let to = Math.max(low, Math.min(high, requested));
  for (const solid of world.solids) {
    if (body[other] >= solid[other] + solid[otherSize] - EPS || body[other] + body[otherSize] <= solid[other] + EPS) continue;
    if (distance > 0 && from + body[size] <= solid[axis] + EPS && to + body[size] > solid[axis]) to = Math.min(to, solid[axis] - body[size]);
    if (distance < 0 && from >= solid[axis] + solid[size] - EPS && to < solid[axis] + solid[size]) to = Math.max(to, solid[axis] + solid[size]);
  }
  body[axis] = to;
  if (Math.abs(to - requested) > EPS) body[velocity] = body.restitution ? -body[velocity] * body.restitution : 0;
}

function transition(events, before, after, time) {
  const add = type => events.push({ type, time, submergedFraction: after });
  if (before <= EPS && after > EPS) add('enter');
  if (before > EPS && after <= EPS) add('exit');
  if (before < 1 - EPS && after >= 1 - EPS) add('submerge');
  if (before >= 1 - EPS && after < 1 - EPS && after > EPS) add('surface');
}

/** Fixed-tick, bounded work; the original snapshot is unchanged even when validation fails. */
export function stepWater(state, seconds) {
  if (!state || state.schema !== 'slimewar-water-1' || !Number.isSafeInteger(state.ticks) || state.ticks < 0
      || !finite(state.time, state.accumulator, seconds) || state.accumulator < 0 || state.accumulator >= WATER_STEP + EPS
      || seconds < 0 || seconds > 10 || Math.abs(state.time - state.ticks * WATER_STEP) > EPS) throw new RangeError('Invalid water snapshot or interval; use 0–10 seconds per call.');
  validate(state.body, state.world);
  if (!seconds) return structuredClone(state);
  const next = structuredClone(state), body = next.body, world = next.world, w = world.water;
  next.events = [];
  const total = next.accumulator + seconds, count = Math.floor((total + EPS) / WATER_STEP);
  if (!Number.isSafeInteger(next.ticks + count)) throw new RangeError('Water simulation clock exhausted.');
  next.accumulator = Math.max(0, total - count * WATER_STEP);
  for (let tick = 0; tick < count; tick++) {
    const ratio = w ? w.density * body.width * body.height / body.mass : 0;
    // Adaptive microsteps inside each fixed tick also detect thin-volume entry/exit.
    const minimum = Math.min(body.width, body.height, ...(w ? [w.right - w.left, w.bottom - w.surface] : [])) / 4;
    const speed = Math.max(Math.abs(body.vx), Math.abs(body.vy), w ? Math.abs(w.currentX) : 0, w ? Math.abs(w.currentY) : 0);
    const pieces = Math.max(1, Math.ceil((speed + world.gravity * (1 + ratio) * WATER_STEP) * WATER_STEP / minimum));
    if (pieces > 512) throw new RangeError('Motion exceeds the bounded solver budget; use consistent physical scales.');
    const dt = WATER_STEP / pieces;
    for (let piece = 0; piece < pieces; piece++) {
      const before = measure(body, world).submergedFraction;
      body.vy += world.gravity * (1 - ratio * before) * dt;
      const wetDamping = Math.exp(-(w?.drag || 0) * before * dt), airDamping = Math.exp(-body.airDrag * (1 - before) * dt);
      body.vx = ((body.vx - (w?.currentX || 0)) * wetDamping + (w?.currentX || 0)) * airDamping;
      body.vy = ((body.vy - (w?.currentY || 0)) * wetDamping + (w?.currentY || 0)) * airDamping;
      if (!finite(body.vx, body.vy)) throw new RangeError('Physical parameters produced an unrepresentable velocity.');
      move(body, world, 'x', body.vx * dt); move(body, world, 'y', body.vy * dt);
      const after = measure(body, world).submergedFraction;
      transition(next.events, before, after, (state.ticks + tick) * WATER_STEP + (piece + 1) * dt);
    }
  }
  next.ticks += count; next.time = next.ticks * WATER_STEP;
  next.submergedFraction = measure(body, world).submergedFraction;
  next.events = next.events.slice(-64);
  validate(body, world);
  return next;
}
