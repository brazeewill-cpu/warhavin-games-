# Flood edge transfers

Each occupied edge uses the two depths already read to calculate the surface
height difference. The transfer uses the same donor limit and updates that
donor before the receiver. The next edge reads the updated depths. In
particular, the south edge still sees the result of the east edge.

| Occupied tiles | Depth reads during edge relaxation | First run median ms per call | Second run median ms per call |
| ---: | ---: | ---: | ---: |
| 10 | 140 → 72 | 0.125 → 0.101 | 0.126 → 0.103 |
| 1,010 | 23,300 → 11,652 | 0.442 → 0.368 | 0.489 → 0.418 |
| 4,010 | 94,460 → 47,232 | 1.589 → 1.345 | 1.611 → 1.364 |

Both Node 24.22.1 runs used 20,000-tile boards and 15 alternating pairs of 30
solver calls after eight warmup pairs. Each call advances 0.1 simulated seconds
with 10 generated points. Host timings include solver work and any garbage
collection during the call. Fixture setup, snapshots and probes run outside
timing. Physical device performance remains unmeasured.

The former solver read three depths for each occupied edge it evaluated and a
fourth for each completed transfer. The revised solver reads two. In the dense
fixture both versions evaluated 23,616 occupied edges and wrote 47,224 depths
during the probed call. Indexed tile reads and complete game states matched in
all fixtures. An untimed probe also verified removal of the same stale entries
on dry cells.

Four parity tests cover east-to-south ordering, both donor directions with
extreme terrain, sparse zero-transfer edges and restoration of a fractional
time step from a legacy save. A separate 150-second campaign replay matched 30
full battle states and resumed a compact save during wave play. Raw benchmark
samples and replay evidence are included in the delivery.

```sh
baseline_tree=$(mktemp -d)
git archive 3679f20c0df2088c16bf8d98ad56e3e8d53af052 | tar -x -C "$baseline_tree"
npm run benchmark:flood-transfer -- "$baseline_tree/src/flood.js" src/flood.js /tmp/flood-transfer-benchmark.json
node tests/flood-transfer-parity.test.mjs
```
