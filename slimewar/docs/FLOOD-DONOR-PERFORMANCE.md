# Flood seed donors

The entry and seed checks share the rules for an occupied, unslowed donor and
an adjacent dry grass target. Entry checks read the donor's depth once and
use it to calculate the water surface. Seed selection uses the same rules.
It retains the best donor's depth and surface for the transfer. Equal surfaces
still favor the first donor in west, east, north, south order. The transfer uses
the smallest of the seed limit, available depth and half the head difference.

| Dense funded fixture | Depth calls during seed selection | Surface sums during seed selection | Depth calls in other entry checks |
| --- | ---: | ---: | ---: |
| Five expansions | 42 → 6 | 12 → 6 | 598 → 299 |
| Twenty expansions | 164 → 22 | 44 → 22 | 730 → 365 |

The untimed probe counts calls to `getFloodDepth`, including calls that return
zero for dry cells. Both builds evaluated the same donor positions in the same
order and produced identical seed amounts. The timed and untimed game states
matched. The delivery includes the operation counts and reproduction script.

| Level 2 fixture | Expansions per batch | First median ms per tick | Repeat median ms per tick |
| --- | ---: | ---: | ---: |
| Native battle at normal cadence | 0 | 0.329 → 0.305 | 0.317 → 0.322 |
| Dense front at normal cadence | 0 | 0.719 → 0.740 | 0.802 → 0.762 |
| Dense front during catch-up | 0 | 1.501 → 1.720 | 1.547 → 1.412 |
| Native battle with funded expansion | 5 | 0.698 → 0.707 | 0.796 → 0.676 |
| Dense front with funded expansion | 5 | 1.960 → 1.788 | 1.901 → 1.885 |
| Dense front with a funded burst | 20 | 1.964 → 1.838 | 1.909 → 1.871 |

Both Node 24.22.1 runs used a 20,000-tile campaign board with ten placed
defenses. Dense cases add a synthetic front. Normal cadence uses 1/60-second
ticks. Catch-up and funded cases use 0.1-second ticks. Each scenario has eight
warmup pairs and 15 alternating measured pairs. Setup, cloning, comparison and
rendering are outside timing. Dense funded medians fell in both runs. Other
timing results varied. Physical device performance remains unmeasured.

Four focused tests verify equal-surface donor order, strict head thresholds
and rounding, ineligible donors and legacy depth initialization. A 150-second
campaign replay matched 30 complete game states through a mid-wave save and
restore.

```sh
baseline_tree=$(mktemp -d)
git archive 48ecd3a41448c1cb1c5ee2df4f03f82f00333c1e | tar -x -C "$baseline_tree"
npm run benchmark:flood-frontier -- --flood-solver "$baseline_tree" . /tmp/flood-donor-benchmark.json
node tests/flood-donor-parity.test.mjs
```
