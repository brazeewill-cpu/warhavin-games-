# Battle reports and campaign continuation — 0.13.0

Ended campaign, replay and tutorial runs show a **Battle debrief** on the result
page. **Battle report** in the main menu reopens the current result. The existing
Expedition result, medals and personal-best interface remain unchanged.

## Reading the report

The fixed 14-row report shows active time, current wave, home/source health,
Flood coverage, cell defeats, cells cleared, living/damaged defenses, soldier
status, remaining resources, node count, gross node output, unused upgrade
credits and mode. Objective text shows the saved capture hold and contest state,
or source health. These are current terminal facts. Node output is a rate per
active second; a finished battle does not keep producing resources.

A stored `source`, `capture` or `survival` win reason identifies that recorded
condition. An older checkpoint or `OPENROAD` victory without a recognized reason
reports that the completion condition was not recorded. A loss uses its stored
reason, or explicitly says the cause was not recorded. Current health, coverage
or hold progress alone never invent a historical cause. Titles and reasons are
limited to 200 characters and rendered through `textContent`.

Cheat information separates saved use history (`usedCheats === true`), whether
controls are currently enabled, and the effects currently enabled under that
master switch. Disabled effects are absent from the effect list. **No cheat
history is recorded** describes missing evidence; it does not certify that a
run never used cheats. These observations add no campaign score or eligibility
rule.

## Choosing the next battle

- **Next campaign level** after a campaign win selects the first unfinished
  mission. Completing an imported level 71 with no earlier completion record
  leads to level 1, rather than unlocking level 72.
- A replay result offers **Continue campaign** for that same first unfinished
  mission and a separate **Replay next completed level** action. Replay follows
  completed levels in ascending order, wraps, and excludes the current level.
  With levels 1–20 completed, replaying level 1 offers campaign 21 and replay 2.
- When all 100 missions are completed, results offer the atlas and replay
  choices; **Main campaign** opens the atlas. There is no implicit extra level
  100 launch. Tutorial results do not offer campaign advancement.

Pending campaign progress must be saved before replacing the run. The result
offers **Retry saving progress** after a write failure. Existing menu/run
ownership guards also fence stale actions and storage completions. Reading or
reopening the debrief does not write campaign progress, consume resources or
advance the simulation.

## Retry, restart and saved checkpoints

**Retry level** and **Confirm restart** retain a known unsigned 32-bit seed,
including seed 0, for campaign, tutorial and replay runs. Missing, noninteger,
string or out-of-range legacy seeds remain unknown; restarting then uses the
standard seed, 73491, with an explicit explanation. A retry uses the current
mission generator and resets the battle and terrain edits. Even with a known
seed it does not reconstruct an old generator's map or restore an edited map.
Loading an existing checkpoint remains the way to preserve its saved terrain,
positions and battle progress.

Terminal manual slots can be loaded to inspect their report. The existing
startup policy does not classify ordinary lost campaign/tutorial automatic
checkpoints as resumed runs; this increment adds no automatic loss recovery.
Use an explicit manual-slot load or validated portable import for a saved loss.
Active automatic recovery and pending-victory recovery retain their existing
behavior.

## Capture cost and verification

`createBattleDebrief()` returns `null` for active runs and copies terminal facts
in O(map + defenses + soldiers + resource nodes). Coverage and gross income use
the engine's authoritative helpers. Positive aggregate income overflow has an
explicit **At least** lower bound; unsupported nonfinite income is unavailable.
The report has no unit rows, map copy, cumulative spending, peak figures or
new history. Its large-army fixture stays below 4,000 JSON bytes.

The UI caches by run identity, world revision, terminal phase and cheat metadata.
Unchanged result reopening and progress-saving rerenders reuse the snapshot;
camera movement and display-quality changes do not trigger another capture.
Adopting a run clears it. A subsequent world or cheat change refreshes the
relevant facts. Read-only runtime diagnostics return a copied report. No report
fields are added to saves, and existing legacy checkpoint formats are retained.

Reproduce the targeted checks with:

```sh
node tests/campaign-continuation.test.mjs
node tests/debrief.test.mjs
node tests/legacy-expansion.test.mjs
node tests/legacy-0.5.test.mjs
npm run validate
CHROMIUM_PATH=/usr/bin/chromium npm run test:results-browser
```

The targeted checks passed: 16 continuation/seed tests, 17 report tests and four
genuine 0.4/0.5 compatibility checks. The optional Playwright/Chromium harness
defines eight results scenarios and writes `release/results-browser/results.json`.
All eight result scenarios and all 97 existing Chromium scenarios passed.
The full check set passed: 416 Node, three Python SDK and three JVM policy tests
(422 total), syntax/static build, Android assembly and lint (zero errors, three
existing warnings). The audited 0.13.0 debug APK contains exactly the current
31 web files/integrity and preserves the previous signing certificate.
Physical-device, assistive-technology and long-session acceptance remain NOT RUN.
