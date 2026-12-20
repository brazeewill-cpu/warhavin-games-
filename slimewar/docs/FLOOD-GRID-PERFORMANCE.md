# Flood grid validation

The solver now checks the expected row and column as it walks the tile array.
The coordinate check uses loop counters in place of per-tile modulo and
division. The preflight still scans every tile in index order, checks dimensions,
source and numeric values, and accumulates occupied cells and volume in the
same order.

| Occupied cells | Grid validation reads per call | Median milliseconds per solver call |
| ---: | ---: | ---: |
| 10 | 20,000 | 0.182 → 0.101 |
| 1,010 | 20,000 | 0.523 → 0.438 |
| 4,010 | 20,000 | 1.780 → 1.620 |

On the development host, the benchmark compared 15 alternating pairs of 30
solver calls per fixture after eight warmup pairs. Calls advance 0.1 simulated
seconds with 10 generated points. Timings include solver work and any runtime
garbage collection during calls. Setup, cloning, instrumented reads and state
comparisons run outside timing. Every measured batch and probe matched complete
state. These samples measure Node solver time. Physical device performance
remains unmeasured.

Focused parity cases cover varied grid shapes, legacy depth and time data,
invalid tile data and validation error order. A separate campaign replay
matched 30 complete states over 150 active seconds and resumed a compact save
at 60 seconds. The replay and source hashes are included in the delivery.

```sh
baseline_tree=$(mktemp -d)
git archive 34ef78b9fd65c17b48b98bffe0dfffb4fedbcb11 | tar -x -C "$baseline_tree"
npm run benchmark:flood-grid -- "$baseline_tree/src/flood.js" src/flood.js /tmp/flood-grid-benchmark.json
node tests/flood-grid-parity.test.mjs
```
