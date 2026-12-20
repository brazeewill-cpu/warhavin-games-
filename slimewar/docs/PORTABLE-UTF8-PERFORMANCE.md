# Portable UTF-8 checks

The exporter can prove that a string fits when three times its JavaScript
length is within the 8 MiB limit. A single UTF-16 code unit needs at most
three UTF-8 bytes, including the replacement used for a lone surrogate. A
surrogate pair takes four bytes across two units. Longer strings still use
the exact UTF-8 check. Descriptor inspection, the complete code and payload
limits, checksum verification and export readback all still run.

| Level 2 fixture | Code bytes | First export median ms | Repeat export median ms |
| --- | ---: | ---: | ---: |
| Native compact | 65,749 | 32.616 → 23.406 | 30.867 → 21.771 |
| Dense compact | 305,413 | 43.048 → 33.531 | 41.833 → 32.637 |
| Raw with late Unicode extension | 2,012,207 | 142.867 → 136.050 | 153.625 → 136.104 |

Both builds produced identical code and payload bytes and independently
verified CRC32 values. Cross-version imports matched the complete state and
preview summary. Import timing was a control and varied across runs.

The operation probe visited the same values in both builds. Export went from
20,018 individual string conversions to zero in each compact fixture and
from 20,019 to zero in the raw fixture. The same complete-code conversion,
two payload conversions and full readback still ran. A long ASCII value
used the exact fallback once and round-tripped. A same-length value using
three-byte characters exceeded the limit and produced the same error.

The two Node 24.22.1 runs used active campaign boards with 20,000 tiles and
ten defenses. Each fixture used six warmup pairs and 15 measured pairs with
alternating order. Setup, output comparisons and browser clipboard or storage
I/O are outside timing. Physical device performance remains unmeasured.

Four focused cases cover long strings that still fit, paired and lone
surrogates, oversized values rejected before a later accessor, and exact
8 MiB export and import boundaries. The campaign replay matched 30 states
over 150 seconds after cross-restoring a portable code at 60 seconds.

```sh
baseline_tree=$(mktemp -d)
git archive 09f8b4e8a7d7be400ac257f98a31e3e35014f1a6 | tar -x -C "$baseline_tree"
npm run benchmark:portable-saves -- "$baseline_tree" . /tmp/portable-utf8-benchmark.json
node tests/portable-utf8-parity.test.mjs
```
