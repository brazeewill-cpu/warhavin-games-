# Flood depth cleanup

Validation enumerates the game's depth table and checks each stored value. The
solver carries those keys into dry-cell cleanup and works through them in the
same order. A zero-time step or a rejected step exits before cleanup. Legacy
saves without a depth table seed occupied cells during initialization, so
their new table can skip the cleanup scan on that call.
The snapshot uses the own data properties stored by the engine and save format.

| Occupied tiles | Stored key scans per call | First run median ms per call | Second run median ms per call |
| ---: | ---: | ---: | ---: |
| 10 | 2 → 1 | 0.121 → 0.094 | 0.132 → 0.098 |
| 1,010 | 2 → 1 | 0.407 → 0.347 | 0.399 → 0.333 |
| 4,010 | 2 → 1 | 1.304 → 1.197 | 1.312 → 1.177 |

Both Node 24.22.1 runs used 20,000-tile boards and 15 alternating pairs of 30
solver calls after eight warmup pairs. Each call advances 0.1 simulated seconds
with 10 generated points. Timing includes solver work and any garbage collection
during calls. Setup, cloning and state comparison run outside timing. Physical
device performance remains unmeasured.

The stored-depth probes matched indexed tile reads and full state. The stale
fixture deleted the same three dry-cell depths in order. The legacy fixture
went from one key scan to zero and made 10 fewer indexed tile reads. Both
solvers produced the same initialized table and time remainder.

Five parity tests cover ordinary and null-prototype tables, ordered deletion,
zero-time and overflow exits, validation precedence and legacy initialization.
A 150-second campaign replay matched 30 complete battle states, including a
mid-wave save and restore. The delivery includes the raw measurements and
replay evidence.

```sh
baseline_tree=$(mktemp -d)
git archive 43f5bbbf4aa78657b1be450e719ac225f82f14dc | tar -x -C "$baseline_tree"
npm run benchmark:flood-pruning -- "$baseline_tree/src/flood.js" src/flood.js /tmp/flood-pruning-benchmark.json
node tests/flood-pruning-parity.test.mjs
```
