# Bounded soldier route reuse — 0.10.0

Live idle soldiers previously repeated the same breadth-first search when they
shared a cell and barracks. Five co-located soldiers could perform five identical
searches on every substep, including searches that found no nearby Flood.

`src/navigation.js` now exposes `createSoldierRouteCache(state)`. The engine creates
one cache after tower combat for the current synchronous soldier phase and drops
it at the end of that phase. No cache is global, saved or retained across ticks.
The existing patrol and rally search functions remain unchanged, preserving their
neighbor order, terrain rules, range checks and tie-breaking.

## Bounds and invalidation

The key contains patrol/rally kind, barracks coordinates, soldier cell and rally
destination. Cached points are copied on insertion and return; a caller cannot
change another soldier's waypoint. A cached null result is also reused. Copied
diagnostics expose requests, searches, hits, invalidations, evictions and size.

The cache holds at most 256 entries. FIFO eviction removes the oldest entry before
admitting another distinct query, so it continues helping later groups in armies
larger than the capacity. The bound limits cache storage, not playable army size.

Every soldier hit invalidates the cache before later soldiers seek routes. This
covers Flood cells cleared earlier in the same phase, preventing a later soldier
from following a stale destination. Tower combat happens before the cache exists;
terrain edits and other frame actions occur outside the synchronous phase. Future
code that changes the route graph during this phase must invalidate it as well.

Attack rates, HP, deployment/respawn clocks, movement, rally orders, economy,
objectives and ranked scoring are unchanged. The cache improves repeated search
work; it does not introduce a navigation approximation or change a route choice.

## Measured fixture

The persisted comparison used Node 24.22.1 and the actual 0.9.1 baseline engine
against the candidate. Its all-grass fixture has live, idle barracks soldiers,
frozen Flood and invincible defenders. Setup/cloning is excluded from timings;
two warmups precede seven alternating-order samples of .1-second ticks.

| Barracks / live soldiers | Isolated searches before → after | Engine indexed tile reads before → after | Median tick ms before → after |
| --- | ---: | ---: | ---: |
| 50 / 250 | 250 → 50 | 78,500 → 49,500 | 10.63 → 4.29 |
| 200 / 1,000 | 1,000 → 200 | 194,000 → 78,000 | 33.89 → 10.75 |
| 500 / 2,500 | 2,500 → 500 | 425,000 → 135,000 | 44.36 → 13.25 |

Search counts come from the matching isolated quiet-soldier requests. Indexed
reads come from a separate, untimed Proxy probe around the actual engine tile
array; the timing samples do not include that instrumentation. The largest case
admitted 500 distinct routes, evicted 244 entries and never exceeded 256 entries.
These are controlled local CPU/work measurements, not device FPS, battery or
physical touch-latency results. Other army layouts and combat loads can differ.

All timed/probed candidate states matched the baseline completely. Four further
sequences—idle, patrol, rally and mixed—each matched after 120 ticks. A fifth case
checks a route destination cleared by an earlier soldier during the same tick.
The report retains engine/navigation source hashes and full-state fingerprints.

## Reproduce and verify

Keep a complete 0.9.1 source tree available, including the baseline engine's
relative modules. From the candidate checkout, run:

```sh
npm run benchmark:idle-soldiers -- /path/to/slimewar-0.9.1/src/engine.js
```

The current checkout's engine is the default candidate. To select both modules
and retain a JSON report:

```sh
node scripts/benchmark-idle-soldiers.mjs /path/to/slimewar-0.9.1/src/engine.js src/engine.js routing-report.json
```

The script compares real imported modules without rewriting source. It asserts
complete state equality and writes source hashes, samples, work counts and
continuity fingerprints. Benchmark timings are observations, not a pass threshold.

Ten dedicated regressions passed: null reuse, copied waypoints/diagnostics,
geometry and rally keys, explicit invalidation, FIFO eviction/admission, four
original 0.9.1 full-state fingerprints and same-step clearing. The full Node suite
passed 318 checks, retaining the existing genuine 0.4/0.5 legacy-save fingerprints.

```sh
node tests/soldier-routing-cache.test.mjs
npm run validate
```

Broader browser/native verification and physical-device profiling remain separate
acceptance gates. Final delivery reports identify their actual execution status.
