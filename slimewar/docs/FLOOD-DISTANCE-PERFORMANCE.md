# Flood home-distance reuse

The home position is stable during a funded expansion burst. When the bank
can pay for at least two expansions, the Flood calculates a candidate's
distance on its first nearest-home search and uses that exact value on later
searches in the same burst. Newly eligible cells get their own calculations.
Single expansions use the direct calculation. Lateral choices continue to
select a random position in the row-major list without measuring distances.

| Dense funded fixture | Previous calculations | Candidate calculations | Reused values |
| --- | ---: | ---: | ---: |
| One expansion | 274 | 274 | 0 |
| Five expansions | 1,381 | 283 | 1,098 |
| Twenty expansions | 4,513 | 307 | 4,206 |

An untimed operation probe matched every distance value used by selection,
candidate order, tie counts, random draws and full game state. The one-spread
probe allocated no cache. The other two probes each allocated one map for
that burst. The cache is local to the running tick. Saves serialize the game
state and restore without carrying cached values.

| Level 2 fixture | Expansions per batch | First median ms per tick | Repeat median ms per tick |
| --- | ---: | ---: | ---: |
| Native battle at normal cadence | 0 | 0.384 → 0.373 | 0.325 → 0.315 |
| Dense front at normal cadence | 0 | 0.738 → 0.738 | 0.715 → 0.708 |
| Dense front during catch-up | 0 | 1.461 → 1.390 | 1.437 → 1.511 |
| Native battle with funded expansion | 5 | 0.805 → 0.658 | 0.748 → 0.664 |
| Dense front with funded expansion | 5 | 1.985 → 1.921 | 1.975 → 1.819 |
| Dense front with a funded burst | 20 | 2.181 → 2.095 | 2.177 → 2.113 |

Both Node 24.22.1 runs use the same 20,000-tile campaign board and ten placed
defenses. Dense cases add a synthetic front. Normal cadence uses 1/60-second
ticks. Catch-up and funded cases use 0.1-second ticks. Each scenario uses
eight warmup pairs and 15 alternating measured pairs. Setup, cloning, state
comparisons, rendering and browser scheduling are outside timing. The dense
funded medians fell across both runs with 16 of 30 faster pairs in each
case. Unfunded catch-up timings varied. Physical device performance remains
unmeasured.

Four focused tests verify fresh distances across campaigns and compact save
restoration, a newly eligible home cell and fully lateral selection. The
campaign replay matched all 30 complete states through a mid-wave save and
restore over 150 active seconds.

```sh
baseline_tree=$(mktemp -d)
git archive 2a9857ee48518db3452e4732aa28fc39b348a264 | tar -x -C "$baseline_tree"
npm run benchmark:flood-frontier -- "$baseline_tree" . /tmp/flood-distance-benchmark.json
node tests/flood-distance-parity.test.mjs
```
