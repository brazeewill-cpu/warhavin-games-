# Flood solver performance

Flood relaxation checks the east and south neighbors directly, with one tile
lookup per neighbor. The south transfer uses the depth left by the east
transfer. Fixed time steps, source production, validation and the saved
fractional remainder follow the same code paths.

| Occupied cells | Relaxation tile reads per 0.1-second call | Median milliseconds per solver call |
| ---: | ---: | ---: |
| 10 | 126 → 90 | 0.171 → 0.137 |
| 1,010 | 14,916 → 9,090 | 0.574 → 0.489 |
| 4,010 | 59,706 → 36,090 | 1.971 → 1.735 |

The Node benchmark uses level 2 and two larger patches of occupied cells with
mixed depths. It times 15 alternating pairs of 30 calls after eight warmup
pairs, with 10 generated points per call. The timing includes solver work and
possible runtime garbage collection. Fixture setup, state cloning, read probes
and state comparisons run outside timing. Each probe and each paired batch
matched the complete baseline state. The grid validation pass still reads
20,000 tiles per call. Physical device frame rate, latency and power use remain
unmeasured.

Five parity tests compare state with 0.17.0 across sequential and reversed flow,
map edges, stale depth pruning, old saves and active combat after restoration.
A separate level 2 battle compared 30 snapshots over 150 active seconds with
regular Flood growth and defenses. Both engines matched through a compact
checkpoint round trip at 60 seconds and reached wave 7. The delivery includes
the trace and reproduction script.

```sh
baseline_tree=$(mktemp -d)
git archive 72bc5b1fe4713e7b1ea6d961094562b2de4f0599 | tar -x -C "$baseline_tree"
npm run benchmark:flood-relaxation -- "$baseline_tree/src/flood.js" src/flood.js /tmp/flood-relaxation-benchmark.json
node tests/flood-relaxation-parity.test.mjs
```
