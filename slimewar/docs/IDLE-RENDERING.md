# Idle rendering and safe Flood generation — 0.9.1

The frame loop in `src/main.js` keeps `requestAnimationFrame` as the visible
input pump. Pointer batches, wheel movement, camera following and explicit UI
changes still run before the paint decision. Active waves and live combat
effects continue painting on delivered frames. A settled paused, build, terminal
or menu scene can reuse its existing Canvas image. The regular HUD refresh runs
at its existing 200 ms cadence only while a wave is simulating; explicit dirty
UI work still refreshes on the next visible frame, including while paused.
Selected ranges and build-plan fields are derived before the paint decision.

## Paint invalidation

`src/paint.js` holds one dirty flag and one copied signature of the last
successful paint. Repeated invalidations coalesce into that one pending paint;
they do not create a render queue. The signature has a fixed field limit and
compares with `Object.is`. The main loop supplies run identity, world revision,
elapsed time and phase, camera/viewport/backing dimensions, hover and selection,
terrain delta, visual preferences and the primitive build-plan fields. It does
not hash or traverse the 20,000-tile map to decide whether to draw.

A changed signature, explicit invalidation, active simulation or live effect
requests a paint. Only a successful `renderer.draw` is committed. The committed
signature is captured after drawing because drawing can configure the camera.
A failed or abandoned decision retains the work. Once the last visible combat
effect expires, the gate requests one final paint to erase it before a stable
scene settles. Hiding does not consume that clearing paint.

A hidden document returns before input flushing, simulation, UI work and Canvas
painting. Its previous painted signature and pending invalidation remain intact;
the frame clock resets so foregrounding does not simulate the hidden interval.
The existing visibility/page/native lifecycle handlers still pause the run,
clear transient input/effects, write the emergency snapshot and request an urgent
checkpoint. Returning refreshes geometry and UI. Visible-frame feedback and the
five-second checkpoint cadence run independently of whether Canvas paints.

## Overview raster reuse

`src/view.js` retains the map-sized overview raster. The main loop supplies a
finite `worldRevision` for discrete successful world actions and cheat changes,
plus a `simulating` flag. A different run, palette/height layer or revision
rebuilds the raster immediately. During simulation, elapsed-time changes rebuild
at the existing 100 ms cadence; camera movement and overlays can still repaint
between raster builds. When simulation stops, a changed elapsed time rebuilds
immediately so the last paused world is not left behind that cadence.

An unchanged tracked world reuses its raster through repeated camera or hover
paints. Direct renderer callers without a finite revision retain the older
100 ms refresh policy. The copied renderer statistics include cumulative
`rasterBuilds`; the paint gate exposes copied checks, draws, skips, invalidations
and pending-work diagnostics. These counters describe work, not measured device
battery consumption or a guaranteed frame rate.

## Generation preflight

`src/engine.js` rejects missing, nonfinite or negative `baseGeneration` and
`growthMultiplier`, and rejects an overflowing `baseGeneration * multiplier * .1`
using the same multiplication order as the simulation. Checking the intermediate
product matters: multiplying an already infinite product by a smaller timestep
cannot recover a finite JavaScript number. Zero and extreme finite values that
satisfy these checks remain supported without a new arbitrary generation cap.

Restore validation checks the current product and every growth increment already
due in the imported clock. Before an active positive tick changes any state,
preflight also checks growth through the requested horizon, clamped to the
existing one-hour tick limit. It mirrors elapsed/remaining additions locally,
then applies the original growth-step arithmetic locally. This accounts for
large supported clocks where adding `.1` rounds to `.125`, and refuses a future
unsafe growth-step integer before mutation. Normal frame ticks require only a
small number of clock additions; the maximum request needs at most 36,001.

The guard applies even if Flood is frozen or its source is currently destroyed.
An unsafe direct tick throws `InvalidGameStateError` before advancing elapsed
time, resources, combat or events. The earlier simulation-clock and defeat-counter
diagnostics retain precedence. The actual growth and generation arithmetic in
the simulation is unchanged. This preflight covers generation and its schedule;
it does not claim to make every arbitrary hand-edited world or fluid volume safe.

A direct before/after reproduction on the same level sets `baseGeneration=-1`.
The 0.9.0 validator accepts it; a `.1`-second tick throws from water stepping
after adding `.1` elapsed seconds and 10 resource points. The 0.9.1 validator
refuses it, and the direct tick throws `InvalidGameStateError` with the entire
state byte-for-byte unchanged. The delivery retains the reproduction JSON.

## Targeted acceptance evidence

The following checks passed during this increment: 11 generation-guard tests,
8 paint-gate tests, 7 overview-raster tests and 8 existing placement-render tests
(34 total). These use the deterministic engine and mocked Canvas calls.
They cover immutable rejection, future boundaries, rounded-clock overflow,
finite extremes, copied signatures, hidden pending work, effect clearing,
failed paints/uploads, immediate discrete raster edits, simulation cadence,
static raster reuse and preserved build-plan rendering.

```sh
node tests/generation-guard.test.mjs
node tests/paint.test.mjs
node tests/idle-raster.test.mjs
node tests/placement-render.test.mjs
```

The static-overview fixture performs an initial paint plus 120 camera/hover
paints with one raster upload. The gate fixture coalesces 10,000 invalidations
into one pending paint. These are controlled test counts, not browser timing or
physical-device benchmarks. Full validation and browser integration remain
separate acceptance commands:

```sh
npm run validate
npm run test:idle-browser
```

No browser, Android-device, assistive-technology or battery result is asserted by
this targeted evidence. Further code that mutates world pixels outside normal
actions must advance the revision or otherwise invalidate the appropriate view.
The recurring development schedule is outside these rendering and engine changes.

## Chromium integration measurement

The eight idle-rendering scenarios passed in Chromium 155.0.8059.79 with real
IndexedDB. The same test-only draw instrumentation measured the clean 0.9.0
baseline and 0.9.1. Each row delivered 180 main animation callbacks:

| Settled fixture | 0.9.0 Canvas draws | 0.9.1 Canvas draws | 0.9.1 automatic HUD renders |
| --- | ---: | ---: | ---: |
| Main menu | 180 | 0 | 0 |
| Paused wave | 180 | 0 | 0 |
| Controlled hidden document | 180 | 0 | 0 |

The hidden fixture overrides the document visibility flag while the host still
supplies callbacks; it is not a physical app-background test. Build-phase idle
also produced zero draws. An active fixture painted all 360 delivered callbacks,
performed 30 HUD refreshes, advanced elapsed time/resources and durably saved
both. The timed overview fixture built 28 rasters in approximately 3.03 seconds;
a discrete build and LOWTIDE each refreshed immediately. Pausing refreshed the
final elapsed snapshot. The real effect fixture painted six frames with effects
and exactly one clearing frame, then settled. These counts are controlled work
measurements, not a guaranteed frame rate, battery saving or identical wall-time
benchmark across machines.

Additional cases compare actual Canvas pixel digests after pointer/keyboard/pan/
zoom, roster inspection, build preview, terrain delta, quality and palette edits.
They verify follow settling, reduced motion, emergency and urgent lifecycle saves,
visible-return repaint without a time jump, 1,000 cheat commands with bounded
checkpoint queues, manual-slot/record/portable UI and durable renderer-fault
recovery. The test-only source wrappers expose no mutable production game state.
Raw baseline, results and comparison JSON are retained in the delivery artifacts.

## Tower placement in 0.34.0

The coverage display retains its grass and Flood count across tower actions
and other interface updates while the map stays static. A simulation tick, run
change, terrain edit, purge or LOWTIDE invalidates the cached value. The next
HUD refresh reads the current board.

The overview keeps terrain pixels when a tower changes and paints its marker
over them. Map edits refresh the raster immediately. Active Flood advances keep
the ten-per-second raster cadence, and pausing paints the latest map. Existing
readers of the renderer's general world revision still invalidate the raster
when they do not supply a map revision.

The Chromium comparison used 390 × 844 pages with level 2 campaign maps.
It delivered synthetic touch events to the real Canvas input handlers and
verified the resulting automatic checkpoints in IndexedDB. Seven alternating
timed pairs followed two warmup pairs. Separate instrumented pages measured
calls and phase times. Quoting is part of placement, and checkpoint latency
includes the existing debounce and observation on an animation frame.

| Fixture | Touch dispatch, ms | Render observed, ms | Longest frame gap, ms | Coverage scans |
| --- | ---: | ---: | ---: | ---: |
| First direct tower | 1.2 → 1.4 | 19.2 → 18.9 | 19.3 → 19.6 | 1 → 0 |
| 64 barracks on a fortified map | 17.2 → 13.2 | 24.0 → 20.3 | 24.9 → 20.6 | 1 → 0 |

Each fortified run began with 512 towers and 1,280 soldiers. All 64 placements
were accepted and coalesced into one capture, with 576 towers, 1,600 soldiers
and 923,200 resources on readback. The first placement also produced exactly
one capture. First-placement checkpoint latency was observed at 83.5 and
100.2 ms, one frame apart. Fortified checkpoint latency was 117.5 and 117.4 ms.
The placement, checkpoint and encoding routines match the baseline. The
repeatable reductions are in coverage work and overview raster generation.
Physical touch latency remains unmeasured.

```sh
baseline_tree=$(mktemp -d)
git archive 2802cdf2c0e19766763f67a20c1366f963461888 | tar -x -C "$baseline_tree"
node scripts/benchmark-tower-placement-browser.cjs --baseline-only "$baseline_tree" /tmp/placement-baseline.json
node scripts/benchmark-tower-placement-browser.cjs "$baseline_tree" . /tmp/placement-comparison.json
npm run test:idle-browser
```
