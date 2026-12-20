# Flood contact during dense battles

Soldiers, Root barriers and Anti-Flood wards take incoming contact damage once per
simulation step. Their contact checks now stop at the first qualifying tile and
reuse their cell elevation. Ordinary towers reuse their footing tile. Home damage
still applies once for every qualifying tile in the same order.

The range, Flood depth and surface-height predicate come from the same engine
functions. A moving soldier uses its fractional position for range and its cell
for elevation. The check still follows movement and attack, including any Flood
cell cleared by that attack. Death, respawn and cheat behavior are covered by
full state traces recorded from the 0.15.0 engine.

| Live soldiers | Tile reads in soldier contact per step | Median milliseconds per simulation tick |
| ---: | ---: | ---: |
| 250 | 2,750 → 1,250 | 1.060 → 0.859 |
| 1,000 | 11,000 → 5,000 | 1.777 → 1.319 |

The Node benchmark uses a 20,000-cell map, active attacks and incoming contact
damage. Separate barracks each deploy five soldiers next to a durable Flood cell.
The timed runs cover 15 alternating pairs of 30 ticks per army size after four
warmup pairs. Setup, state cloning, instrumented reads and parity checks are
outside timing. Every timed pair and both instrumented runs match the baseline in
complete state. The measured tick time is specific to this host and fixture.
Installed-device latency, frame rate and battery use remain unmeasured.

To reproduce from this checkout, extract the verified baseline source and provide
its engine path to the benchmark. The output includes source hashes and raw
samples.

```sh
baseline_tree=$(mktemp -d)
git archive ada96212455b61b507f7528cff8e652ce26ad80f | tar -x -C "$baseline_tree"
npm run benchmark:flood-contact -- "$baseline_tree/src/engine.js" src/engine.js /tmp/flood-contact-benchmark.json
node tests/flood-contact-parity.test.mjs
```
