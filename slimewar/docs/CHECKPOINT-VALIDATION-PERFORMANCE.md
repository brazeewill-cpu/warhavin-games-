# Checkpoint validation

The game validates every tile position with row and column counters. It checks
terrain, coordinate and numeric values directly. The previous array iteration
skipped missing entries, so a damaged board could pass game validation before
storage rejected it. The new validation rejects missing tiles before capture
and before a stored run is accepted for play.

Game validation and transport validation have separate responsibilities. The
game checks simulation fields and allows finite signed tile values. Storage
also checks the bounds required to encode those fields. Both checks still run
when the game prepares a checkpoint.

The operation probe measured 20,000 indexed tile reads in each pass. Game
validation replaces two array expressions, a modulo and a floor per tile
with scalar checks. This describes source operations. The timing includes
the runtime's own optimizations. The real scheduler and save store with a
controlled adapter captured the first and latest state in a 1,001-request
burst. A capture with a missing tile now stops before encoding and preserves
the last valid checkpoint.

| Level 2 fixture and operation | First median ms per operation | Repeat median ms per operation |
| --- | ---: | ---: |
| Native game validation | 1.025 → 0.091 | 0.983 → 0.098 |
| Native checkpoint preparation | 2.999 → 1.236 | 2.221 → 1.291 |
| Dense game validation | 1.200 → 0.299 | 1.199 → 0.279 |
| Dense checkpoint preparation | 3.873 → 2.809 | 3.416 → 2.496 |

Both Node 24.22.1 runs used active campaign states with ten defenses on
20,000 tiles. The dense fixture adds a synthetic Flood front. Checkpoint
preparation includes game validation, session metadata and real storage
encoding. Rendering, scheduling and writing to a device are outside timing.
Each operation used six warmup pairs and 15 alternating measured pairs, with
ten operations per batch. Physical device performance remains unmeasured.

The builds produced identical encoded bytes and restored each other's
checkpoints to the same complete state. The native and dense transports were
60,354 and 284,890 bytes. Four focused tests cover missing tiles, dense
coordinate and scalar checks, retained signed values at the game boundary,
and compact save restoration. The 150-second campaign replay also matched
through a mid-wave save and restore.

```sh
baseline_tree=$(mktemp -d)
git archive a21f5fc97b04766ccbea4fb0a11645c0588ec807 | tar -x -C "$baseline_tree"
npm run benchmark:checkpoint-validation -- "$baseline_tree" . /tmp/checkpoint-validation-benchmark.json
node tests/checkpoint-validation-parity.test.mjs
```
