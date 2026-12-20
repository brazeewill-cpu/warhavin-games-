# Flood expansion frontier

## Reusing the solver's occupied tiles in 0.79.0

The expansion frontier now uses the row-ordered list of wet tiles already
collected during water simulation. Each funded tick skips one read of every
dry tile. The three untimed probes use a level 2 board with 2,500 points,
no new income for the Flood and no defenses. They count numeric tile-array
reads in one 0.1-second tick. The stalled case surrounds the Flood with rock.

| Probe | Initially wet | Expansions | 0.78.0 reads | 0.79.0 reads |
| --- | ---: | ---: | ---: | ---: |
| Sparse | 10 | 5 | 60,261 | 40,271 |
| Dense | 4,010 | 5 | 116,261 | 100,271 |
| Stalled | 10 | 0 | 60,147 | 40,157 |

The full state matched for every probe, all 78 untimed ticks and 138 paired
final states in the six battle scenarios below. One Node 24.22.1 run measured
the median sparse funded tick at 0.743 → 0.595 ms and the dense funded tick
at 1.962 → 1.657 ms. Dense catch-up without expansion varied in the other
direction at 1.474 → 1.592 ms. These are host measurements only.

Use `--combined` when both the engine and Flood solver changed. The default
requires an identical solver, and `--flood-solver` requires an identical engine.
The combined comparison runs the read probes after timing and includes the
counts in `tileReads`. Add `--fixtures-only` for a one-tick check of each
fixture and the three probes without timings.

```sh
baseline_tree=$(mktemp -d)
git archive e077e16f4299dc58a099141571b5ed4823412461 | tar -x -C "$baseline_tree"
npm run benchmark:flood-frontier -- --combined "$baseline_tree" . /tmp/flood-combined.json
node tests/flood-grid-parity.test.mjs
```

## Original frontier traversal in 0.23.0

When the Flood has enough points to expand, the engine checks grass cells
next to wet, unslowed donors. It reads the four adjacent tile indices from
the validated board directly. Donors are still visited in grid order and
neighbors are checked west, east, north and south. The same water head and
powered-wall checks determine eligibility.

| Level 2 fixture | Expansions per batch | First median ms per tick | Repeat median ms per tick |
| --- | ---: | ---: | ---: |
| Native battle at normal cadence | 0 | 0.341 → 0.330 | 0.331 → 0.315 |
| Dense front at normal cadence | 0 | 0.764 → 0.760 | 0.727 → 0.759 |
| Dense front during catch-up | 0 | 1.423 → 1.494 | 1.590 → 1.360 |
| Native battle with funded expansion | 5 | 0.753 → 0.664 | 0.778 → 0.737 |
| Dense front with funded expansion | 5 | 2.604 → 1.937 | 2.670 → 2.117 |
| Dense front with a funded burst | 20 | 3.024 → 2.273 | 3.514 → 2.387 |

Both Node 24.22.1 runs measured complete engine ticks on the 20,000-tile
campaign board with ten legal defenses. Dense scenarios add a synthetic front
for repeatable pressure. Normal cadence uses 1/60-second ticks. Catch-up and
funded scenarios use 0.1-second ticks. Each scenario has eight warmup pairs
and 15 alternating measured pairs. Setup, cloning, state comparison, drawing
and browser scheduling are outside timing. Timings varied in the unfunded
controls, where the engine never builds a frontier. Physical device
performance remains unmeasured.

In an untimed probe of the dense five-expansion tick, both engines visited
20,000 tiles and checked 16,036 neighbors of 4,010 eligible donors. They found
274 initial candidates. Frontier construction called the array-producing
neighbor helper 4,010 times in the baseline and zero times in the candidate.
The five later candidate sorts made 2,268 comparator calls in each engine.
Expansion targets, ten random draws and full game state matched exactly.

Five focused cases exercise map boundaries, frost and water head, shared
targets, powered barriers and wards, and seeded expansion through a compact
save. A 150-second campaign replay matched 30 complete states through a
mid-wave save and restore. The delivery includes raw benchmark, operation
probe and replay evidence.

```sh
baseline_tree=$(mktemp -d)
candidate_tree=$(mktemp -d)
git archive 65330be3b7d339cd30086c6470fd2d60f3992155 | tar -x -C "$baseline_tree"
git archive e157e385f194d48ab8d23774f064ef3a7dbcb411 | tar -x -C "$candidate_tree"
npm run benchmark:flood-frontier -- "$baseline_tree" "$candidate_tree" /tmp/flood-frontier-benchmark.json
node tests/flood-frontier-parity.test.mjs
```
