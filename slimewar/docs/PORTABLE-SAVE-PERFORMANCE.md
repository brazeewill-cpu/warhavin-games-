# Portable save parsing

The scanner validates JSON grammar and complexity before parsing the full
value. It reads plain object keys directly from the scanned string and decodes
escaped keys before checking their names. Duplicate and unsupported keys are
rejected after that decoding. The scanner checks whitespace and literals
directly, and CRC32 reads the same UTF-8 bytes by index. Exports still pass
through the complete import check before they are returned.

| Level 2 portable save fixture | Code bytes | Payload bytes |
| --- | ---: | ---: |
| Native compact | 65,749 | 60,288 |
| Dense compact | 305,413 | 284,824 |
| Raw with a late Unicode tile extension | 2,012,207 | 1,691,370 |

Both builds wrote identical portable codes. Each restored the other build's
codes to the same complete state and preview summary. An independent Node CRC32
agreed for all three fixtures.

The operation probe counted 358, 4,358 and 140,361 calls to parse individual
keys in the previous build. The candidate made zero in both compact fixtures
and one for the raw fixture's escaped key. Full envelope and payload parses,
bounded scans and checksum calls matched. Eight focused probe inputs also
matched acceptance or rejection and the resulting states or errors.

| Fixture and operation | First median ms per operation | Repeat median ms per operation |
| --- | ---: | ---: |
| Native export | 38.136 → 37.360 | 36.379 → 38.178 |
| Native import | 3.418 → 2.899 | 3.081 → 2.591 |
| Dense export | 57.531 → 53.985 | 48.387 → 45.741 |
| Dense import | 13.077 → 11.552 | 11.774 → 10.106 |
| Raw export | 193.925 → 169.765 | 163.107 → 150.410 |
| Raw import | 100.937 → 92.069 | 85.491 → 70.417 |

The two Node 24.22.1 runs used active campaign boards with 20,000 tiles and
ten placed defenses. The dense scenario adds a synthetic Flood front. Timing
covers the public codec calls after six warmup pairs, with 15 alternating
measured pairs. Fixture setup, comparisons and browser I/O are outside timing.
Native export timings varied. Physical device performance remains unmeasured.

Four parity cases cover Unicode keys and escaped equivalents, duplicate and
unsupported names, whitespace and malformed escapes, and the UTF-8 byte limit
and checksum. An active campaign replay also restored a compact save and a
portable code at 60 seconds before continuing to 150 seconds.

```sh
baseline_tree=$(mktemp -d)
git archive 60399c865015f207b311fa7456b00ec251b589a4 | tar -x -C "$baseline_tree"
npm run benchmark:portable-saves -- "$baseline_tree" . /tmp/portable-save-benchmark.json
node tests/portable-scan-parity.test.mjs
```

## Browser preview routing in 0.32.0

The first Chromium run sent both fixtures to the worker. The compact code
took 61.5 ms to finish versus 3.2 ms in 0.31.0, with the next animation frame
at 9.7 ms in both. The larger code got a frame at 9.5 ms versus 93.2 ms.
0.32.0 uses the worker above 98,304 UTF-16 code units and decodes shorter
codes directly. Both paths use the same format, validation and checksum.

The follow-up compared the real Backup & restore UI at 390 × 844 in Chromium
155.0.8059.79. Figures are medians in milliseconds for seven alternating pairs
after two warmup pairs. The test schedules an animation frame and a focus
change at preview activation. Fixture paste, startup and comparison work sit
outside timing.

| Code | Click handler | First frame | Scheduled focus | Preview ready |
| --- | ---: | ---: | ---: | ---: |
| 65,749 bytes, compact | 4.3 → 3.5 | 7.2 → 8.0 | 5.5 → 4.5 | 4.3 → 3.5 |
| 2,012,207 bytes, raw tile extension | 86.2 → 2.7 | 89.4 → 8.7 | 88.9 → 5.2 | 86.3 → 155.7 |

On the large code the frame and focus probes arrived before preview completion
in all seven worker cases. The worker increased the time until the large
preview was ready. Both sizes produced matching preview text, restored codec
state and manual slot export bytes. The manual slot export control included
IndexedDB read time and synchronous encoding. Clipboard transfer, worst frame
gap during export and physical device latency remain unmeasured.

```sh
baseline_tree=$(mktemp -d)
git archive 13d91549a786d7a9615f94ff6e9cebbc00f1056f | tar -x -C "$baseline_tree"
node scripts/benchmark-portable-browser.cjs "$baseline_tree" . /tmp/portable-preview-browser.json
npm run test:portable-browser
```

## Manual-slot export in 0.33.0

The 0.32.0 baseline-only profile used separate timing probes for the ordered
slot read and transport decode, game-state validation, portable encoding,
textarea assignment and status byte count. For the 2,012,207-byte fixture,
their medians were 32.5, 0.3, 161.8, 5.5 and 9.2 ms respectively. The elapsed
export and longest frame-gap measurements came from uninstrumented pages.

0.33.0 sends the persisted snapshot to a dedicated export worker after the
main save store completes its ordered read. Both manual-slot sizes use the
worker. The direct current-run export path and the portable format, CRC and
complete readback checks remain in use.

Chromium 155.0.8059.79 at a 390 × 844 viewport, with two warmup pairs and
seven alternating measured pairs. The longest gap includes the first frame
after the export status reports success. Figures are medians in milliseconds.

| Manual-slot code | Longest frame gap | Export ready |
| --- | ---: | ---: |
| Compact, 65,749 bytes | 36.4 → 17.5 | 31.0 → 89.1 |
| Raw tile extension, 2,012,207 bytes | 447.1 → 23.6 | 225.5 → 289.8 |

The large fixture had a median of 16 animation frames before the code was
ready, compared with zero in the baseline. The two sizes produced byte-identical
codes and identical restored states. Chromium's clipboard readback returned the
complete code after an explicit Copy click. The clipboard check ran outside the
timed export window. Physical device latency remains unmeasured.

```sh
baseline_tree=$(mktemp -d)
git archive 7096ff27da9b4b91dc5edc349cc7baffa7cf46e8 | tar -x -C "$baseline_tree"
node scripts/benchmark-portable-export-browser.cjs --baseline-only "$baseline_tree" /tmp/portable-export-baseline.json
node scripts/benchmark-portable-export-browser.cjs "$baseline_tree" . /tmp/portable-export-comparison.json
npm run test:portable-browser
```
