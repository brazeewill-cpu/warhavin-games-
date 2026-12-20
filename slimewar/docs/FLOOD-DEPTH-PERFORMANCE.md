# Flood depth validation

Flood grid validation uses each occupied tile's checked index to load its
stored depth. It keeps the depth table reference for the scan. Occupied tiles
in legacy saves without a depth table receive the initial depth. Missing and
zero entries in an existing table contribute zero to active volume.

The stored-depth validator walks enumerable own keys and reads their values
directly. This avoids allocating an array for each key-value pair. It retains
index, numeric-value and total-volume checks, including stale depth on dry
tiles. Active volume still counts only occupied tiles, in grid order.

| Occupied tiles | Depth table reference reads during validation | First run median ms per call | Second run median ms per call |
| ---: | ---: | ---: | ---: |
| 10 | 21 → 2 | 0.136 → 0.101 | 0.127 → 0.097 |
| 1,010 | 2,021 → 2 | 0.503 → 0.434 | 0.505 → 0.420 |
| 4,010 | 8,021 → 2 | 1.648 → 1.478 | 1.731 → 1.605 |

Each run used Node 24.22.1, 20,000-tile boards and 15 alternating paired
batches of 30 calls after eight warmup pairs. Each solver call advanced 0.1
seconds with 10 generated points. Timing includes solver work and any garbage
collection during calls. Setup, cloning, and full-state comparisons were
outside timing. Untimed probes measured one fewer read each of `x`, `y`, and
`slime` per occupied tile. Both builds checked all 20,000 tile indices in
the same order. Full states matched in every timed batch and probe. The first
trial reused the checked index alone and showed a small dense-case slowdown
across three runs. Both runs in the table include the stored-depth validation
change. Physical device performance remains unmeasured.

Four parity tests cover legacy defaults, missing or stale depth, stored and
active volume overflow, and table shape validation. A campaign replay matched
30 full battle states across 150 seconds, including compact save and restore
during wave play. The delivery includes the replay script, trace and raw
benchmark reports.

```sh
baseline_tree=$(mktemp -d)
git archive 8b0dc4a654385aaa938e992ea618f301d0796780 | tar -x -C "$baseline_tree"
npm run benchmark:flood-depth-index -- "$baseline_tree/src/flood.js" src/flood.js /tmp/flood-depth-benchmark.json
node tests/flood-depth-index-parity.test.mjs
```
