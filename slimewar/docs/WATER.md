# Lightweight 2D water components

The campaign's Flood is a tile-based enemy. Its terrain spill/head behavior is
implemented separately in `src/flood.js`; its existing health points are not
silently treated as fluid mass, body density or water volume. The owner has
identified the enemy as **Flood**. No separate actor
with the old name is introduced.

`src/water.js` is a reusable rectangular-body solver, demonstrated in the
standalone development water laboratory. It is a real physics component, but
the laboratory's test rectangle is **not** the canonical Flood enemy. No player
ability, Flood body shape, density, mass or movement stat is invented by this
component. Campaign use of a physical-body adapter requires explicit entity
parameters; the tile enemy continues using its own game model.

## Coordinate and force contract

The solver uses a 2D vertical side-section: x increases right, y increases down.
Body x/y is its top-left corner. Bounds, solids, water and bodies use the same
arbitrary length unit. Velocities use that unit per second, gravity its square
per second, and drag coefficients inverse seconds. A rectangle has unit depth;
its density is `mass / (width * height)`. Water density uses the same area/unit-
depth convention. Gravity acts downward; buoyancy acts upward in proportion to
actual submerged area and water density. Drag exponentially damps motion relative
to explicitly supplied horizontal/vertical currents. Air damping applies to the
non-submerged fraction. A dense rectangle sinks; a lighter rectangle can settle
at its density ratio of partial submersion.

This side-section is distinct from the campaign's top-down map coordinates.
A future physical Flood adapter must explicitly map its elevation to vertical y,
choose a documented elevation-units-per-length scale, and supply the water
surface and solid cross-section from actual terrain. It must not reinterpret
the map's north/south row coordinate as height or change the 2D game perspective.

## API

```js
import { createWaterState, sampleWater, stepWater } from './src/water.js';
const state = createWaterState({
  // Demonstration values only; these are not Flood gameplay specifications.
  body: { x: 3, y: .5, width: .8, height: .8, vx: 0, vy: 0,
    mass: .32, restitution: 0, airDrag: .03 },
  world: { bounds: { left: 0, top: 0, right: 12, bottom: 8 }, gravity: 9.81,
    water: { left: 2, right: 10, surface: 3, bottom: 8,
      density: 1, drag: 3, currentX: .4, currentY: 0 }, solids: [] }
});
const next = stepWater(state, 1 / 60);
const sample = sampleWater(next.body, next.world);
```

All physical parameters above are explicit and required. `water: null` represents
dry space. Solids are `{ x, y, width, height }` rectangles. Creation rejects a
body outside bounds, overlapping a solid, with missing/nonfinite parameters or
with invalid mass, density, restitution or dimensions. No automatic penetration
teleport is performed. A terrain adapter must resolve an intentional terrain
change overlapping a body using its actual game rules before stepping.

`stepWater` returns a new JSON-compatible state and leaves its input unchanged.
The state includes `body`, `world`, `ticks`, `time`, `accumulator`,
`submergedFraction` and `events`. Saving/restoring the entire state, including
its fractional accumulator, preserves the trajectory. Frame splits advance the
same fixed ticks. Zero seconds returns an unchanged copy, useful while paused.
Calls accept 0–10 seconds; longer, negative and nonfinite intervals fail instead
of silently dropping time.

`sampleWater` returns `{ submergedFraction, surface, depth, bodyDensity }`.
The fraction accounts for horizontal and vertical overlap, including partial
entry at a water-volume edge. Surface is null where the body has no horizontal
water overlap. Depth is the local water rectangle's total depth, not the body's
submerged height.

`events` contains `{ type, time, submergedFraction }` records for `enter`, `exit`,
`submerge` and `surface` transitions. They are ephemeral events for the latest
advance and are bounded to the most recent 64 records. Visual or audio feedback
can consume them, with a text alternative and reduced-motion controls. The
laboratory does not require audio, and campaign audio behavior is unchanged.

## Stability and scope

Integration uses fixed 1/120-second ticks and deterministic adaptive microsteps
inside each tick. Microsteps prevent a fast body from skipping thin water
regions. Swept, axis-separated AABB collisions stop thin-solid tunneling and
clamp motion to bounds; restitution is explicit. Motion requiring more than
512 microsteps per fixed tick is rejected without modifying the original state.
Use consistent physical scales instead of hiding an over-budget step behind a
time clamp. Invalid or unrepresentable configurations similarly fail atomically.

This is one static rectangular water volume, constant density/current, and a
nonrotating axis-aligned body. It is deliberately not a free-surface fluid mesh,
pressure-based Flood grid solver, volume-conserving ocean simulation, body
rotation/torque model or claimed physical Android-device validation. Flowing
campaign Flood and its terrain spill state have their own component and tests.

## Executed acceptance

`node tests/water.test.mjs`: **7 passing tests**, covering dry/partial/full and
lateral submersion; gravity; buoyant equilibrium and sinking; horizontal and
vertical currents, zero-drag behavior; entry/exit/submerge/surface transitions;
fast thin-volume traversal; thin-solid collisions; finite bounds under strong
currents; split-frame and JSON-restored trajectories; pause behavior; and
invalid/over-budget requests without mutation. A negative-zero collision result
was normalized so stopped velocities retain their JSON-restoration semantics.

The parent integration runs the complete static/browser/Android checks. Those
results, and any unavailable physical-device checks, belong in REBUILD_LOG.md.
