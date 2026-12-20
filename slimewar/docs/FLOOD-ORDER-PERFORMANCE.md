# Flood candidate ordering

The engine sorts the frontier in row-major order when it first builds the
list. After each expansion, it removes the chosen cell and updates affected
candidates at their ordered position. Both the nearest-home search and the
lateral random choice read that same list. The distance tolerance, donor
selection and sequence of random draws follow the existing rules. The list
belongs to the current funded burst and is rebuilt from the board after a
save is restored.

| Level 2 fixture | Expansions per batch | First median ms per tick | Repeat median ms per tick |
| --- | ---: | ---: | ---: |
| Native battle at normal cadence | 0 | 0.316 → 0.307 | 0.310 → 0.299 |
| Dense front at normal cadence | 0 | 0.730 → 0.744 | 0.770 → 0.743 |
| Dense front during catch-up | 0 | 1.427 → 1.700 | 1.585 → 1.256 |
| Native battle with funded expansion | 5 | 0.810 → 0.727 | 0.739 → 0.648 |
| Dense front with funded expansion | 5 | 2.006 → 1.953 | 1.964 → 1.849 |
| Dense front with a funded burst | 20 | 2.386 → 2.241 | 2.231 → 2.111 |

Both Node 24.22.1 runs measured complete ticks on a 20,000-tile campaign
board with ten placed defenses. The dense scenarios add a synthetic front.
Normal cadence uses 1/60-second ticks. Catch-up and funded scenarios use
0.1-second ticks. Each scenario uses eight warmup pairs and 15 alternating
measured pairs. Setup, cloning, state comparisons, rendering and browser
scheduling are outside timing. The unfunded controls bypass candidate
ordering and their timing differences varied across runs. Physical device
performance remains unmeasured.

In the untimed dense twenty-expansion probe, sort calls dropped from 20 to
one and sort comparisons fell from 9,868 to 425. The candidate made 1,480
additional comparisons to find positions for updates. Its 56 list edits
shifted a total of 13,919 subsequent positions. That count describes list
positions rather than measured memory traffic. Candidate order, expansion
targets and draws matched at each selection.

Four focused cases check nearest ties, lateral rank, removal of stale
candidates and exact replay after a compact save. Every paired scenario
matched complete game state and bank balance. A 150-second campaign replay
matched 30 complete states through a mid-wave save and restore.

```sh
baseline_tree=$(mktemp -d)
git archive e157e385f194d48ab8d23774f064ef3a7dbcb411 | tar -x -C "$baseline_tree"
npm run benchmark:flood-frontier -- "$baseline_tree" . /tmp/flood-order-benchmark.json
node tests/flood-order-parity.test.mjs
```
