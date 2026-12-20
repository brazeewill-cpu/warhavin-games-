# Slow timers and Flood coverage

Active simulation steps now count grass coverage while decrementing slow timers.
The pass sees the board after combat, flow and expansion. It still runs before
source reformation or objective completion. Terrain filtering, the exact 80%
loss threshold, zero-grass behavior and home defeat priority retain their
established rules. When the home falls, the step only updates slow timers before
the existing cleanup and defeat. The coverage query used outside simulation
continues to calculate from the current board.

| 20,000-cell host fixture | Timer and coverage reads per step | Median milliseconds per tick |
| --- | ---: | ---: |
| Quiet wave with Freeze Flood | 40,000 → 20,000 | 0.332 → 0.318 |
| Live combat with 1,000 soldiers | 40,000 → 20,000 | 1.480 → 1.197 |

The live fixture improved in all 15 paired measurements. Quiet times varied
during tuning. The first two loop shapes had slower quiet medians, so the final
version moves the home defeat branch outside the normal pass and reads each slow
timer once. The quiet result is comparable at this scale. The repeatable checks
require exact state parity and 20,000 fewer reads.

The benchmark runs actual baseline and candidate engines and compares complete
state for each pair of 30 active ticks. It alternates timing order after four
warmup pairs. Probes count indexed reads separately. Timings exclude setup,
cloning, instrumentation, comparisons and rendering. They cover Node simulation
on the build host. Device frame rate, latency and battery use remain unmeasured.

Five parity cases compare complete traces from 0.16.0. They cover 79.99% and 80%,
zero grass and non-grass exclusions, slow timers and spread order, clearing
before coverage, and defeat priority with dead defense cleanup.

```sh
baseline_tree=$(mktemp -d)
git archive 66b5a8fc65d433c96f4bcce748ad02c513e22a9e | tar -x -C "$baseline_tree"
npm run benchmark:board-pass -- "$baseline_tree/src/engine.js" src/engine.js /tmp/board-pass-benchmark.json
node tests/board-pass-parity.test.mjs
```

## Live coverage in 0.86.0

A normal step already counts every occupied grass tile. The display now
uses the percentage returned by `tick`. Nothing extra goes into the save.
A tick can contain several steps at double speed, so only the final step
supplies the value. When combat wins before counting, the home falls, or
no step runs, the return value is `undefined`. The display then uses
`getCoverage` on the current board. Zero is a valid result. Restore, pulse,
LOWTIDE and terrain edits still invalidate the displayed value.

A survival source can reform **after** this step’s loss check. If the
return occupies previously clear grass, the display includes that tile
immediately. The next step checks for defeat in the usual order. A source
on occupied grass, water or rock leaves the count unchanged.

### What the player sees

The progress bar fills at 80% meadow coverage. The label and debrief keep
enough precision to avoid rounding a safe position up to 80%. With at
most 20,000 grass tiles, the closest possible safe ratio is at least
0.001 percentage points below the threshold. The formatter uses up to
three decimal places in that range. The bar’s numeric value uses the
unrounded percentage. Chromium 155 exposed an empty value text for a
native progress bar even with `aria-valuetext`. The visible label and
threshold also supply the accessible description via `aria-describedby`.

### Measurement and reproduction

The comparison starts at the saved level 83 flag fight, clears the
flag and builds a Sprout six seconds later. Each sample pairs two 100 ms
steps with one display update. All 2,200 readings matched the independent
0.85.0 query exactly. The percentage changed ten times and the label
changed six times. Both engines finished the 440-second hold with
1,000 home HP and identical complete states.

| Indexed tile reads in one instrumented pair | 0.85.0 | 0.86.0 |
| --- | ---: | ---: |
| Simulation | 81,551 | 81,551 |
| Additional display query | 20,000 | 0 |

The 200 ms model projects 44 million avoided display reads across this
hold. The simulation still reads the board. Input and actual frame timing
affect how often a player sees an update. In Chromium, two active seconds
at each speed needed ten extra scans at 1× and five at 2× before the
change. Both intervals now use zero. Each of pulse, reload, terrain edit
and LOWTIDE triggered one fresh query. These are work counts. Frame rate,
battery life and sustained performance on a phone remain unmeasured.

Run from a checkout with the 0.85.0 history. The benchmark reads the
engine and its imports from a separate temporary directory.

```sh
previous=$(mktemp -d)
git archive b3ff41f93e2d075f35008329b7d193e21cba65b5 | tar -x -C "$previous"
npm run benchmark:live-coverage -- "$previous/src/engine.js"
node tests/board-pass-parity.test.mjs
node tests/inspection.test.mjs
CHROMIUM_PATH=/usr/bin/chromium npm run test:idle-browser
```

## Water validation in 0.87.0

The live water scan already checks every tile. It now collects the grass
counts and up to 128 active slow timers during that scan. Each successful
spread adds one occupied grass tile. Slow timers still decay after spread
and after contact damage. A failed grid or volume check leaves them intact.

If the timer list fills, the engine scans the board after spread. A weak
reference to the board lets subsequent steps skip collecting references
while many timers remain. The engine reevaluates the count during the
fallback scan. This hint never enters a checkpoint. Freeze Flood still
uses its own board scan. Early victory, home defeat and source return keep
their original priority.

| Fixture | 0.86.0 indexed tile reads | 0.87.0 indexed tile reads |
| --- | ---: | ---: |
| Live opening | 40,111 | 20,111 |
| Live opening with 79 timers | 40,111 | 20,111 |
| 10,010 occupied tiles | 139,954 | 119,954 |
| 20,000 active timers | 40,111 | 40,111 |
| Freeze Flood | 20,000 | 20,000 |

The live opening median was 0.285 ms before the change and 0.205 ms
afterward. The dense timer medians were both about 0.290 ms. Each fixture
used 21 paired rounds of 32 steps after 12 warmup rounds. Host timings
vary. Physical phone performance remains unmeasured.

```sh
previous=$(mktemp -d)
git archive 411c202bc14aaa230c956a1fb56a7af398af85fd | tar -x -C "$previous"
npm run benchmark:water-pass -- "$previous/src/engine.js"
node tests/board-pass-parity.test.mjs
```
