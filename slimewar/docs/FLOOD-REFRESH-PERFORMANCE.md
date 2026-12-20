# Flood local refresh

After a spread, the engine refreshes the candidates next to the newly flooded
tile and its donor. It visits adjacent indices directly in west, east, north,
south order. Occupied cells, non-grass cells and powered barriers are already
excluded from the frontier. Dry grass still checks for an eligible donor and
loses its candidate position when the available water head falls too far.

| Dense funded fixture | Neighbor visits | Array-producing calls | Donor eligibility checks | Ordered-list updates |
| --- | ---: | ---: | ---: | ---: |
| Five expansions | 40 | 50 → 0 | 124 → 52 | 45 → 27 |
| Twenty expansions | 160 | 191 → 0 | 485 → 185 | 180 → 96 |

The untimed operation probe counted the local refresh from the target and
donor through the ordered-list update. The source previously built seven
arrays per neighbor helper call. Runtime allocation can differ after Node
optimization. Each fixture made the same actual insertions and removals, and
each spread matched its ordered candidates, target and random draws.

| Level 2 fixture | Expansions per batch | First median ms per tick | Repeat median ms per tick |
| --- | ---: | ---: | ---: |
| Native battle at normal cadence | 0 | 0.348 → 0.342 | 0.363 → 0.337 |
| Dense front at normal cadence | 0 | 0.825 → 0.850 | 0.793 → 0.759 |
| Dense front during catch-up | 0 | 1.503 → 1.496 | 1.381 → 1.498 |
| Native battle with funded expansion | 5 | 0.810 → 0.760 | 0.834 → 0.747 |
| Dense front with funded expansion | 5 | 1.980 → 1.887 | 1.982 → 1.798 |
| Dense front with a funded burst | 20 | 2.387 → 2.040 | 2.387 → 1.981 |

Both Node 24.22.1 runs used a 20,000-tile campaign board and ten placed
defenses. Dense fixtures add a synthetic front. Normal cadence uses 1/60-second
ticks, while catch-up and funded cases use 0.1-second ticks. Each scenario has
eight warmup pairs and 15 alternating measured pairs. Setup, rendering,
cloning and equality checks are outside timing. Unfunded timings varied across
runs. Physical device performance remains unmeasured.

Four focused tests cover a newly reachable cell with negative or slowed dry
occupancy, both map corners, occupied and blocked neighbors, and a depleted
donor with an alternate donor keeping a shared candidate available. The
funded timings and 150-second campaign replay matched complete state, including
mid-wave save restoration.

```sh
baseline_tree=$(mktemp -d)
git archive d3c339829198a1908b0758c4ec1ce1337753f3b2 | tar -x -C "$baseline_tree"
npm run benchmark:flood-frontier -- "$baseline_tree" . /tmp/flood-refresh-benchmark.json
node tests/flood-refresh-parity.test.mjs
```
