# Fresh GitLab rebuild checkpoint

## Authority and starting state — 2026-11-07

The owner explicitly requested a from-scratch rebuild for
`https://gitlab.com/herogames-group/slimewar`, linked at `main/Game code`, and
authorized changing the existing recurring task's destination to that project.
The prior GitHub source/checkpoints were preserved as recovery/reference; their
implementation was not copied into this new source tree.

Read-only access evidence:

- The supplied GitLab file redirected to `gitlab.com/users/sign_in`.
- A noninteractive `git ls-remote` to the project returned exit 128 requiring
  authentication; no usable GitLab credential was available in this executor.
- Remote file contents, actual default branch, branches and collaborator changes
  could not be inspected. `main` is from the owner's URL, not independently
  verified repository metadata. No remote write/push was attempted.

A separate local repository was initialized in `/workspace/rebuilds/slimewar`,
branch `rebuild/slimewar`, with the requested GitLab origin. This is a staged
fresh tree, not a claimed clone of that private/authenticated project. The old
GitHub trees and full-history recovery bundle remain intact.

The existing task's prompt now names GitLab, this staged rebuild, and cumulative
continuation of its checkpoints. Its ID, enabled state, schedule and timezone
were preserved. No replacement task or additional schedule/run was created.

## Implemented vertical slice

- Fresh ESM simulation: 100 incrementally harder 20,000-tile levels, fixed home
  and Flood core health, point-funded Flood spread/growth, capture/destroy goals,
  resource-node economy and all seven construction types.
- Five barracks soldiers, fixed HP, staged deployment and independent respawns;
  health-preserving attack upgrades; powered barriers; foundry inventories and
  prepaid no-upkeep wards.
- Persistent heights, home +100/neighbors zero initialization, exact-price
  reviewed/confirmed terrain transactions with bounds, replay and rollback guards.
- Original Canvas graphics, culled detail rendering, small overview raster,
  world-correct touch/keyboard input, panning, zoom, follow and sensory controls.
- IndexedDB-first ten slots plus autosave, immutable snapshots and ordered writes,
  compact fallback, corruption/error handling and emergency exit snapshot.
- Main menu, tutorial, replay, options, dedicated accessibility page, cheats,
  pause, automatic resume, quality options and local progress.
- Reproducible zero-dependency manifests, static build/integrity hashes, offline
  service worker, original icons, tests and prepared GitLab CI configuration.

## Executed evidence

Runtime: managed Linux, Node 24.22.1, npm 11.9.0, Python 3.12.14, Git 2.52.0.
No new external engine, dependency or SDK was installed.

- `npm run validate`: PASS; syntax, 41 automated tests (22 engine, 6 camera,
  11 storage, 2 restore-boundary) and static build.
- Real Chromium 155.0.8059.79 / Playwright 1.62.1: three browser cases passed at
  390×844, 844×390 and 1440×900, covering campaign startup, exactly 20,000 tiles,
  placement, pause, manual save, all quality options, accessibility preferences,
  cheat master/code use, far-edge terrain confirmation, saved heights and resume.
- Real IndexedDB stress: ten fragmented full-size checkpoints, collectively
  larger than the typical localStorage budget, persisted and restored after
  reload. The standalone result report records exact transport sizes.
- Offline cached launch and automatic resume passed. Detail renderer visit
  counts are asserted below 1,000, with no full-world-resolution canvas.
- Screenshots inspected; tested layouts had no horizontal overflow or unhandled
  browser exceptions. The full browser report is in `release/browser/results.json`.
- Harness corrections: scoped the Save selector inside the active modal and
  enabled touch in its separate persistence context. No failed browser run was
  counted as passing. UI fixes during construction included initial Continue
  availability, modal heading attributes, pause overlay, pointer pan class,
  preserved terrain cursor and safe status updates.
- `git diff --check`: PASS. No separate linter is configured. GitLab CI,
  Android SDK/APK/build/device, TalkBack/Switch Access, sustained performance,
  battery/thermal/memory profiling: NOT RUN.

## Next execution

Read this log and README first; continue this rebuild rather than restarting it.
Inspect current Git status and verify all executable checks before accepting new
changes. Keep commits separate and preserve failed-test evidence.

First restore authorized GitLab access, inspect the real repository/AGENTS and
existing files, then import the staged commits onto a branch based on its actual
main. Resolve add/add or other conflicts without discarding owner work. Do not
blindly push unrelated history, force-push, or claim a merge request exists.

Next game milestones are height-dependent water/navigation, the specifically
defined creeper integration, Android packaging/lifecycle with current official
toolchain evidence, and physical-device/assistive-technology validation. Long
campaign balance and storage fault/lifecycle tests need broader coverage.

The remote file and authenticated project state remain unavailable, so no claim
is made that GitLab contains this source yet. Local commits and recovery artifacts
are the concrete handoff until authentication is available.

## Committed baseline and build safeguards

`2823f8e` is the first verified fresh-game commit. Following that checkpoint,
the build's source-directory preflight was tightened so a symlink cannot export
external assets. Three build regressions verify deterministic integrity output
and binary preservation, rejection of unrelated existing releases, and rejection
of symlinked asset directories. The combined suite now has **44 passing tests**.

`npm run validate` passes on the final source, with 13 static files totaling
126,037 bytes before the generated integrity manifest. No generated output is
tracked. Recovery packaging must clone the final Git bundle in a fresh directory,
compare its commit/tree and binary assets, run `git fsck --full`, and execute the
offline install/validation commands there. The exported manifest/report records
the final commit and actual recovery results.

## Supplementary continuation: lifecycle preservation

Starting checkpoint: clean `17586dcb23ab12692232d13fdf65d01ec888179d` on
`rebuild/slimewar`, established from Git status/history, README and this log.
Work is isolated on `native/android` in `/workspace/rebuilds/slimewar-android`.
The source is still locally staged for GitLab, rather than a clone of its unseen
authenticated contents. No recurring automation configuration was changed.

Active build and combat checkpoints now both restore paused. Browser background,
page exit and native pause hooks freeze simulation and audio, clear the frame
delta, write a synchronous recovery snapshot and request a durable checkpoint.
Native Back opens the main menu and saves. A retained host pause flag handles
events arriving during asynchronous storage initialization. The packaged asset
origin does not register a service worker, so an old worker cannot retain an old
APK's assets. Normal browser offline support remains enabled.

Acceptance: all 44 existing automated tests and static build pass. Chromium
acceptance covers all three prior sizes, ten full fragmented IndexedDB slots,
offline recovery, and the simulated packaged-origin pause/back contract. These
are JavaScript/browser tests, not Android Activity or physical-device evidence.
The strengthened delayed-startup check passed after clearing the old emergency
record: the early pause creates a new synchronous recovery record once storage
initialization completes. Native packaging and actual build evidence follow.

## Supplementary continuation: Android debug package

The next coherent milestone was the required Android package. Added a Java
Activity with AndroidX WebViewAssetLoader, an offline bundled origin, no Android
permissions, guarded navigation/subresources, no privileged JavaScript bridge,
rotation/insets/font-scale handling and provider/renderer failure screens.
Android 10/API 29 and WebView 99+ are required. Native pause retains a document
flag before dispatching its event, completing the startup contract above.

Toolchain: actual complete JDK 21.0.12.1, Gradle 8.13, AGP 8.13.2, SDK platform
36 revision 2, build tools 35.0.0 and AndroidX WebKit 1.18.0. Official SDK CLI
revision 22.0, Gradle distribution and wrapper JAR checksums were verified.
The matching official Debian JDK tools completed the executor's existing JRE;
the final complete user-owned JDK is `/workspace/toolchains/jdk-21`. SDK/tool
caches stay outside Git. The checksum-pinned setup script also successfully
installed the requested SDK packages in a separate fresh directory. Dependency
locks and Gradle verification hashes are tracked, alongside runtime licenses.

Executed validation:

- `npm run validate`: PASS, 44 existing tests, syntax and static build.
- `npm run test:android-tools`: PASS, three archive trust-boundary tests.
- `npm run test:browser`: PASS, Chromium 155.0.8059.79, all three viewports,
  packaged-origin host-event contract including delayed startup, ten full-size
  IndexedDB slots and normal browser offline resume.
- `npm run android:build`: PASS, then final wrapper build with `--write-locks`
  also PASS; three JVM URL-policy tests, `assembleDebug`, and `lintDebug`.
  Lint: zero errors, three reviewed warnings. No blanket suppression/baseline.
- APK inspection: 3,330,819 bytes, signature v2 verifies, all 13 game files and
  integrity manifest match the built site; four license assets match source.
  Zero declared permissions, min API 29, target API 36. SHA-256:
  `1bc3812c058b9362e12876414106258e1c403e48cae0da4485bd9701ef470a30`.
- `git diff --check`: PASS. GitLab CI, Android installation, device lifecycle,
  TalkBack/Switch Access, sustained performance and release/store validation:
  NOT RUN. ADB attempted to create its real-home directory on a read-only mount;
  no device enumeration was obtained. Do not interpret this as no connected
  devices. No filesystem/network control was bypassed.

Failures retained in the external evidence logs: incomplete JDK resolution;
Gradle pre-creating `release/site` triggered the web builder's ownership guard;
legacy Back lint warning; wrapper bootstrap proxy-option ordering. Corrected
each cause: complete JDK, let the atomic builder own its output, scope a documented
legacy-method lint exception while keeping modern callbacks, and put bootstrap
JVM/proxy properties before project arguments. The passing final APK includes
these changes. A temporary executor outage and an aborted subagent browser
attempt were not counted as successful checks; root's actual browser runs passed.

The source remains staged locally: GitLab authenticated contents/main and remote
write access are unavailable; no push, merge request or GitLab CI run is claimed.
Commit this coherent Android increment, fast-forward the clean canonical local
candidate only if no newer work exists, and export a verified recovery bundle
plus source/site/APK artifacts. Preserve the prior delivery and old GitHub work.

Next continuation: read this log, verify the exported checkpoint and current
GitLab authentication, then inspect the actual remote before importing onto its
real main. For Android acceptance, install the debug APK on an authorized device
or usable emulator and test offline launch, rotation, background/foreground,
process-death recovery, ten slots, updates and assistive technology. The remaining
height-dependent water/creeper subsystem and campaign balance are still pending.
Recurring automation frequency, timezone, enabled state and scheduling
configuration were not changed in this supplementary execution.

## Continuation 2026-11-08: keyboard controls

Starting state was clean a6efd2c8098c45687929717d7cb94059d0cef8c7, verified from
Git, README, journal and the prior recovery manifest. Work is isolated on
`gameplay/terrain-water` in `/workspace/rebuilds/slimewar-terrain`. Baseline
`npm run validate` (44 tests/build) and three Android archive tests passed.

Fixed global game shortcuts cancelling Space activation on focused buttons and
summary controls. Editable fields retain their keys; native Space/Enter work;
number/menu/game shortcuts remain available outside editing fields. W3C's current
APG button pattern was consulted (Space and Enter activate buttons). Chromium
regressions pass for tower cards, Pause/Resume, summary, inputs, canvas shortcuts
and menu navigation, alongside all prior viewports, offline/IndexedDB and native
lifecycle checks. TalkBack/device acceptance remains NOT RUN.

## Continuation 2026-11-08: safe effects recovery

A saved events array containing null passed validation and crashed the first
render after automatic recovery. Added one validated recovery boundary which
clears transient events for IndexedDB, emergency and manual loads, preserving
simulation data and the original input. Three restore tests pass, including the
new malformed-effects regression. Real Chromium recovery with such an autosave
resumes and pauses normally without exceptions. The keyboard fix is 1395e59;
this correction is committed independently.

## Continuation 2026-11-08: terrain-aware soldiers

Added navigation.js and connected it to soldier movement: orthogonal grass
edges support a configurable maximum 10-unit ascent/descent. This is an explicit
initial navigation tuning choice, not a change to terrain price or bounds.
Cliffs, water and rock block routes; mid-edge edits trigger a continuous retreat
at the existing 1.85 speed before rerouting. No positions teleport, new saved
fields or soldier health/timing changes. Cursor descriptions report open paths.
Seven navigation tests and the 44 prior checks passed before Flood integration;
old waypoints and JSON restore are included. Navigation is included in offline
precache. Flood pressure integration is the next separate increment.

## Continuation 2026-11-08: reusable water test scene

Added an explicit-parameter 2D water subsystem with gravity, mass/density buoyancy,
partial submersion, relative-current drag, entry/exit events and swept boundary/
solid collisions. Fixed 120 Hz integration plus bounded microsteps preserves frame
subdivision and JSON recovery; invalid/over-budget requests fail atomically.
Seven targeted tests pass. A separate, paused `water-lab.html` development scene
exercises the real module with keyboard/touch controls and readable measurements.
It is exported/cached by the build and responds to native pause/back events.

Real Chromium tests pass for floating, sinking, currents, bounds, invalid inputs
and suspension, with a 390 × 844 screenshot and no overflow/errors. The initial
lab assertion used exact 1 equality for a computed 0.9999999999999993 fraction;
the assertion now uses a 1e-9 tolerance and the corrected run passes. The rectangle
is explicitly a sample body, not the campaign Flood. The actual Flood grid
physics is a separate following increment.

## Continuation 2026-11-08: Flood liquid-head gameplay and Android0.2.0

Owner steering explicitly replaces the former enemy name with Flood. The existing
recurring task prompt was updated for this terminology only (14 occurrences);
schedule, timezone, enabled state and task identity were verified unchanged. No
new schedule, scheduled execution or automatic continuation was created.

Added actual Flood grid physics in src/flood.js, wired into creation, source
generation, expansion, damage and recovery validation. Sparse JSON depths and
a persistent 1/30-second remainder preserve compact/legacy saves. Liquid volume
is independent of HP, moves by conservative cardinal head gradients, transfers
into funded new cells, and clears on defeat/LOWTIDE. Generation feeds the existing
500-point budget and the liquid source from one stream. Raised terrain now blocks
Flood entry/contact until overtopped, including the initial +100 home tile.
Frost/freeze, all health rules and terrain prices are retained. Initial 100-depth,
seed 10 and 200-depth-per 500-generated-points are explicit provisional tuning,
recorded in docs/FLOOD.md; long campaign balance remains pending.

An incremental expansion frontier avoids rescanning the entire world for every
seed; seeded choice parity against individual expansion calls is tested. A root
CPU benchmark used 20,000 flat cells, 5,000 saved points, 2 warmups and 5 samples, and
required both baseline/new versions to perform 10 spreads with matching RNG. At
10,000 occupied cells, mean tick(.1) dropped from 30.65 ms to 11.27 ms on this Linux
Node executor. At 5,000 cells: 35.75 ms to 6.86 ms; samples show substantial noise.
These component timings are not Android FPS/latency or sustained-device evidence.
The benchmark script/raw results are preserved with delivery evidence.

UI exposes source depth, tile-depth text and W depth labels in height view;
cursor text reports traversable soldier paths. Tutorial text explains the new
terrain interaction. A stale README statement denying the existing Android APK
was corrected; current readiness records keep device/legal release gates open.

Final validation: npm run validate PASS (76 Node tests, syntax and 18-file build);
three SDK archive tests PASS; eight Chromium scenarios PASS, covering three
viewports, native keyboard controls, water laboratory, malformed effects recovery,
packaged lifecycle and ten full IndexedDB saves/offline recovery. Screenshots
were inspected. npm run android:build PASS; three JVM tests pass and lint has
zero errors/three reviewed warnings. Android version is 0.2.0-debug, versionCode 2.

APK: 3,319,236 bytes, SHA-256
`d60b671c4ab9520cabb645543fd2da4c79f9637a728b94fc65e5a6031cee93d7`.
Signature v2 verifies and uses the same debug certificate as the prior APK. All
18 site files/integrity manifest and four license files match source; no keys or
Git data are bundled. Zero permissions, min API 29 and target API 36 verified.
Static payload is 159,275 bytes before integrity.json. No dependencies added;
JDK/SDK/Gradle were reused. Actual Android installation, update retention,
process-death recovery, TalkBack/Switch Access and hardware profiling remain
NOT RUN. The unchanged save schema/IDs/certificate support testing an update,
but do not establish that a device update was performed.

GitLab read was retried noninteractively and failed exit 128 because authenticated
Git access is unavailable. No remote push/MR/CI is claimed. Prior commits and
deliveries remain intact. The accepted fixes are 1395e59 (keyboard), 6e75040
(recovery), bfb29a6 (navigation), 4e11cf7 (water subsystem/scene), followed by this
Flood/Android increment. Preserve the committed branch in a full verified bundle
and advance the canonical local candidate only if it is still clean at a6efd2c.
Next: inspect authorized GitLab main when access exists, test 0.2.0 on an actual
Android device/emulator, exercise legacy-slot upgrades and assistive technology,
and run longer campaign/terrain balance and sustained performance sessions.

## Continuation: bounded effects under input bursts

Starting from clean 633d039e4e4c43bc7060cd33dd7b06d18e503522, isolated work uses
robustness/input in /workspace/rebuilds/slimewar-input. Baseline 76 Node checks,
static build and three SDK archive checks passed. The recurring schedule is not
part of this change.

Input bursts could previously accumulate unbounded effects before the next tick.
Central emission now applies the 300-effect budget to every command. Saturated
buffers are replaced atomically; terrain rollback preserves the original effect
array and entries on copy/write failure. Terrain effects retain a bounded summary
instead of duplicating every selected coordinate. Full quotes, committed history
and idempotent replay results remain unchanged.

Eight stress tests pass: 1,000 build/recycle pairs, 1,000 terrain replays, 10,000
seeded mixed commands with compact save recovery, and 1,000 edits of 256 tiles.
Exact spending, unique IDs, duplicate rejection and saturated-buffer rollback are
verified. All 76 prior Node checks also pass. No gameplay commands are dropped
when cosmetic effects exceed the display budget.

## Continuation: trustworthy asynchronous browser waits

Stress instrumentation found an acceptance-harness defect: this installed
Playwright runtime polls an asynchronous predicate's Promise as truthy rather
than polling its resolved condition. A writer's read confirmed the newest state,
while an early test read still saw the previous checkpoint. Added explicit async
polling with bounded deadlines, and replaced every asynchronous wait predicate
in the regression harness. Four tests verify false results, later success,
stalled evaluation and visible errors. The rapid-input browser suite then passes
all six scenarios with real IndexedDB and delayed acknowledgments. Earlier
assertions are retained; presentation checks will also follow the new RAF UI
contract during the controller integration below.

## Continuation: checkpoints primitive acceptance

Added src/checkpoints.js, its documented contract in docs/CHECKPOINTS.md and
15 passing targeted tests. This reusable component is independently tested;
the combined controller/browser acceptance is recorded in the integration entry
below. The primitive introduces no dependency or save-format replacement.

## Continuation: operations primitive acceptance

Added src/operations.js, its documented contract in docs/OPERATIONS.md and
7 passing targeted tests. This reusable component is independently tested;
the combined controller/browser acceptance is recorded in the integration entry
below. The primitive introduces no dependency or save-format replacement.

## Continuation: input primitive acceptance

Added src/input.js, its documented contract in docs/INPUT.md and
12 passing targeted tests. This reusable component is independently tested;
the combined controller/browser acceptance is recorded in the integration entry
below. The primitive introduces no dependency or save-format replacement.

## Continuation 2026-11-08: responsive controller and Android 0.3.0

Authority for continuity was the clean canonical local candidate at
633d039e4e4c43bc7060cd33dd7b06d18e503522, its Git history, README, readiness
register and this log. Remote main remains uninspected. Isolated branch
robustness/input preserved the prior candidate and deliveries during development.
No recurring automation, standing prompt, schedule or enabled state was changed;
this was one supplementary continuation.

Integrated the independently accepted input, checkpoints, operation-scope and
bounded-effects components into the game controller. Gameplay commands remain
synchronous; UI updates, pointer/wheel motion and preference writes are combined.
Stable keyed controls retain focus; large tile/node lists page 64 visible controls.
Cached terrain previews avoid rebuilding unchanged selections on income updates;
review and confirmation still validate full transactions. Costly held presses
cannot silently act on a newly selected target. Multi-contact, canceled and stale
pointer contexts are rejected without blocking subsequent fresh input.

Automatic saves retain one active write and one latest pending lazy capture,
using 75 ms quiet/500 ms maximum wait when the writer is available. Manual saves
capture current game/session metadata at activation, including speed while an
older autosave is outstanding. New run/menu epochs invalidate stale loads and
confirmations. Slot listing retains one active and one latest requested read.
An old completion's delayed clear cannot delete a new emergency checkpoint.
Simulation/render faults pause safely, preserve the last good checkpoint and
provide an explicit reload control. Feedback has bounded sound/announcement
rates. Contracts, acceptance and limitations are in docs/ROBUSTNESS.md.

Final acceptance on the integrated source: npm run validate PASS (122 Node tests,
syntax checks and 22-file static build); npm run test:android-tools PASS (3 Python
tests); test:input-browser PASS (11 Chromium scenarios); test:browser PASS (8
existing scenarios). The screenshot of recovered paused gameplay was inspected.
The 1,000-command browser burst applied every command with one capture; 10,000
pan moves retained their net displacement; 1,000 terrain confirmations charged
once for all 300 selected tiles. Delayed acknowledgments, failed writes, stale
loads, preferences and renderer fault recovery have real IndexedDB regressions.
The browser harness now waits for resolved asynchronous conditions and for RAF
presentation; prior assertions were preserved. These are executor functional
checks, not measured physical touch latency or a device throughput guarantee.
Final read-only review found a queued-wheel context race: wheel input could
survive a camera/run reset before the next frame. View-input cancellation now
clears its accumulated delta/anchor alongside pointer state. A same-task browser
regression verifies both reset and restart preserve their own cameras while
fresh wheel input remains usable. All suites and native build were rerun after
this correction; the final suite total is 19 browser scenarios.

npm run android:build PASS using the existing JDK21/SDK36/Gradle8.13 toolchains.
Three JVM tests pass; lint has zero errors and three existing reviewed warnings.
Android 0.3.0-debug, code3: 3,351,222 bytes, SHA-256
949377b74a1dee37dfd64f0b0fc33b58bb11a25128bb7e4c2df53adee40bc17d.
Signature v2 verifies with the same debug certificate as 0.2.0. All 22 web files,
integrity manifest and four license files match the build/source. Zero permissions,
API29 minimum/API36 target, no keys/Git data and ZIP integrity were verified.
Static payload is 192,771 bytes before integrity.json, up 33,496 bytes for the
new functional modules/controller. APK growth is 31,986 bytes. No dependency,
paid infrastructure or toolchain installation was added. Save schema and native
identity remain compatible, but an actual installed update has NOT been tested.

Read-only GitLab retry failed exit128: authenticated noninteractive Git access is
unavailable. No remote write, merge request or CI run is claimed. Physical-device
installation, lifecycle/process-death, rotation, TalkBack/Switch Access, sustained
memory/latency and long-campaign balance remain NOT RUN. Absolute last-frame save
durability cannot be guaranteed across arbitrary OS termination.

Completed independent checkpoints: c4cc6cb (effects), 4dbea0e (async browser waits),
ebefcc7 (checkpoint scheduler), e9d15aa (operation scopes), 1a82c2c (pointer state),
followed by this combined integration. Preserve the final source in a full Git
bundle and a fresh verified recovery clone; delivery evidence records its exact
commit/tree and archive hashes. Advance the canonical candidate only if still
clean at 633d039. Next continuation: inspect authorized GitLab main when access
exists, import without overwriting remote work, and perform Android 0.3.0 device
update/lifecycle/input/accessibility acceptance and sustained campaign profiling.

## Continuation 2026-11-08: preserve the first terminal combat outcome

Starting point: clean canonical candidate 46ef5d0c4cc8ca1465dc0bd50b1dfd18ea7b63f6,
verified from Git history, LATEST.json and the prior delivery/handoff. Baseline
122 Node checks, syntax/static build and three SDK archive tests pass. Work is
isolated on robustness/campaign in /workspace/rebuilds/slimewar-campaign; no
recurring automation or its configuration is part of this continuation.

A valid final-shot fixture reproduced a source victory being overwritten by
lethal home contact later in the same simulation step. Combat now stops at the
first terminal outcome: later splash, towers, upkeep, soldiers, Flood and contact
processing do not execute after a source win. Work before the winning hit keeps
its existing order. Four regression tests failed on the preceding source and
pass after the fix; all 26 engine tests, including normal defeat, pass. Combined
controller/browser/native acceptance is recorded in the final integration entry.

## Continuation: linear soldier-parent lookup

Sustained-input audit found every soldier scanning every tower on every step,
including dead/respawning slots. The step now builds one temporary tower-ID map
only when soldiers exist, using current object references and preserving the
first match if malformed duplicate IDs occur. No cache or save field is added.
Four semantic tests cover sparse/reordered IDs, mixed soldier lifecycle states,
current upgrades, sell/rebuild and duplicate first-match behavior. All four and
the 26 engine tests pass. scripts/benchmark-soldiers.mjs compares actual baseline
and candidate modules with full-state equality, source hashes and raw timings.

At 2,000 barracks/10,000 respawning soldiers, 5 warmups and 15 alternating paired
samples measured median tick(.1) 13.373 ms before versus 0.897 ms after; means
15.901 versus 1.044 ms. At 1,000 barracks/5,000 soldiers medians were 3.781 versus
0.727 ms. All four benchmark fixture states match exactly. This Linux Node test
isolates parent lookup with frozen Flood/invincibility; it does not establish
live-combat frame rate, Android latency or sustained hardware performance.

## Continuation: finite continuous-economy arithmetic

A 10,000-upgrade stress test exposed accepted node output becoming Infinity after
roughly 3,880 upgrades. An aggregate can also overflow while each node is finite.
Upgrade preflight now rejects only an unrepresentable proposed output/total before
changing node level or spending a credit; there is no gameplay node-level cap.
An independently reproduced extreme finite production stream overflowed the bank
within three simulated seconds. Earned resources now saturate at the platform's
finite Number.MAX_VALUE boundary, preserving JSON saves instead of emitting
Infinity. This is a numeric representation limit, not a balance change at ordinary
resource values; floating point precision at extreme magnitudes remains inherent.

Three targeted regressions first failed on preceding behavior and pass after the
correction, including compact save/reload and unchanged state/credits on rejection.
All 26 engine checks also pass. Final combined acceptance follows below.

## Continuation: recoverable campaign completion

A real Chromium baseline reproduction injected a one-time campaign-progress write
failure and observed the old result falsely claiming 'Your progress is saved',
with empty durable completion data and both recovery records removed. Completion
now journals the actual won snapshot before writing progress, changes in-memory
completion data only after a successful acknowledgment, and retains recovery if
that commit fails. Result text distinguishes saving, failed and saved states.
An explicit 'Retry saving progress' action is single-flight; reload of a won
checkpoint retries the missing commit without replaying the level. New runs and
loads are gated while a victory lacks durable campaign progress, including main
menu launches. Once progress is durable, old cleanup acknowledgments remain
fenced and cannot erase a newer run's emergency record. If every storage channel
fails, keep the game open and retry; no durable-retention claim is made.

Fourteen Chromium input/recovery scenarios pass, retaining all eleven existing
checks and adding explicit retry (100 activations submit one retry), reload
recovery, and finite extreme economy layout at 390×844. Main-menu replacement
while a win is pending is rejected. The UI uses scientific notation for very
large resource counters/income; ordinary counter formatting is preserved. The
phone-size screenshot was inspected. No save-schema or dependency change is
introduced. Combined regression/native acceptance is recorded below.

## Continuation 2026-11-08: Android 0.4.0 acceptance and handoff

Final integration passes npm run validate (133 Node tests, syntax, 22-file static
build), three Python SDK archive checks, 14 Chromium input/recovery scenarios and
8 existing browser scenarios. The real baseline failure and corrected pending-win
result were both recorded; the 390×844 pending-result and extreme-economy
screenshots were inspected. Tests retain real IndexedDB and prior rapid-input,
slot, camera, lifecycle, offline, terrain and fault regressions. No dependency was added; established game rules and save compatibility are preserved.

Android 0.4.0-debug/versionCode4 assembled using the existing JDK21/SDK36/Gradle8.13
cache. Three JVM tests pass; lint has zero errors and three existing reviewed
warnings. APK: 3,333,032 bytes, SHA-256
e9c54284f178774093ce736e98f39514581df13fc1e616eccaf1fa7afc4320da.
V2 signature verifies with the same debug certificate as 0.3.0. All 22 web assets,
integrity manifest and four license files match current source/build. API29
minimum/API36 target, zero permissions, no keys/Git data and ZIP CRC verified.
Static payload is 196,156 bytes before integrity.json (+3,385 bytes); this APK is
18,190 bytes smaller than the previous package. That size difference is an
observed package measurement, not a claim about Android runtime memory or FPS.

The final engine also passed actual baseline/candidate full-state parity in all
four portable soldier benchmark fixtures. Under concurrent executor load, the
2,000-barracks median was 14.675 ms versus 1.014 ms; mean 18.282 versus 4.087 ms,
with a 44.982 ms candidate outlier. Raw reports from both component and final
runs are preserved. They establish a narrow lookup improvement, not sustained
live-combat/device performance. Extreme arithmetic now stays finite, while
floating point precision at extreme magnitudes is still a representation limit.

GitLab was retried read-only and failed exit128 because authenticated Git access
is unavailable. Remote main remains uninspected: no push, merge request or CI run
is claimed. No recurring automation, enabled state, standing prompt, schedule,
timezone, extra trigger or additional scheduled execution was changed/created.
This remains one supplementary continuation from 46ef5d0.

Independent verified commits: 5e9e468 (terminal outcome), 8946dfc (soldier lookup),
c760e46 (finite economy), 9789d8e (recoverable completion), followed by the final
version/docs integration. Preserve the committed source in a full Git bundle,
record artifact hashes and verify a fresh recovery clone before updating LATEST.
Fast-forward the canonical local candidate only if still clean at 46ef5d0.

Next precise continuation: inspect actual authorized GitLab main/AGENTS before
importing this staged source; perform Android 0.4.0 device update/lifecycle/input,
process-death and accessibility acceptance; then longer live-combat/campaign
profiling and balance. These physical-device, TalkBack/Switch Access, long-session
and store/release gates remain NOT RUN. If all storage channels fail at victory,
the result can exist only in memory; keep the game open and retry. Arbitrary OS
termination can interrupt saves. See docs/CAMPAIGN.md and the delivery handoff.

## Expansion 2026-11-08: tactical rally navigation

User requested a major gameplay expansion within a 10 GB budget while keeping
the download lean. Continuity starts from clean b01f1ff8596fb4630ece1c3894710c298933b59d,
verified through canonical Git history, LATEST.json and the prior delivery.
Baseline 133 Node checks, syntax/static build and three Python SDK archive tests
pass. Work is isolated on gameplay/expansion in /workspace/rebuilds/slimewar-expansion.
The existing recurring schedule and standing automation are outside this change.

Added pure orthogonal rally routing within the barracks' four-tile patrol disk,
respecting grass, map bounds and the ten-unit step limit. Rally validation and
step lookup do not mutate state; invalid, reached and unreachable goals wait
safely. Existing Flood pursuit is unchanged. Five new rally tests and seven
navigation regressions pass. Engine/UI integration and end-to-end acceptance
follow in later entries. No asset download, dependency or storage padding added.

## Expansion: ten regions and one hundred campaign missions

Added original immutable mission profiles, names and tactical briefings across
First Meadow, Silverwater Crossings, Quarry Spine, Reedfen Pools, Sunken Causeway,
Glass Dunes, Rootmaze, Cinder Reach, Frost Basin and Last Grove. The first ten
missions preserve their exact original terrain/coordinates/RNG sampling. Ninety
later encounters rotate/relocate across the existing 200×100 map, with authored
canals, seams, pools, causeways, crescents, groves, rifts, basins and citadel gates.
All starting elevations remain zero except the single +100 home tile; health,
objective durations, resource rules and Flood escalation are unchanged.

Five content tests pass: 100 unique profiles, exact first-region parity, all-map
source/neutral accessibility without crossing the raised home, deterministic
layout variety and immutable/validated data. Procedural palettes require no new
textures or downloads. Legacy saves remain authoritative and are never rebuilt
from these profiles. Engine integration and browser acceptance follow below.

## Expansion: regional rendering and tactical symbols

Added original procedural symbols for the Storm coil, Mender station and Signal
spire, static selected combat/support ranges, relay offline state, chain/repair
cues, and barracks patrol/rally markers in detail and overview. Saved regional
metadata selects terrain palettes; absent legacy metadata keeps original art.
All cues respect reduced motion/disabled flashes and viewport culling. No texture,
font, video or audio download was introduced.

A mock-Canvas smoke check passed all ten region palettes, detail/overview, three
new symbols, range/rally markers, offline relay and three cue suppression modes,
without state mutation or nonfinite Canvas arguments. This component check is
not actual browser/device evidence; final browser screenshots follow below.

## Expansion: chain attacks, repairs, signals and tactical orders

Added three constructible, three-level defenses: Storm coil (220 points) chains
through 3/4/5 distinct nearby Flood cells with 65% damage per hop; Mender station
(200) repairs living nearby defenders for 0.4 points per actual HP and cannot
heal the home/self/dead units; Signal spire (170) consumes 12 points/sec for the
strongest local 1.15/1.25/1.35 attack-rate multiplier, without stacking. These
new balance values are provisional and explicit; existing tower/economy, health,
respawn, expansion and capture-time rules remain unchanged. Support indexing
uses shared spatial buckets; damaged recipients are indexed only when a repair
pulse is due, and existing no-support parent-lookup behavior is retained.

Added home/strongest/weakest/source targeting for four attack defenses and safe
barracks rally setters backed by the terrain graph. Priorities, rally and mission
metadata are optional in schema 1 saves; new regional generation applies only
when creating a new level. Sixteen new mechanics tests pass, including support
costs/health exclusions/nonstacking, chain win termination, target choices, rally,
upgrades, JSON recovery and all one hundred generated level invariants.

A genuine 0.4.0 save fixture was generated from b01f1ff's actual engine/transport
before advancing that checkout. Two tests prove exact preservation of its old
level42 layout, towers, soldiers, foundry charges, edits, speed and liquid/RNG:
a full-state hash after 0.3s also matches its original committed engine. The
84KB fixture is test-only and excluded from installed/static assets. Combined
validation passes all 161 Node tests; browser/native acceptance follows below.

## Expansion: atlas, field guide and tactical player controls

Integrated a ten-chapter atlas with one chapter's ten mission rows at a time,
locked/available/completed briefings, actual saved-position mission information,
ten defense cards/hotkeys 1–9/0, expanded Tutorial/Field guide, persistent targeting
and one-based rally controls. Existing completion gates, run/menu epochs, stable
controls, lazy saves and costly-action target capture remain in place. Diagnostics
copy nested points. Pressed-control hover colors now keep readable contrast.
New regional initial views fit home/source/neutral together with a margin; first
region and metadata-less legacy views preserve their established camera behavior.

All 28 real Chromium scenarios pass: the eight existing gameplay flows, fourteen
input/recovery stress flows and six expansion flows. New acceptance covers phone
and desktop atlas/guide, four rotated mobile encounters, 1,000 priority changes,
1,000 rally activations, invalid rally rejection, real manual save/load of all
three new defenses, authentic 0.4 recovery and bundled offline regional play.
Unpaused tactical symbols and phone encounters were visually inspected, alongside
the Field guide and recovery screens. Mock-Canvas checks remain separate evidence.

## Expansion 2026-11-08: Android 0.5.0 and verified delivery

The owner clarified the 10 GB request as a major gameplay expansion with a lean
download. The completed increment adds ten regions/100 named missions, three
new defenses, four target priorities, barracks rallies, atlas/briefings/Field guide,
regional art and phone framing. It preserves every prior required campaign,
economy, health, timer, terrain, pause/save and recovery rule. New defense balance
is provisional and documented in docs/EXPANSION.md for later tuning.

Final source acceptance passes npm run validate (161 Node tests, syntax and static
build), three Python SDK archive checks, six expansion Chromium scenarios, fourteen
input/recovery scenarios and eight existing browser scenarios. All 28 browser
flows passed on the final camera/CSS changes. Actual tactical/mobile screenshots
were inspected. The authentic old save's full next-step state matches 0.4.0.
The portable no-support soldier benchmark also preserves all four full fixture
states; at 10,000 respawning soldiers, medians were 0.978ms baseline/0.877ms new
on this Linux executor. These noisy timings do not establish device/live-combat
FPS or the performance of dense support networks.

Android 0.5.0-debug/versionCode5 builds with the existing JDK21/SDK36/Gradle8.13.
Three JVM tests pass; lint has zero errors and three existing reviewed warnings.
APK: 3,372,916 bytes, SHA-256
242c9b458d1357624161e3ae62fce596b86adf8209ca7950d5a037fa158b7578.
All 23 web assets/integrity and four license files match source/build; campaign.js
is included and the test fixture is excluded. Signature v2 uses the same debug
certificate as 0.4.0; API29/36, zero permissions, no keys/Git data and ZIP CRC pass.
Web payload: 237,353 bytes (+41,197); APK growth: 39,884 bytes. No new dependency,
SDK/toolchain installation or paid service was introduced. The development-only
old save fixture is minified losslessly and is not part of the installed game.

A workspace restart occurred after these gates. Once ready, Git status/history,
all source/build bytes, APK hash and result counts were checked again; the work
and evidence remained intact. Source stayed unchanged after successful gates.
GitLab read-only access still fails exit128 because usable authentication is
unavailable. No push/MR/CI, installed Android update or physical-device test is
claimed. No recurring schedule, standing prompt, enabled state, timezone, extra
trigger or automatic additional execution was changed/created.

Verified independent checkpoints: 6030d03 (rally), 8c08cd4 (regions), 5ce747e (art),
714d5e8 (mechanics/legacy), a37992d (player controls), followed by final version/docs.
Preserve the final source in a full Git bundle, compare a fresh clone and exported
bytes, and record hashes before updating LATEST. Advance the canonical checkout
only if still clean at b01f1ff8596fb4630ece1c3894710c298933b59d.

Next continuation: inspect authorized actual GitLab main/AGENTS before safe import;
perform Android 0.5.0 installation/update/rotation/process-death/touch/accessibility
acceptance; profile dense mixed support battles and play longer regional missions
to tune the new provisional stats while retaining existing rules and old-save
parity. These hardware, assistive-technology and long-balance gates remain NOT RUN.

## Expeditions 2026-11-09: catalogue and deterministic scoring

Owner again confirmed a major gameplay expansion within a 10 GB budget with a lean
download. Work starts from clean 30012b6e8197038582ab1c118cff4a398588a670, verified by
Git history, LATEST.json and the previous handoff. Baseline 161 Node checks, static
build and 3 Python SDK checks pass. Isolated branch gameplay/expeditions preserves
the canonical checkout while construction/verification proceeds. No recurring
schedule or standing automation change is part of this work.

Added 30 challenge contracts and 10 endless profiles across the existing regions,
plus a validated immutable custom-rule builder. Objectives, durations, pressure,
loadouts, seeds and medal rules are explicit. Ranked eligibility requires current
catalog rules and no cheat history/effects; custom runs are practice. Scoring is
finite, deterministic and local. Four catalogue/scoring tests pass, including all
40 presets, invalid custom choices, thresholds and JSON determinism. During
construction an endless-profile threshold validation mismatch was corrected;
all 40 profiles now create valid full worlds. Existing campaign rules are separate.

## Expeditions: optional survival simulation and legacy parity

Added createExpedition and explicit retirement, restricted loadout enforcement,
timed survival and endless objectives. Defeating a survival source schedules one
20-active-unfrozen-second reformation at 1000 HP; repeated splash on the dead source
does not reset that clock. Countdown, counters, seed and complete descriptor
persist in schema 1 saves. Source/neutral behavior and terminal-condition validation
are specific to expedition mode; campaign generation and progression are intact.

Eight new engine tests pass: all 40valid worlds, atomic loadout rejection/foundry
wards, precise survival time, source reformation/JSON continuity, freeze/practice,
repeated dead-source splash, retirement and malformed runtime rejection. Existing
0.4 save parity passes. Two new fingerprints executed with the actual 0.5.0 engine
prove creation, support repairs/signals, tactical orders, foundry/terrain state and
a resumed 0.3s step remain identical. No real installed-APK update is claimed.

## Expeditions: durable bounded local best records

Added a forty-key local-best record with strict finite result validation, immutable
input snapshots, medal/completion/score ordering and idempotent lower/equal retries.
IndexedDB merges use one readwrite transaction, protecting best records across
independent store instances. The localStorage fallback uses Web Locks when present;
without them, synchronous updates are safe within one window but cross-window
atomicity is not guaranteed. Corrupt records are reported and preserved rather
than silently replaced. Old save rows retain their format; survival snapshots add
optional expedition titles and support the new objective in the existing DB.

Six targeted storage tests pass for race/order/snapshot isolation, failure/retry,
corruption, rejected ineligible inputs and survival slots. Actual Chromium also
raced two independent IndexedDB stores through 20 derived results and retained the
strongest. Campaign progress was unchanged by every expedition browser flow.

## Expeditions: player controls and recoverable result completion

Integrated challenge/endless region lists, seeded custom objectives/pressure/
loadouts, local bests, medal summaries, source countdown markers and explicit
retirement/replay. Custom loadout labels have 48 CSS-pixel touch targets. Save rows
identify expedition titles. Native widgets remain stable and old campaign menu
rendering stays synchronous; pending results cannot be replaced by a new run.
Result and profile diagnostics are deep copies, including future saved metadata.

Eligible expedition wins AND losses/retirements journal their terminal snapshot
before atomic personal-best comparison, then clear recovery only after durability.
Failures show an explicit retry; recovered lost expedition snapshots also retry.
Practice/custom/cheated runs are unranked and never unlock campaign levels.
Eight real Chromium scenarios pass: mobile builder/reproducible seed/restricted
loadout,100 launch activations accepted once, survival pause/slot/reformation,
timed gold medal, endless retirement,100 retry clicks accepted once, terminal
reload recovery, independent-store record races and bundled offline recovery.
All 28 preceding browser scenarios also pass. Screenshots were inspected.

## Expeditions 2026-11-09: Android 0.6.0 acceptance and handoff

Final gameplay includes 30 contracts, 10 endless profiles, seeded custom loadouts,
pressure/objective/time controls, source reformation, medals/local personal bests,
explicit retirement/replay and recoverable eligible terminal results. All original
100-level campaign rules and 0.4/0.5 state parity are preserved. New challenge
pressure, durations, scoring and medal targets are provisional and documented.

Validation passes 181 Node tests plus syntax/static build and 3 Python SDK checks.
All 36 Chromium scenarios pass: 8 existing gameplay, 14 input/recovery, 6 regional tactics
and 8 new expedition cases. New cases cover 48px touch targets, 100launch/retry bursts,
survival pause/manualslot/countdown, medals without campaign unlocks, retirement,
failed record retry/reload, two-store atomic races and offline custom recovery.
Builder, result and reformation screenshots were inspected. After final diagnostic
copy refinement, syntax/new expedition/browser/native checks were repeated; the
unchanged legacy gameplay branches retain the earlier 28 scenario gate. The fresh
recovery clone will repeat all 181 Node checks on final committed source.

Android 0.6.0-debug/versionCode6 assembled with the existing JDK21/SDK36/Gradle8.13.
Three JVM tests pass; lint has zero errors and three existing reviewed warnings.
APK 3,391,161 bytes SHA-256
5b45ffe94fd2b14ec3e48ef09203c1ed12b36eb65f97c840641e04c3ed11e799.
All 24 web assets/integrity and 4 licenses match source/build; new module included,
no keys/Git/tests/fixtures/permissions, ZIP CRC valid. V2 debug certificate is the
same as 0.5.0; API29 minimum/36target unchanged. Web payload 276,132 bytes (+38,779);
APK growth 18,245 bytes. No new dependency, toolchain install or paid service added.

GitLab read-only access still fails exit128; usable authenticated remote access
is unavailable. No push/MR/CI or actual installed Android update/device acceptance
is claimed. Parallel helpers became unavailable during this increment; incomplete
pieces were completed locally and all gates were executed before delivery.
No recurring schedule, standing prompt, enabled state, timezone, extra trigger
or automatic additional execution was changed or created.

Verified checkpoints: 349cbe8(catalog),474c6f0(survival/legacy),0303576(atomicrecords),
b944e67(player/recovery), followed by final version/docs. Preserve full committed
history/artifact hashes, verify a fresh bundle clone, then update LATEST. Advance
canonical only if clean at 30012b6e8197038582ab1c118cff4a398588a670.

Next: inspect authorized actual GitLab main/AGENTS before safe import; exercise
Android 0.6.0 install/update/process-death/rotation/input/accessibility; play longer
contracts and endless sessions; profile mixed support/pressure loads. Keep saved
rule IDs/version and record comparability stable during tuning. LocalStorage
without Web Locks has a cross-window atomicity limitation; primary IndexedDB
transaction races are verified. Hardware, assistive-technology and long-balance
gates remain NOT RUN. Arbitrary OS termination/all-channel storage failure can
lose unsaved state; keep pending eligible results open and retry.

## Record recovery 2026-11-09: supplementary continuation from 0.6.0

Starting authority: clean canonical rebuild/slimewar at
`d490c78fd19f0f976aed33a901eaf69cea4b850a`, LATEST.json, its verified delivery,
Git history and this log. Work used isolated branch fix/record-vault. Actual GitLab
main remains uninspected; no credentials/outbound identity are configured in this
runtime. No remote write, cloud provisioning or scheduler action was performed.

A reproduced defect rejected an entire best table when one entry was malformed.
That safely preserved data but left an eligible terminal result unable to commit,
blocking further launches/loads. Acceptance: explicit preview/repair salvages valid
entries, retains original data atomically, rejects stale previews, preserves all
other records and allows the original result to save normally afterward.

Implemented an Options/Expeditions/result recovery page with bounded inspection,
read-only/copy originals, explicit repair confirmation and one same-key archive.
IndexedDB or Web-Locked localStorage commits archive and repaired bests together;
unsupported versions/data/storage safely refuse. Later scores preserve the archive.
Removal requires a separate preview/confirmation and rejects intervening scores.
Record warnings now reflect the current read instead of a resolved historical
failure. Best cards show/replay the stored seed through the existing pending-result
gate using current catalog rules. Game saves/schema, campaign, economy, combat,
progression, manual slots and checkpoint semantics remain intact.

Validation: 198 Node tests, 3 Python SDK checks and 3 JVM policy tests pass.
All 36 existing Chromium scenarios pass; six new cases exercise corrupt terminal
recovery, 100-click confirmation/replay bursts, exact original preservation,
transaction abort/retry, second-tab stale removal, future-version refusal and
bundled offline repair/reload. Additional final mobile assertions check overflow
and disappearance of the resolved record warning. Screenshots are inspected.
See delivery logs for final rerun results and fresh recovery-clone verification.

Android 0.6.1-debug/versionCode7 assembles; lint has 0 errors/3 existing reviewed
warnings. APK: 3,365,101 bytes, SHA-256
57f0dffba96cf5d6a1d6acf0ffdbe1d368d2e8b89fc5dfd26bb08c8dcdcce48d.
V2 signature and certificate match 0.6.0. All 24 web files (290,045 bytes before
integrity) and four licenses match source/build/APK. API29/36 and zero permissions
remain; no key/Git/test fixture is packaged. No runtime dependencies were added.
The 13,913-byte web increase funds functional recovery/replay, keeping the owner's
10 GB budget lean. The smaller APK is a measured packaging result, not a claimed
source optimization. Existing JDK21/SDK36/Gradle8.13 were reused.

Preserve source commits, bundle/source/playable exports and report hashes. Advance
canonical only while clean at the stated starting commit and update LATEST only
if it still names that checkpoint. The delivery verifies offline install/tests/
static build from a fresh bundle clone and exact exported source/playable bytes.
No installed-device, assistive-technology, GitLab push/MR/CI or long-balance result
is claimed. Browser fixtures accelerate terminal states, not human playthroughs.

Next continuation: inspect actual authorized GitLab main/AGENTS before importing;
install/update Android 0.6.1 over 0.6.0 and verify ten-slot/archive retention,
clipboard fallback, rotation/background/process death, sustained touch and
TalkBack/Switch Access. Continue longer contracts/endless runs and mixed-support
profiling without changing ranked rule IDs or score comparability silently.
Repaired version-2 best tables are not readable in 0.6.0 while their archive exists;
copy and explicitly remove the archive before downgrading. Unsupported future
formats remain read-only. All-channel storage failure can still lose unsaved work.

No recurring schedule, enabled state, timezone, standing prompt, extra trigger or
automatic additional execution was changed/created. This is one supplementary run.

## Defense roster and safe timer clocks — 2026-11-09, Android 0.7.0

Resumed clean canonical rebuild/slimewar at
`173c095fb2fd9c885d90abce8c743c44d1c0815e` (0.6.1), established from Git history,
LATEST.json, the previous verified delivery and this log. Work used isolated
branch gameplay/field-intelligence. A workspace restart preserved the baseline;
missing in-progress components were verified absent before implementing them.
The baseline passed 198 Node and three Python tests. A fresh read-only GitLab
probe failed128 requiring authentication; actual remote main remains uninspected.

Fixed a concrete imported-save hang: finite elapsed/nextGrowthAt values could
request billions of growth iterations or prevent +=15 from progressing; huge
waveTime could similarly make subtraction stall. Restore and direct tick now
reject nonprogressing clocks/counters and >3,600s imported backlog before mutation.
The existing loops and numerical arithmetic remain unchanged. Seven regressions
include bounded child-process execution, unchanged state on rejection, supported
catch-up, long endless clock recovery and one-hour ticking. Genuine 0.4/0.5 state
fingerprints remain identical. Browser rejection preserves the malformed auto
record until an explicit valid manual load, rather than silently replacing it.

Added a paused Defense roster from Commands/main menu: damage/supply filters,
name/type/ID/coordinate search, position/health/name ordering, 64-row pages and
one latest filter/page render per animation frame. Supply reports show income,
full fixed demand, net before repairs and next escalation. Five-soldier groups
show deployment/respawn timers and rally/patrol status. Inspect selects/focuses
that defender without resuming, spending or changing battle fields. Menu/run
ownership and cancellation protect stale controls. Reports are independent copied
O(defenses+soldiers) snapshots; overflowing imported income is explicitly reported
as a lower bound without changing simulation. No gameplay rules were replaced.

Independent source checkpoints: 455544f (report/filter module, 13 tests),
fe4a839 (timer guards, 7 tests), followed by UI/harness and version documentation.
Acceptance: 218 Node tests, 3 Python archive checks, 3 JVM policy tests; all 48
Chromium scenarios pass (prior42 + roster6). New cases cover actual IndexedDB,
mobile totals/squad timers, battle-state digest preservation, 2,000 defenders with
64 maximum rows, 1,000 filter events ->1 flush, pager bursts/native focus, stale
controls across a new run, corrupt timer/manual recovery, filters and offline
repair/reload. Screenshots were inspected; these are accelerated fixtures and
browser tests, not hardware performance or full human playthroughs.

0.7.0-debug/versionCode8 APK assembles: 3,370,490 bytes, SHA-256
bbb9f90db436b28bd12bd548d701b2ee0886ccd8b2918bb93abe5c0ec8a8dc24.
V2 signature/certificate match0.6.1; all25 web assets/integrity and4 licenses match
source/build/APK. Lint0errors/3existingreviewedwarnings. API29/36 and zero
permissions persist; no keys/Git/tests/fixtures packaged. Web303,826bytes before
integrity (+13,781); APK+5,389bytes. No runtime dependency, toolchain installation,
paid infrastructure, downloaded art or arbitrary storage filler was added.

Guarded delivery must advance canonical only if clean at the stated start,
export committed source/site/Git bundle, verify a fresh clone with offline npmci,
all218Node+3Python checks/staticbuild/Androiddoctor, compare every source/site
file and record artifact hashes. Update LATEST only if it still names the expected
prior checkpoint. The final delivery report records actual recovery results.

Next: inspect authorized actual GitLab main/AGENTS before branch import; install
0.7.0 over0.6.1 and verify manual slots/archive retention, roster navigation,
background/process death, rotation, sustained touch and TalkBack/Switch Access.
Longer contract/endless play, dense-support profiling and balance remain gates;
preserve ranked rule IDs/scoring comparability and old checkpoints. The timer
fix protects specific catch-up loops, not every possible malformed state. Record
v2 archive downgrade restrictions from0.6.1 remain. All-channel storage failure
can still lose unsaved work. Physical device, assistive technology and GitLab
push/MR/CI remain NOT RUN. No recurring schedule, enabled state, timezone,
standing prompt, execution conditions or extra trigger/execution was changed.


## Optional construction planning — 0.8.0, completed 2026-11-15

Started from clean canonical rebuild/slimewar at
29d0a50f205ac9529201e33f646ee504d1826f60 (0.7.0), verified through Git history,
LATEST.json, previous delivery and project records. Isolated gameplay/build-planning
preserves canonical work. Work begun November10 resumed November15 after a
workspace restart; existing commits/edits and completed checks were preserved.
Baseline:218Node+3Python tests, syntax/staticbuild PASS. Fresh GitLab read-only
probe failed128 for missing authentication; actual main remains uninspected.

Independent verified components:5f539da safe unique IDs/fresh allocation counters;
430f5a5 static ghosts/ranges/text-glyph markers;97e65bd authoritative pure quotes.
ID capacity is reserved before bank/credits/charges/events change, including all
five barracks soldier IDs. Exhausted representable saves remain valid; unsafe,
nonfresh or duplicate identities reject on restore. Sparse/partial older squads
remain supported. Genuine0.4/0.5 fingerprints pass without arithmetic changes.

Optional Preview before building retains one latest tile. It shows cost/health/
role range and a static valid/blocked marker; preview spends/reserves nothing.
Paused planning is read-only; confirmation resumes only on explicit user action
and rechecks current state. Success consumes the plan. Default one-tap building
is preserved. Preference persists, while proposals clear on type/mode/menu/
lifecycle/run/cancel boundaries and never enter any game-save transport.

Review exposed and reproduced held-Space retargeting: a release could build a
proposal selected after the keydown. Keyboard context now joins pointer context,
repeat suppression, stale release/click checks and modifier/blur cleanup; fresh
native and detail-zero activations remain functional. Before/after reproduction
logs and a permanent browser regression document this verified fix. A save-slot
locator and a region test that counted unrelated timed saves during slow CDP
waits were corrected. The stronger isolated burst check reports1000requests,
999coalesced,0captures during the task, max1active/max1pending.

Acceptance:242Node+3Python+3JVM checks (248), syntax/staticbuild and57Chromium
scenarios PASS: prior48 plus9planning. New cases cover100confirm/1build,
100taps/1proposal, blocked/unaffordable quotes, held mouse/Space replacement,
modified release/fresh activation, paused/native keyboard, reset/save/preference
boundaries, quick-build compatibility and offline reload. Planning/input cases
were checked after keyboard refinement; the region suite reran after measurement
repair. Mobile preview screenshots were inspected. These are accelerated/browser
fixtures, not human playthroughs, hardware FPS or assistive-device certification.

Android0.8.0-debug/versionCode9 assembled and audited. APK 3,408,647bytes,
SHA256 751822dc9382688219d8a1da83d904760831318a12f52ea3d1692292952f4354.
All25web assets/integrity and4licenses match source/build/APK; V2signature and
certificate match0.7.0. API29/36, zero permissions and no packaged keys/Git/tests/
fixtures. Lint0errors/3existingreviewedwarnings. Web 314,115bytes before
integrity (+10,289); APK+38,157bytes measured. Existing toolchains reused; no new
runtime dependency, native bridge, art download, paid resource or filler added.

Delivery must retain committed history/source/site/bundle, advance canonical by
clean expected-head fast-forward only, verify fresh-clone offline npmci/all242Node
+3Python/staticbuild/Androiddoctor and byte-compare all exports before LATEST.
The delivery report records actual recovery results and per-file hashes.

Next: inspect authenticated actual GitLab main/AGENTS before safe branch import;
install0.8.0 over0.7.0 and check slots/archive/preferences, physical pointer/
keyboard confirmation, lifecycle/process death, rotation, sustained armies and
TalkBack/Switch Access. Continue longer contracts/endless and dense support
profiling, preserving ranked IDs/scoring comparability. Existing archive downgrade
and all-channel-storage limitations remain. ID safeguards are not a complete
adversarial-save audit. Physical/assistive tests, remote push/MR/CI remain NOT RUN.
No recurring schedule, enabled state, timezone, standing instructions, persistent
trigger or additional automatic execution was modified/created.


## Portable checkpoints — 0.9.0, 2026-11-15

Started from clean canonical rebuild/slimewar at
`aa8aef579a419bc399ea990fe73d0d6bb274d139` (0.8.0), established from Git history,
LATEST.json, its verified delivery and project records. Work used isolated
`gameplay/portable-saves`; baseline passed 242 Node and three Python checks plus
syntax/static build. A fresh GitLab read-only probe failed 128 for authentication;
actual main and its instructions remain uninspected. No remote write occurred.

Added Backup & restore for one portable run: current-run or manual-slot export,
complete-code copy/manual selection fallback, validated preview and explicit
paused adoption through the existing pending-result guard. Current battle fields
and unrelated local profile/slots are preserved during export/preview. Input edits
invalidate previews; exact-code and menu/run guards reject stale confirmations.
Slot-source revisions discard stale async reads. Async button ownership coalesces
bursts; unchanged valid code reuses its preview. Native Space and announcement
preferences work in the new controls. No privileged file bridge was introduced.

Codes carry the existing compact transport in a versioned CRC32 envelope.
CRC32 detects accidental damage, not authenticity. One-run codes omit external
campaign history/preferences/bests/archives/slots and transient effects. Unknown,
unsafe, duplicate-key, nonfinite, corrupt, oversized or deep data is refused
without adoption. The optional 8 MiB / 500,000-value / 64-depth boundary is explicit;
very dense valid armies can continue using unchanged local slots. The measured
2,000-barracks/10,000-soldier case fits; the maximal stationary army exceeded
22 MiB before wrapping. No all-state or installed-clipboard claim is made.

Fixed missing defeat-counter validation: accepted missing kills/cleared became
NaN after a defeat and poisoned a checkpoint. Restore and direct tick/purge now
check nonnegative safe counters; node-credit operations refuse bad counters
before mutation. Valid totals saturate without decreasing history or awarding
credits repeatedly at the ceiling. Normal arithmetic and genuine 0.4/0.5
fingerprints remain unchanged. Component commits: cae90c6, c8f66c3, 366c45c.

A pre-existing input harness used a fixed 500 ms load delay, which could finish
before the test closed its menu on a busy executor. An explicit release gate now
forces actual overlap with a newer run. Its burst measurement now observes the
synchronous task separately from periodic autosaves/UI frames, while retaining
exact command totals, durable bank value and strict queue bounds. Diagnostic
failure logs are preserved. These are verification fixes, not weakened gates.

Acceptance: 266 Node, three Python SDK checks, three JVM policy checks (272 total),
syntax/static build and all 65 Chromium scenarios PASS. The prior 57 regressions
remain, plus eight portable cases: isolated-context battle transfer, manual-slot
export, malformed/future/unsafe/oversized rejection, stale input/control rejection,
100-activation coalescing, clipboard fallback/native keyboard, pending-result
protection and offline expedition reload. Real IndexedDB and battle digests are
used; normal checkpoint/session/cosmetic metadata is excluded from preservation
comparisons. Input tests reran after deterministic gate/measurement fixes.
Mobile preview screenshots were inspected. Physical/assistive testing is not claimed.

Android 0.9.0-debug/versionCode10 assembled and audited: 3,380,099 bytes,
SHA-256 `9db4d2210bd92a05d19921e4cd2a798ca30b388d3deb74eba91fb040a5fb0a5a`. All 26 web files/integrity and four licenses match
source/build/APK; V2 certificate matches 0.8.0. API29/36, zero permissions and no
packaged keys/Git/tests/fixtures persist. Lint: zero errors, three existing reviewed
warnings. Web 332,273 bytes before integrity (+18,158); measured APK change
−28,548 bytes is a packaging result, not a claimed deliberate optimization.
No runtime dependency, downloaded art, toolchain install or paid resource was added.

Delivery must fast-forward only a clean canonical at the expected starting head,
preserve source/site/history exports, verify a fresh clone with offline npm ci,
all 266 Node + three Python checks, static build/Android doctor, compare every
exported file, then update LATEST only if it still names the expected checkpoint.
Final recovery results and artifact hashes are recorded in the delivery report.

Next: inspect authenticated actual GitLab main/AGENTS before safe branch import;
install 0.9.0 over 0.8.0 and verify slots/archive/preferences, clipboard/code-size
handling, physical input, process death/rotation and TalkBack/Switch Access.
Consider explicit full-profile migration separately from one-run codes. Continue
longer contract/endless and dense-support profiling while preserving ranked IDs
and score comparability. Broader adversarial-state validation remains a gate;
existing storage-failure/archive-downgrade limitations remain. No push/MR/CI,
physical-device or assistive-technology acceptance was executed. No recurring
schedule, timezone, enabled state, standing prompt, trigger or extra execution
was modified/created.


## Demand-based Canvas and generation safety — 0.9.1, 2026-11-15

Started from clean canonical rebuild/slimewar at
`b67e3c3b4a6e5c06982511e6276b0c0964b4429d` (0.9.0), established through Git
history/status, LATEST.json, its verified delivery and project records. Baseline
266 Node + three Python tests, syntax and static build passed. Work used isolated
`performance/idle-rendering`; previous trees and deliveries remain intact. A fresh
read-only GitLab probe returned 128 for missing authentication. Actual remote main
and its instructions remain uninspected; no remote write occurred.

Settled paused/build/menu scenes now reuse their Canvas image while retaining the
RAF input pump. One dirty flag and a fixed semantic signature cover world actions,
camera, hover/selection, terrain delta, visual settings, geometry, run identity
and primitive build-plan fields. Choosing whether to paint requires no world scan.
UI-derived visuals are prepared before drawing, and the signature is committed
only after successful drawing/resize. Live effects receive one final clearing
paint. Active waves retain continuous paints and the 200 ms HUD cadence; explicit
UI and independent visible-frame five-second saves remain. Hidden callbacks skip
input/simulation/UI/painting; lifecycle emergency/urgent saves persist. Return
refreshes without a clock jump. The RAF pump remains; zero idle CPU is not claimed.

Tracked overview rasters reuse unchanged terrain during camera/hover paints.
Successful world actions/cheats advance revision and refresh immediately. Active
simulation retains the 100 ms raster cadence; a stopped wave refreshes its final
elapsed snapshot. Context restoration invalidates. Direct callers without a
revision retain the older cadence. Tests cover failed paints/uploads, hidden
pending work and 10,000 invalidations coalesced into one pending paint.

Fixed a reproduced generation gap: `baseGeneration=-1` passed 0.9.0 validation;
a .1-second tick added .1 elapsed seconds and 10 resource points before water
stepping threw. The fix rejects malformed/negative/nonfinite coefficients and
exact-product overflow at restore or before tick mutation. It checks due/future
growth through supported horizons, including floating-point clock rounding.
Rejected direct ticks preserve the entire state. Earlier clock/counter diagnostics,
normal arithmetic, valid zero/extreme coefficients and genuine 0.4/0.5 full-state
fingerprints remain. This is a focused guard, not exhaustive arbitrary-world
safety. Component commits: 59c5292, 1348d6f, 7881b3e. See docs/IDLE-RENDERING.md.

Acceptance actually executed: 292 Node + three Python SDK + three JVM policy tests
(298 total), syntax/static build and all 73 Chromium scenarios PASS. The existing
65 regressions remain, plus eight idle cases with real IndexedDB and Canvas pixel
digests: settled scenes, active waves, paused navigation/selection/plans/terrain/
settings, overview cadence, effects/follow/reduced motion, hidden lifecycle and
visible return, 1,000 commands with strict save queue bounds, asynchronous menus/
portable export and durable renderer-fault recovery. A new harness selector matched
both roster buttons; scoping it to its dialog fixed the test. The first diagnostic
failure is retained. No product assertion was removed. Mobile screenshot inspected.

Before/after headless counts over 180 delivered main callbacks per fixture:
menu/paused/controlled-hidden scenes painted 180 times on 0.9.0 and zero times on
0.9.1, with zero automatic HUD renders on the latter. Hidden visibility is controlled
in-page, not physical backgrounding. Active fixture: 360 callbacks/360 paints,
30 HUD refreshes and advancing/persisted resources and time. Overview: 28 raster
builds in about 3.03 seconds, immediate build/LOWTIDE updates and final paused
snapshot. Effects: six effect frames and one clearing frame, then idle. Raw JSON
is retained. Hardware frame rate, CPU, latency and battery percentages are not claimed.

Android 0.9.1-debug/code11 assembled/audited: 3,382,465 bytes,
SHA256 `13699fec83f24e49f1898d036c557ea5a6682ea57256e568dcba08f0ffaad80a`.
All 27 web assets/integrity and four licenses match source/build/APK; V2 certificate
matches 0.9.0. API 29/36, zero permissions, ZIP CRC and no packaged keys/Git/tests
persist. Lint: zero errors, three existing reviewed warnings. The initial sandbox
blocked usable-IP lookup; the same build passed with sandboxed network access.
Web: 337,754 bytes before integrity (+5,481); measured APK growth: 2,366 bytes.
No runtime dependency, toolchain install, art download, paid resource or filler added.
Original campaign/economy/combat/save/score rules and prior refinements remain covered.

Delivery gates: guard the clean expected canonical head, fast-forward only, archive
committed source/static playable/history/APK, recover a fresh bundle clone, run
offline npm ci/validate (292 Node)/three Python/build/Android doctor, compare every
exported/recovered byte and Git fsck, then update LATEST only from expected 0.9.0.
Final delivery reports record actual recovery outcomes and per-file hashes.

Next: read LATEST and inspect authenticated actual GitLab main/AGENTS before safe
branch import. Install 0.9.1 over 0.9.0 to check slots/archive/preferences, physical
input/clipboard, rotation/process death and TalkBack/Switch Access. Measure device
idle CPU/battery and sustained rapid input; continue long contract/endless and dense
support profiling while preserving ranked IDs, score comparability, saves and world
revision invalidation. Broader adversarial-world/fluid-volume review, release signing/
AAB/store and full-profile migration remain separate work. Existing storage-failure/
archive-downgrade limits remain. Device/assistive/long-balance and GitLab push/MR/CI
NOT RUN. No recurring schedule, timezone, enabled state, standing prompt, execution
conditions, persistent trigger or automatic extra execution was modified/created.


## Guided practice and bounded live-soldier routing — 0.10.0, 2026-11-15

Started from clean canonical rebuild/slimewar at
`1c6c454b2f1a2d3c39aaa3cc394ec0e4a88213f8` (0.9.1), verified through Git
history/status, LATEST.json, its recoverable delivery and project records.
Baseline: 292 Node + three Python checks, syntax/static build PASS. Work used
isolated `gameplay/guided-practice`. An executor restart interrupted the unfinished
increment; its files/logs were preserved, source hashes rechecked and verification
completed before delivery. The prior sources and deliveries remain intact.
Fresh read-only GitLab probe: exit 128 for unavailable authentication. Actual main
and its repository instructions remain uninspected; no remote write occurred.

Tutorial previously offered twelve reference sections followed by ordinary play.
It now also offers five optional in-level goals: build a living defense, start
combat, observe five active seconds, position a friendly at the actual flag and
win the existing objective. The distinct tutorial badge replaces the incorrect
campaign label. The reference remains available. Guided navigation selects a normal
Sprout cannon/clear nearby tile, real controls or actual home/flag/source, with no
resource grant or automatic build. Paused exploration is supported. Native input,
lesson selection, hiding and transient UI choices remain optional.

The copied report derives observations from existing state in O(defenses + soldiers
+ nodes), without a tile scan, new save fields or action history. Valid older
capture holds and source-only tutorial checkpoints use their own stored objectives.
Won states do not fabricate earlier construction/time/presence; source victories
and ordinary 30-second capture remain existing win paths. Tutorial completion
still unlocks no campaign levels. Saves/load/portable state remain compatible.

Focus intents retain one latest request per frame, checked against run, lesson,
visibility, menu and fault state. Semantic transitions cancel obsolete requests;
ordinary layout refresh does not discard a valid queued lesson navigation.
Press intent includes lesson/visibility. Changed lesson text can shift the Canvas,
so bounds refresh after the UI changes. A browser regression compares actual hover
coordinates and wheel anchors, including lesson-change plus focus in one task.

Live co-located idle soldiers previously repeated identical BFS searches. A
256-entry FIFO cache now exists only for one synchronous soldier phase after tower
combat. Keys include every default patrol/rally query input; nulls are reusable and
points are copied. Every soldier hit invalidates before later routes. Eviction
admits later groups beyond the bound; nothing is saved or retained across steps.
Underlying BFS order, terrain/range rules, movement, health, attack/respawn clocks,
economy, scoring and objectives are unchanged. Commits: 06268cc, 52de67b, a5cd15b.

Actual baseline/candidate full-state parity was verified for 50/200/500 barracks,
four 120-tick idle/patrol/rally/mixed sequences and same-tick Flood clearing.
At 500 barracks / 2,500 living soldiers, route searches fell from 2,500 to 500;
actual indexed engine tile reads fell from 425,000 to 135,000 in an untimed Proxy
probe. Seven warmed CPU samples measured median .1-second ticks at 44.36ms before
and 13.25ms after in this executor. Timing excludes setup/cloning/probes and is
not a device frame-rate, battery or touch-latency claim. Source hashes, complete
fingerprints and samples remain in idle-soldiers.json. Existing genuine 0.4/0.5
continuation fingerprints are retained. See docs/SOLDIER-ROUTING.md.

Verification: 318 Node + three Python SDK + three JVM policy checks (324 total),
syntax/static build and all 81 Chromium scenarios PASS. Existing 73 regressions
remain, plus eight guided-practice cases: mobile real build, active income/pause,
paused native keyboard navigation and layout changes, normal capture/contest,
manual save/reload, legacy source tutorials, 100-focus/stale controls and bundled
offline guidance. Tests use real IndexedDB; no live mutable-state hook was added.
Mobile guided-practice screenshot inspected. See docs/GUIDED-PRACTICE.md.

Two harness issues were corrected and their first failure logs preserved. The new
wheel fixture must compare delivered MouseEvent coordinates after browser rounding,
rather than fractional constructor inputs. The existing terrain stress fixture
must wait for reviewed controls to become visible/enabled before its same-task
1,000-confirmation burst. Exact resource/terrain/revision/queue assertions remain;
the input suite passed after adding that readiness gate (010a1a9). Player-facing
copy was simplified while retaining the same report semantics (a709f0c).

Android 0.10.0-debug / code 12 assembled and audited: 3,388,726 bytes, SHA256
`22d12b39c18572bb362f44ac37c6af903ac3aaf6316916ec2c72d81e015e436f`. All 28 web assets/integrity and four licenses match source/build/APK;
V2 certificate matches 0.9.1; API29/36, zero permissions, ZIP CRC, and no packaged
keys/Git/tests persist. Lint: zero errors/three existing reviewed warnings. Final
build refreshed assets after copy edits. Web 353,654 bytes before integrity
(+15,900); measured APK growth 6,261 bytes. No runtime dependency, paid resource,
art download, toolchain install or filler was added.

Delivery gate: require clean expected canonical/work heads; fast-forward only;
archive committed source/static playable/history/APK; verify a fresh bundle clone
with offline npm ci, all 318 Node/three Python, static build, Android doctor, exact
export/recovered bytes and Git fsck. Verify all artifact hashes and advance LATEST
only from the expected 0.9.1 pointer. Final manifest records actual recovery outcomes.

Next: read LATEST and inspect authenticated actual GitLab main/AGENTS before safe
branch import. Install 0.10.0 over 0.9.1 to check slots/archive/preferences, tutorial
usability, physical input/clipboard, rotation/process death and TalkBack/Switch
Access. Profile dense moving/combat armies and sustained rapid input on hardware;
measure device CPU/battery before claiming device gains. Continue long contract/
endless balance while preserving ranked IDs, score comparability, saves and route
invalidation requirements. Broader adversarial-world validation, release signing/
AAB/store and full-profile migration remain separate work. Existing storage-failure
and archive-downgrade limits persist. Device/assistive/long-balance and GitLab push/
MR/CI remain NOT RUN. No recurring schedule, timezone, enabled state, standing prompt,
execution conditions, persistent trigger or automatic extra execution was changed.


## Battlefield inspection and safe mission navigation — 0.11.0, 2026-11-15

Started from clean canonical rebuild/slimewar at
`d75c244fa49e4a5d8944d265c3594bafc8a636d9` (0.10.0), established through Git
history/status, LATEST.json, its verified delivery and project/design records.
Baseline: 318 Node + three Python checks, syntax/static build PASS. Work used
isolated `gameplay/tactical-inspection`; prior source and deliveries remain intact.
A fresh read-only GitLab probe returned 128 for unavailable authentication. Actual
remote main and its repository instructions remain uninspected; no remote write.

Added Inspect tiles/I mode for touch and keyboard. Taps and Enter read terrain,
height, Flood health/depth/surface, actual node health, defender/soldier facts and
four directional soldier paths, including while paused. The overlay explicitly
allows inspection without resuming. Entering clears construction/edit/deployment
selections; choosing a defense or Pan returns to those established input modes.
Open paths describe terrain access, not safety from Flood damage. Details appear
below the map. Reading does not spend resources, alter units or advance timers.

Home base/Objective/Flood source controls focus actual saved nodes, including
regional, legacy and custom positions. Survival targets home; unavailable targets
remain disabled. One latest navigation request flushes per frame, with run/menu/
view intent guards and semantic cancellation. Tutorial and landmark navigation
cancel each other's older pending requests. Cursor descriptions refresh after
arrows, pointer hover, jumps, roster/tutorial focus and node navigation. Inspect,
Pan and selection hints refresh even when the cursor stays on the same tile.

Fixed a confirmed offscreen-build defect. A real 0.10.0 Chromium baseline navigated
to (199,99), restarted level 1 with home at (5,8), then pressed Enter. The retained
old cursor spent 70 points on a far cannon. New-run/restart/manual-load adoption
now clears the cursor, inspection mode/report and stale accessible text. The
fixed flow preserves all 100 starting points and builds nothing offscreen. The
baseline-only PASS means successful defect reproduction, not accepted behavior.
Raw baseline/fixed reports and source hashes are retained.

The pure report copies fixed-size facts and aggregates soldiers, with four path
rows and no map scan. Eighteen targeted tests passed: real water/terrain/route
semantics, actual objectives and overlapping/legacy nodes, invalid positions,
immutable copies and bounds. An interior 20,000-tile fixture reads nine indexed
cells; landmark lookup reads zero. A 10,000-unit fixture remains below 2,500 JSON
bytes. Reports refresh at most once per frame for cursor work and through the
existing 200 ms active HUD cadence for world changes; unchanged paused reports
stay idle. No engine rule, save field or schema was added. Engine/navigation bytes
match the starting checkpoint exactly. Component commits: 5a5750e, 137b436.

Final verification: 336 Node + three Python SDK + three JVM policy checks
(342 total), syntax/static build and all 89 Chromium scenarios PASS. All 81 prior
cases remain, plus eight inspection cases: cursor reset, paused touch/keyboard
battle preservation, exact tile facts, actual regional/legacy/survival landmarks,
1,000-input coalescing and stale intents, normal build/Pan/terrain actions,
active/manual-save recovery and offline assets. UI landmark navigation used ten
regional representatives plus legacy/custom maps; pure landmark checks cover all
100 levels. This is not a claim of 100 UI playthroughs. Mobile screenshot inspected.

Harness corrections retain their initial failure logs and all assertions. The new
restart helper used an incorrect confirmation label; it now selects Confirm restart.
An existing tutorial test read lesson copy before its coalesced frame update; it
now waits for the requested visible title/copy, retaining exact content and burst
assertions. One intermediate retry passed an argument through the polling helper's
options slot; that helper call was corrected. The final tutorial suite passed.
These were test readiness/selector fixes, not disabled gameplay acceptance gates.

Android 0.11.0-debug / code 13 assembled and audited: 3,392,937 bytes; SHA256
`8819813a44944cc9b7a4ddf3fdba9efd2dca65a9988f075b8b0cd968600c7400`. All 29 web assets/integrity and four licenses match source/build/APK.
V2 certificate matches 0.10.0; API29/36, zero permissions, ZIP CRC and no packaged
keys/Git/tests persist. Lint: zero errors, three existing reviewed warnings.
Web 365,151 bytes before integrity (+11,497); measured APK growth 4,211 bytes.
No runtime dependency, art download, toolchain install, paid resource or filler.

Delivery gate: clean expected canonical/work heads, guarded fast-forward only,
committed source/static playable/history/APK exports, fresh bundle clone with
offline npm ci, all 336 Node/three Python, static build, Android doctor and Git
fsck; compare every exported/recovered byte. Advance LATEST only from expected
0.10.0 after artifact hashing. Final manifest records actual recovery outcomes.

Next: read LATEST and inspect authenticated actual GitLab main/AGENTS before safe
branch import. Install 0.11.0 over 0.10.0 to check slots/archive/preferences,
paused physical touch inspection, node navigation, input/clipboard, rotation/
process death and TalkBack/Switch Access. Profile dense moving/combat armies,
sustained rapid input and device CPU/battery before making hardware claims.
Continue long contract/endless balance while preserving ranked IDs, scoring,
saves and route invalidation. Broader adversarial-world validation, release
signing/AAB/store and full-profile migration remain separate work. Existing
storage-failure/archive-downgrade limits persist. Physical-device/assistive/
long-balance and GitLab push/MR/CI remain NOT RUN. No recurring schedule, timezone,
enabled state, standing prompt, execution condition, persistent trigger or
automatic extra execution was changed or created.


## Live Home supply and safe resource upgrades — 0.12.0, 2026-11-16

Started from clean canonical rebuild/slimewar at
`3df70ebf53e90234bb8961e979bdd70d8a1b9021` (0.11.0), established through Git
history/status, LATEST.json, its verified delivery and project/design records.
Baseline: 336 Node + three Python checks, syntax/static build PASS. Work used
isolated `gameplay/field-status`; previous source and deliveries remain intact.
A fresh read-only GitLab probe returned 128 for unavailable authentication; no
GitLab connector was callable. Actual remote main/instructions remain uninspected.
No remote write, account change, paid resource or schedule operation occurred.

Home base now shows live gross node output, required barrier/relay upkeep, reserve
and balance before variable repairs. Required demand includes currently unsupplied
living defenses; it is a full-supply budget rather than exact realized bank change.
Stored false flags and unknown legacy flags remain distinct. Unlimited-point mode
is explicit; credits are still required for node upgrades. Positive aggregate
overflow displays a finite At least lower bound. No reserve-runout prediction or
new simulation rule was added. Terminal missions correctly say they have ended;
paused/build/active guidance describes the actual timer state.

The selected-node preview shares the new pure quoteResourceNodeUpgrade() with the
upgrade action: current output, exact x1.2 next output, total production change,
one-credit cost, affordability and production limit. Zero-credit previews remain
readable. The action rechecks current state before committing. Existing diagnostic
precedence and multiplication/summation order remain; unavailable proposal values
are null for JSON safety. No arbitrary node level or output cap was introduced.

Reports copy aggregate facts and one node in O(defenses + nodes), with no map or
soldier access or roster-row arrays. The 10,000-node/10,000-defense report is below
2,000 JSON characters. Home captures only while visible, through the existing
200 ms active HUD cadence or explicit coalesced actions. Hidden panels and
unchanged paused panels perform zero recurring supply captures. Run adoption
invalidates old snapshots; no supply/quote field is written to saves.

Fixed two reproduced correctness defects. A valid 0.11.0 state with MAX bank and
MAX defense spending recycled successfully into Infinity, invalidating its save.
Finite overflow now saturates consistently with income; invalid direct totals
reject before deleting defenses/soldiers or modifying events. Normal 60% refunds
remain. The fixed MAX state validates and round-trips through save transport.
A valid tutorial checkpoint at level 71 also qualified as an unlocked campaign
mission through the old current-run exception. The pure campaign access helper
now limits that exception to campaign/replay, retaining completed levels, the
first unfinished mission and loaded campaign continuity. Tutorial/expedition
checkpoints do not grant it. No checkpoint or completion history is rewritten.
Both before/after proofs use actual old source under Node; the campaign helper
uses the immutable baseline main source in a VM, not a claimed browser baseline.

A performance review found rich quotes would scan nodes for every denied action.
The action now checks credit/phase first: 1,000 denied calls in each tested build/
wave zero-credit and won/lost one-credit state with 10,000 nodes read zero indexed
nodes and preserve the whole battle. Explicit public zero-credit quotes still
compute the complete preview. Component commits: 9a12524, b469370, 96d1f32,
8be60a7, 35d05d8, 4ece4d8. Navigation and normal combat/routing rules are unchanged.

Final verification: 383 Node + three Python SDK + three JVM policy checks
(389 total), syntax/static build and all 97 Chromium scenarios PASS. All 89 prior
cases remain, plus eight supply cases: exact fixed demand/net/flags, normal quotes
and node addition, active/pause/terminal copy, MAX refund saveability and capped/
unlimited figures, 1,000 attempts with ten funded effects and bounded queues,
native held-key node protection, legacy tutorial atlas access and offline/manual
slot/profile preservation. No browser assertion or acceptance gate was weakened.
All 47 new Node checks pass: nine refund, eleven quote/action, eleven campaign
access and sixteen report tests. Existing genuine 0.4/0.5 fingerprints remain.
The final mobile Home supply screenshot was inspected.

Android 0.12.0-debug / code 14 assembled and audited: 3,396,676 bytes; SHA256
`0751d42b254f4e75adadd746a91ca24bebc3b133ae4e65784d6b32e5296012f9`. All 30 web assets/integrity and four licenses match source/build/APK.
V2 certificate matches 0.11.0; API29/36, zero permissions, ZIP CRC and no packaged
keys/Git/tests persist. Lint: zero errors, three existing reviewed warnings.
Web 374,593 bytes before integrity (+9,442); measured APK growth 3,739 bytes.
No runtime dependency, art download, toolchain install, paid resource or filler.

Delivery gate: clean expected canonical/work heads, guarded fast-forward only,
committed source/static playable/history/APK exports, fresh bundle clone with
offline npm ci, all 383 Node/three Python, static build, Android doctor and Git fsck;
compare every exported/recovered byte and hash artifacts. Advance LATEST only from
expected 0.11.0. Final manifest records the actual recovery outcomes.

Next: read LATEST and inspect authenticated actual GitLab main/AGENTS before safe
branch import. Install 0.12.0 over 0.11.0 to check slots/archive/preferences, Home
supply and quote usability, physical input/clipboard, rotation/process death and
TalkBack/Switch Access. Continue dense moving/combat and sustained input profiling,
long contract/endless balance and device CPU/battery measurement while preserving
ranked IDs, score comparability, saves and route invalidation. Broader adversarial
world validation, release signing/AAB/store and full-profile migration remain
separate work. Existing storage-failure/archive-downgrade limits persist. Physical
device/assistive/long-balance and GitLab push/MR/CI remain NOT RUN. No recurring
schedule, timezone, enabled state, standing prompt, execution condition,
persistent trigger or automatic extra execution was changed or created.

## Battle debrief and reliable continuation — 0.13.0, 2026-11-16

Started from clean canonical rebuild/slimewar at
`be1e353035611e6d35e05f388bd212049f9512c0` (0.12.0), established through Git
history/status, LATEST.json, its verified delivery, README and project records.
A fresh baseline passed all 383 Node checks and syntax/static build. Work used
isolated `gameplay/battle-debrief`; previous source and deliveries remain intact.
A read-only GitLab probe returned 128 for unavailable authentication. Actual
remote main/AGENTS remain uninspected; no GitLab connector was callable and no
push, merge request or pipeline was attempted. No paid resource or installation
was needed. The original JavaScript/Canvas architecture and pinned tooling remain.

Campaign, replay and tutorial result screens now show a Battle debrief, which
can be reopened through the main menu. Fourteen fixed rows copy actual active
time/wave, home/source health, Flood coverage/cell counters, remaining defenses/
soldiers, bank/nodes/gross output/credits and mode. Objective, seed and recorded
outcome/cause appear separately. Unknown legacy/cheat win reasons stay unknown;
no spending history, peaks, unique enemy count, score or clean-run guarantee is
invented. Saved cheat history and currently enabled effects remain distinct.
Text is capped and rendered as text; positive income overflow has an explicit
finite At least lower bound. No save field, ranking or expedition-result rule changed.

The pure model is O(map + defenses + soldiers + nodes), retains no army/map
references and has no unit rows. A 90,000-soldier/50,000-defense/10,000-node fixture
stays below 4,000 JSON bytes. UI captures only for terminal result presentation,
then reuses by run/phase/world revision and cheat metadata. Progress-write and
checkpoint acknowledgments do not rescan the battlefield. Review caught a new
cache omission for terminal cheat toggles; adding their metadata to the key fixes
it, with a real-browser refresh/reuse regression. No live polling was introduced.

Fixed two reproduced continuation defects. The old result button always launched
current level + 1, conflicting with the atlas after imported completion gaps and
mixing replay with campaign advancement. The shared pure plan now selects the
first unfinished campaign mission, with a separate next-completed replay action
that wraps through completed missions only. A campaign with all 100 completed
levels opens the atlas; tutorial results do not grant advancement. Saved progress
must still commit before any replacement run. Existing journal, recovery and
menu/run ownership guards remain, including failed/delayed writes and stale buttons.

Retry and Restart previously discarded a known campaign/tutorial/replay seed.
Both now retain a valid uint32 seed including zero. Unknown legacy seeds keep the
established 73491 fallback, with honest copy. All retries use the current mission
generator and reset battle progress/terrain edits; preserving a known seed does
not promise reconstruction of older edited terrain. Loading a checkpoint retains
its saved layout. Portable summaries share the same seed criterion without
changing transport. Ordinary lost-run startup resume policy is unchanged; explicit
terminal manual-slot and portable loads remain available. Engine and navigation
source bytes match the starting Git blobs exactly.

Source proofs use actual committed baseline policies/functions under Node/VM,
not claimed old-browser executions. Continuation reproduces imported campaign 71
with local [71] leading to forbidden level 72, and replay 1 with completed 1–20 leading to
campaign 2 instead of unfinished 21. Retry covers 21 baseline/candidate pairs across
three modes: six known 0/42 cases and fifteen unknown legacy fallbacks. All 42
input fixtures validate, old checkpoints remain unchanged, candidate fresh full
states exactly match their real engine, and unknown fallbacks match baseline.
Proof hashes are checked against the final source. Component commits: 8ced4cd,
50ce3a2, cb3dd72 and 98be398. No gameplay balance, combat or routing rule changed.

Final verification: 416 Node + three Python SDK + three JVM policy checks
(422 total), syntax/static build and all 105 Chromium scenarios PASS. All 97 prior
scenarios remain, plus eight results cases: actual/read-only mobile facts and
cheat-key refresh, imported 71, campaign/replay and sparse history, all 100 completion,
known 0/42 and legacy retries, pending/failed writes and stale intents, bounded
loss/source/generic causes and manual slots, and offline report-module recovery.
Native Space, real IndexedDB, unchanged profile/other slots and full fresh-run
terrain/RNG are checked. A test-only HTTP storage wrapper explicitly holds/fails
acknowledgments; production exposes no mutable test hook. No acceptance assertion
was weakened. The final mobile debrief screenshot was inspected.

Android 0.13.0-debug / code 15 assembled and audited: 3,401,044 bytes; SHA256
`060df69623095b9f3424ed130393df56f0079008b5358292e06642ed011f7931`.
All 31 web files/integrity and four licenses match source/build/APK. V2 certificate
matches 0.12.0; API29/36, zero permissions, valid CRC and no packaged keys/Git/tests
persist. Lint: zero errors, three existing reviewed warnings. Web 386,565 bytes
before integrity (+11,972); APK growth 4,368 bytes. No runtime dependency, downloaded
art, toolchain install, paid resource or filler was added.

Delivery gate requires clean expected heads and a guarded fast-forward, committed
source/static playable/history/APK exports, a fresh bundle clone with offline
npm ci, all 416 Node/three Python checks, static build, Android doctor and Git fsck.
Every recovered/exported source and playable byte is compared. Advance LATEST
only from expected 0.12.0 after hashing artifacts. Final delivery manifest records
actual recovery results; browser/native builds are not repeated in the clone.

Next: read LATEST and inspect authenticated actual GitLab main/AGENTS before safe
branch import. Install 0.13.0 over 0.12.0 to check retained slots/archive/preferences,
terminal result navigation and retry seed continuity, physical input/clipboard,
rotation/process death and TalkBack/Switch Access. Continue dense moving/combat
and sustained input profiling, long contract/endless balance and device CPU/
battery measurement while preserving ranked IDs, scores, saves and route
invalidation. Broader adversarial-world validation, release signing/AAB/store
and full-profile migration remain separate work. Existing storage-failure and
archive-downgrade limits persist. Physical-device/assistive/long-balance and GitLab
push/MR/CI remain NOT RUN. No recurring schedule, timezone, enabled state, standing
prompt, execution condition, persistent trigger or automatic extra execution
was changed or created. This supplementary execution hands off through the normal
shared checkpoint and does not consume a scheduled occurrence.

## Manual-slot integrity and checkpoint recovery — 0.14.0, 2026-11-17

Started from canonical rebuild/slimewar at
`72dc8a48da24c38ab81ac4e522962e5f65c44328` (verified 0.13.0), established through
Git status/history, LATEST.json, its recoverable delivery and project records.
The fresh baseline passed 416 Node checks and static build. Resumed the persisted,
unfinished recovery/manual-slot-integrity worktree after interruption without
reconstructing or discarding its changes. Canonical and prior deliveries remain
protected. A fresh read-only GitLab probe returned 128 for unavailable credentials;
no GitLab connector was callable. Actual remote main/AGENTS remain uninspected.
No push/MR/CI, account change, installation, paid resource or scheduler action occurred.

Fixed three demonstrated manual-slot loss risks. The prior store collapsed a
read failure or damaged metadata into Empty, exposing an unconfirmed Save. An
old Empty view also blindly replaced a checkpoint inserted by another store.
Slot inspection now distinguishes truly empty, metadata-readable saved, damaged,
unsupported and unavailable records. Only an actual missing record is Empty;
unavailable rows expose no destructive/load action and can be refreshed. Damaged
or unknown records remain occupied, with explicit Replace/Delete confirmation.
Saved describes metadata, not validated whole-state health. Listings do not
decode ten whole armies. Unknown status values fail closed in the UI.

Plain Save uses saveSlotIfEmpty, captures synchronously and checks emptiness at
actual mutation. IndexedDB performs condition/insertion transactionally; fallback
conditional writes use Web Locks when available. Non-atomic adapters cannot
promise cross-window CAS. localStorage's existing direct replacement/deletion
writes do not acquire those conditional locks; use one window for such changes.
Explicit Overwrite/Replace/Delete still target current contents at confirmation,
not a revision-pinned earlier record. No universal conflict protection is claimed.
Queue failures do not poison later retries, and per-click snapshot semantics remain.

Recover checkpoint explicitly attempts a known-v1 snapshot behind damaged
labels/timestamp. Ordinary load stays strict. Recovery decodes read-only and then
uses the established full-state restore, bounded load scheduler, stale-intent and
pending-result adoption guards. Valid recovery starts paused and leaves original
slot data untouched; save to another slot for a healthy copy. Malformed/future
transport or invalid game state cannot replace current play. Unsupported record
versions are never guessed. No save format/field, local size cap, profile migration,
automatic metadata rewrite, gameplay balance or ranked-score rule changed.

Three actual baseline/candidate source proofs reproduce unconfirmed loss before
and exact record preservation after, including intact snapshot recovery. The
actual archived 149-file baseline was checked against Git. Exact saves branches
run in an inert Node VM; real store/engine functions use a controlled Map adapter.
This is source-function evidence, not claimed old-browser or physical execution;
real concurrent IndexedDB acceptance is tested separately. Final main/storage/
engine hashes are pinned. Engine, navigation, campaign and portable source bytes
match 0.13.0 exactly. Component commits: 1594c77, 2b50f3d, c8ce07f, ca48828.

Visual review found fixed pale slot labels insufficiently contrasted, even in
high-contrast mode. Labels now use the theme's ink. Actual Chromium ratios are
11.8:1 normal and 15.5:1 high contrast (test floor 4.5:1), compared with static old
ratios 3.26/3.29. This does not certify other controls or physical accessibility.
The updated 390-pixel mobile screenshot was inspected. No art or runtime library added.

Final verification: 437 Node + three Python SDK + three JVM policy checks (443 total),
syntax/static build and all 113 Chromium scenarios PASS. All 105 prior scenarios
remain, plus eight manual-slot cases: actual IDB read failure/refresh, full valid
metadata recovery with unchanged profile/other slot/raw record, unsupported and
invalid snapshots, stale-empty refusal, two-store atomic insertion and activation
snapshot, 100-action/stale/native-key ownership, real quota failure/retry and
pending-victory journal protection, and bundled offline recovery/normal slots.
All 21 new Node checks pass, including actual localStorage malformed-JSON and
occupied-slot preservation without Web Locks; genuine 0.4/0.5 fingerprints remain.

Harness corrections retained failure logs and all acceptance assertions. A
coalesced notification and existing native-pause check read before delivered UI;
they now wait for the expected feedback/visible pause. Concurrent snapshots were
initially compared using order-sensitive JSON strings; full structural equality
now checks every state field while tolerating the transport's root key order.
A semantic-rejection fixture used negative coins, accepted by the existing engine;
it now uses genuinely invalid kills=-1 rather than changing engine rules. The
Node fallback fixture explicitly isolates absence of Web Locks, restoring its
global descriptor afterwards. No production lock semantics were changed.

Android 0.14.0-debug / code 16 assembled and audited: 3,408,774 bytes; SHA256
`b39bff5b47363fb8ce603d2abf659f42c1901a1b17223d370aa78057d6952d11`.
All 31 runtime files/integrity and four licenses match source/build/APK. V2 cert
matches 0.13.0; API29/36, zero permissions, valid CRC and no packaged keys/Git/tests
persist. Lint: zero errors, three existing reviewed warnings. Web 391,493 bytes
before integrity (+4,928); measured APK growth 7,730 bytes. No new dependency,
art download, paid resource, toolchain install or filler was introduced.

Delivery gate: clean expected work/canonical heads and guarded fast-forward only;
export committed source, static playable, all-branch history and audited APK.
Recover from a fresh bundle clone, run offline npm ci, all 437 Node/three Python,
static build, Android doctor and Git fsck; compare every tracked/source/playable
byte. Advance LATEST only from expected 0.13 after artifact hashing. Final manifest
records actual recovery outcomes. Browser/native builds are not repeated in that clone.

Precise next priority: separately reproduced pre-existing campaign-history loss
on read failure. Both old and current readProgress return empty history after a
get error; the unchanged completion write can replace prior [1,2,3] with [4]. This
increment does not fix that path. Preserve its source proof/script in delivery;
implement strict read status plus guarded completion merge at commit, returning
authoritative merged history to the controller. Preserve victory journaling,
backward compatibility and explicit fixture/admin write semantics. Do not claim
that manual-slot guards protect every persistence channel.

Then inspect authenticated actual GitLab main/AGENTS before safe branch import.
Install 0.14 over 0.13 for real slots/archive/preferences, recovery, physical input,
clipboard, rotation/process death and TalkBack/Switch Access. Continue dense
combat/input and long campaign/contract/endless balance profiling. A read-only
contact-loop audit is retained for later optimization, with no delivered speedup
claim. Release signing/AAB/store and full-profile migration remain separate work.
Physical-device/assistive/long-balance and GitLab push/MR/CI remain NOT RUN. No
recurring schedule, timezone, enabled state, standing prompt, execution condition,
persistent trigger or automatic additional execution was changed or created.
This supplementary continuation hands off through the normal shared checkpoint.

## Campaign history protection — 0.15.0, 2026-11-17

Resumed from verified 0.14.0 at `b503be1bd53e699a53013024158844ee1e7c4849`.
The baseline passed 437 Node checks and the static build. Work continued in
`recovery/campaign-history-integrity` across the workspace interruption.
GitLab's read-only probe exited 128 because authentication was unavailable.
The actual remote branch and instructions remain uninspected.

The old completion path could replace history [1,2,3] with [4] after a failed
startup read. An out-of-date game window could also discard a completion from
another window. Gameplay now merges the winning level into the latest valid
record and adopts the confirmed history. IndexedDB transactions and cooperating
localStorage Web Locks serialize the merge. Adapters without shared locking
retain their single-store safety and have a cross-window limit. The legacy
explicit replacement API remains available for fixtures and administration.

The UI shows an unknown count and offers Refresh campaign history when the
record cannot be read. History-dependent campaign and replay launches wait for a
confirmed reading. Atlas previews, current play and independent modes remain
accessible under the existing run guards. Refresh retains one active and one
latest queued read, with stale responses fenced by menu, run and history revision.
A won checkpoint is journaled before the merge. Replacement and cleanup wait for
the completion acknowledgment even if a refresh already sees that level. Failed
writes retain the journal for retry. History with invalid or unsupported data is
preserved. Engine, navigation, catalog and portable code match 0.14.0 byte for byte.

Two source comparisons reproduce both baseline losses and verify candidate
preservation. Ten further source checks cover missing history, supported extra
JSON fields, malformed and future records, idempotent completions and retry.
The archived baseline matched all 152 tracked files. Real IndexedDB browser
scenarios covered simultaneous winners, read and quota failures, 100 activation
bursts, held acknowledgments, offline recovery and profile retention. The
390-pixel unavailable history screen was inspected. Component commits are
`8fc3502`, `0095b92`, `ab93ddf` and `f405ad7`.

All 469 automated checks (463 Node, three Python SDK and three JVM policy),
syntax and static build, and all 121 Chromium scenarios passed. Android debug
build code 17 assembled with zero lint errors and three existing warnings.
The build contains 31 runtime files, totaling 398,619 bytes before
integrity metadata, up 7,126 bytes. The APK is 3,404,416 bytes, down 4,358.
APK SHA-256 is `13935206c6c6fb0931b5ec42aa1898e7518d84840f792d1cd6fcd0c0aaaa4936`. Its v2 signing certificate matches 0.14.0.
All assets, integrity metadata and four licenses match source and build.
The SDK requirements and zero-permission manifest are retained.

The delivery helper verifies a fresh offline clone and compares tracked source
and every playable asset before fast-forwarding canonical. The final manifest
records offline tests, Android tooling, Git integrity and artifact checksums.
The previous checkpoint remains recoverable. The recurring schedule and its
standing instructions were not modified.

The next development starting point is the verified 0.15.0 commit in LATEST.
Continue dense live combat measurement from the preserved contact-loop audit.
Retain full simulation state and legacy fingerprints when testing an optimization.
Installed-device storage update retention and accessibility remain pending, as do
GitLab publishing and validation on the remote branch.

## Dense Flood contact — 0.16.0, 2026-11-17

Resumed from verified 0.15.0 at `ada96212455b61b507f7528cff8e652ce26ad80f`.
The baseline passed 463 Node checks and the static build. Work continued in
`performance/dense-flood-contact` across the workspace interruption. GitLab's
read-only probe exited 128 because authentication was unavailable, so actual
remote main and instructions remain uninspected.

Soldier, Root barrier and Anti-Flood ward contact stop after the first qualifying
tile and reuse the relevant elevation. Ordinary towers reuse their footing tile.
The home reuses its elevation while retaining ordered per-tile damage. The
simulation uses the same range, depth, surface predicate and damage arithmetic.
Four exact baseline state traces cover fractional motion and cliffs, attack
before contact, death and respawn, ordinary tower/wall/home damage, and cheat
combinations. Component commits are `e6b6b9f`, `d471c32` and `7689d08`.

Two controlled Node fixtures on a 20,000-tile board compare 250 and 1,000 active
soldiers. The untimed probes reduced soldier contact tile reads from 11 to 5
per soldier. Median elapsed milliseconds per tick fell from 1.060 to 0.859
at 250 soldiers and from 1.777 to 1.319 at 1,000 soldiers. All probes and all
timed pairs reached identical complete states. The run used 15 alternating
pairs of 30 ticks after four warmup pairs and excluded setup, cloning and
instrumentation from timing. See the benchmark output for paired samples
and engine source hashes. These measurements cover host simulation work.

All 473 automated checks (467 Node, three Python SDK and three JVM policy)
and 121 Chromium scenarios passed. Genuine legacy state and save recovery
coverage remains. Campaign, navigation, Flood solver, storage and portable code
match 0.15.0 bytes. Android assembly and lint passed. The 31 runtime files total
398,959 bytes before integrity metadata, up 340 bytes from 0.15.0.
The APK is 3,404,552 bytes. SHA-256 is `17ba752fd0585dc1bfd296bf4a74a01f998e54213caf5a9bbac978459904eb3a`.
Runtime assets and licenses match source, and the debug signing certificate
matches the previous checkpoint.

Delivery stages the source, static game, APK and Git bundle, then verifies
a clean bundle clone before advancing the canonical branch and LATEST.
The manifest records checksums and the offline build comparison. The recurring
schedule and its standing instructions were preserved.

Next, begin from verified 0.16.0 in LATEST. The separate next-scan-audit.json
probe measured 20,000 indexed reads for slow timers and another 20,000 for loss
coverage in one active step. Evaluate combining these traversals while preserving
coverage arithmetic at 80 percent and with zero grass. Compare full states
through replay. Physical device installation, long battles and assistive
technology acceptance, and authenticated GitLab publication remain pending.

## One board pass — 0.17.0, 2026-11-17

Started from verified 0.16.0 at `66b5a8fc65d433c96f4bcce748ad02c513e22a9e`.
Current canonical status, LATEST and the prior manifest agreed. The baseline
passed 467 Node checks and the static build. Work used
`performance/single-board-pass`. The GitLab read-only probe exited 128 for
unavailable authentication. Actual remote main and instructions remain uninspected.

A simulation step counts grass loss coverage during the slow-timer traversal
after combat and Flood expansion, before source reformation and objective
completion. The normal pass reads each slow timer once. A home defeat uses
the timer-only path and keeps priority over terrain defeat. The standalone
coverage query shares the existing arithmetic. Five exact baseline state
traces cover 79.99% and 80%, zero grass and non-grass exclusions, thaw and
spread order, clearing before coverage, and defeat priority and cleanup.
Component commits are `4705c72`, `c2d3aba`, `0a51c3a`, `071824d` and `bc8e1e1`.

The benchmark compared quiet waves with Freeze Flood and live 1,000-soldier
combat. Both 20,000-cell fixtures measure 40,000 → 20,000 timer/coverage
reads per step. Full state matches after every measured batch and both probes.
The final dense host median fell from 1.480 to 1.197 ms per simulation tick,
faster in all 15 pairs. Quiet timings varied across variants and paired
samples. The final quiet medians were 0.332 and 0.318 ms. The first two
variants showed slower quiet medians and were superseded by the current
single-indexed traversal with the home defeat branch outside it. All three
raw reports remain in delivery. Host timing excludes setup, cloning,
instrumentation, comparisons and rendering.

All 478 automated checks (472 Node, three Python SDK and three JVM policy)
and 121 browser scenarios passed. The 31 runtime files total
399,577 bytes before integrity metadata, up 618 from 0.16.0.
The 29 files outside the engine and service worker match 0.16.0 bytes.
Android assembly and lint passed. APK 3,404,760 bytes.
SHA-256 is `62d513ddecc8733c193eed39fdab851be2ebf1c8acafbf4bcb3552902a019a2a`. Android assets and licenses match the
source and the debug signing certificate matches the previous checkpoint.

Delivery stages and verifies a fresh offline bundle clone before advancing
the canonical branch and LATEST. The manifest records full artifact checksums
and recovery results. The recurring schedule and standing instructions were
preserved.

Next, resume from 0.17.0 in LATEST. Profile the Flood relaxation loop. The
included next-water-audit probe observed 20,000 grid validation reads and
14,916 relaxation reads in one 0.1-second call with 1,010 occupied cells.
Evaluate removing the small neighbor array built for each wet tile while
retaining horizontal then vertical transfer order, validation and full
state parity. Device installation, long-session play and assistive technology
acceptance, and GitLab publishing remain pending.

## Flood relaxation — 0.18.0, 2026-11-17

Started from verified 0.17.0 at `72bc5b1fe4713e7b1ea6d961094562b2de4f0599`.
Canonical status, LATEST and the prior manifest agreed. The baseline passed
472 Node checks and the static build. Work used `performance/flood-relaxation`.
The read-only GitLab probe exited 128 for unavailable authentication. Actual
remote main and instructions remain uninspected.

Flood relaxation now processes the east and south edges directly and reads
each neighbor tile once. The south transfer uses the depth remaining after
the east transfer. The solver retains arithmetic, edge eligibility, fixed
subdivision, source supply and depth/time validation. Five baseline parity
cases cover ordered and reversed flow, boundaries, stale depths, old saves
and live battle restore. The tested baseline archive is the full 0.17.0
tree. Component commits are `789e92d`, `9813d01`, `4a1826c` and `e25e22a`.

Three 20,000-cell Node fixtures compare 10, 1,010 and 4,010 occupied cells.
Relaxation reads per 0.1-second call were 126 → 90, 14,916 → 9,090 and
59,706 → 36,090. All 20,000 grid validation reads remain. Host solver medians
were 0.171 → 0.137, 0.574 → 0.489 and 1.971 → 1.735 ms. The report retains
15 paired batches of 30 calls, eight warmup pairs and separate instrumented
probes. Every paired batch and probe matched the entire baseline state.
Timings exclude setup, state cloning, instrumentation and comparisons.

A separate level 2 fixture compared 30 full-state snapshots over 150 active
seconds. Ten legal defenses used an opening resource allowance and ordinary
Flood growth. Both engines matched through compact checkpoint serialization
and restoration at 60 seconds and reached wave 7. The trace and replay
script are included in the delivery.

All 483 automated checks (477 Node, three Python SDK and three JVM policy)
and 121 browser scenarios passed. The 31 runtime files total
399,661 bytes before integrity metadata, up 84 from 0.17.0.
The 29 files outside the Flood module and service worker match 0.17.0 bytes.
Android assembly and lint passed. APK 3,404,772 bytes.
SHA-256 is `4897409939cdc29b275eb7e0e3b92f5b818860d8fd264e02d3512f31ad8b9b3e`. Android assets and licenses match source and
the debug signing certificate matches the previous checkpoint.

Delivery stages and verifies a fresh offline bundle clone before advancing
canonical and LATEST. The manifest records artifact checksums and offline
recovery results. This continuation preserved the recurring schedule and
its standing instructions.

Next, resume from verified 0.18.0 in LATEST. The sparse water profile attributes
20,000 of 20,101 indexed reads to grid validation. Evaluate tracking expected
row and column during that same scan instead of recalculating them with modulo
and division for each cell. Retain every validation rule and verify malformed
inputs, varied grid widths, old saves and complete battle states. Device update,
physical performance and accessibility testing, and GitLab publishing remain pending.

## Flood grid validation — 0.19.0, 2026-11-18

Started from verified 0.18.0 at `34ef78b9fd65c17b48b98bffe0dfffb4fedbcb11`. Canonical status, LATEST and the
prior manifest agreed. The baseline passed 477 Node checks and the static build.
Work used `performance/flood-grid-validation`. The read-only GitLab probe exited
128 because authentication was unavailable. The actual remote branch and its
instructions remain uninspected.

The grid preflight tracks expected coordinates in nested row and column loops.
A full valid game scan replaces 20,000 modulo expressions, 20,000 division
expressions and 20,000 floor calls. The solver still checks each tile and
collects occupied indices and volume in the established order. Four new parity
cases cover single cells, rows, columns and odd widths, legacy fractional
production, malformed grids and the precedence of validation errors.
Component commits are `61ccb2c`, `6fe540f`, `323605f`, `a75287f`.

Three 20,000-cell host fixtures with 10, 1,010 and 4,010 occupied cells compare
solver medians of 0.182 → 0.101, 0.523 → 0.438 and 1.780 → 1.620 ms per
0.1-second call. Both versions validate 20,000 tiles in the same order per call.
The timed and instrumented states match in all fixtures. Eight warmup pairs
preceded 15 alternating paired batches of 30 calls. Setup, state cloning,
instrumentation and comparisons ran outside timing. Reports retain raw samples
and source hashes.

A separate un-frozen level 2 fixture matched 30 complete battle states over
150 active seconds. It used ten legal defenses and an opening resource allowance.
The solvers matched through compact save and restore at 60 seconds and reached
wave 7. The delivery preserves the trace and reproduction script.

All 487 automated checks (481 Node, three Python SDK and three JVM policy) and
121 browser scenarios passed. The 31 runtime files total 399,727
bytes before integrity metadata, up 66 from 0.18.0. The 29 files outside the
Flood module and service worker match 0.18.0 bytes. Android assembly and lint
passed. The APK is 3,404,792 bytes with SHA-256
`ef3bf99f8ebb302cd5911c273878d76049a31e152d24613888eb3a1025fead10`. Android assets, licenses and debug certificate passed
inspection against the previous checkpoint.

Delivery verifies a fresh offline bundle clone before canonical fast-forward.
The manifest records artifact checksums and offline recovery. This continuation
preserved the recurring schedule and its standing instructions.

Next, resume from verified 0.19.0 in LATEST. The validation loop already has a
checked tile index when gathering wet volume. Profile whether reusing that index
instead of recalculating it in the depth lookup helps dense states. Retain legacy
and zero-depth behavior, the order of volume additions, and malformed input
checks. Physical device updates, sustained performance and accessibility testing,
and authenticated GitLab publishing remain pending.

## Flood depth validation — 0.20.0, 2026-11-18

Started from verified 0.19.0 at `8b0dc4a654385aaa938e992ea618f301d0796780`. The canonical checkout, LATEST
and prior manifest agreed. The baseline passed 481 Node checks and built all
31 runtime files. Work used `performance/flood-depth-index`. The read-only
GitLab probe exited 128 because authentication was unavailable. The remote
branch state remains uninspected.

Grid preflight loads each wet tile's stored depth by its validated index.
Stored-depth validation reads each value from the enumerated keys and avoids
allocating per-entry pairs. Active volume is added in grid order. Depth key,
value and total checks still run before processing. Four parity cases cover
legacy dry cells, stale and absent depth, stored and active volume overflow,
and supported table shapes. Component commits are `845b089`, `6d21e05`, `64ec62f`, `c96c6c6`, `2e48b72`.

Reusing indices alone lowered sparse and medium medians and increased dense
medians in three runs. The combined change lowered all three medians in two
fresh runs. Median solver time on 20,000-tile boards with 10, 1,010 and 4,010
wet tiles fell by 24–26%, 14–17% and 7–10%, respectively. All 20,000 grid reads remain in
the same order. The probes measured one fewer read of each of x, y and slime
per occupied tile. In the dense fixture, depth table reference reads during
validation fell from 8,021 to 2. Timed and instrumented final states matched.
The delivery retains preliminary and revised benchmark samples and hashes.

A level 2 campaign replay matched 30 full battle states over 150 active
seconds. Both engines resumed a compact save at 60 seconds and reached wave
7 with ten legal defenses, fixture resources and no cheats.

All 491 automated checks (485 Node, three Python SDK and three JVM policy)
and 121 browser scenarios passed. The 31 runtime files total 399,907
bytes before integrity metadata, up 180 from 0.19.0.
The 29 runtime files outside Flood logic and the service worker match 0.19.0
byte for byte. Android assembly and lint passed. The signed debug APK is
3,404,856 bytes with SHA-256 `c38eab2351177498cfc4f9f4330731924a8edec0d118cfb56c0b1ea774516c7d`. Android assets,
licenses and signing certificate passed inspection against the prior release.

Delivery requires offline recovery from a fresh bundle clone before canonical
fast-forward. The manifest records the artifact checksums and recovery evidence.
This one-time continuation preserved the recurring schedule and standing
instructions.

Resume from the verified 0.20.0 LATEST pointer. Profile remaining dense-front
cost in pruning dry depth entries and transferring water along wet edges.
Retain stale-depth rejection, transfer order and save compatibility if a
measured improvement warrants a change. Physical device updates, sustained
performance, accessibility testing and GitLab publishing remain pending.

## Flood edge transfers — 0.21.0, 2026-11-18

Started from verified 0.20.0 at `3679f20c0df2088c16bf8d98ad56e3e8d53af052`. The canonical checkout, LATEST
and prior manifest agreed. The baseline passed 485 Node checks and built all
31 runtime files. Work used `performance/flood-edge-depths`. The read-only
GitLab probe exited 128 because authentication was unavailable. The remote
branch state remains uninspected.

Each occupied edge reuses the depths already read to compare surfaces. The
solver caps transfers at the donor depth, writes the donor before the receiver,
and evaluates the next edge with current depths. Four parity cases exercise
east-to-south ordering, both donor orientations with extreme elevations, no-op
edges with sparse depths and a legacy fractional step restored from JSON.
Component commits are `eaad736`, `2afbd36`, `caf69aa`, `31024e5`.

The two host runs matched complete game state on three 20,000-cell fixtures.
Across runs, median solver time fell by 18–19% with 10 occupied tiles, 15–17%
with 1,010 and about 15% with 4,010. In the dense fixture, edge depth reads
fell from 94,460 to 47,232 per probed call. Both builds evaluated 23,616
occupied edges, wrote 47,224 depths and read the same tile indices. An untimed
probe removed the same three stale depths from dry tiles. The benchmark retains
raw samples and hashes of both solver modules.

A level 2 campaign replay matched 30 full battle states over 150 active
seconds. Both engines resumed a compact save at 60 seconds and reached wave
7 with ten legal defenses, fixture resources and no cheats.

All 495 automated checks (489 Node, three Python SDK and three JVM policy) and
121 browser scenarios passed. The 31 runtime files total 399,943
bytes before integrity metadata, a change of +36 bytes
from 0.20.0. The 29 runtime files outside Flood logic and the service worker
match 0.20.0 byte for byte. Android assembly and lint passed. The signed debug
APK is 3,404,860 bytes with SHA-256 `2a2cbf16cff4432cf576bcd784c4669018208dc03a339f1384990febd25b65b1`. Android assets,
licenses and signing certificate passed inspection against the prior release.

Delivery requires offline recovery from a fresh bundle clone before canonical
fast-forward. The manifest records the artifact checksums and recovery evidence.
This one-time continuation preserved the recurring schedule and standing
instructions.

Resume from the verified 0.21.0 LATEST pointer. Profile reusing the validated
depth keys for dry-cell pruning to avoid enumerating the same table twice.
Preserve stale-depth rejection, cleanup order, legacy initialization, and
zero-time and rejected steps that leave state intact. Physical device updates,
sustained performance, accessibility testing and GitLab publishing remain
pending.

## Flood depth cleanup — 0.22.0, 2026-11-18

Started from verified 0.21.0 at `43f5bbbf4aa78657b1be450e719ac225f82f14dc`. The canonical checkout, LATEST
and prior manifest agreed. The baseline passed 489 Node checks and built all
31 runtime files. Work used `performance/flood-pruning-keys`. The read-only
GitLab probe exited 128 because authentication was unavailable. The remote
branch state remains uninspected.

Grid validation returns the depth table keys it checked. The solver reuses
those keys for dry-cell cleanup after the zero-time and overflow checks.
The legacy initializer creates depths only for occupied cells and skips that
cleanup on the initialization call. Five parity cases exercise ordinary and
null-prototype tables, ordered deletion, zero-time and rejected steps,
validation precedence and legacy initialization. Component commits are `391749f`, `3e92190`, `a010001`, `409381c`.

The two host runs matched complete game state on three 20,000-cell fixtures.
Median solver time fell by 22–26% with 10 occupied tiles, 15–17% with 1,010 and
8–10% with 4,010. Stored tables went from two key enumerations to one. The
separate stale-depth probe removed the same three depths in the same order.
Legacy initialization went from one enumeration to zero and made 10 fewer
indexed tile reads. The reports retain samples and source hashes.

A level 2 campaign replay matched 30 full battle states over 150 active
seconds. Both engines resumed a compact save at 60 seconds and reached wave
7 with ten legal defenses, fixture resources and no cheats.

Two full tick benchmarks matched complete state at normal cadence and during
catch-up, including a funded burst of five new Flood cells. The dense front's
normal-cadence medians were 0.841 → 0.726 and 0.824 → 0.748 ms per tick. Ordinary
catch-up medians increased in both runs, with 16 of 30 paired batches faster.
Funded catch-up medians moved in different directions across the two runs.
The delivery includes paired samples and a reproduction script.

All 500 automated checks (494 Node, three Python SDK and three JVM policy) and
121 browser scenarios passed. The 31 runtime files total 400,187
bytes before integrity metadata, a change of +244 bytes
from 0.21.0. The 29 runtime files outside Flood logic and the service worker
match 0.21.0 byte for byte. Android assembly and lint passed. The signed debug
APK is 3,404,940 bytes with SHA-256 `58bb127e0f26b32f5f9a387169a2f4a50ab04405655d6be78dccf863b7313c5f`. Android assets,
licenses and signing certificate passed inspection against the prior release.

Delivery requires offline recovery from a fresh bundle clone before canonical
fast-forward. The manifest records the artifact checksums and recovery evidence.
This one-time continuation preserved the recurring schedule and standing
instructions.

Resume from the verified 0.22.0 LATEST pointer. Use the full tick benchmark
to measure the Flood frontier scan and candidate sorting during funded
expansion. Preserve selection order, seed donor tie-breaking and random number
use if a measured improvement warrants a change.
Physical device updates, sustained performance, accessibility testing and
GitLab publishing remain pending.

## Flood expansion frontier — 0.23.0, 2026-11-18

Started from verified 0.22.0 at `65330be3b7d339cd30086c6470fd2d60f3992155`. The canonical checkout, LATEST
and prior manifest agreed. The baseline passed 494 Node checks and built all
31 runtime files. Work used `performance/flood-frontier`. The read-only
GitLab probe exited 128 because authentication was unavailable. The remote
branch state remains uninspected.

Frontier discovery reads adjacent tile indices directly after the water step
validates the grid. It visits wet, unslowed donors in grid order and checks
west, east, north and south. The eligibility, candidate sort, seed transfer,
funding and random draws follow the existing path. Five parity cases exercise
map boundaries, donor frost and head limits, shared targets, powered blockers,
and exact expansion order through compact save restoration. Component commits
are `0cda958`, `2917bf7`, `bfa1c2c`, `4cbca95`.

Two whole-tick runs compared six level 2 scenarios on 20,000 tiles. Dense
five-expansion medians fell 21–26%. Dense twenty-expansion medians fell
25–32%. The unfunded controls did not exercise frontier discovery and their
host timings varied. All timed and every-tick states matched exactly.
An untimed probe matched 16,036 neighbor checks and 274 initial candidates.
Frontier neighbor-array helper calls fell from 4,010 to zero. Both engines
sorted five times, used 2,268 comparator calls and made ten matching random
draws. Samples, source hashes and reproduction scripts are in the delivery.

A level 2 campaign replay matched 30 full battle states over 150 active
seconds. Both engines resumed a compact save at 60 seconds and reached wave
7 with ten legal defenses, fixture resources and no cheats.

All 505 automated checks (499 Node, three Python SDK and three JVM policy) and
121 browser scenarios passed. The 31 runtime files total 400,532
bytes before integrity metadata, a change of +345 bytes
from 0.22.0. The 29 runtime files outside the engine and the service worker
match 0.22.0 byte for byte. Android assembly and lint passed. The signed debug
APK is 3,405,104 bytes with SHA-256 `c71a648200e70125d042a9d1bed3bc0737a7c1870131ef07e81185b031430684`. Android assets,
licenses and signing certificate passed inspection against the prior release.

Delivery requires offline recovery from a fresh bundle clone before canonical
fast-forward. The manifest records the artifact checksums and recovery evidence.
This one-time continuation preserved the recurring schedule and standing
instructions.

Resume from the verified 0.23.0 LATEST pointer. Use the funded five- and
20-expansion fixtures to profile repeated candidate ordering during a burst.
Keep row-major order, close-distance ties, seed donor ordering and the exact
random draw sequence if a measured improvement warrants a change. Physical
device updates, sustained performance, accessibility testing and GitLab
publishing remain pending.

## Flood candidate ordering — 0.24.0, 2026-11-18

Started from verified 0.23.0 at `e157e385f194d48ab8d23774f064ef3a7dbcb411`. The canonical checkout, LATEST
and prior manifest agreed. The baseline passed 499 Node checks and built all
31 runtime files. Work used `performance/flood-candidate-order`. The read-only
GitLab probe exited 128 because authentication was unavailable. The remote
branch state remains uninspected.

The funded frontier is ordered once, then maintained by binary search and
small ordered list edits after each successful expansion. The same row-major
order feeds nearest-home ties and lateral rank selection. Existing distance
checks, seed donor order and random draws are preserved. Four parity cases
exercise nearest ties, lateral ranks across inserts, removal of stale targets,
and exact expansion through compact save restoration. Component commits are
`fd90e23`, `d41623d`, `5eab8a6`.

Two whole-tick runs compared six level 2 scenarios on 20,000 tiles. Dense
five-expansion medians fell 3–6%, and dense twenty-expansion medians fell
5–6%. The unfunded controls bypass ordering and their timings varied across
runs. All timed and every-tick states matched exactly. In the twenty-expansion
operation probe, full sorts fell from 20 to one. Sort and binary search
comparisons fell from 9,868 to 1,905. The candidate made 56 list edits and
shifted 13,919 logical list positions. The delivery includes these counts,
exact target and draw parity, raw samples, and reproduction scripts.

A level 2 campaign replay matched 30 full battle states over 150 active
seconds. Both engines resumed a compact save at 60 seconds and reached wave
7 with ten legal defenses, fixture resources and no cheats.

All 509 automated checks (503 Node, three Python SDK and three JVM policy) and
121 browser scenarios passed. The 31 runtime files total 401,077
bytes before integrity metadata, a change of +545 bytes
from 0.23.0. The 29 runtime files outside the engine and the service worker
match 0.23.0 byte for byte. Android assembly and lint passed. The signed debug
APK is 3,405,268 bytes with SHA-256 `a2007285f7607025ed5db46b27c248e3e6db392e68f57e0391f25cce9878bcf1`. Android assets,
licenses and signing certificate passed inspection against the prior release.

Delivery requires offline recovery from a fresh bundle clone before canonical
fast-forward. The manifest records the artifact checksums and recovery evidence.
This one-time continuation preserved the recurring schedule and standing
instructions.

Resume from the verified 0.24.0 LATEST pointer. Measure repeated home-distance
calculations during a funded burst. Test whether reusing the exact calculated
gap while the home position is stable helps. Keep distance tolerance, row-major
ties and random draw sequences through save restoration. Physical device
updates, sustained performance, accessibility testing and GitLab publishing
remain pending.

## Flood home-distance reuse — 0.25.0, 2026-11-18

Started from verified 0.24.0 at `2a9857ee48518db3452e4732aa28fc39b348a264`. The canonical checkout, LATEST
and prior manifest agreed. The baseline passed 503 Node checks and built all
31 runtime files. Work used `performance/flood-home-distance`. The read-only
GitLab probe exited 128 because authentication was unavailable. The remote
branch state remains uninspected.

Funded bursts that can expand at least twice keep a local table of exact
home distances. They calculate each requested `Math.hypot` value on demand.
Later nearest scans reuse it for the same tile. A single expansion computes
the gap directly, and lateral selection skips the distance calculation. The
cache is discarded after the burst and is absent from saves. Four parity
cases cover independent missions and resumed positions, newly eligible cells,
and lateral-only expansion. Component commits are `db70265`, `d965e63`, `7907c03`.

The two whole-tick runs matched all six state comparisons on 20,000-tile
boards. Dense five-expansion medians fell 3–8% and dense twenty-expansion
medians fell 3–4%. Both dense funded cases had 16 of 30 faster paired batches,
so the paired changes were small. Unfunded catch-up timings varied. The
untimed five-expansion probe reduced home-distance calculations from 1,381
to 283. The twenty-expansion probe reduced them from 4,513 to 307. Candidate
order, every gap used for selection, ties, random draws and final state matched.
The one-expansion control calculated 274 gaps and allocated no cache.

A level 2 campaign replay matched 30 full battle states over 150 active
seconds. Both engines resumed a compact save at 60 seconds and reached wave
7 with ten legal defenses, fixture resources and no cheats.

All 513 automated checks (507 Node, three Python SDK and three JVM policy) and
121 browser scenarios passed. The 31 runtime files total 401,431
bytes before integrity metadata, a change of +354 bytes
from 0.24.0. The 29 runtime files outside the engine and the service worker
match 0.24.0 byte for byte. Android assembly and lint passed. The signed debug
APK is 3,405,408 bytes with SHA-256 `a6d805d4c01be583f47b5c71817ed88be73f39a923aaf9d88ac1f6f72fa8ae77`. Android assets,
licenses and signing certificate passed inspection against the prior release.

Delivery requires offline recovery from a fresh bundle clone before canonical
fast-forward. The manifest records the artifact checksums and recovery evidence.
This one-time continuation preserved the recurring schedule and standing
instructions.

Resume from the verified 0.25.0 LATEST pointer. Profile local frontier
refresh after funded expansion. Measure repeated eligibility work and
neighbor-array construction around the new wet cell and its donor. Keep the
whole-tick comparison and preserve boundary checks, seed donor order, candidate
order and random draws. Physical device updates, sustained performance,
accessibility testing and GitLab publishing remain pending.

## Flood local refresh — 0.26.0, 2026-11-18

Started from verified 0.25.0 at `d3c339829198a1908b0758c4ec1ce1337753f3b2`. The canonical checkout, LATEST
and prior manifest agreed. The baseline passed 507 Node checks and built all
31 runtime files. Work used `performance/flood-local-refresh`. The read-only
GitLab probe exited 128 because authentication was unavailable. The remote
branch state remains uninspected.

After a funded spread, the engine refreshes candidates next to the new wet
cell and its donor by grid index. West, east, north and south retain their
prior order. Occupied, non-grass and blocked cells already sit outside the
frontier. Eligible dry targets can still be inserted, and stale targets are
removed when they lose their last donor. Four parity cases cover negative
slime and slowed dry cells, corner bounds, powered blockers and donor depletion
with a shared target. Component commits are `90f6222`, `18fbf3f`, `8770207`.

The two whole-tick runs matched all six state comparisons on 20,000-tile
boards. Dense five-expansion medians fell 5–9%, and dense twenty-expansion
medians fell 15–17%. Unfunded timings varied across runs. In the twenty-expansion
probe, 160 neighbor visits made the same 36 insertions and 20 removals. Local
neighbor helper calls fell from 191 to zero, donor eligibility checks from
485 to 185, and ordered-list updates from 180 to 96. Target choices and
random draws matched. The delivery retains raw timings and operation counts.

A level 2 campaign replay matched 30 full battle states over 150 active
seconds. Both engines resumed a compact save at 60 seconds and reached wave
7 with ten legal defenses, fixture resources and no cheats.

All 517 automated checks (511 Node, three Python SDK and three JVM policy) and
121 browser scenarios passed. The 31 runtime files total 402,196
bytes before integrity metadata, a change of +765 bytes
from 0.25.0. The 29 runtime files outside the engine and the service worker
match 0.25.0 byte for byte. Android assembly and lint passed. The signed debug
APK is 3,405,568 bytes with SHA-256 `a8014957b5527f4b3f7bafa27403768e45bd7a8d6b9837954de0632cd8af9c6c`. Android assets,
licenses and signing certificate passed inspection against the prior release.

Delivery requires offline recovery from a fresh bundle clone before canonical
fast-forward. The manifest records the artifact checksums and recovery evidence.
This one-time continuation preserved the recurring schedule and standing
instructions.

Resume from the verified 0.26.0 LATEST pointer. Profile the depth and surface
reads used to choose the donor for each seed transfer. Keep the west, east,
north, south donor order, strict surface ties and transfer rounding. Compare
funded whole ticks and exact save restoration. Physical device updates,
sustained performance, accessibility testing and GitLab publishing remain
pending.

## Flood seed donors — 0.27.0, 2026-11-18

Started from verified 0.26.0 at `48ecd3a41448c1cb1c5ee2df4f03f82f00333c1e`. The canonical checkout, LATEST
and prior manifest agreed. The baseline passed 511 Node checks and built all
31 runtime files. Work used `performance/flood-seed-donor`. The read-only
GitLab probe exited 128 because authentication was unavailable. The remote
branch state remains uninspected.

Entry checks use one donor depth and a single surface calculation. Donor
selection checks each eligible neighbor once and retains the selected depth
for the transfer. It keeps west, east, north, south order for equal surfaces,
the same strict head threshold, and the exact transfer caps. Four parity
cases cover equal-surface donor priorities and caps, transfer rounding,
ineligible donors and restored legacy depths. Component commits are
`2f6b453`, `00a1ff9`, `6b68990`, `316cfe7`.

The two whole-tick runs matched all six state comparisons on 20,000-tile
boards. Dense five-expansion medians fell 1–9%, and dense twenty-expansion
medians fell 2–6%. Control and native funded timings varied across runs.
In the dense twenty-expansion probe, `getFloodDepth` calls during seeding
fell from 164 to 22 and surface sums fell from 44 to 22. Entry checks outside
seeding used 365 depth calls, down from 730. The chosen donors, transfer
amounts and complete state matched. The delivery retains raw timing samples
and the operation probe. The benchmark uses its `--flood-solver` option.

A level 2 campaign replay matched 30 full battle states over 150 active
seconds. Both engines resumed a compact save at 60 seconds and reached wave
7 with ten legal defenses, fixture resources and no cheats.

All 521 automated checks (515 Node, three Python SDK and three JVM policy) and
121 browser scenarios passed. The 31 runtime files total 402,522
bytes before integrity metadata, a change of +326 bytes
from 0.26.0. The 29 runtime files outside the Flood solver and the service worker
match 0.26.0 byte for byte. Android assembly and lint passed. The signed debug
APK is 3,405,684 bytes with SHA-256 `3e2f25c5979d532190e6bece8ef2259f1408fa6ebe9e884265710d8e4dcaf74d`. Android assets,
licenses and signing certificate passed inspection against the prior release.

Delivery requires offline recovery from a fresh bundle clone before canonical
fast-forward. The manifest records the artifact checksums and recovery evidence.
This one-time continuation preserved the recurring schedule and standing
instructions.

Resume from the verified 0.27.0 LATEST pointer. Measure compact-save encoding,
restoration and autosave queue costs on dense campaign states. Use real save
and resume paths and retain checksum validation, slot integrity and replay
parity before changing the save format or checkpoint timing. Physical device
updates, sustained performance, accessibility testing and GitLab publishing
remain pending.

## Compact save encoding and restoration — 0.28.0, 2026-11-18

Started from verified 0.27.0 at `c8f66867bf678516621f8d4d63841352d9de89e0`. The canonical checkout, LATEST
and prior manifest agreed. The baseline passed 515 Node checks and built all
31 runtime files. Work used `performance/compact-save-encoding`. The read-only
GitLab probe exited 128 because authentication was unavailable. The remote
branch state remains uninspected.

Compact encoding builds runs while it validates tile coordinates and values.
An enumerable tile extension selects raw encoding after the whole board has
been validated. Compact restoration checks individual run fields and total
length before reconstructing row and column coordinates. The wire encodings
and metadata ownership are preserved. Four parity cases exercise lossless
late extensions, a malformed later tile, dense run boundaries, and legacy raw
restoration. Component commits are `270bf74`, `d3358d1`, `6e7e105`, `6bd6a63`.

Two Node runs matched exact transport bytes and cross-restored complete states
in both directions for native, dense and late-extension raw fixtures. Native
compact encoding medians fell 11–25%. Dense encoding medians fell 3–4% and
restore medians fell about 8% in both runs. Raw encoding timings varied. The
reports retain the initial trial and revisions that exposed and then reduced
encoding and dense restore overhead. The final compact and raw transport sizes
are 60,906, 285,442 and 1,691,963 bytes, respectively.

The real scheduler and save store with a controlled adapter processed 1,001
requests with two captures and two writes in both builds. The records matched
the initial and latest state. Indexed tile reads across the two compact writes
fell from 80,000 to 40,000. The delivery includes the operation probe and
both source-bound timing reports.

A level 2 campaign replay matched 30 full battle states over 150 active
seconds. Both engines resumed a compact save at 60 seconds and reached wave
7 with ten legal defenses, fixture resources and no cheats.

All 525 automated checks (519 Node, three Python SDK and three JVM policy) and
121 browser scenarios passed. The 31 runtime files total 402,884
bytes before integrity metadata, a change of +362 bytes
from 0.27.0. The 29 runtime files outside storage and the service worker
match 0.27.0 byte for byte. Android assembly and lint passed. The signed debug
APK is 3,405,848 bytes with SHA-256 `35519c84a9715cff83d151cc9a1e9661be7816cbb998d92fb5931fd78dfe1afa`. Android assets,
licenses and signing certificate passed inspection against the prior release.

Delivery requires offline recovery from a fresh bundle clone before canonical
fast-forward. The manifest records the artifact checksums and recovery evidence.
This one-time continuation preserved the recurring schedule and standing
instructions.

Resume from the verified 0.28.0 LATEST pointer. Measure full game validation
and transport validation in the autosave capture path. Keep validation at the
storage boundary, scheduler coalescence and slot/recovery behavior while
investigating duplicate board work. Physical device updates, sustained
performance, accessibility testing and GitLab publishing remain pending.

## Checkpoint validation — 0.29.0, 2026-11-19

Started from verified 0.28.0 at `a21f5fc97b04766ccbea4fb0a11645c0588ec807`. The canonical checkout, LATEST
and prior manifest agreed. The baseline passed 519 Node checks and built all
31 runtime files. Work used `performance/checkpoint-validation`. The read-only
GitLab probe exited 128 because authentication was unavailable. The remote
branch state remains uninspected.

Game validation checks all tile positions in row-major order with scalar
field checks. It rejects missing entries that the previous array iteration
could skip. Storage still performs its own validation and checks the numeric
bounds needed by the transport. Four cases cover missing entries, dense invalid
fields, retained signed values and exact compact restoration. Component
commits are `5e1a54a`, `3b6111e`, `9b15cf8`, `54749b1`.

Two Node runs matched exact checkpoint bytes and cross-restored both active
campaign fixtures. Native checkpoint preparation medians fell 42–59%. Dense
medians fell about 27%. Each game validation pass still reads 20,000 tiles.
The operation probe counted 20,000 fewer terrain arrays, numeric-key arrays,
modulos and floors in the source per pass. The scheduler and save store with a
controlled adapter captured and wrote the first and latest checkpoints from
1,001 requests. Sparse input now stops before encoding and leaves the last
valid checkpoint intact. No storage read or write timing was measured.

A level 2 campaign replay matched 30 full battle states over 150 active
seconds. Both engines resumed a compact save at 60 seconds and reached wave
7 with ten legal defenses, fixture resources and no cheats.

All 529 automated checks (523 Node, three Python SDK and three JVM policy) and
121 browser scenarios passed. The 31 runtime files total 403,240
bytes before integrity metadata, a change of +356 bytes
from 0.28.0. The 29 runtime files outside the engine and the service worker
match 0.28.0 byte for byte. Android assembly and lint passed. The signed debug
APK is 3,405,956 bytes with SHA-256 `50279e61561b58f76f7be4e23d1befddd7c735ce932815df4f7f97958be7ab9c`. Android assets,
licenses and signing certificate passed inspection against the prior release.

Delivery requires offline recovery from a fresh bundle clone before canonical
fast-forward. The manifest records the artifact checksums and recovery evidence.
This one-time continuation preserved the recurring schedule and standing
instructions.

Resume from the verified 0.29.0 LATEST pointer. Profile portable export and
import after checkpoint preparation, including duplicate full-board validation,
serialization and checksum costs. Retain validation at public boundaries and
checksum, format and slot compatibility. Physical device updates, sustained
performance, accessibility testing and GitLab publishing remain pending.

## Portable save parsing — 0.30.0, 2026-11-19

Started from verified 0.29.0 at `60399c865015f207b311fa7456b00ec251b589a4`. The canonical checkout, LATEST
and prior manifest agreed. The baseline passed 523 Node checks and built all
31 runtime files. Work used `performance/portable-save-scan`. The read-only
GitLab probe exited 128 because authentication was unavailable. The remote
branch state remains uninspected.

The bounded JSON scanner reads unescaped object keys directly and decodes
escaped keys before matching duplicate and unsupported names. Whitespace
and literal checks use scalar comparisons. CRC32 scans the same UTF-8 bytes
by index. Export still passes the full import boundary. Four parity cases
cover escaped and Unicode keys, malformed JSON, the exact 8 MiB limit and
checksum rejection. Component commits are `e038e51`, `659cfe0`, `a09f838`, `9880c07`.

Both Node runs matched code and payload bytes, independent CRC32, summaries,
and complete restored states across versions. Native, dense and raw code sizes
were 65,749, 305,413 and 2,012,207 bytes. Native import medians fell 15–16%,
dense imports fell 12–14%, and raw imports fell 9–18%. Dense and raw export
medians fell in both runs. Native export timings varied. Samples and exact
source fingerprints are in the delivery.

The operation probe reduced individual key parse calls from 358 to zero in
the native fixture, 4,358 to zero in the dense fixture, and 140,361 to one in
the raw fixture. That remaining call decodes the escaped key. The full scans,
parses, checksums and all eight boundary behaviors matched. The delivery
includes the source-bound probe and its reproduction script.

A level 2 campaign replay matched 30 full battle states over 150 active
seconds. Both engines resumed a compact checkpoint and a cross-version
portable code at 60 seconds and reached wave 7 with ten legal defenses,
fixture resources and no cheats.

All 533 automated checks (527 Node, three Python SDK and three JVM policy) and
121 browser scenarios passed. The 31 runtime files total 403,612
bytes before integrity metadata, a change of +372 bytes
from 0.29.0. The 29 runtime files outside the portable codec and the service worker
match 0.29.0 byte for byte. Android assembly and lint passed. The signed debug
APK is 3,406,020 bytes with SHA-256 `562bfe80d5f171986adde7b71335d691460f93c74e0553e98098bcb6c25f55d2`. Android assets,
licenses and signing certificate passed inspection against the prior release.

Delivery requires offline recovery from a fresh bundle clone before canonical
fast-forward. The manifest records the artifact checksums and recovery evidence.
This one-time continuation preserved the recurring schedule and standing
instructions.

Resume from the verified 0.30.0 LATEST pointer. Measure UTF-8 length checks
on individual export strings. Consider using a proven byte upper bound to
avoid encoding small values just to check their length. Retain exact Unicode
limits, descriptor checks, checksum verification and full portable readback.
Physical device updates, sustained performance, accessibility testing and
GitLab publishing remain pending.

## Portable UTF-8 checks — 0.31.0, 2026-11-19

Started from verified 0.30.0 at `09f8b4e8a7d7be400ac257f98a31e3e35014f1a6`. The canonical checkout, LATEST
and prior manifest agreed. The baseline passed 527 Node checks and built all
31 runtime files. Work used `performance/portable-utf8`. The read-only
GitLab probe exited 128 because authentication was unavailable. The remote
branch state remains uninspected.

The exporter bounds individual UTF-8 length by three bytes per UTF-16 code
unit and uses exact encoding when that bound leaves the answer uncertain.
Descriptor validation, complete code and payload limits, CRC32 and full
readback still run. Four parity cases cover long strings that fit, paired and
lone surrogates, overflow precedence before a later accessor, and exact 8 MiB
code boundaries. Component commits are `19885b3`, `62633fe`, `5fbac08`.

Both Node runs matched portable bytes, independent CRC32, preview summaries
and complete restored states across versions. Native export medians fell
28–29%, dense export medians fell 22%, and raw export medians fell 5–11%.
Import control timings varied. The operation probe counted 20,018 individual
UTF-8 conversions in each compact fixture and 20,019 in the raw fixture.
These fell to zero. Complete payload and code conversions and full readback
matched. A long ASCII value used one exact fallback, and the equally long
three-byte value exceeded the limit with the same error. The delivery includes
both benchmarks, eight matching scanner cases and the source-bound probe.

A level 2 campaign replay matched 30 full battle states over 150 active
seconds. Both engines resumed a compact checkpoint and a cross-version
portable code at 60 seconds and reached wave 7 with ten legal defenses,
fixture resources and no cheats.

All 537 automated checks (531 Node, three Python SDK and three JVM policy) and
121 browser scenarios passed. The 31 runtime files total 403,766
bytes before integrity metadata, a change of +154 bytes
from 0.30.0. The 29 runtime files outside the portable codec and the service worker
match 0.30.0 byte for byte. Android assembly and lint passed. The signed debug
APK is 3,406,084 bytes with SHA-256 `5616f00cd0cf3932eb16ff5dff739b0883c2ca13acf18a26dfe6e3696f94484a`. Android assets,
licenses and signing certificate passed inspection against the prior release.

Delivery requires offline recovery from a fresh bundle clone before canonical
fast-forward. The manifest records the artifact checksums and recovery evidence.
This one-time continuation preserved the recurring schedule and standing
instructions.

Resume from the verified 0.31.0 LATEST pointer. Profile portable export and
import during active browser input on typical and large codes. Measure the
cost of capture, validation, text conversion and clipboard handoff before
changing when the UI adopts results. Keep latest-intent and save-authorship
checks, exact portable bytes and cross-version restoration. Physical device
updates, sustained performance, accessibility testing and GitLab publishing
remain pending.


## Portable preview responsiveness checkpoint 0.32.0 — 2026-11-19

Resumed the clean local `rebuild/slimewar` branch from
`13d91549a786d7a9615f94ff6e9cebbc00f1056f`, matching the verified 0.31.0
`/workspace/slimewar-delivery/LATEST.json`. Worked in the separate
`performance/portable-browser-io` worktree. A read-only GitLab probe returned
exit 128 because credentials were unavailable. The remote branch remains
unverified. There was no push attempt.

Portable preview uses a cancellable worker above 98,304 UTF-16 code units.
Editing, clearing, leaving the menu or backgrounding the game discards pending
work. Worker startup or response failure can use the existing direct decoder.
The preview keeps confirmation, current-run ownership and the pending-result
save gate. Export and the clipboard control use the existing codec path.

The initial all-worker profile showed compact preview completion growing from
3.2 to 61.5 ms. The adaptive run kept compact completion at 3.5 ms versus 4.3
ms on 0.31.0. For the 2,012,207-byte raw fixture, first-frame delay fell from
89.4 to 8.7 ms and the scheduled focus probe from 88.9 to 5.2 ms. The complete
preview took 155.7 ms versus 86.3 ms. Exact exports, preview text and restored
codec state matched. These are Chromium probe results at 390 × 844. Device
input latency and clipboard transfer time remain unmeasured.

All 537 automated checks (531 Node, three Python and three JVM) and 124
Chromium scenarios passed. Eleven portable scenarios include compact routing,
worker cancellation across edits and menu visits, startup failure fallback,
read-only previews and a cached worker response offline. The level 2 battle
replay matched 30 full states through 150 active seconds, including compact
and cross-version portable restoration at 60 seconds. The codec and combat
engine match the prior release byte for byte.

The 32 web assets total 405,967 bytes before integrity metadata (+2,201 bytes).
Android assembly and lint passed. The debug APK is 3,407,236 bytes, SHA-256
`f2ae13e4a3dd92f4753f191e66bc526fbe14e3dcbc9edbaefda6f949b68604d7`. Regenerating the incremental
archive removed 46,824 bytes of gaps. The debug certificate and all packaged
assets and license files passed inspection. Physical device tests remain open.

Components are `f56532d`, `4ad39d9`, `7bba355`, `8e84bb7`, `9b4c64d`,
`18ce0cb` and `3384a31`. Promotion requires fresh bundle recovery, passing offline
validation and matching web assets. The recurring schedule and standing
instructions are intact.

Resume from the verified 0.32.0 LATEST pointer. Measure the longest frame gap
and clipboard handoff during large manual-slot export. Separate IndexedDB read,
checkpoint restoration, encoding and output assignment before changing export
execution. Preserve exact codes and current selection ownership. Verify offline
worker behavior and save retention on an Android device when one is available.
GitLab publication remains pending authenticated access.


## Manual-slot export checkpoint 0.33.0 — 2026-11-25

Resumed verified 0.32.0 at `7096ff27da9b4b91dc5edc349cc7baffa7cf46e8` on
`rebuild/slimewar`, matching `/workspace/slimewar-delivery/LATEST.json`. Resumed
implementation and offline evidence in `performance/portable-export-ui` after
an interrupted browser and Android verification request. The new read-only
GitLab probe returned exit 128 because no credentials were available. The
remote branch remains unverified and no push was attempted.

Manual backups use the same ordered save-store read and metadata validation.
The export worker restores and encodes the captured snapshot. Source changes,
menu departure and backgrounding cancel pending work. Failed worker startup or
transport uses the captured snapshot with the direct decoder and encoder.
Current-run export remains direct. The explicit Copy action is separate from
code creation. Portable checksums, full readback and import confirmation are
preserved.

The 0.32.0 baseline-only Chromium probe measured 161.8 ms in the portable
encoder for the 2,012,207-byte fixture. In the direct A/B run, the median longest
frame gap fell from 447.1 to 23.6 ms, while code completion rose from 225.5 to
289.8 ms. The compact fixture's frame gap fell from 36.4 to 17.5 ms and its code
completion rose from 31.0 to 89.1 ms. Both manual slot sizes use the worker.
The exported bytes and complete decoded state matched, and explicit Copy
produced the complete clipboard value. These checks use Chromium at 390 × 844.
Clipboard transfer time and physical device latency remain unmeasured.

All 538 automated checks (532 Node, three Python and three JVM) and 127 Chromium
scenarios passed. The 14 portable cases include duplicate activation, source and
menu cancellation, independent preview, fallback, damaged saves and an offline
cached export worker. An ordered snapshot regression checks a concurrent
slot write and corrupt metadata. The level 2 replay matched 30 full states over
150 active seconds, including compact and cross-version portable restoration.

The 33 web assets total 408,084 bytes before integrity metadata, up 2,117 bytes
from 0.32.0. The signed Android debug APK is 3,408,239 bytes, SHA-256
`8194e69663f0fb7b065c8c06c04c3dd948180f4684c58a3c6ab9a67e78379a7e`. Android assembly, JVM checks and lint passed. The bundled web assets,
licenses and debug certificate passed inspection. Installed Android lifecycle,
save retention and worker execution remain unverified.

Components are `ec4212d`, `a17fc7b`, `e3b51fc`, `658b00e`, `fa91f77`,
`f19fa26` and `dd10821`. Promotion requires fresh offline bundle recovery and
byte comparison. The recurring schedule and standing instructions are intact.

Resume from the verified 0.33.0 LATEST pointer. Profile the first defense
placement and subsequent rapid placements on a full 20,000-tile board.
Measure input dispatch, action and cost validation, checkpoint capture and
rendering before changing placement execution. Keep legal placements, prices
and recovery ordering. GitLab publishing remains pending authenticated access.


## Tower placement display checkpoint 0.34.0 — 2026-11-25

Resumed verified 0.33.0 at `2802cdf2c0e19766763f67a20c1366f963461888` on
`rebuild/slimewar`, matching `/workspace/slimewar-delivery/LATEST.json`. The
candidate used `performance/tower-placement-ui`. A read-only GitLab probe
returned exit 128 because credentials were unavailable. The remote branch
remains unverified and no push was attempted.

The HUD reuses the Flood coverage count while the map is static. Simulation,
map edits and run changes refresh the value as needed. The overview draws
new tower markers over its existing map pixels. Elevation and LOWTIDE edits
still rebuild those pixels. The ten-per-second simulation raster cadence and
final paused refresh remain in effect.

Chromium measured a first direct placement and 64 distinct barracks taps on
20,000-tile boards. In both cases one coverage scan became zero on the next
HUD paint. The fortified burst accepted all 64 taps and durably saved all
changes with one capture. The final state held 576 towers, 1,600 soldiers and
923,200 resources. Standalone and comparison profiles include input, quote,
placement, capture, encoding, HUD and Canvas timings. The browser overview
case confirms actual new marker pixels with zero background raster rebuilds,
and compares coverage with the stored board after LOWTIDE and pause.

All 539 automated checks (533 Node, three Python and three JVM) and 127
Chromium scenarios passed. An active level 2 replay matched 30 full states
through 150 seconds, including compact and portable restore at 60 seconds.
The engine, Flood, storage and portable codec match 0.33.0 byte for byte.

The 33 web assets total 408,662 bytes before integrity metadata, up 578 bytes.
Android assembly and lint passed. The signed debug APK is 3,408,487
bytes, SHA-256 `9ebcd1a4c445dd5961a2e044a8775a3b4c4b0cf5301f6efcc5e65fadaa937d8d`. Packaged assets, licenses and debug
certificate passed inspection. Android device behavior remains unverified.

Promotion requires an offline bundle recovery and matching browser assets.
This continuation preserved the recurring schedule and standing instructions.

Resume from the verified 0.34.0 LATEST pointer. Profile repeated five-second
autosaves on an unchanged build or paused map. Compare capture and encode time
with active progression. Preserve the most recent confirmed checkpoint, retry
transient failures, and keep ordinary manual and emergency saves in order.
GitLab publishing remains pending authenticated access.


## Confirmed idle autosave checkpoint 0.35.0 — 2026-11-25

Resumed verified 0.34.0 at `ca1c1d1ebadd085d9d3a32f229dabbc34654cece` on `rebuild/slimewar`, matching
`/workspace/slimewar-delivery/LATEST.json`. The separate candidate worktree
used `performance/idle-autosave`. The read-only GitLab probe returned exit 128
because credentials were unavailable. No push was attempted.

The periodic timer now retains an unchanged automatically saved preparation or
paused run after checking its durable receipt. A changed revision, pending
write, failed acknowledgment, replaced record or deleted record takes the
ordinary save path. Current-run capture and confirmed writes remain ordered.
Active waves, explicit manual slots and urgent lifecycle saves still follow
their existing paths. No automatic receipt is required to open a saved game.

A real Chromium and IndexedDB profile delivered 20.4 logical seconds in each
of three fixtures. In the two static fixtures four writes fell to zero, with
four receipt reads and exact timestamp and board retention. Each active fixture
made four durable writes. Three paired trials per fixture matched the complete
expected state at every interval. Separate probes counted capture validation,
encoding, storage commit and receipt-read elapsed time. Two stale harness
assertions were corrected and both affected checks were rerun successfully.

All 540 automated checks (534 Node, three Python and three JVM) and 131
Chromium scenarios passed. The four new idle cases cover settled snapshots,
failed writes, delayed acknowledgment and cross-connection replacement and
removal. A level 2 battle replay matched 30 full states through 150 seconds,
including compact and portable restore at 60 seconds.

The 33 web assets total 410,523 bytes before integrity metadata, up 1,861 bytes.
Android assembly and lint passed. The signed debug APK is 3,409,215 bytes,
SHA-256 `4980bcc993f8981d649013ba282bb0b796d9298a54353082b0fbf01d92246591`. The packaged web assets, licenses and signing
certificate passed inspection. Physical Android lifecycle, retention and
sustained performance remain unverified.

Promotion requires fresh offline bundle recovery and byte comparison. The
recurring schedule and standing instructions are intact.

Resume from the verified 0.35.0 LATEST pointer. Check campaign difficulty
progression across the ten regions with deterministic representative runs,
including later capture holds and Flood core assaults. Fix the earliest
reproducible progression blocker in a separate candidate. Preserve the
existing campaign unlock history and seed rules. GitLab publishing remains
pending authenticated access.


## Campaign progression and scouting checkpoint 0.36.0 — 2026-11-25

Resumed verified 0.35.0 at `9a92b335c64ae619d0c6f9d55698569196597b97` on
`rebuild/slimewar`, matching `/workspace/slimewar-delivery/LATEST.json`. The
candidate used `gameplay/campaign-progression`. A read-only GitLab probe
returned exit 128 because credentials were unavailable. No push was attempted.

The campaign audit used ordinary income, legal Sprout cannon placements,
source priority, upgrades and Nature’s pulse. It won all 100 default-seed
levels and all 66 representative trials across 22 levels and three seeds.
Every victory checkpoint round-tripped, and campaign continuation selected
the next legal mission. All 50 default-seed assault victories took 7.1 active
seconds with full home health. Capture victories took 31 to 539.7 seconds.
The playbook confirms that a fast source attack compresses the intended
assault difficulty progression. The audit prompted a briefing improvement
and preserved the existing battle rules for a separate balance pass.

Active campaign and replay briefings can scout an affordable Sprout cannon
tile using the current placement quote, the live map and the objective's
radius. The scout selects the cannon and moves the camera while keeping the
run paused. Ordinary input after resuming confirms and pays for construction.
Level 99 and Level 100 Chromium cases verify the actual radius, paused and
saved state, exact 70-point purchase, insufficient funds and source priority.

All 540 automated checks (534 Node, three Python and three JVM) and 133
Chromium scenarios passed. The 150-second level 2 battle replay matched
30 complete states including compact and portable restoration. The audit
engine, Flood, campaign, navigation and storage modules match 0.35.0.

The 33 runtime assets total 412,440 bytes before integrity metadata. The signed
Android debug APK is 3,409,911 bytes, SHA-256 `ca3daf723866e09b22c54cd8481d3c59be5d8bfe8c9c229efdcf70f694ccac85`.
Assembly and lint passed. The bundled assets, licenses and debug signature
passed inspection. Physical Android lifecycle and accessibility testing
remain pending.

Promotion requires a fresh offline bundle recovery and byte comparison.
The recurring schedule and standing instructions are intact.

Resume from the verified 0.36.0 LATEST pointer. Compare a defense-first opening
and the fast source playbook across early, middle and late assault missions.
Use the results to evaluate a narrowly scoped late-region pacing change. Keep
the requested 1,000-HP source, fixed capture durations, checkpoint layouts and
campaign unlock history. GitLab publication remains pending authenticated access.


## Late assault pacing checkpoint 0.37.0 — 2026-11-25

Resumed verified 0.36.0 at `53a0297eeb9841cda0dc47cfbac72cdc99d26b50` on
`rebuild/slimewar`, matching `/workspace/slimewar-delivery/LATEST.json`. The
candidate used `gameplay/assault-pacing`. A read-only GitLab probe returned
exit 128 because credentials were unavailable. No push was attempted.

New campaign and replay assaults receive progressively more opening Flood on
dry grass near the source from Chapter 6. The opening reserves five, three
and two cannon positions in the three late tiers where the original map
provides those sites. The source has 1,000 HP. New cells consume zero random
draws. Captures, tutorials and expedition generation use the prior opening
rules. Restoring checkpoints keeps their stored terrain and Flood. The mission
briefing explains how a pulse or a longer-range mortar can open an approach.

The direct rush won all 100 default-seed levels. All three sampled Level 100
rushes took 9.5 active seconds, up from 7.1. A separate breach route won all
36 trials and still reached 7.1 seconds in the late assaults. Strict defense-first
missed two of 39 extended trials. It timed out on Level 52 seed 24681357 and
lost Level 100 seed 42. The adapted defense-first script won all 54 trials.
It used legal mortars to recover those misses at 17.5 and 16.5 seconds with full
home health. These outcomes apply to the tested strategies and seeds.

All 543 automated checks (537 Node, three Python and three JVM) and 133
Chromium scenarios passed. The new campaign checks bind opening pads, original
seed state and older checkpoint placement compatibility. Level 100 still has a
legal scout and builds at the ordinary price after resuming. The 150-second
Level 2 battle matched 30 complete states through compact and portable restore.

The 33 runtime assets total 413,634 bytes before integrity metadata. The signed
Android debug APK is 3,410,355 bytes, SHA-256 `4c658b2fdd4b5709a9d37c3a2c7ab45a0da2d6423a6190ceb2510583709a45c9`.
Assembly, JVM checks and lint passed. Android assets, licenses and signing
certificate passed inspection. Installed device behavior remains open.

Promotion requires fresh offline bundle recovery and matching browser assets.
The recurring schedule and standing instructions are intact.

Resume from the verified 0.37.0 LATEST pointer. Exercise the briefing's new
mortar and pulse guidance through the mobile tutorial and actual play controls.
Measure whether players can find the counterplay when the source approach is
crowded. Preserve the existing objectives, seed handling and saved layouts.
GitLab publishing remains pending authenticated access.

## Late assault controls checkpoint 0.38.0 — 2026-11-26

Resumed verified 0.37.0 at `7d11fbd9024dfcd003ff10272f27616d2f32410b` on
`rebuild/slimewar`, matching `/workspace/slimewar-delivery/LATEST.json`. The
candidate used `gameplay/assault-counterplay`. The read-only GitLab probe
returned exit 128 because credentials were unavailable. No push was attempted.

Active campaign and replay assault briefings can scout an Ember mortar
position or show a pulse target. The mortar scout prefers clear sites at the
far edge of mortar range beyond cannon reach, with distance to home breaking
ties. A resource shortfall can be reported before earning the full 140-point
price. Build costs and site eligibility are checked again at placement.
Pulse preview focuses the source with nearby Flood and keeps play paused.
Arming in the active wave exits Pan and Inspect, focuses the map and exposes
a cancel control that works while paused. Casting requires a separate tile
selection. The tutorial explains the 2.2-tile radius, 25 active-second
cooldown and core immunity.

The first touch run exposed a mortar site that flooded at 0.6 active seconds.
An engine comparison ranked the sites at 0.5 seconds on all 50 assault levels
using seeds 0, 73491 and 42. At 3 seconds, 142 of the 150 far-range sites
were dry, up from 93 for the nearest-home ranking. Six trials favored the
nearer site and two had Flood on both. The recommendation uses the live
map, with placement subject to Flood movement after play resumes.

Level 100 Chromium tests used a 390×844 viewport, native touch and real
IndexedDB saves. Controlled frame time let the wave earn 50 resources and
advance two active seconds before a single 140-resource mortar purchase. The
mortar hit the core for 36 HP with source priority. The pulse preview and
paused cancel preserved the battle. A deliberate cast cleared ten Flood tiles
and left the core at 1,000 HP. The cooldown survived reload. The pulse lesson
appeared in both the mobile tutorial and the offline tutorial reference.

The Level 2 replay matched all 30 complete states over 150 seconds, including
compact and portable restoration. The engine, Flood, campaign and save
modules match 0.37.0. The build uses Node 24.22.1, npm 11.9.0, Chromium 155,
Python 3.12.14 and JDK 21. The offline dependency install, `npm run validate`,
`npm run test:android-tools` and `npm run android:build` passed. Only the
two browser-side runtime files changed. The 33 assets total 416,197 bytes
before integrity metadata.

The signed Android debug APK is 3,411,247 bytes, SHA-256
`08418beeb3fe197a7b135915b1d5ce9714f1f01151a2f8f061c3701559e78d4f`.
Assembly and JVM checks passed. Lint reported zero errors and three existing
warnings. Packaged assets, licenses and the signing certificate passed
inspection. Installed device behavior remains open.

All 543 automated checks (537 Node, three Python and three JVM) and 135
Chromium scenarios passed. Promotion requires fresh offline bundle recovery
and byte-for-byte comparison. The recurring schedule and standing instructions
are intact.

Resume from the verified 0.38.0 LATEST pointer. Check how the pause overlay
affects the visibility of a scouted mortar site or pulse target on small
screens and with large text. Improve visibility while keeping pause and
explicit action semantics. Preserve normal resumption, save compatibility and
rapid-input guards. GitLab publishing remains pending authenticated access.

## Paused scouting checkpoint 0.39.0 — 2026-11-26

Resumed verified 0.38.0 at `8282438c7b3ddd6ad31d54211aa796877735766a` on
`rebuild/slimewar`, matching `/workspace/slimewar-delivery/LATEST.json`. The
separate candidate used `gameplay/paused-scouting`. The read-only GitLab probe
returned exit 128 because credentials were unavailable. No push was attempted.

Campaign and replay scouting place the existing pause controls below the
fixed-size battlefield. The preview names the target and gives its column,
row and next action. The instructions remain visible during the pause, with
the current resource shortfall when relevant. Canvas focus carries the same
description for assistive technology. Incidental pointer motion leaves the
highlight on the target. A paused tap or Enter keeps the run read-only.
Resume and explicit navigation clear the preview. Ordinary pause, planning,
inspection and recovery retain their previous controls.

The paired Level 100 Chromium geometry check used touch, real IndexedDB and
the same starting campaign state for both versions. The baseline overlay covered
the mortar and pulse tile centers in 390×844 and 320×700 viewports. The new
layout exposed the same tiles in both viewports and kept the target readout,
instructions and Resume visible without further scrolling. The 320×700 pulse
check used large text. The phone acceptance tests also exercised paused input,
resumption and the ordinary pause layout. The mortar remained purchasable
after two active seconds. The pulse still cleared ten tiles, spared the core
and restored its cooldown on reload.

The Level 2 replay matched 30 complete states over 150 seconds, including
compact and portable restoration. The game engine, campaign and persistence
modules match 0.38.0. Offline dependency installation, `npm run validate`,
`npm run test:android-tools` and `npm run android:build` passed. The 33 runtime
assets total 418,281 bytes before integrity metadata. Four runtime files
changed and no dependencies were added.

Android assembly, three JVM checks and lint passed with zero errors and three
existing warnings. The signed debug APK is 3,411,879 bytes, SHA-256
`7fd161adcdc809a6e5fede38d76801ed350bee8537b603d4ae83eb78d9e4a7d6`.
Packaged assets, licenses and the update certificate passed inspection.
Installed device behavior remains open.

All 543 automated checks (537 Node, three Python and three JVM) and 135
Chromium scenarios passed. Promotion requires a fresh offline bundle clone
and byte-for-byte comparison. The recurring schedule and standing instructions
are intact.

Resume from the verified 0.39.0 LATEST pointer. Exercise preview lifetime
across successful resource and Flood cheats and across a held pointer plus
keyboard navigation with Preview Before Building enabled. Refresh guidance when
its inputs change and keep placement confirmation tied to a fresh request.
GitLab publishing remains pending authenticated access.

## Scouting input and guidance checkpoint 0.40.0 — 2026-11-26

Resumed verified 0.39.0 at `ca834713b7ea05d85038bf8cf6b3e138420eaaf7` on
`rebuild/slimewar`, matching `/workspace/slimewar-delivery/LATEST.json`. The
candidate used `gameplay/scout-lifetime`. The read-only GitLab probe returned
exit 128 because credentials were unavailable. No push was attempted.

An archived 0.39.0 build reproduced both Level 100 defects through normal
touch and keyboard controls. Enabling Unlimited resources left the mortar's
40-resource shortfall visible. Releasing a touch after Arrow Right dismissed
the scout could stage a mortar plan on the original tile.

The preview now retains its tile and action type and derives the hint from
the current placement quote or pulse coverage. Cheat changes refresh the
hint while play stays paused. A clear site keeps its coordinates and shows
the updated shortfall when resources become limited again. LOWTIDE dismisses
the pulse preview when it clears the surrounding Flood. Unknown codes leave
the current preview intact. The preview owns pending pointer input, so
entering or leaving it cancels the previous contact. Enter stays read-only
at every zoom. A new input can stage a plan, with the ordinary live quote
and an explicit confirmation after resuming required to spend resources.

The new Chromium cases used native touch, keyboard and real IndexedDB in a
390×844 viewport. Unlimited resources covered the shortfall without adding
to the balance. Turning off cheats restored the shortfall. SEEDBANK raised
the balance from 100 to 1,100 with the same target. LOWTIDE cleared the
surrounding Flood while the 1,000-HP core, elapsed time and cooldown stayed
fixed. Enter at overview zoom preserved the target and save. A released
stale touch made no proposal, a fresh touch did and a single confirmation
after resuming built one mortar for exactly 140 resources.

All 543 automated checks (537 Node, three Python and three JVM) and 137
Chromium scenarios passed. The Level 2 replay matched 30 complete states
over 150 seconds, including compact and portable restore. Offline dependency
installation, `npm run validate`, `npm run test:android-tools` and `npm run
android:build` passed. Gameplay engine and persistence modules match 0.39.0.
The 33 runtime assets total 419,164 bytes before integrity metadata, with
two changed runtime files and zero added dependencies.

The signed Android debug APK is 3,412,211 bytes, SHA-256
`7b5bef621053ae88480202aba069d859d97100d102674619c9d023a745601f6a`.
Android assembly and lint passed with zero errors and three existing
warnings. Packaged assets, licenses and the previous signing certificate
passed inspection. Physical Android behavior remains open.

Promotion requires fresh offline bundle recovery and byte comparison. The
recurring schedule and standing instructions are intact.

Resume from the verified 0.40.0 LATEST pointer. Exercise campaign assault
briefings where Flood occupies all legal cannon sites or the pulse is on
cooldown. Verify the player can find and act on the next available defense
while the briefing keeps play paused. Preserve live placement quotes and
explicit confirmation. GitLab publishing remains pending authenticated access.

## Assault options checkpoint 0.41.0 — 2026-11-26

Resumed verified 0.40.0 at `fe08f62285e12d54ffa5a872fe6ef06d929e93a2` on
`rebuild/slimewar`, matching `/workspace/slimewar-delivery/LATEST.json`. The
candidate used `gameplay/assault-options`. The read-only GitLab probe returned
exit 128 because credentials were unavailable. No push was attempted.

Campaign and replay assault briefings now show current cannon and mortar
availability, funding shortfalls and Nature’s pulse recharge. The top action
favors a funded cannon or mortar that can reach the core, then a ready pulse
or a clear mortar position that needs resources. When those options are
unavailable, the briefing opens a read-only home preview. The other scouts
remain available for manual review and every placement rechecks the live
quote through the ordinary game controls.

The actual Level 100 seed 4 engine reached 25 flooded cannon sites and 13
clear mortar sites at 20 active seconds with a 25-second pulse cooldown.
The touch run selected the funded mortar, kept the checkpoint intact while
paused, then resumed and confirmed one 140-resource build. With source
priority the mortar hit the core for 36 HP. In the second fixture, nine
legal barriers took the remaining mortar sites. The home review preserved
the paused checkpoint. After 25.1 active seconds, the same briefing offered
the ready pulse and kept casting explicit.

The home recommendation appeared above the mission details and fit in the
320×700 viewport with large text. The prior below-card layout failed that
same visibility check. The funded mortar touch case used 390×844.

An exact 25-second wave tick on 0.40.0 left a negative timer residue and
failed checkpoint validation. The rollover now clamps the post-subtraction
timer to zero when it crosses the boundary within the existing tolerance.
The new regression covers 25 and 50 active seconds, compact save and restore,
and the following simulation tick. The archived engine reproduced the
failure. The current engine passed, and the separate 150-second Level 2
replay matched all 30 complete states exactly, including both save restores.

Fixed-step engine samples used 30, 60 and 120 updates per second at 1× and
2× speed. Four of six 0.40.0 schedules failed checkpoint validation and the
next tick at the first wave boundary. All six passed through that boundary on
0.41.0. These are simulation schedules.

Offline dependency installation, `npm run validate`, `npm run test:android-tools`
and `npm run android:build` passed. The 33 runtime assets total 421,622 bytes
before integrity metadata, with three changed files and zero added dependencies.
The signed Android debug APK is 3,413,051 bytes, SHA-256
`6d4a8de3a7f7f63a67360bf6b4d203ae575c4cb76eecab16bfdd80cb87a6b685`.
Android assembly and all three JVM checks passed. Lint reported zero errors
and three existing warnings. Assets, licenses and signing certificate passed
inspection. Physical Android behavior remains open.

All 544 automated checks (538 Node, three Python and three JVM) and 139
Chromium scenarios passed. Promotion requires a fresh offline bundle clone
and byte-for-byte build comparison. The recurring schedule and standing
instructions are intact.

Resume from the verified 0.41.0 LATEST pointer. Exercise browser pause,
automatic checkpoint and manual restore around ordinary wave boundaries at
1× and 2×. Verify elapsed time, resources, pulse recharge and campaign
progression through mixed frame intervals. Keep the existing play controls
and checkpoint format. GitLab publishing remains pending authenticated access.

## Wave checkpoint and pulse recharge checkpoint 0.42.0 — 2026-11-26

Resumed verified 0.41.0 at `f0352810ba5fa6c768f0ee0425bf8fd7ed36bacc` on
`rebuild/slimewar`, matching `/workspace/slimewar-delivery/LATEST.json`. The
candidate used `gameplay/wave-checkpoints`. The read-only GitLab probe
returned exit 128 because credentials were unavailable. No push was attempted.

The archived 0.41.0 engine cleared the wave boundary while leaving a positive
pulse timer residue in four of six fixed-step test schedules. The schedules
used 30, 60 and 120 updates per second at 1× and 2× speed. After exactly 25
active seconds, a real compact save could show a false one-second countdown
and reject a cast. The new countdown uses the same tolerance as wave rollover.
The pulse button and mission briefing read the effective cooldown without
rewriting older checkpoints. Positive remaining time outside that tolerance
still blocks casting. The button updates on the frame the pulse recharges.

The new engine regression covers mixed intervals, exact expiry and a compact
checkpoint restore. It covers an older near-zero cooldown and a genuine
positive delay. All six fixed-step schedules can now cast immediately after
compact restore. Their wave counts and source health are preserved. The
150-second Level 2 replay matched all 30 complete states exactly, including
compact and portable restores.

The 390×844 Chromium scenarios seeded an ordinary Level 2 wave, then
delivered 10, 20, 30 and 40 ms frame intervals through real pause controls.
The 1× case restored the automatic record. The 2× case saved a manual slot,
advanced at the boundary, changed speed and loaded the slot at its saved
speed. Both restored the complete paused battle and froze elapsed time,
income and pulse recharge. Both reached wave 2 at 25 active seconds with
2,600 resources, an enabled pulse button and a zero cooldown in the save.
A fresh pulse and mixed frames continued the wave while preserving campaign
progress. The manual slot retained its original checkpoint.

Both archived 0.41.0 browser scenarios reproduced the nonzero saved
cooldown. The intermediate fix for the engine alone still left the button
disabled on the 1× rollover frame. Updating the HUD at the recharge event
passed both scenarios.

Offline dependency installation, `npm run validate`, `npm run test:android-tools`
and `npm run android:build` passed. The build has 33 runtime assets totaling
422,069 bytes before integrity metadata, three changed files and zero added
runtime dependencies. The signed Android debug APK is 3,413,243 bytes, SHA-256
`855ac3685c9c2c9fa7f435db0e1031f144a3e1c0997337ae551bd63dbee44d01`.
Assembly and the three JVM checks passed. Lint reported zero errors and three
existing warnings. Assets, licenses and the update certificate passed inspection.
Physical Android testing remains open.

All 545 automated checks (539 Node, three Python and three JVM) and 141
Chromium scenarios passed. Promotion requires fresh offline bundle recovery
and byte-for-byte build comparison. The recurring schedule and standing
instructions are intact.

Resume from the verified 0.42.0 LATEST pointer. Exercise an ordinary capture
near its required hold time through pause, save and restore. Check the result
screen and the next campaign mission unlock after resuming at the saved
speed. Preserve explicit controls and the existing checkpoint format.
GitLab publishing remains pending authenticated access.

## Capture checkpoint and clock display 0.43.0 — 2026-11-27

Resumed verified 0.42.0 at `ce41138818ec21a9d335bb9bc407bf9f289ff913` on
`rebuild/slimewar`, matching `/workspace/slimewar-delivery/LATEST.json`. The
candidate used `gameplay/capture-checkpoints`. The read-only GitLab probe
returned exit 128 because credentials were unavailable. No push was attempted.

A normal Level 1 capture with seed 4 and a Sprout cannon at (5,3) produced
28.999999999999996 seconds at the 29-second mark. The old display showed 28.
At victory, elapsed time could be 29.999999999999996 while the hold was 30,
and the old result screen showed `0:29`. Whole-second displays now apply a
1e-8-second tolerance. Actual battle time, victory rules and persisted fields
retain their original values. In a strict 150-second replay, all 30 complete
states matched 0.42.0 through compact and portable restores.

Two 390×844 Chromium cases used native touch, ordinary engine placements and
the real IndexedDB save store. The 1× case paused on the 29-second HUD
boundary, then reloaded the automatic checkpoint with 29.9 seconds held.
The 2× case saved slot 1 at 29.9 seconds, advanced at a different speed,
then restored the paused battle at 2×. Pause and restore preserved the
hold, clocks, resources, defenses and both nodes. One explicit resume and
the final frame finished the hold in each case. The debrief displayed
`0:30`, progress recorded Level 1 once and **Next campaign level** opened a
durable Level 2 checkpoint. The manual slot retained its original battle.

Offline dependency installation, `npm run validate`, `npm run test:android-tools`
and `npm run android:build` passed. The build has 33 runtime assets totaling
422,220 bytes before integrity metadata, two changed files and zero added
runtime dependencies. The signed Android debug APK is 3,413,335 bytes, SHA-256
`2f148836ecd2af8033c3e07726003d449dd7e845013ebe5e6d408860949192de`.
Assembly and the three JVM checks passed. Lint reported zero errors and three
existing warnings. Assets, licenses and the update certificate passed inspection.
Physical Android testing remains open.

All 545 automated checks (539 Node, three Python and three JVM) and 143
Chromium scenarios passed. Promotion requires a fresh offline bundle clone
and byte-for-byte build comparison. The recurring schedule and standing
instructions are intact.

Resume from the verified 0.43.0 LATEST pointer. Check display and placement
quotes around whole-resource thresholds under ordinary income, pause and
restoration. The Level 1 capture ends with a raw balance slightly below the
mathematically expected 3,030 and the current floor displays 3,029. Verify
the spending boundary with legitimate quotes before adapting display or
economy rules. GitLab publishing remains pending authenticated access.

## Whole-resource purchase checkpoint 0.44.0 — 2026-11-27

Resumed verified 0.43.0 at `478e2d13499913e8d9db530d400e55e3b1086373` on
`rebuild/slimewar`, matching `/workspace/slimewar-delivery/LATEST.json`. The
candidate used `gameplay/resource-thresholds`. The read-only GitLab probe
returned exit 128 because credentials were unavailable. No push was attempted.

An ordinary Level 1 battle with seed 4 spent 70 points on its first cannon.
After earning 40 or 43 points, its restored balance could be
69.99999999999997 or 72.99999999999997 respectively. The archived engine
declined a clear 70-point construction and a 73-point upgrade. The new
whole-point rule covers a gap of at most 1e-8. The HUD, Home reserve, debrief,
scouting shortfalls and purchase quotes use that rule. Successful spending
at the boundary clamps a tiny negative remainder to zero. The engine saves
the raw bank and pays continuous upkeep and repairs from the exact balance.

The paired engine checks used compact save and restore after ordinary
income. Both 0.44.0 purchases succeeded and left zero resources. The new
placement regression also verifies that 69.9999 cannot buy a 70-point tower
and that passive one-point upkeep still requires a full point. The
150-second replay matched all 30 complete battle states exactly through
compact and portable restoration.

The new 390×844 Chromium cases used native touch, mixed frame intervals and
real IndexedDB. At 1×, automatic reload kept the raw bank just below 70,
displayed 70, and offered a legal cannon proposal while paused. Confirmation
became available after resuming and paid for one cannon. At 2×, manual slot
restore kept the saved speed and raw bank just below 73. One upgrade reached
level 2 for 73 points and left slot 1 intact. Both purchases left a valid zero
bank. Both natural capture debriefs now display 3,030 points for the earned
balance reported just below that integer.

Offline dependency installation, `npm run validate`, `npm run test:android-tools`
and `npm run android:build` passed. The build has 33 runtime assets totaling
422,802 bytes before integrity metadata, three changed files and zero added
runtime dependencies. The signed Android debug APK is 3,413,563 bytes, SHA-256
`53c96aa7862f004dc8cb42cabd02956a31fde7d9aa297573c61cf4c59c48230b`.
Assembly and all three JVM checks passed. Lint reported zero errors and three
existing warnings. Assets, licenses and the update certificate passed inspection.
Physical Android testing remains open.

All 546 automated checks (540 Node, three Python and three JVM) and 145
Chromium scenarios passed. Promotion requires a fresh offline bundle clone
and byte-for-byte build comparison. The recurring schedule and standing
instructions are intact.

Resume from the verified 0.44.0 LATEST pointer. Exercise foundry charge and
terrain edit confirmations at restored whole-price boundaries through the
usual play controls. Verify quotes as the balance changes and that each
confirmed action spends once. Keep the exact continuous upkeep and raw
checkpoint balance. GitLab publishing remains pending authenticated access.

## Foundry and terrain purchase checkpoint 0.45.0 — 2026-11-27

Resumed verified 0.44.0 at `b3b562ff303ae2feb450d95f822fede7ae846316` on
`rebuild/slimewar`, matching `/workspace/slimewar-delivery/LATEST.json`. The
isolated candidate used `gameplay/construction-quotes`. The read-only GitLab
retry reached the remote and needed authentication. Local recovery uses the
versioned delivery bundle.

On 0.44.0 the Foundry offered both batches at an empty reserve. A touch on
**Craft 1** then produced a generic refusal. The inspector now shows the
current resource shortfall or remaining room for each batch with native
button availability. Both quoting and crafting use the same whole-point
purchase rule. A successful craft refreshes the controls immediately, so
additional activations at a depleted reserve preserve its success message.

The 390×844 mobile Chromium case earned `49.99999999999999` from ordinary
income. A real IndexedDB manual slot preserved that balance and the paused
wave through a `tile-runs-v1` restore. After resume, a native tap and 99
immediate activations paid 50 once, left zero points and preserved the
success message. That charge deployed one 500-HP ward. The original slot
survived. The same scenario checked both controls at 99 and 100 charges
while the reserve still covered either price.

On 0.44.0 eleven living barriers depleted a 30-point terrain reserve to 29
while the review was open. A native tap before the HUD updated discarded the
review when confirmation failed. Valid heights can now be reviewed before
funding. Confirmation follows the live reserve and rechecks revision, heights
and affordability before consuming the review. The new mobile case verifies
that the stale tap leaves the preview open and that it completes once after
funds recover. A second case earned `29.999999999999996`, preserved it in a
manual slot, applied one 30-point edit to a zero reserve and retained the
result after automatic reload. Continuous upkeep still uses the exact bank.

Node 24.22.1, npm 11.9.0, Java 21 and Android SDK 36 ran the offline setup,
build and checks. The 150-active-second comparison matched all 30 full
battle states across compact and portable restoration. The static build has
33 runtime files totaling 424,778 bytes before integrity metadata. The signed
APK is 3,414,255 bytes, SHA-256
`1d7dbf4dea506c0d1aa0ed50c44de4f771fe1669fd52c61972851e7a76159370`.
Assembly, three JVM checks and the asset and signature audit passed. Lint
reported zero errors and three existing warnings. Fresh offline assembly
removed 51,869 bytes of incremental APK overhead. Physical Android testing
remains open.

All 542 Node checks and three Python tooling checks passed. The delivery
manifest records the complete Chromium matrix, artifact hashes and offline
recovery. Promotion uses a clean fast-forward and a verified recovery clone.
The recurring schedule and standing instructions are intact.

Resume from the verified 0.45.0 LATEST pointer. The tower inspector still
offers **Upgrade** without showing the price or resource shortfall. Verify
its live quote around the restored 73-point purchase case. Check Barracks
attack-rate previews against the established five soldiers, 100 HP and
independent respawn behavior. GitLab publishing awaits authenticated access.

## Tower upgrade quote checkpoint 0.46.0 — 2026-11-27

Resumed verified 0.45.0 at `d71571b2ed8095f151753797e37cf5e564396d92` on
`rebuild/slimewar`, matching `/workspace/slimewar-delivery/LATEST.json`. The
isolated candidate used `gameplay/upgrade-quotes`. A read-only GitLab probe
reached the repository endpoint and required authentication.

The old inspector offered an enabled, unpriced **Upgrade** with an active
reserve just below 72 and a 73-point cannon cost. The panel now shows the
price, exact shortfall and projected level, structure health and base attack
interval where applicable. The quote and purchase share one engine calculation.
The next tier refreshes in the same action frame. An imported, valid save
could also hold a destroyed Barracks that the old purchase revived for 168
points. The new guard requires a living defense and preserves the reserve
and squad when it rejects that purchase.

A 390×844 Chromium case restored a real IndexedDB `tile-runs-v1` slot with
raw `72.99999999999999` points at 2× speed. After resuming, 100 activation
attempts paid 73 once, reached level 2 and left zero points. The same frame
showed the 98-point next tier and retained the success message. A separate
large-text mobile case bought both Barracks upgrades for 168 and 224 points.
Tower maximum health advanced from 150 to 185 to 220, and the displayed base
soldier interval advanced from 1.20 to 1.00 to 0.80 seconds. The five soldiers'
health, identifiers and timer values matched before and after both purchases
and after automatic reload. A Node check separately exercised two soldiers
with different active respawn countdowns and matched the preview to a real shot.

The 150-active-second comparison matched all 30 full battle states through
four paid upgrades, compact restore and portable restore. Offline installation,
`npm run validate` and all 544 Node checks passed. The static build contains
33 runtime files totaling 427,697 bytes before integrity metadata. The signed
APK is 3,415,091 bytes, SHA-256
`f3c6118537cf4b3fe6c5207e2b3616bc27f91cbacdc635e5c47ff52dec11dc46`.
Three Python tooling checks, Android assembly, three JVM checks and APK asset
and signature verification passed. Lint reported zero errors and three existing
warnings. Physical Android testing remains open.

The delivery manifest records the complete Chromium matrix, artifact hashes and
recovery from the Git bundle. Promotion uses a clean fast-forward after offline
recovery. The recurring schedule and standing instructions are intact.

Resume from the verified 0.46.0 LATEST pointer. The live guided practice covers
build, start, income, positioning and the objective. Extend it with optional
construction guidance for crafting and deploying a Foundry ward and reviewing
and confirming a Terrain Works edit. Use the existing practice controls and
retain its separate campaign progress. GitLab publishing awaits authenticated
access.

## Optional construction practice checkpoint 0.47.0 — 2026-11-28

Resumed verified 0.46.0 at `deb273b0dc8e5aec906e1629e5f4a0cea20575ae` on
`rebuild/slimewar`, matching `/workspace/slimewar-delivery/LATEST.json`. The
isolated candidate used `gameplay/construction-practice`. The read-only
GitLab probe reached the repository endpoint and required authentication.

The archived guided tutorial exposed only its five core lessons. The lesson
selector now offers three optional construction lessons for crafting a
Foundry charge, deploying a prepaid ward, and reviewing and applying a Terrain
Works edit. The five core goals still drive the summary and recommendation.
The guide finds a nearby building site or opens the relevant inspector control.
Players place defenses, spend points and confirm terrain through the usual
controls, with pause and live affordability rules applied to every action.

Construction observations use living defenses, stored charges and a committed
terrain revision. A living ward also establishes that a charge was used. The
report reads these facts from the existing save, so all three lessons can be
recovered after reload. It uses one scan over defenses and reads neither map
tiles nor transient events. All 19 targeted report checks passed, including
insufficient resources, review before confirmation, loss of current evidence,
compact restore and ended tutorials.

A 390×844 Chromium case used native touch and real IndexedDB. Seven focus
requests preserved the battle state. The test spent 180 for a Foundry, 50 for
one charge, 180 for Terrain Works and 30 for one +10 tile edit, leaving zero.
A living 500-HP ward and one committed terrain revision survived paused reload.
All three optional checks recovered, with five core goals and zero campaign
unlocks. Separate engine-guidance evidence earned the same reserve from
ordinary income and compared both compact and portable reconstruction.

The strict 150-active-second replay matched all 30 complete battle states.
The static build contains 33 runtime files totaling 432,339 bytes before
integrity metadata. The signed APK is 3,416,731 bytes, SHA-256
`7c8968512a557a69cf13e38a83ed8cccbdd1b332684aabcdd0c17e3d14669390`.
Three Python tooling checks, Android assembly, three JVM checks and APK asset
and signature verification passed. Lint reported zero errors and three existing
warnings. Physical Android testing remains open.

The delivery manifest records the full Node and Chromium matrices, artifact
hashes and offline bundle recovery. Promotion uses a clean fast-forward after
recovery. The recurring schedule and standing instructions are intact.

Resume from the verified 0.47.0 LATEST pointer. Extend guided practice to the
Barracks route and upgrade controls. Teach a reachable rally point and the
projected base attack interval while retaining five 100-HP soldiers with
independent timers. Use ordinary tutorial actions and observed save facts as
in the construction lessons. GitLab publishing awaits authenticated access.

## Optional Barracks practice checkpoint 0.48.0 — 2026-11-28

Resumed verified 0.47.0 at `2abca5c35ad51c19d3bfcd1844bcb7910dddeda8` on
`rebuild/slimewar`, matching `/workspace/slimewar-delivery/LATEST.json`. The
isolated candidate used `gameplay/barracks-practice`. The read-only GitLab
probe reached the repository endpoint and required authentication.

The guided tutorial now offers a rally lesson and an upgrade lesson under
**Optional Barracks**. Focus opens the live controls. At a new Barracks,
focus can offer one traversable adjacent tile using the soldier movement rule.
It fills default coordinate fields and preserves a custom draft. The rally
applies through **Set rally point**. The upgrade lesson previews the live price
and base attack interval through the same quote the purchase uses. The five
core goals still drive the summary and recommendation.

A living Barracks with a stored rally or a purchased level supplies the
corresponding lesson check. Clearing a rally clears that check. The report
uses saved battle facts and the ordinary terrain and upgrade controls handle
changes. All 21 targeted report tests passed, including exact affordability,
both upgrade tiers, timers, clearing and restored observations.

A 390×844 native-touch Chromium case used real IndexedDB, verified six focus
operations, kept manually entered coordinates and set a legal rally. The
player spent 160 points on the Barracks and 168 on one upgrade, leaving zero.
The preview shortened the soldier base attack interval from 1.20 to 1.00
seconds. All five 100-HP soldier records and the rally survived the purchase.
A paused reload recovered both checks and campaign progress stayed empty.
An independent natural-income check refused 167 points, paid 168 once, and
recovered both observations from compact and portable saves.

The strict 150-active-second replay matched all 30 full battle states through
four upgrades and both save formats. The static build contains 33 runtime
files totaling 435,977 bytes before integrity metadata. The signed APK is
3,418,039 bytes, SHA-256
`273fc3eeb692ba1f6b658aee2a2289cff3c869327b39b09db49e0693ba6e47f0`.
All 549 Node checks, three Python tooling checks, three JVM checks and 151
Chromium cases passed. The APK asset and signature audit passed. Lint reported
zero errors and three existing warnings. Physical Android testing remains open.

The delivery manifest records artifact hashes and offline bundle recovery.
Promotion uses a clean fast-forward after recovery. The recurring schedule
and standing instructions are intact.

Resume from the verified 0.48.0 LATEST pointer. Extend guided practice to
attack tower target priorities. Use the existing selector, explain what each
priority changes and infer the practice observation from a current tower
order. Retain the five core goals and separate campaign progress. GitLab
publishing awaits authenticated access.

## Optional targeting practice checkpoint 0.49.0 — 2026-11-28

Resumed verified 0.48.0 at `188d3ec5dff763b596b4aa05aab7b1a71af27db4` on
`rebuild/slimewar`, matching `/workspace/slimewar-delivery/LATEST.json`. The
isolated candidate used `gameplay/targeting-practice`. The read-only GitLab
probe reached the repository endpoint and required authentication.

The new **Optional targeting** lesson explains **Nearest the home**,
**Strongest Flood**, **Weakest Flood** and **Flood source first**, including
the source order’s range limit and fallback. Practice focus finds a nearby
cannon site or opens a living attack tower’s selector. Normal selector input
issues the order. The inspector and the lesson share the engine’s supported
tower types and priority values. The lesson observes a saved custom order
on a living tower and reopens when all living orders return to the default.
The five core goals still drive the summary and recommendation.

All 23 targeted report checks and 16 expansion engine checks passed. A
390×844 Chromium case used real IndexedDB and four focus operations that
preserved the battle state. It built one 70-point cannon and used the normal
selector for all priorities. A paused reload restored **Flood source first**
and its completed check. After resume, **Nearest the home** reopened the
check. Campaign progress stayed empty. An independent gameplay comparison
matched nine complete states, recovered the source order through compact
and portable saves and verified the reset.

The strict 150-active-second replay matched all 30 complete battle states
through four upgrades and both save formats. The static build contains 33
runtime files totaling 437,417 bytes before integrity metadata. The signed
APK is 3,418,571 bytes, SHA-256
`c71f407b408cc67d68caf2516f92cfa96ade76c002eb1f43e93dc11c958b77dd`.
Three Python tooling checks, Android assembly, three JVM checks and APK asset
and signature verification passed. Lint reported zero errors and three
existing warnings. Physical Android testing remains open.

The delivery manifest records the full Node and Chromium matrices, artifact
hashes and offline bundle recovery. Promotion uses a clean fast-forward after
recovery. The recurring schedule and standing instructions are intact.

Resume from the verified 0.49.0 LATEST pointer. Add a read-only preview of
what the selected attack tower’s current priority would target. Reuse the
actual selection rule, show why source-first falls back when appropriate,
and keep large-map inspection work bounded. Verify the preview in active,
paused and restored battles. GitLab publishing awaits authenticated access.

## Live targeting preview checkpoint 0.50.0 — 2026-11-28

Resumed verified 0.49.0 at `dbbdc75d9f5e55152fbddbaea185141c3b4a2089` on
`rebuild/slimewar`, matching `/workspace/slimewar-delivery/LATEST.json`. The
isolated candidate used `gameplay/target-preview`. The read-only GitLab
probe reached the repository endpoint and required authentication.

The attack tower inspector now shows the current primary target’s column,
row, health and the tower’s effective range. Source-first explains whether
the core is out of range or defeated when it falls back. An empty attack
range reports no target. The preview shares combat’s selection rule and
upgraded range calculation. Only the visible selected attack tower requests
a preview at the normal HUD cadence. Each search reads at most 81 tile
positions. The corner fixture read 36, and ineligible towers read zero.

The preview reflects actual combat even when an imported checkpoint contains
a zero-HP source and positive slime on its tile. The existing selector can
choose that source tile. The preview reports the selection and its recorded
HP in that case. The separate eight-case comparison also matched ordinary
fallbacks, all four priorities, splash and chain primary targets, empty range,
and restoration through both compact and portable saves.

In 390×844 Chromium with real IndexedDB, the player selected two source-first
cannons and an empty-range cannon through ordinary controls. On the first active
frame the fallback tile dropped from 26 to 4 HP and the in-range core dropped
from 1,000 to 978 HP. The inspector reflected both hits. After paused reload,
opening the towers through the Defense roster recovered both previews and the
saved orders. Inspecting them preserved the durable battle state.

The strict 150-active-second replay matched all 30 complete battle states
through four upgrades and both save formats. The static build contains 33
runtime files totaling 439,464 bytes before integrity metadata. The signed
APK is 3,419,287 bytes, SHA-256
`98a89976a5f0a157b8ac5932062b6873a9cf8d097991197a946136a5a91cb92b`.
Three Python tooling checks, Android assembly, three JVM checks and APK asset
and signature verification passed. Lint reported zero errors and three existing
warnings. Physical Android testing remains open.

The delivery manifest records the full Node and Chromium matrices, artifact
hashes and offline bundle recovery. Promotion uses a clean fast-forward after
recovery. The recurring schedule and standing instructions are intact.

Resume from the verified 0.50.0 LATEST pointer. Add a visible battlefield
marker for the active target preview and a way to focus its tile from the
inspector. Reuse the existing preview result and camera navigation. Verify
that changes to target, selection, pause and restore update the marker while
retaining bounded tile reads. GitLab publishing awaits authenticated access.

## Battlefield target marker checkpoint 0.51.0 — 2026-11-29

Resumed verified 0.50.0 at `a5dfb4d32ad0501467ad99203f2488a3813f7c4e` on
`rebuild/slimewar`, matching `/workspace/slimewar-delivery/LATEST.json`. The
isolated candidate used `gameplay/target-marker`. The read-only GitLab probe
reached the repository endpoint and required authentication.

A high-contrast static ring marks the selected attack tower's displayed target
in the detailed battlefield and overview. The renderer consumes a copy of the
inspector's preview point and clips by viewport. Drawing the ring adds zero
tile reads and zero overview raster rebuilds. Changing the target tile or
clearing the preview participates in the same paint signature.

**Focus target on map** brings the displayed tile into view and retains the
tower selection. Paused focus uses the existing scout layout to show the map
above the pause controls. The button disables for an empty range. Focus goes
through the existing coalesced map navigation queue. A held press is bound to
its displayed tower and coordinates, and a queued request is checked again
before navigation. The normal validation and checkpoint flow applies to
battle commands, while camera focus uses view state only.

The 390×844 Chromium case used native touch, a held Space press and real
IndexedDB. The marker followed the preview in live play and was visible while
paused, including after reopening the tower from the roster on reload. The
case checked viewport clipping, Home and selection changes, empty range and
an unobstructed paused map. Changing targets canceled a held press. A burst of
100 activations flushed once and camera focus preserved the saved battle. The
renderer checks also verified projection in detail and overview under reduced
motion and hidden flashes.

The 150-active-second replay matched all 30 complete battle states through
four upgrades and both save formats. The static build contains 33 runtime
files totaling 442,598 bytes before integrity metadata. The signed APK is
3,420,123 bytes, SHA-256
`384deb17b5ad048017a7c9a4c30885836fb9bee48e76e3bbdb21052aa7980ad9`.
Three Python tooling checks, Android assembly, three JVM checks and APK asset
and signature verification passed. Lint reported zero errors and three existing
warnings. Physical Android testing remains open.

The delivery manifest records the full Node and Chromium matrices, artifact
hashes and offline bundle recovery. Promotion uses a clean fast-forward after
recovery. The recurring schedule and standing instructions are intact.

Resume from the verified 0.51.0 LATEST pointer. Add optional guided practice
for Nature’s pulse using the ordinary map-targeting control and live cooldown.
Show where a pulse can clear nearby Flood and verify the cast and recharge
through pause and restore. Retain the five core goals and separate campaign
progress. GitLab publishing awaits authenticated access.

## Optional Nature’s pulse practice checkpoint 0.52.0 — 2026-11-29

Resumed verified 0.51.0 at `32ef1f453c29515de2e16af2481133a4a6e26197` on
`rebuild/slimewar`, matching `/workspace/slimewar-delivery/LATEST.json`. The
isolated candidate used `gameplay/pulse-practice`. The read-only GitLab probe
reached the repository endpoint and required authentication.

The guided tutorial adds **Cast Nature’s pulse** under **Optional pulse**.
Before defense starts, focus points to **Start defending**. When charged, it
can focus a Flood tile near the source, objective or home, excluding the core
itself. Each hint searches at most 39 local cells. The pure lesson report
receives a copied coordinate, and the player uses the normal pulse button and
map control to cast. Paused focus uses the scout layout, and during recharge
focus shows the existing pulse control.

The lesson reports its recharge from the saved battle’s pulse cooldown. A
positive cooldown shows the current cast observation, and the lesson is ready
again at zero. The five core goals drive the practice summary. All 25 report
checks passed, including copied hints, real casting, compact restoration and
recharge at the exact active-time boundary.

The 390×844 phone-sized Chromium case used real IndexedDB and five read-only
focus operations. The pulse cleared a real patch at (9,0) and the source kept
1,000 HP. The cast began a 25-second cooldown. Pausing held the timer, and
reloading recovered the exact raw saved cooldown just below 24.7 seconds.
The pulse stayed unavailable at 24.9 active seconds and reopened at 25.
Campaign progress stayed empty. An independent natural cast and recharge
comparison also passed both compact and portable restore paths.

The strict 150-active-second replay matched all 30 complete battle states
through four upgrades and both save formats. The static build contains 33
runtime files totaling 445,648 bytes before integrity metadata. The signed
APK is 3,421,067 bytes, SHA-256
`671c1364a78801b10344d0ab3cb965c4356ac285158ba2c1dfea27863a63dc50`.
Three Python tooling checks, Android assembly, three JVM checks and APK asset
and signature verification passed. Lint reported zero errors and three existing
warnings. Physical Android testing remains open.

The delivery manifest records the full Node and Chromium matrices, artifact
hashes and offline bundle recovery. Promotion uses a clean fast-forward after
recovery. The recurring schedule and standing instructions are intact.

Resume from the verified 0.52.0 LATEST pointer. Show the pulse’s affected area
on the battlefield while targeting. Reuse the actual pulse radius and the
existing camera and input flow. Verify useful previews on touch and keyboard,
including empty areas, cancellation and paused or restored battles. GitLab
publishing awaits authenticated access.

## Nature’s pulse aim preview — 2026-11-29

Resumed verified 0.52.0 at `d31e0bdc8fecdfba29c2018367861c1f079ba71b` on
`rebuild/slimewar`, matching `/workspace/slimewar-delivery/LATEST.json`. The
isolated candidate used `gameplay/pulse-preview`. The read-only GitLab ref
lookup reached the repository and required authentication.

Arming Nature’s pulse shows a ring, its eligible tiles and outlines on Flood
tiles in range. A text readout gives the cursor coordinates and Flood tile
count. An empty area uses a dashed ring. The preview follows the mouse and
keyboard cursor. Touch shows it on press and keeps the normal release gesture
for casting. The display hides on cancel or pause. A fresh load restores the
battle without arming the pulse.

Preview and cast share the same 2.2-tile radius and Flood core exclusion. Each
preview examines at most 25 local cells and returns up to 13 eligible tile
centers. The overlay uses copied coordinates in the existing camera, adds no
terrain reads and does not invalidate the overview raster. The save schema
and cast behavior are preserved.

The focused 390×844 Chromium scenario verified keyboard and native touch
aiming, a dry preview, pause, cancellation and reload with IndexedDB. A held
touch previewed five Flood tiles at (9,0) before release. Release cleared
those five tiles, kept the source at 1,000 HP and started the normal 25-second
cooldown. The 0.52.0 browser baseline failed at the absent preview. Independent
engine proof matched previews to real casts at the map edge, the Flood source,
a dry interior and a clipped corner, including compact and portable restores.
The strict 150-active-second replay matched all 30 complete battle states.

The static build contains 33 runtime files totaling 451,660 bytes before
integrity metadata. The signed APK is 3,422,767 bytes, up 1,700 bytes from
0.52.0. SHA-256
`8d2d4e015b50fb268f533971644d793be2a87b4235f553c414401866e653dc4b`.
Three Python tooling checks, Android assembly, three JVM checks and the APK
asset and signature audit passed. Lint reported zero errors and three existing
warnings. Physical Android testing remains open.

The delivery gate requires the full Node and Chromium matrices and an offline
recovery check before advancing the shared checkpoint. No scheduling or
standing instruction edits were made during this continuation.

Resume from verified 0.53.0 in LATEST. Add a read-only Barracks rally route
preview for the proposed destination. Reuse the existing terrain routing and
four-tile patrol range. Verify reachable and blocked destinations and preserve
the explicit rally order. GitLab publishing awaits authenticated access.

## Barracks rally route preview — 2026-11-29 to 2026-11-30

Resumed verified 0.53.0 at `d8055174ffc5099782d65a99a9932a53db4c926f` on
`rebuild/slimewar`, matching `/workspace/slimewar-delivery/LATEST.json`. The
isolated candidate used `gameplay/barracks-rally-preview`. The read-only GitLab
ref lookup reached the project and required authentication.

Editing a rally draft now shows the route from the Barracks and its step
count. The detail and overview maps trace reachable grass and mark blocked
destinations with an ×. The inspector explains the block and disables Set
rally point for a blocked draft. Focus route on map frames the destination
during defense or from the paused scout view. Set rally point is the explicit
order. Selecting the Barracks after restoring a save reopens its saved route.

The preview uses the soldiers’ existing orthogonal movement search. A search
from the Barracks can examine up to 49 distinct cells inside the four-tile
patrol disk. Full route tracking is enabled only for previews. The renderer
projects copied coordinates and adds zero terrain reads or overview raster
rebuilds. Drafts and overlays are transient.

The focused 390×844 Chromium scenario used real touch and IndexedDB.
It verified a one-step suggested route, an out-of-range draft, paused focus,
selection clearing and restored orders. Thirty coordinate pairs before one
frame produced one draw of the final route. The checkpoint stored only the
confirmed order and the first Barracks upgrade preserved all five soldiers.
The 0.53.0 browser baseline failed at the absent route preview.

Review reproduced a timing bug in the first candidate. An edit followed by
confirmation before the next frame could issue an order while the map showed
the previous route. Confirmation now requires the displayed preview to match
the current battle, terrain revision, Barracks and draft. The focused browser
case rejected the early confirmation and showed the revised route on the next
frame. The manual-slot scenario also verified that a disabled draft leaves the
checkpoint intact and an accepted order survives 1,000 activations and reload.

Independent proof compared 1,701 full paths across 21 terrain maps and both
save formats. A 150-active-second replay matched all 30 complete battle states
after five rally orders, four upgrades and both mid-battle save formats.

The static build contains 33 runtime files totaling 460,149 bytes before
integrity metadata. The signed APK is 3,425,335 bytes, up 2,568 bytes from
0.53.0. SHA-256
`1304e761f279000fc8154b64fa3c6a893df90c1610f4404f4107a28a72584694`.
Fresh packaging removed 56,057 bytes of incremental APK overhead.
The runner used Node 24.22.1, npm 11.9.0, Chromium 155, JDK 21 and Android
SDK 36. Gradle used loopback networking after restricted startup failed.
Three Python tooling checks, Android assembly, three JVM checks and the APK
asset and signature audit passed. Lint reported zero errors and three existing
warnings. Physical Android testing remains open.

The delivery gate requires the full test matrices and an offline bundle
recovery check before advancing the shared checkpoint. The recurring task
retains its standing instructions and cadence.

Resume from verified 0.54.0 in LATEST. Let players choose a Barracks rally
draft directly on the map using touch and keyboard. Reuse the current preview
and explicit confirmation. Verify input cancellation and keep paused scouting
read-only. GitLab publishing awaits authenticated access.

## Barracks rally map drafting — 2026-11-30

Resumed verified 0.54.0 at `96a986135cd11892b9fcac7a6971565a5871c3c7` on
`rebuild/slimewar`, matching `/workspace/slimewar-delivery/LATEST.json`. The
isolated candidate used `gameplay/barracks-rally-map-pick`. The read-only
GitLab ref lookup reached the project and required authentication.

**Pick rally on map** centers the selected Barracks and focuses the battlefield.
A tap or arrows and Enter set the draft coordinates and refresh the existing
route preview. At overview zoom, the first activation centers the tile. A
blocked draft shows the existing reason and keeps confirmation disabled.
**Review rally draft** returns to the coordinate fields. Escape or the toggle
ends picking and keeps the draft. **Set rally point** issues the order and
ends picking after the displayed route matches the draft.

The picker belongs to the selected Barracks. Pause, opening a menu, changing
selection or input mode, suspension, and run replacement end picking. Mode
changes cancel contacts and invalidate the input revision. Paused route
scouting remains available for reading. The engine and save formats are
byte-identical to 0.54.0.

The phone-sized Chromium scenario verified real touch and keyboard picks,
overview focus, blocked destinations, review focus, both cancellation paths
and the saved order after explicit confirmation. In the tactical scenario,
keyboard pause canceled a held native touch before release. The current
draft and saved order survived pause and menu transitions. The original
1,000-activation and manual slot checks also passed. Both focused scenarios
failed on 0.54.0 at the absent map picker.

Independent verification matched 1,701 rally routes across 21 terrain maps
and all 30 complete battle states over 150 active seconds. Both compact and
portable restorations passed. The offline Node run passed 567 checks.

The static build contains 33 runtime files totaling 462,781 bytes before
integrity metadata. The signed APK is 3,426,199 bytes, up 864 bytes from
0.54.0. SHA-256
`36c915c225c656f6c4619f09cca9e8350b39b10ce74c5bb203b38bd3d192c1e0`.
Three Python tooling checks, Android assembly, three JVM checks and the APK
asset and signature audit passed. Lint reported zero errors and three existing
warnings. Physical Android testing remains open.

The delivery gate requires the complete Chromium matrix and offline recovery
before advancing the shared checkpoint. The recurring task retains its
standing instructions and cadence.

Resume from verified 0.55.0 in LATEST. Add a read-only placement preview for
the Foundry’s prepaid ward. Reuse deployment legality, show why a tile is
blocked, and verify that aiming preserves stored charges until deployment.
GitLab publishing awaits authenticated access.

## Foundry ward placement preview — 2026-11-30

Resumed verified 0.55.0 at `ed0b4d9a17dc6bd854b0d361f1069a79ee30f008` on
`rebuild/slimewar`, matching `/workspace/slimewar-delivery/LATEST.json`. The
isolated candidate used `gameplay/foundry-ward-preview`. The read-only GitLab
ref lookup reached the project and required authentication.

**Deploy charge** focuses the battlefield and starts aiming. The preview
follows the cursor and a held touch. It gives the coordinates, 500 HP, current
stock and the reason a tile is blocked. Clear ground shows the ward footprint
and blocked ground shows an × in both map views. An eligible release or Enter
issues the existing deployment. The toggle and pause hide the preview, and
restoring a save starts disarmed.

The engine shares one validation path between preview and deployment. The
preview only reads state. It tracks changes to the aimed tile, tower occupancy
and posted player actions. The overlay projects the tile coordinates with no
extra board reads or overview raster work. Deployment rechecks the live tile
and uses one stored charge for the 500-HP ward, with zero ongoing upkeep.

The 390×844 Chromium tutorial scenario verified a blocked Foundry tile,
keyboard aiming, canceling and pausing, and a reload with the paid charge
still available. Native touch held over the legal target left the checkpoint
intact. Releasing consumed one charge and placed the ward at the previewed
coordinate. The 0.55.0 browser baseline failed at the absent preview.

Independent verification matched 13 eligibility and deployment outcomes
against the prior engine, including compact and portable restores. Rally
parity held across 1,701 routes, and all 30 complete battle snapshots matched
over 150 active seconds.

The static build contains 33 runtime files totaling 468,729 bytes before
integrity metadata. The signed APK is 3,427,611 bytes, up 1,412 bytes from
0.55.0. SHA-256
`8e97ec189d261381c20b6431424769cbd99b5215643fc3812eaca20c5a91aaa2`.
Three Python tooling checks, Android assembly, three JVM checks and the APK
asset and signature audit passed. Lint reported zero errors and three existing
warnings. Physical Android testing remains open.

The delivery gate requires the complete test matrices and offline recovery
before advancing the shared checkpoint. The recurring task retains its
standing instructions and cadence.

Resume from verified 0.56.0 in LATEST. Use the existing **Preview before
building** setting to support explicit confirmation for prepaid wards.
Revalidate the current tile and stock on confirmation. Preserve the current
direct deployment gesture when planning is off. GitLab publishing awaits
authenticated access.

## Foundry ward placement confirmation — 2026-11-30

Resumed verified 0.56.0 at `79eb4a69c22a5f93617069eb5e041edc5fed4e66` on
`rebuild/slimewar`, matching `/workspace/slimewar-delivery/LATEST.json`. The
isolated candidate used `gameplay/foundry-ward-planning`. The read-only GitLab
ref lookup reached the project and required authentication.

With **Preview before building** enabled, a map selection stages a prepaid
ward at the selected tile. The map marker stays on that tile during review.
The build preview gives the coordinates, 500 HP, one-charge cost, current
stock and eligibility. **Confirm deployment** rechecks the live tile and
stock and issues one order. **Cancel preview** keeps the Foundry armed for
another site. Turning planning off uses the existing direct gesture.

The proposal belongs to the selected Foundry and current battle. An immediate
confirmation of a replacement before its updated preview appears is rejected.
A held confirmation becomes stale after replacement or a pause transition.
Pause leaves the staged tile available for review and disables confirmation.
Menus, selection and setting changes, suspension, and reload discard the
proposal. Staging does not enter the save. The engine, renderer and save formats
are byte-identical to 0.56.0.

Two real Chromium cases extend the regression matrix to 156 scenarios. One
verified blocked and canceled drafts, 100 retargets, stale-held and undisplayed
confirmation, and one 500-HP ward from 100 confirm activations. Exactly one of
two stored charges was used and the coin balance was preserved. The other
verified pause, resume, menu, selection, setting and reload behavior. Natural
Flood made a clear draft invalid at two active seconds. The blocked draft left
the charge available, then explicit confirmation on clear ground deployed it.
Both archived 0.56.0 cases failed at the first planning-enabled ward tap, which
deployed directly.

Independent checks preserved 13 ward outcomes, 1,701 rally routes and all
30 complete battle snapshots over 150 active seconds, including both compact
and portable restores.

The static build contains 33 runtime files totaling 471,491 bytes before
integrity metadata. The signed APK is 3,428,579 bytes, up 968 bytes from
0.56.0. SHA-256
`5310c811afa951bbf1586531ad905b345787cec1ed421522d1f2cfd59a3232be`.
Three Python tooling checks, Android assembly, three JVM checks and the APK
asset and signature audit passed. Lint reported zero errors and three existing
warnings. Physical Android testing remains open.

The delivery gate requires the complete test matrices and offline recovery
before advancing the shared checkpoint. The recurring task retains its
standing instructions and cadence.

Resume from verified 0.57.0 in LATEST. Extend the displayed-proposal guard to
ordinary tower confirmation. Verify retargeting followed by immediate confirm
and held confirmation across a pause cycle. Preserve the existing quoted cost
and live placement checks. GitLab publishing awaits authenticated access.

## Ordinary tower placement confirmation — 2026-11-30

Resumed verified 0.57.0 at `1a29d5e787bd535bab721ecfbabfe71b78a89329` on
`rebuild/slimewar`, matching `/workspace/slimewar-delivery/LATEST.json`. The
isolated candidate used `gameplay/tower-plan-confirmation`. The read-only
GitLab ref lookup reached the project and required authentication.

**Confirm build** and **Confirm deployment** share a displayed-proposal guard.
A confirmation applies only to the draft currently shown in the preview.
Replacing it before the next frame requires a fresh confirmation once it
appears. Pause transitions invalidate a held press even when the proposal
stays visible after resuming. The live placement check still validates the
tile and the cost or stored charge immediately before the action.

Two archived Chromium runs reproduced the ordinary tower purchase bugs. One
confirmed a replacement before it appeared. The other accepted a press held
through pause and resume. The guarded build rejected both. A fresh confirmation
and 99 immediate repeats placed one Sprout cannon at (9,6) for 70 resources.
The proposal was cleared after the accepted placement.

A second Chromium case passed on both the archived and guarded builds.
Earned income enabled a cannon quote from an opening bank of zero. Natural
Flood reached the staged tile at two active seconds. Confirmation left the
bank at 200. Confirming a displayed clear replacement cost 70 and left 130.
The two new cases extend the regression matrix to 158 scenarios.

Independent verification preserved all 13 ward outcomes, 1,701 rally routes,
and all 30 complete battle snapshots over 150 active seconds. Compact and
portable restores passed. The engine and renderer are byte-identical to
0.57.0. No save format fields were added.

The static build contains 33 runtime files totaling 471,668 bytes before
integrity metadata. The signed APK is 3,428,651 bytes, up 72 bytes from
0.57.0. SHA-256
`63ad510f8ec78953acbaf67d528b0b1af3ba05effae979a80e441cb2246b8bd3`.
Three Python tooling checks, Android assembly, three JVM checks and the APK
asset and signature audit passed. Lint reported zero errors and three existing
warnings. Physical Android testing remains open.

The delivery gate requires the complete test matrices and offline recovery
before advancing the shared checkpoint. The recurring task retains its
standing instructions and cadence.

Resume from verified 0.58.0 in LATEST. Refresh the staged tower preview on
the first frame that Flood or occupancy changes its tile. Reuse scoped world
and tile invalidation from ward aiming. Keep live confirmation validation and
avoid extra full-map work. GitLab publishing awaits authenticated access.

## Live tower placement previews — 2026-11-30 to 2026-12-01

Resumed verified 0.58.0 at `b6c312f680e1e16bb7b55bfae59d3a987e0bd257` on
`rebuild/slimewar`, matching `/workspace/slimewar-delivery/LATEST.json`. The
isolated candidate used `gameplay/live-tower-preview`. The read-only GitLab
ref lookup reached the project and required authentication.

An ordinary staged tower now updates its placement reason, Confirm button and
map outline in the frame that Flood wets its tile or an occupying defense
falls. The preview also follows the affordability threshold at the quoted
price. Placement confirmation continues to check the displayed proposal and
revalidate the live tile and resource balance before spending.

The frame checks the staged tile and cheap placement dependencies. It tracks
whether the tile is wet and whether the quote is affordable. A changed key
recomputes the placement quote. The planning panel can draw independently of
the regular HUD, avoiding an extra board-wide coverage calculation. When the
key matches, the render reuses the cached quote.

The expanded live Flood scenario verified that the first wet frame at two
active seconds disabled Confirm, showed the reason and painted a red outline
before the regular HUD update. Releasing the held touch preserved the live
200-point bank. Confirming a clear replacement cost 70 and left 130.
The new planning scenario verified that a Root barrier fell on a dry site
and enabled the staged cannon in that frame. The quote refreshed once and
was reused for ten dry frames while income accrued. Both archived 0.58.0
scenarios failed at the corresponding first-frame assertion. The regression
matrix now covers 159 Chromium scenarios.

Independent verification matched all 13 ward outcomes, 1,701 rally routes,
and all 30 complete battle snapshots over 150 active seconds. Compact and
portable restores passed. The engine and renderer hashes match 0.58.0.

The static build contains 33 runtime files totaling 472,749 bytes before
integrity metadata. The signed APK is 3,429,055 bytes, up 404 bytes from
0.58.0. SHA-256
`1995630753a5ca38f69a17ccf41a8f854082e122d956fc35f993eb4db871010a`.
Three Python tooling checks, Android assembly, three JVM checks and the APK
asset and signature audit passed. Lint reported zero errors and three existing
warnings. Physical Android testing remains open.

The delivery gate requires the complete test matrices and offline recovery
before advancing the shared checkpoint. The recurring task retains its
standing instructions and cadence.

Resume from verified 0.59.0 in LATEST. Use the panel-only refresh path for
staged ward eligibility changes too. Verify first-frame feedback and exact
charge consumption while keeping the regular HUD cadence. GitLab publishing
awaits authenticated access.

## Live staged ward placement previews — 2026-12-01

Resumed verified 0.59.0 at `a79dd78f28fe4536a1f5f19864bf2f637055ce1f` on
`rebuild/slimewar`, matching `/workspace/slimewar-delivery/LATEST.json`. The
isolated candidate used `gameplay/live-ward-preview`. The read-only GitLab
ref lookup reached the project and required authentication.

Staged wards now refresh the plan panel and map feedback independently of
the main HUD. When Flood reaches the site or an occupying defense falls,
the first frame updates the reason, outline and Confirm button together.
Direct ward aiming uses the existing preview and placement gestures. Losing
the selected Foundry still triggers immediate inspector and order cleanup.

The frame shares the narrow panel refresh with ordinary tower planning. The
ward quote cache uses the current site and world dependencies. It increments
the diagnostic only when the engine computes a new quote. The live deploy
action rechecks the current site and charge inventory before spending.

The expanded natural Flood scenario verified disablement and a red outline
on the first wet frame at two active seconds. One fresh quote updated both
the ward readout and plan panel while the main HUD kept its cadence. A clear
replacement then deployed a 500-HP ward from one stored charge. The new
planning scenario verified that a Root barrier fell on a dry site and enabled
the staged ward that frame. One quote refresh was followed by ten cache hits.
Confirmation placed one 500-HP ward and used one of two paid charges with no
coin cost. Both archived 0.59.0 cases refreshed the full HUD on the change.
The regression matrix now covers 160 Chromium scenarios.

Independent verification matched all 13 ward outcomes, 1,701 rally routes,
and all 30 complete battle snapshots over 150 active seconds. Compact and
portable restores passed. The engine and renderer hashes match 0.59.0.

The static build contains 33 runtime files totaling 473,091 bytes before
integrity metadata. The signed APK is 3,429,167 bytes, up 112 bytes from
0.59.0. SHA-256
`7824385c48bdcf01cbbc435847536e0be2c0689520df6d46182b823fcbc5e2eb`.
Three Python tooling checks, Android assembly, three JVM checks and the APK
asset and signature audit passed. Lint reported zero errors and three existing
warnings. Physical Android testing remains open.

The delivery gate requires the complete test matrices and offline recovery
before advancing the shared checkpoint. The recurring task retains its
standing instructions and cadence.

Resume from verified 0.60.0 in LATEST. Give blocked construction drafts a
nearby placement suggestion using a bounded local search and the current
placement checks. Keep selection and confirmation explicit. GitLab publishing
awaits authenticated access.

## Nearby suggestions for blocked construction — 2026-12-01

Resumed verified 0.60.0 at `4a2b8f7224bf5d2017ad9f2166774d8c50fb199f` on
`rebuild/slimewar`, matching `/workspace/slimewar-delivery/LATEST.json`. The
isolated candidate used `gameplay/nearby-build-sites`. The read-only GitLab
ref lookup reached the project and required authentication.

Blocked tower and prepaid ward drafts can show **Use nearby tile** with a
coordinate. The suggestion uses the nearest legal site up to two orthogonal
steps away, breaking distance ties by row and column. Selection checks the
current suggestion and stages that site. Confirm checks the live site and
spends the normal tower price or one stored ward charge.

The search validates the blocked origin, payment, loadout and identifier
availability. It reads up to 12 neighboring tiles and reuses placement rules
for terrain, Flood, occupancy and reserved structures. Rendering looks for
a suggestion at the planning panel cadence. Activation rechecks the exact
displayed site. Held input cannot accept a suggestion for a replacement draft.

The phone-sized Chromium case used IndexedDB and native input to verify a
blocked cannon and ward, an unaffordable draft, and a held suggestion press
across a draft change. The staged suggestions preserved the saved state.
Confirmation built one cannon for 70 resources and one 500-HP ward for one
charge and zero coins. The archived 0.60.0 run failed at the absent suggestion.
The new case extends the regression matrix to 161 Chromium scenarios.

Three new Node cases cover ordering, clipping, bounded reads and live
placement prerequisites. Independent checks matched 11 suggestion cases
against 0.60.0 placement quotes, including compact and portable restores.
All 13 ward outcomes, 1,701 rally routes and 30 complete battle snapshots
over 150 active seconds matched their baseline.

The static build contains 33 runtime files totaling 475,707 bytes before
integrity metadata. The signed APK is 3,429,995 bytes, up 828 bytes from
0.60.0. SHA-256
`0be3e4804215b7c8de845e9e2cfabcd932cfb897190157782a17fe09a043b713`.
Three Python tooling checks, Android assembly, three JVM checks and the APK
asset and signature audit passed. Lint reported zero errors and three existing
warnings. Physical Android testing remains open.

The delivery gate requires the complete test matrices and offline recovery
before advancing the shared checkpoint. The recurring task retains its
standing instructions and cadence.

Resume from verified 0.61.0 in LATEST. Mark the suggested nearby tile on the
map during review. Keep the marker visually distinct from the blocked draft
and use existing camera projection and clipping. Suggestions and confirmation
remain explicit. GitLab publishing awaits authenticated access.

## Nearby construction suggestion markers — 2026-12-01 to 2026-12-02

Resumed verified 0.61.0 at `a13e1eaf7f5274b09f2b081e8cef12d08399d5ca` on
`rebuild/slimewar`, matching `/workspace/slimewar-delivery/LATEST.json`. The
isolated candidate used `gameplay/nearby-site-marker`. The read-only GitLab
ref lookup reached the project and required authentication.

A white-and-navy outline diamond now marks the suggested legal tile while a
tower or ward draft is blocked. The marker takes its coordinates from the
current **Use nearby tile** suggestion. The blocked draft and separate confirm
control stay available under their existing rules.

The renderer uses the existing camera projection and clips the marker to
the board and viewport in both detail and overview. It skips drawing for
invalid or off-screen coordinates. Drawing uses the already computed point
with no new tile reads or terrain raster work. Restaging a legal tile, canceling
the preview, or losing the ability to place the defense clears the marker.

The phone-sized Chromium planning case verified marker pixels at the exact
suggested coordinates for towers and prepaid wards. It also verified stale
input rejection, saved-state parity before confirmation, and exact payment.
The expanded live Flood case verified that the marker appeared on the first
blocked frame. It disappeared when the camera moved away, returned with the
same draft and cleared when a legal replacement was staged. Both archived
0.61.0 cases failed at the missing marker. The regression matrix retains 161
Chromium scenarios. Three new Node cases cover projection, culling and
stable raster work.

Independent verification matched 11 nearby suggestions, 13 ward outcomes,
1,701 rally routes and all 30 complete battle snapshots over 150 active
seconds. Compact and portable restores passed. The engine hash matches 0.61.0.

The static build contains 33 runtime files totaling 477,992 bytes before
integrity metadata. The signed APK is 3,430,535 bytes, up 540 bytes from
0.61.0. SHA-256
`3376bc7ee32af2745bab14ea0ca8eb0d152c3a27fd5d2332c8f01c023d7ca451`.
Three Python tooling checks, Android assembly, three JVM checks and the APK
asset and signature audit passed. Lint reported zero errors and three existing
warnings. Physical Android testing remains open.

The delivery gate requires the complete test matrices and offline recovery
before advancing the shared checkpoint. The recurring task retains its
standing instructions and cadence.

Resume from verified 0.62.0 in LATEST. Add a read-only **Focus nearby tile**
control for suggestions outside the current viewport. Preserve the staged
draft and the separate selection and confirmation actions. GitLab publishing
awaits authenticated access.

## Read-only focus for nearby construction sites — 2026-12-02

The shared delivery pointer identified verified 0.62.0 at
`6198a5bbb9497518e415a6890d2fe0aae10ee2fa` on `rebuild/slimewar`. Its manifest
and artifacts passed hash checks. Development took place on
`gameplay/nearby-site-focus`.

**Focus nearby tile** brings the suggested tower or ward site into view
while keeping the blocked draft available. **Use nearby tile** restages the
draft, then confirmation pays for the tower or consumes one prepaid charge.
Paused focus presents the diamond and announces the suggested tile's
coordinates on the battlefield. The shared map focus queue rechecks the
draft and current candidate before moving the camera.

Focused Chromium scenarios verified touch and keyboard focus, a queued
request invalidated by a replacement draft, and read-only paused input for
cannons and wards. The paused ward case also checked canvas accessibility
descriptions, scout dismissal on resume and exact confirmation payment.
The archived 0.62.0 scenarios failed at the missing focus control.

Independent verification matched 11 nearby suggestions, 13 ward outcomes,
1,701 rally routes and all 30 complete battle snapshots over 150 active
seconds. Compact and portable restores passed. The engine hash matches 0.62.0.

The static build contains 33 runtime files totaling 479,502 bytes before
integrity metadata. The signed APK is 3,430,971 bytes, up 436 bytes from
0.62.0. Three Python tooling checks, Android assembly, three JVM checks and
the APK asset and signature audit passed. Lint reported zero errors and three
existing warnings. Physical Android testing remains open.

The delivery manifest records the full regression and offline recovery
results. The recurring task retains its standing instructions and cadence.

Resume from verified 0.63.0 in LATEST. Refresh the nearby diamond when the
Flood covers the suggested tile so the marker keeps pace with the board.
Keep the search bounded and preserve the draft until explicit restaging or
confirmation. GitLab publishing awaits authenticated access.

## Live refresh for flooded placement suggestions — 2026-12-02

The shared delivery pointer identified verified 0.63.0 at
`d227634a4438457265e7dc80996ce3eef1155fae` on `rebuild/slimewar`. All 46
delivery hashes matched its manifest. Development took place on
`gameplay/live-nearby-suggestions`.

An active wave now checks the displayed suggestion after the simulation step.
If the Flood reaches it, the existing search selects the next legal site
within two steps or clears the diamond and both nearby controls. The update
runs before drawing, even between HUD refreshes. When the panel and quotes
need no other refresh, the check reads just the current suggested tile.
Newly cleared tiles can reappear on the regular HUD cadence. Focus and Use
identify the candidate they displayed at input start and recheck it before
acting. The player keeps the staged draft until restaging or confirming it.

Focused Chromium tests reproduced both stale suggestions on archived 0.63.0.
On 0.64.0, the cannon diamond and label moved on the first flooded frame at
eight active seconds, with no HUD render and the original draft, tower and
730-point bank intact. A ward suggestion also moved before a HUD render. A
held touch on Use was rejected. Fresh Focus and Use allowed explicit deployment
of one 500-HP ward for a single prepaid charge with zero additional resources.

Independent verification matched 11 nearby suggestions, 13 ward outcomes,
1,701 rally routes and 30 complete battle snapshots over 150 active seconds.
Compact and portable restores passed. The engine hash matches 0.63.0.

The static build contains 33 runtime files totaling 479,723 bytes before
integrity metadata. The signed APK is 3,431,071 bytes, up 100 bytes from
0.63.0. The 579 Node, three Python and three JVM checks passed. Lint reported
zero errors and three existing warnings. The APK asset and signing audit
passed. Physical Android testing remains open.

The delivery manifest records the full regression and offline recovery
results. The recurring task retains its standing instructions and cadence.

Resume from verified 0.64.0 in LATEST. Give players a concise status when the
Flood covers the last nearby alternative. Test that the notice clears when a
site becomes available, and keep placement tied to explicit confirmation.
GitLab publishing awaits authenticated access.

## Status when the Flood covers the last nearby site — 2026-12-03

The shared delivery pointer identified verified 0.64.0 at
`04af02009f4b77aa90305d7ed49ceae267fff878` on `rebuild/slimewar`. All 46
delivery hashes matched its manifest. Development took place on
`gameplay/nearby-suggestion-loss`.

The existing build preview status now explains when the Flood covers its
suggested tile and the nearby search finds no replacement. The update
preserves the original cost, blocked reason and draft. The status uses one
polite live region and stable text writes. A recovered
suggestion, a new or canceled draft, or unavailable placement supplies clear
the note. Pausing keeps the current draft available for review.

The archived 0.64.0 browser fixtures reached the same loss and failed the
missing-status assertion. On 0.65.0, the tower status appeared before the
HUD refresh at six active seconds. The same suggestion returned at 6.9
seconds when a cannon cleared its tile. The original proposal stayed blocked
while the diamond and controls returned and the notice cleared. The ward
fixture counted one live-region text update through repeated HUD and paused
frames. The pause checkpoint preserved the ward charge and the blocked
draft stayed available until restaging cleared its notice.

Independent verification matched 11 nearby suggestions, 13 ward outcomes,
1,701 rally routes and 30 complete battle snapshots over 150 active seconds.
Compact and portable restores passed. The engine hash matches 0.64.0.

The static build contains 33 runtime files totaling 480,290 bytes before
integrity metadata. The signed APK is 3,431,259 bytes, up 188 bytes from
0.64.0. Android assembly, three JVM checks, three Python tooling checks and
the APK asset and signing audit passed. Lint reported zero errors and three
existing warnings. Physical Android testing remains open.

The delivery manifest records the full regression and offline recovery
results. The recurring task retains its standing instructions and cadence.

Resume from verified 0.65.0 in LATEST. Add a read-only way to return the view
to the staged tile after scouting a nearby alternative. Reuse map focus and
verify that neither focus action changes the draft or pays for placement.
GitLab publishing awaits authenticated access.

## Return focus to the staged placement — 2026-12-03

The shared delivery pointer identified verified 0.65.0 at
`e4d9c365bd8ad6b27eedc52bad97198de22cbfdf` on `rebuild/slimewar`. All 46
delivery hashes matched its manifest. Development took place on
`gameplay/staged-placement-focus`.

**Focus staged tile** returns the camera and cursor to the tower or ward
draft during play or pause. It stays available when the draft is blocked
and when the Flood has covered its last nearby site. The existing focus
queue verifies the displayed draft, owner and generation before moving
the view. The paused scout announces the staged coordinates and keeps the
draft available for review. Placement requires the separate confirmation.

The archived 0.65.0 browser fixtures failed at the missing control. On 0.66.0,
the cannon case returned to an off-screen draft and verified both markers and
the checkpoint. After the last site flooded, the paused action still focused
the draft and touch and Enter left its preview intact. The ward case used
native keyboard and paused touch focus, checked the scout description and
confirmed that canceling the draft rejected an already queued focus request.

Independent verification matched 11 nearby suggestions, 13 ward outcomes,
1,701 rally routes and 30 complete battle snapshots over 150 active seconds.
Compact and portable restores passed. The engine hash matches 0.65.0.

The static build contains 33 runtime files totaling 481,196 bytes before
integrity metadata. The signed APK is 3,431,523 bytes, up 264 bytes from
0.65.0. Android assembly, three JVM checks, three Python tooling checks and
the APK asset and signing audit passed. Lint reported zero errors and three
existing warnings. Physical Android testing remains open.

The delivery manifest records the full regression and offline recovery
results. The recurring task retains its standing instructions and cadence.

Resume from verified 0.66.0 in LATEST. Show the recurring upkeep alongside
the purchase cost when reviewing a Root barrier or Signal spire. Reuse the
existing supply rates and verify the preview before any purchase is made.
GitLab publishing awaits authenticated access.

## Recurring tower upkeep in placement previews — 2026-12-03

The shared delivery pointer identified verified 0.66.0 at
`f86bebf1552a191c3924752fd2f3c3dc37066c92` on `rebuild/slimewar`. All 46
delivery hashes matched its manifest. Development took place on
`gameplay/placement-upkeep-preview`.

The build preview shows the Root barrier's 100-resource build price and
10-resource upkeep per active second. It also shows the Signal spire's
170-resource price and 12-resource upkeep. The simulation, preview, home
supply report and defense roster use the rates in the frozen tower
definitions. The purchase quote and save formats retain their existing
fields. Confirmation pays the one-time cost, and active simulation applies
the upkeep in the existing order.

The two focused Chromium fixtures failed at the missing price breakdown on
archived 0.66.0. On 0.67.0, the phone preview showed the rates while paused,
blocked or short on resources. Explicit confirmation paid 100 and 170.
The active supply case measured 78 and 68 points per second with each new
draft pending, then 68 and 56 after the respective builds. Reported fixed
demand reached 32 and 44 points per second after those confirmations.

Independent verification matched 11 nearby suggestions, 13 ward outcomes,
1,701 rally routes and 30 battle snapshots over 150 active seconds. The
replay also matched the first 0.2 seconds with two barriers and one spire at
32 points of upkeep per second and restored both save formats. A shortfall
fixture matched the previous engine's spire-first debit and strict reserve
checks. The navigation, Flood, storage and portable module hashes match 0.66.0.

The static build contains 33 runtime files totaling 481,636 bytes before
integrity metadata. The signed APK is 3,431,671 bytes, up 148 bytes from
0.66.0. Android assembly, three JVM checks, three Python checks and the APK
asset and signing audit passed. Lint reported zero errors and three existing
warnings. Physical Android testing remains open.

The delivery manifest records the full regression and offline recovery
results. The recurring task retains its standing instructions and cadence.

Resume from verified 0.67.0 in LATEST. Show how a staged upkeep defense would
change the home's full-supply balance. Reuse the existing supply calculation,
show the active-second rate, and verify that staging changes neither current
demand nor the reserve. GitLab publishing awaits authenticated access.

## Staged placement forecasts home supply — 2026-12-03

The shared delivery pointer identified verified 0.67.0 at
`b2beeb744d458f94271d460b6346e46cf1cafe71` on `rebuild/slimewar`. All 46
delivery hashes matched its manifest. Development took place on
`gameplay/placement-supply-forecast`.

Root barrier and Signal spire drafts show the current and projected
full-supply balance per active second before repairs. The preview uses
the existing income and living-defense demand calculation. It reuses the
captured rates while the world revision and tower collection are stable.
Commands, combat losses and clearing a draft invalidate the capture. The
preview shows capped income as a lower bound and reads the current
unlimited-resources setting for the upkeep waiver. The quote leaves the
reserve, current demand and purchase decision intact.

Archived 0.67.0 fixtures failed at the missing forecast. On 0.68.0, the
phone case verified 100 to 90 for the barrier and 90 to 78 for the spire.
The forecast remained available on paused, blocked and unaffordable drafts.
Canceling or switching to a cannon cleared it. The active supply case
verified that projected balances of 68 and 56 matched the measured bank
rates after confirmation. The capped case checked both lower bounds and
the unlimited-upkeep waiver. Independent checks matched 36 full Home base
reports and exercised zero, deficit, capped and unavailable forecast values.

Verification matched 11 nearby suggestions, 13 ward outcomes, 1,701 rally
routes and 30 complete battle snapshots over 150 active seconds. The
opening upkeep and both save restores matched 0.67.0. The engine hash
matches the starting checkpoint.

The static build contains 33 runtime files totaling 482,841 bytes before
integrity metadata. The signed APK is 3,432,055 bytes, up 384 bytes from
0.67.0. Android assembly, three JVM checks, three Python checks and the APK
asset and signing audit passed. Lint reported zero errors and three existing
warnings. Physical Android testing remains open.

The delivery manifest records the full regression and offline recovery
results. The recurring task retains its standing instructions and cadence.

Resume from verified 0.68.0 in LATEST. Add a clear forecast status when a
draft would put full-supply demand above income. Test deficit, zero balance
and unlimited resources so the status reflects actual supply rules.
GitLab publishing awaits authenticated access.

## Check and improve supply from a staged draft — 2026-12-04

The shared delivery pointer identified verified 0.68.0 at
`fcf6e44ecc1b17874d27e0aacbbfc653f94c70d4` on `rebuild/slimewar`. All 46
delivery hashes matched its manifest. Development took place on
`gameplay/placement-supply-review`.

Placement reviews explain a projected shortage per active second or break-even
before repairs. The unlimited-resources setting shows its upkeep waiver.
**Review home supply** keeps the displayed Root barrier or Signal spire
draft while opening Home base. The forecast updates alongside the current
supply report as credits fund production. **Return to draft** restores the
same placement and places keyboard focus back on the review control. A
fresh preview is required before confirmation can spend resources.

The full supply case staged a barrier at 4 to −6 resources per active second,
spent one credit on a node, and saw the forecast refresh to 14 to 4 in Home
base and on return. The later confirmation paid exactly 100 resources. The
phone case verified deficit, break-even, the unlimited waiver and paused
navigation. Hidden confirmation, map activation and Pulse were fenced while
the review held the draft. The archived first implementation reproduced the
hidden Pulse activation, and the final runtime passed the same Chromium test.

The previous execution stopped before staging. Resumed preflight flagged the
uncommitted hidden Pulse regression. The archived red and final green results
matched the script, so it was reviewed and committed as `1ddd49a`. The 15
completed browser logs matched their report counts and the release gate
verified all 161 Chromium cases, 579 Node checks and three Python checks.

Independent verification matched 11 nearby suggestions, 13 ward outcomes,
1,701 rally routes and 30 complete battle snapshots over 150 active seconds.
The opening upkeep and both save restores matched 0.68.0. The engine and save
module hashes match the starting checkpoint.

The static build contains 33 runtime files totaling 486,110 bytes. The
incremental APK was 3,494,482 bytes. Forcing the packaging task reclaimed
61,531 bytes while retaining all 85 entries byte for byte. The audited
3,432,951-byte APK is 896 bytes larger than 0.68.0. Android assembly, three
JVM checks and the APK asset and signing audit passed. Lint reported zero
errors and three existing warnings. Physical Android testing remains open.

The delivery manifest records the complete regression and offline recovery
results. The recurring task retains its standing instructions and cadence.

Resume from verified 0.69.0 in LATEST. Show how much the selected resource
node upgrade would improve the staged draft's forecast before spending its
credit. Reuse the existing node quote and verify that previewing spends
nothing. GitLab publishing awaits authenticated access.

## Keep construction and upgrades in the active command panel — 2026-12-04

The shared delivery pointer identified verified 0.69.0 at
`ddb2263aac2e3065fec1ca8e38e9105c1cd2d1db` on `rebuild/slimewar`. All 46
delivery hashes matched its manifest. Development took place on
`fix/command-panel-input`.

The ordinary Home base tab retained a selected defense, allowing a battlefield
press to stage or buy a tower while Defenses was hidden. A retained tower
selection also let hidden inspector actions run. Construction now requires
the visible Defenses panel. Bound controls check the visibility of their own
panel and the generation captured when a press began. Switching tabs cancels
pending battlefield gestures. Map inspection and selecting an existing
defender from Home retain their normal behavior.

Chromium on archived 0.69.0 reproduced a Home touch that spent 70 resources,
a hidden Upgrade activation and a held Upgrade released after a same-owner
tab round trip. The corrected phone cases verified that Home touch and Enter
preserved the reserve and created no draft. One held canvas touch and one
held Upgrade were rejected after navigation. Hidden Upgrade, Recycle and
target priority left the battle intact. A fresh 70-resource build and a
fresh native upgrade each applied once. Selecting the built defender from
Home reopened its Defenses controls. The two new regressions bring the
browser matrix to 163 scenarios.

Independent verification matched 11 nearby suggestions, 13 ward outcomes,
1,701 rally routes and 30 complete battle snapshots over 150 active seconds.
The opening upkeep and both save restores matched 0.69.0. The engine and save
module hashes match the starting checkpoint.

The static build contains 33 runtime files totaling 486,873 bytes. The
signed APK is 3,433,283 bytes, up 332 bytes from 0.69.0. Android assembly,
three JVM checks, three Python checks and the APK asset and signing audit
passed. Lint reported zero errors and three existing warnings. Physical
Android testing remains open.

The delivery manifest records the full regression and offline recovery
results. The recurring task retains its standing instructions and cadence.

Resume from verified 0.70.0 in LATEST. Show how much a selected resource node
upgrade would improve the staged draft's forecast before spending its credit.
Reuse the existing node quote and preserve the new command-panel input guards.
GitLab publishing awaits authenticated access.

## Start the extracted browser package on localhost — 2026-12-04

The shared delivery pointer identified verified 0.70.0 at
`00620a5bc7412a148f3c4ea49673c05f5217c2ee` on `rebuild/slimewar`. All 46
delivery hashes matched its manifest. Development took place on
`fix/browser-package-launch`.

The previous browser ZIP contained the game assets and required a separate
server command. The playable ZIP now includes `play.py` and `START-HERE.txt`.
The standard-library launcher checks the asset sizes and SHA-256 hashes and
serves their verified bytes on loopback. Its default URL is
`http://localhost:3000/`, the existing documented save origin. A port conflict
reports the problem, and an explicit port creates a separate origin. The
source `npm run dev` command uses the same launcher.

The browser page shows launch instructions when its protocol is `file:`.
An external classic script implements that check and is cached offline.
Chromium reproduced the packaged Android script policy's rejection of the
initial inline implementation. The external version opened the menu and
IndexedDB without console or page errors in that simulation. The managed
browser blocks actual file navigation, so the guard was also exercised on
the shipped DOM with a simulated file protocol.

The new Chromium regression started a campaign with the actual Python server,
stopped the server, then restored the same paused checkpoint offline. Four
launcher tests checked verification failures, static serving, address binding
and a busy port. Linux was the execution host. Windows and macOS launcher
testing remain open.

Independent verification matched 11 nearby suggestions, 13 ward outcomes,
1,701 rally routes and 30 complete battle snapshots over 150 active seconds.
The opening upkeep and both save restores matched 0.70.0. The engine and save
module hashes match the starting checkpoint.

The static build contains 34 runtime files totaling 487,500 bytes. The
signed APK is 3,433,861 bytes, up 578 bytes from 0.70.0. Android assembly,
three JVM checks, three Python tooling checks and the APK asset and signing
audit passed. Lint reported zero errors and three existing warnings.
Physical Android testing remains open.

The delivery manifest records the full regression and offline recovery
results. The recurring task retains its standing instructions and cadence.

Resume from verified 0.71.0 in LATEST. Exercise startup with a missing served
module and an interrupted offline cache. Add actionable recovery guidance for
a failed startup while preserving the last durable save.
GitLab publishing awaits authenticated access.

## Recover from browser startup failures — 2026-12-04

The shared delivery pointer and 47 matching artifact hashes established
0.71.0 at `fb69b673dbd235dbf296a9c3d461677f4159a9cc` on `rebuild/slimewar`.
Development started in the isolated `fix/browser-startup-retry` worktree.
The delivered 0.71.0 browser ZIP launched at `http://localhost:3000/` from a
fresh extraction and an unrelated working directory.

The browser page includes a recovery link that works even when the bootstrap
script is missing. When a required module fails to load or initialize, the
bootstrap reveals the recovery screen and gives Retry keyboard focus. Retry
reloads the game document at the current save origin. Automatic and emergency
checkpoint writes begin after initialization succeeds. Closing a partially
opened menu and guarding game shortcuts and native Back keep Retry active.

Chromium reproduced three failures on earlier builds. A served module
returned 404, a service worker lacked two needed files while offline, and a
late fault left the recovery page blocked by an invisible modal. The retry
tests reached the healthy menu or the exact paused battle once the underlying
fault was removed. IndexedDB and emergency records survived failed startup.
The offline case also checked the manual slot's stored bytes. The Android
asset URL and Content Security Policy were exercised in Chromium, including
native Back after the injected menu fault. The policy proof used the exact
static build, with integrity SHA-256
`45b039d1175dfde685d6bfa4067740af29ace7925d687270dfcfe70cdcb4244e`.

The launcher rejects a missing bootstrap file. The builder also rejects a
missing dynamic import before replacing an existing build. Both checks have
regression coverage. The extracted browser ZIP can verify and serve the
34 runtime files, totaling 488,663 bytes, with standard-library Python.

The engine and save module hashes match 0.71.0. Four independent proofs
reproduce 11 nearby suggestions, 13 ward outcomes, 1,701 rally routes and 30
complete battle snapshots over 150 active seconds. The replay includes exact
opening upkeep and restoration from both save formats.

Development used Linux, Node 24.22.1, npm 11.9.0, Python 3.12.14 and Chromium
155.0.8059.79. Android assembly, its three JVM checks and APK verification
passed. Lint reported zero errors and three existing warnings. The signed APK
is 3,434,333 bytes. The delivery manifest records the regression results,
package hashes and fresh-clone build and recovery check. The recurring task
retains its cadence and standing instructions.

Resume from verified 0.72.0 in LATEST. The next open startup checks are
physical Android offline launch and save retention across APK updates, plus
launcher execution on Windows and macOS. GitLab publishing awaits
authenticated access.

## Keep Slimewar available during server and localhost failures — 2026-12-04

The shared delivery pointer and 51 matching artifact hashes established
0.72.0 at `b50c6a5fc559f05ceeb3c4424c3b84338aec6a25` on `rebuild/slimewar`.
The prior extracted ZIP had launched at `http://localhost:3000/` and restored
a paused level 1 after reload. This increment used `fix/reliable-local-startup`
in a separate worktree.

The installed browser copy previously returned a server's 503 even when the
game file was present in its cache. The worker now uses the current cache for
a network failure or HTTP 5xx and returns the server's response when the file
has no cached copy. HTTP 404 continues to show the startup recovery UI when a
required module is missing. Chromium reproduced the old failure, then restored
the exact paused campaign from actual document and module 503 responses. The
test checks the automatic checkpoint and manual slot and covers the uncached
503 and module 404 paths.

An IPv6-first localhost lookup could reach another loopback service while the
old launcher claimed it was serving the game. The launcher now reserves both
available loopback addresses at the requested port before advertising the URL.
Loopback requests over IPv4, IPv6 and localhost return the same verified bytes.
The Linux tests reproduced the IPv6 collision and verified that a failed bind
releases the other listener. A restart check reused the same port, and a
simulated unavailable IPv6 stack still served the game over IPv4.

Android assembly, all three JVM checks and the signed APK audit passed. Lint
reported zero errors and three existing warnings. Chromium exercised the exact
Android asset origin and Content Security Policy with files extracted from the
signed 0.72.0 and 0.73.0 APKs. Two processes shared one profile and matched the
paused battle and both save digests. The new APK is 3,434,441 bytes and the 34
web assets total 488,928 bytes. The game engine and save format are the same as
0.72.0, with all four deterministic proofs reproduced byte for byte.

On 2026-12-10, the expansion suite passed all 28 scenarios after the launcher
assertion was updated to accept either loopback address. The case still checks
HTTP success at the exact advertised localhost URL and verifies the paused
checkpoint after offline reload. The complete release matrix records 167
Chromium scenarios and 591 automated checks. The recurring task retains its
cadence and standing instructions.

Resume from verified 0.73.0 in LATEST. Chromium reproduced a partial hosted
upload overwriting a good cache entry with a successful response that relied
on a missing dependency. Check that offline play survives such a rollout and
that a complete release can take over once available. Physical Android and
Windows/macOS launcher checks remain open. GitLab publishing awaits credentials.

## Preserve existing offline files during a partial upload — 2026-12-10

Verified 0.73.0 at `aeb583dba53bba87ba70a77bf4e0e6502ad9b428` is the starting
point for `fix/preserve-installed-offline-cache`. This branch keeps a cached
response when the same URL later returns different successful bytes. It can
still refill a missing cache entry. The shipped network-first and error
handling paths retain their existing behavior.

Chromium 155 reproduced a successful bootstrap response that imported a
missing file. On 0.73.0 it replaced the installed copy. The fixed worker
retained the original script, reopened the paused battle offline, and matched
the automatic checkpoint and manual slot. A separate smoke check deleted
the cached bootstrap, refilled it with the exact bytes on reconnect, and
opened the campaign menu after going offline again.

All 580 Node checks, 29 expansion scenarios and 14 portable-save scenarios
passed. The static build contains 34 runtime files totaling 489,109 bytes.
This branch is a verified source follow-up. LATEST points to the packaged
0.73.0 release.

A separate Chromium reproduction still activates a new worker when all 34
precache requests return HTTP 200 with an incompatible bootstrap. The new
worker removes the working cache and offline startup fails. The next change
should verify every incoming asset against one build integrity manifest
before activating the new worker and removing the previous cache. Cover a
rejected mixed upload followed by a complete update that succeeds.

## Verify the complete offline release before activation — 2026-12-10

The canonical checkout and 53 artifact hashes established 0.73.0 at
`aeb583dba53bba87ba70a77bf4e0e6502ad9b428`. Work continued on
`fix/verified-offline-updates` from the verified source follow-up
`f3af05cece905b176aede02760373ac6e649154e`.

The service worker downloads the integrity manifest and checks the size and
SHA-256 of every file, including the worker generation and the directory's
index response. It installs the verified responses before activation and
retirement of the previous cache. Complete manifests and downloads are now
required for offline installation. The earlier cache fix also carries forward
so later requests preserve installed files.

Chromium reproduced the previous worker accepting an incompatible update with
HTTP 200 responses. The new case verifies that the mixed upload is rejected,
the old cache still launches the same paused battle offline, and a later
complete update can activate and retire it. The automatic checkpoint and
manual slot survived both offline reloads. Separate regression coverage
preserves the existing cache after an incomplete upload to an active site.

Android Back now finishes the activity from a native startup error screen and
keeps the menu behavior with a healthy WebView. Assembly, all three JVM
checks and the signed APK audit passed. Lint reported zero errors and three
existing warnings. The APK is 3,435,481 bytes. Its 34 web runtime files total
491,383 bytes. Separate Chromium processes reopened the paused battle with
the 0.73.0 and 0.74.0 signed APK assets under the native Content Security
Policy. Live Android Back gestures, install and upgrade remain open.

The four deterministic gameplay comparisons reproduce the 0.73.0 reports
byte for byte. The delivery manifest records the browser matrix, package
hashes and fresh-clone recovery checks. The recurring task retains its cadence
and standing instructions.

The next offline issue is refill after an individually evicted cache entry.
Chromium reproduced an incompatible HTTP 200 bootstrap filling the hole
during an incomplete upload and breaking the next offline launch. Compare
missing installed files against the saved integrity manifest before refilling
them, then cover both a rejected mismatch and a successful repair.

## Verify cache repairs against the installed files — 2026-12-10

This source follow-up on `fix/verify-offline-refills` builds on verified
0.74.0 at `481d6bbbbd21c7d6ed4d255403a4ebe90dfe2626`. Cache generation 80
uses the saved manifest when a request refills a missing installed file. A
successful online response must match the installed size and SHA-256 before
it can become part of offline play. The network response still reaches the
online page, where the existing Retry screen handles incomplete uploads.

The baseline accepted an equal-size incompatible bootstrap after one cache
entry was evicted. Chromium confirmed the fix keeps those bytes out of the
cache even when the server advertises them in a newer manifest. Reconnecting
to the verified release refilled the file without requiring another eviction.
Offline reload restored the same paused battle, automatic checkpoint and
manual slot.

All 580 Node checks, 31 expansion scenarios, 14 portable-save scenarios and
eight basic browser scenarios passed. The static build contains 34 runtime
files totaling 491,933 bytes. LATEST points to the packaged 0.74.0 release.
This branch is available for the next full release verification.

## Preview a node upgrade against a staged defense — 2026-12-10

The canonical checkout and 53 artifact hashes established 0.74.0 at
`481d6bbbbd21c7d6ed4d255403a4ebe90dfe2626`. Gameplay development continued
on `gameplay/draft-upgrade-forecast` from the tested cache repair follow-up
`0479a750ebb5840b78cba50a0cffeb18249da37d`.

The Home supply review now compares the staged defense's balance before and
after upgrading the selected resource node. It uses the same live node quote
and fixed upkeep as the existing panels. Previewing works while paused and
before a credit is earned. On a phone-sized Chromium viewport, a weaker node
left a projected deficit of 3.0 resources per active second. A stronger node
changed the same draft to a surplus of 3.6. Both projections exclude repairs.

The same browser case proved that previews and node selection leave the battle
unchanged. The eventual upgrade spent one earned credit and preserved the
resource bank. The returned draft charged its normal construction price once.
The engine now rejects an upgrade when the node lacks another exact positive
integer level, before spending the credit. Legacy saves remain loadable. Tests
cover the last representable increment, unavailable levels and production overflow.

The spending review checked active-run and draft ownership, live tile and
balance validation, repeat input and persistent credit counters. Portable
imports still use bounded parsing and shared checkpoint validation. Local
save codes and expedition records carry the same provenance limits documented
in the portable-save guide. An open accounting question is how very large
finite reserves should represent debits smaller than the current balance's
floating-point precision. Preserve legitimate saves when evaluating changes.

The four deterministic comparisons retain the 0.74.0 battle outcomes,
rally paths, ward outcomes and nearby suggestions. The release also brings
forward the verified per-file offline cache repair. Separate Chromium upgrade
checks matched the paused battle and both saves across the browser and Android
asset versions. Android assembly and all three JVM checks passed. Lint reported
zero errors and three existing warnings. The 3,436,053-byte APK contains 34
audited runtime files totaling 493,235 bytes. The delivery manifest records
the full browser and package verification. The recurring task retains its
cadence and instructions.

## Compare supply credit choices and verify reserve debits — 2026-12-11

The canonical checkout and 53 matching artifact hashes established verified
0.75.0 at `1f331cb0ed151a4ee82ea85278e6b9a9c649b347`. Work continued on
`gameplay/supply-choice-and-reserve`.

Home supply now compares the selected upgrade and the addition of a new node
against the same staged defense. The addition uses the starting node output
from the purchase rule. At a projected deficit of 6 resources per active
second, the tested upgrade gives a deficit of 4 and an extra node gives a
surplus of 4. Both use one credit and the balance excludes repairs. The preview
works while paused and with zero credits. The actual node addition used one
credit and preserved the bank. A later confirmation charged one normal build.

Construction, tower upgrades, Foundry charge purchases and terrain edits now
require the reserve to represent the complete price. A rejected payment keeps
the saved balance, defenses, stock and terrain transaction history intact.
The interface distinguishes an inexact debit from insufficient funds. Very
large legacy balances still load and exact charges at those balances remain
available. The existing whole-price tolerance at a nearly covered price is
preserved. A separate parity check matched 876 ordinary funding decisions.
Continuous upkeep and repair precision remain a separate accounting review.

All 588 Node checks passed. Four independent comparisons retained the verified
0.75.0 battle outcomes, rally paths, ward outcomes and nearby suggestions.
Chromium preserved the paused battle and both saves across the browser and
signed APK asset upgrades. Android assembly and its three JVM checks passed.
Lint reported zero errors and three existing warnings. The APK is 3,436,901
bytes and bundles 34 audited runtime files totaling 495,680 bytes. The delivery
manifest records the full browser matrix and package recovery verification.
The recurring schedule retains its cadence and instructions.

## Stabilize upkeep and repairs after save recovery — 2026-12-11

The verified 0.76.0 delivery and clean canonical checkout established
`d8b1e611cc330bbe641d50dcc7dcf2a416c453a7` as the baseline. Work continued
in `/workspace/rebuilds/slimewar-supply-stability` on
`fix/continuous-supply-stability`. The 0.77.0 runtime checkpoint is `4e04a8d`.

Root barriers and Signal spires go unsupplied when the requested upkeep
cannot reduce the stored reserve. Menders leave rejected repairs unpaid and
keep their pulse slots available for other targets. An 18-point repair could
previously cost resources for zero gain or round up to 32 HP at extreme saved
health values. Recovered depleted Root barriers and Anti-Flood wards allow
expansion on the first active tick before the usual cleanup. Standard
fractional debits, explicit unlimited resources and existing save formats
retain their behavior.

Six targeted regressions reproduced the failures on 0.76.0. All 18 affected
Node cases passed after the correction, and full validation passed 596 Node
checks. The phone Chromium case exercised active input and stored supply and
repair state across a paused reload. Four deterministic comparisons matched
30 battle snapshots, 1,701 rally routes, 13 ward deployments and 11 nearby
sites from the last delivery. Browser and signed APK asset upgrade simulations
preserved the paused battle and both saves. Android assembly and all three JVM
checks passed. The signed debug APK is 3,437,005 bytes and contains 34 audited
runtime assets totaling 495,960 bytes. Lint reported zero errors and three
existing warnings.

The next stability check should reproduce Resume just before a delayed
animation callback in Chromium at both speeds. A VM replay using the actual
pause and frame logic advanced 100 ms after only 5 ms of resumed time. A
separate extreme recovered checkpoint can overflow the Flood point reserve
even when the generated points for that tick are finite. Design a bounded
payment and recovery test before changing the 500-point expansion rule.
GitLab required credentials to inspect main. The recurring schedule retains
its cadence and instructions.

## Isolate battle timing from inactive animation gaps — 2026-12-11

The 0.77.0 delivery at `a8d69b5cc76bec939847dfb6d1f758f54ee8d427` is the
base for the separate `fix/resume-frame-clock` candidate. Trusted touch in
Chromium reproduced 100 ms and 200 ms of battle time at 1× and 2× when the
next animation callback arrived just 5 ms after Resume. The interval had
included a paused period with no animation callback.

Start, Resume and run recovery now establish battle timing at the first
active callback. The game discards that partial frame and uses the existing
frame cap and speed for subsequent callbacks. Camera movement, HUD refreshes
and periodic save timing still use the browser frame clock. The regression
verifies trusted touch, both speed settings, a frozen paused frame and
normal advancement on the next frame. The expansion harness schedules an
initial zero-time callback ahead of its exact-duration fixtures.

The timing correction and fixture changes are at `b776ec6` and `40fa464`.
The isolated checkout passed 596 Node checks, the static build and 109
Chromium scenarios across basic play, rapid input, idle and paused behavior,
tutorials, planning, Home supply and campaign expansion. Android and browser
release packages are still based on the verified 0.77.0 commit. The timing
candidate is ready for the separate version and package verification.

### Packages for 0.78.0

Runtime and package metadata are at `b1011d8`. The verified static build
contains 34 files totaling 496,417 bytes. The browser update advances cache
generation 83 to 84, and Android advances debug version code 79 to 80.
The build introduces no dependencies. The delivery manifest records the
exact packaged source, Chromium matrix, signed APK audit, upgrade checks and
recovery verification against the previous 0.77.0 delivery.

## Flood efficiency and dependency security · 0.79.0 · 2026-12-11 UTC

Started from verified 0.78.0 at `e077e16f4299dc58a099141571b5ed4823412461`.
The isolated branch `fix/runtime-efficiency-and-safety` incorporates the
earlier reserve fix. The final source and tooling checkpoint before release
documentation is `4cc3d80065cfb3f169ffbd3ecb92e0ce59110d0b`. The adjacent
delivery manifest records the packaged commit including these notes and
the exact SHA-256 of each artifact.

### Battle correctness and work per tick

A recovered reserve could overflow or fail to decrease on payment. An active,
living Flood now saturates at the largest safe integer and pays exactly 500
points for each spread. Large finite legacy values survive loading unchanged
until the next active update. A real IndexedDB save, spread and paused reload
verified the correction. The restore validator rejects unknown defense types
and occupied tower positions without changing the save format.

Reusing the water solver's row-ordered wet tiles eliminated 19,990 reads in
a sparse funded 20,000-tile tick and 15,990 in the dense case. All three
combined benchmark runs matched complete state over 78 traced ticks and 138
paired runs each. Sparse funded tick medians fell from 0.692–0.766 ms to
0.581–0.601 ms on Node 24.22.1. The unfunded dense catch-up control varied
in both directions. See [the benchmark](docs/FLOOD-FRONTIER-PERFORMANCE.md).
These results measure simulation work on this Linux host.

### Defensive changes and scope

Generation 85 confines offline responses and refills to the installed
inventory. Independent deployments on one origin keep their own caches.
The launcher checks the loopback authority and port, ends idle connections
and restricts framing, subresources and cross-origin reuse. All local and
Android game documents receive the appropriate content policy. A trusted
host and local profile remain part of the browser security boundary.

The wrapper now verifies its JAR and official distribution pins before the
build. Gradle 8.14.9 incorporates upstream fixes including
[GHSA-586q-8676-p43g](https://github.com/gradle/gradle/security/advisories/GHSA-586q-8676-p43g)
and [GHSA-882j-w269-vr32](https://github.com/gradle/gradle/security/advisories/GHSA-882j-w269-vr32).
Windows runs the verified JAR without a shell. Build-only constraints update
Commons Compress, Guava, JDOM, jose4j, Bouncy Castle and Netty. Reviewed
[Apache](https://commons.apache.org/proper/commons-compress/security.html),
[Netty](https://netty.io/news/2026/12/07/4-1-142-Final.html) and
[Bouncy Castle](https://www.bouncycastle.org/resources/new-release-bouncy-castle-java-1-87/)
guidance. Verified all 56 additional artifact and metadata hashes against
Maven Central. The app dependency lockfile is unchanged.

The local OSV Maven snapshot included 7,321 records with 122 withdrawn.
The previous resolved buildscript matched 48 distinct advisories across
49 package-version findings. The updated graph returned zero matches in 130
build entries, 14 runtime lock entries including metadata and two additional
test entries. npm audit reported zero findings with no third-party npm
dependencies. The [local scanner](docs/ANDROID.md#checking-published-android-dependency-advisories)
keeps the inventory private. Findings are version matches. Coverage depends
on the feed and excludes unreported defects and platform internals.

### Verification and continuation

Offline installation, syntax checks, 601 Node tests, ten Android tooling
tests, five launcher tests, three JVM tests and 178 Chromium scenarios
passed. The build produced 34 runtime files totaling 498,649 bytes.
The debug APK (code 81) is 3,437,893 bytes, preserves the v2 certificate,
requests zero permissions and includes all four license files. Lint had zero
errors and two warnings for the API 33 Back attribute and required WebView
JavaScript. Gradle still reports SDK XML format and future Gradle 9
compatibility warnings.

The external APK handoff harness now waits for the resolved game clock and
checkpoint conditions. Browser and APK asset upgrade simulations preserved
the paused battle, automatic checkpoint and manual save. Physical Android
acceptance and native Windows and macOS execution remain open. Test offline
upgrade, process death and all ten slots on a device next. Recheck same-origin
nested installations after a future worker change. GitLab required credentials
to inspect main. No remote write, recurring schedule or prompt change was made.

## Map controls, battle cleanup and reproducible downloads · 0.80.0 · 2026-12-12 UTC

Started from the verified 0.79.0 delivery at
`cd3ae50cbbc2058de6a2b25159594a6830f95fda` on `rebuild/slimewar`.
Rechecked all 66 records in its manifest. Work continued on
`cleanup/game-lifecycle` through `01e8fc1fff17e7130ea4af9d7dcba86adfc57122`.
The delivery manifest identifies the final commit including this log.

### Player controls and simulation

Reproduced an invisible 70-point cannon purchase. Enter now brings an
offscreen cursor into view. A fresh press confirms the action. Home and
Overview stop Follow and cancel pending landmark or tutorial jumps. Four
same-frame combinations preserved camera position and focus. The extracted
game also passed a pair of trusted touchscreen taps before a single frame.

The renderer shares row and column projections and skips empty selection
work. Eleven Chromium scenes matched 0.79.0 pixel for pixel. At 390 × 640
and zoom 8, camera validations fell from 4,316 to 135 and selection checks
from 4,316 to zero. The simulation builds soldier parent and support indexes
together and collects casualties during contact. All six seeded 200-tower
comparisons matched complete state. An ordinary 0.1-second step with 100
soldiers read the tower array 600 times, down from 1,000. The 150-second
replay matched 30 battle states. These counts measure work on this host.
Game balance, save formats and soldier timers are unchanged.

### Verification and packaging

Automatic discovery covers five scripts the previous lists omitted. Offline
installation, 66 syntax checks, 609 Node tests across 61 files, ten Android
tooling tests, eight Python launcher and packaging tests and three JVM tests
passed. All 180 Chromium scenarios passed across 15 suites. During the first
run the multi-install test accepted a parent worker while a nested game
was still installing. A delayed manifest reproduced the failure. The test
now waits for the exact worker URL and activated state for each of three
installations before restart and after offline reload.

`npm run package:browser` uses the launcher's validated snapshot and writes
a reproducible 37-entry ZIP. Repeated builds produced 156,971 bytes. The
34 runtime assets total 499,775 bytes before integrity metadata. The clean
debug APK (code 82) is 3,438,317 bytes. All 86 entries match the incremental
build, with 62,830 fewer bytes of packaging overhead. The same v2 certificate
and zero permissions were confirmed. Lint reported zero errors and two
warnings for the API 33 Back attribute and required WebView JavaScript.
See [Android verification](docs/ANDROID.md) for the SDK XML warning.

The December 12 OSV Maven snapshot contained 7,322 records. No active matches
were found across the same 130 build, 14 runtime and two additional test
coordinates. npm audit reported zero advisories and no third-party packages.
These results cover the named inventories and feeds only.

Browser and signed-APK asset simulations retained the paused battle,
automatic checkpoint and manual save. Browser cache 86 replaced 85.
Next, test an actual Android upgrade from code 81 to 82, offline startup,
process death, all ten slots and accessibility. Native Windows and macOS
checks remain open. GitLab main required credentials. No remote write,
schedule change or standing prompt change was made.

## Modernization standard · 2026-12-12 UTC

Process update on `process/modernization-cycles` from the verified 0.80.0
commit `bdf9a09491a628a8ef7b4be0533b429b77d568fe`. The implementation
through `62b405e6e3a359abdb4f6bff22f693616480bafb` preserves the shipped
game. All 63 files in the original delivery manifest verified. Its pointer,
version, worker generation 86 and Android code 82 remain unchanged.

The [standard](docs/MODERNIZATION.md) records the completed 0.71–0.80
cycle. Every tenth minor release and the beginning of a new major require
six review areas. Subsequent updates carry open issues forward or document
their resolution. The next full reviews are 0.90.0 and 0.100.0.

Validation, browser packaging and Gradle asset staging check version
consistency, review continuity and the proposed inventory before replacing
the local site. An initial rejection test exposed that checking after the
build had already replaced the previous site. The builder now checks the
same in-memory bytes it publishes. Failed reviews and draft generation
preserve the previous site. Development builds remain available.

The baseline passed 609 Node tests. After the change, 67 syntax checks,
619 Node tests, eight Python launcher tests, ten Android tooling tests,
three JVM tests and eight Chromium smoke scenarios passed. The extracted
ZIP passed integrity, default launch, keyboard, touch and offline recovery
checks. Both packaged outputs matched 0.80.0 byte for byte. Lint had zero
errors and the two prior warnings. The full 180-scenario release matrix
belongs to the earlier verified game. Physical Android and native desktop
acceptance remain open. GitLab required credentials to inspect main.
No remote write, schedule change or standing prompt change was made.

For the next versioned update, advance the release metadata, run
`npm run modernization:prepare`, complete the generated refinement record,
then run `npm run validate` and the relevant integration checks. Use the
new source checkout for this workflow. The original 0.80.0 source archive
predates the development tooling update.

## 0.81.0 · Live capture area and offline recovery · 2026-12-12 UTC

The clean local base was `61e1a45f4eb905064f5b92f83b00d6d6bb5e7e58`
on `rebuild/slimewar`. Its 619 Node tests passed. The delivery pointer
identified `bdf9a09491a628a8ef7b4be0533b429b77d568fe` as the earlier
0.80.0 game. All 63 game and 14 development checkpoint artifacts verified.
The isolated branches `gameplay/capture-zone` and
`fix/restore-offline-inventory` reached the same implementation commit
`c8228547c76909dcd2e2c771ee5003e6d3ec3cad`.

### Player impact

- The engine and Mission briefing now share the exact distance check for
  the flag. A bounded scan reads at most nine tiles and preserves early
  exit in the battle loop. Players can check who is holding or contesting
  the flag, see the timer and inspect any tile with the game paused.
  An intentional follow-up tap can inspect another tile. Late actions
  from a closed briefing cannot redirect a different run.
- A stopped worker with an evicted cache used to leave zero URLs after
  visiting online. A later offline launch failed even with the save intact.
  Successful online navigation can now restore all 36 verified URLs using
  an independent SHA-256 inventory digest. A quota failure on the last
  write preserved 35 entries that the old worker discarded. A later retry
  completed the repair. A changed inventory or damaged byte is rejected.
  Repair downloads the full release and needs the retained digest after a
  cold start. See [offline recovery](docs/OFFLINE-RECOVERY.md).

### Verification

On Linux, Node 24.22.1 and npm 11.9.0 passed the offline install and
`npm run validate` with 68 syntax checks and 630 tests in 65 files.
All 15 Chromium suites passed 187 scenarios. These include five new worker
cases and two new briefing cases. All 18 flag taps worked with large text
and high contrast at 320 and 390 pixels. The paired automatic and manual
saves survived an offline restart and a cache 86 to 87 update.

All 250 campaign comparisons and all 30 snapshots of a 150-second battle
matched 0.80.0. The rush audit covered levels 1–100 with seeds 73491, 42
and 24681357. It won 300 of 300 with valid checkpoint round trips and
correct next levels. The 100 results at 73491 matched the prior game
exactly, including state hashes. Full home health in every run and
7.1–9.5 second destroy victories warrant further balance investigation.
No battle tuning or save format changes were made.

The 34 assets total 509,581 bytes, up 9,806. The playable ZIP grew 3,045
bytes to 160,016. Eight launcher checks passed. The extracted ZIP passed
`play.py --check`, default launch at <http://localhost:3000/>, touch,
keyboard and offline restart. The development server passed integrity checks.
Ten Android tooling and three JVM tests passed. See
[Android verification](docs/ANDROID.md) for the code 83 package and
[the review](docs/modernization/0.81.0.json) for open issues. The December
12 Maven OSV snapshot had no matches for the 130 build, 14 runtime and two
additional test coordinates. npm reported zero third-party dependencies.
This scan does not cover the system WebView, JDK or OS.

The delivery manifest records the final source commit, clean recovery,
artifacts and digests. Next, keep Pause accessible while viewing the map
on a phone and shorten the trip between defense choices and the board.
A Chromium check also found that switching command panels between pointer
release and the resulting click can still spend 73 resources on an old
upgrade. Revalidate the original action at click time in the controls update.
Actual Android installation, upgrades and assistive technology checks
and native Windows and macOS launch checks remain open. GitLab required
authentication to inspect main. No push or schedule change was made.

## 0.82.0 · Mobile battle controls · 2026-12-13 UTC

Started from the verified 0.81.0 release on `rebuild/slimewar` at
`9d509e3a65ec830fe4e5bc0879225cad604c1e17`. Its 68 artifacts still match
the prior manifest. The clean candidate on `gameplay/mobile-navigation`
reached runtime commit `247c1829f1b6b0a512ae6d88311dfbdd1080388c`.
The delivery manifest records the final documentation commit, recovery
results and package hashes. Tests ran on December 12–13 on Linux.

### Player impact and regressions

- When the map was centered on a 320-pixel phone, Pause was 688 pixels
  above the screen. The persistent battle bar now puts it at 49 pixels
  from the top. Map and Orders move focus between the board and current
  panel without discarding a defense draft, supply review or chosen tool.
  Save, Menu and Pause remain reachable. Pause keeps the board still and
  cancels stale Flood start feedback without dropping targeting guidance.
- Rotation fits the complete home, flag and Flood tiles until the player
  moves the view. The first layout prototype showed all landmarks in
  four of 24 opening views. The final build passed all 24 and kept manual
  pan and zoom. Older saves retain their original home framing. The bar
  occupies some of the available height on short landscape displays.
- The old upgrade control spent 73 resources after a late panel switch.
  Six mouse, touch and keyboard cases now keep all 930. A new tap spent
  exactly 73 and a new Space bought the next upgrade. Chromium also
  accepted an independent assistive click. No game rules, maps, economy,
  progression or save formats changed.

### Release checks

Node 24.22.1 and npm 11.9.0 passed the offline install and validation.
All 69 syntax checks, 633 Node tests in 65 files, eight Python launcher
tests, ten Android tooling tests and three JVM tests passed. The previous
630 Node tests and 187 browser scenarios are retained. Chromium 155 and
Playwright 1.62.1 passed 194 scenarios in 15 suites, including 66 layouts
with a 48 CSS pixel control minimum. Camera tests covered 100 levels at
six sizes. The [refinement record](docs/modernization/0.82.0.json) carries
the remaining checks toward the next full review at 0.90.0.

The 34 runtime files total 515,285 bytes, up 5,704 in five files. The ZIP
grew 1,565 to 161,581 bytes. The default launcher, extracted integrity
check, keyboard, touch, development server and all 36 offline URLs passed.
Two touch playthroughs from the extracted ZIP held the first flag for
30 seconds and destroyed the second source without cheats. Both reloaded
a paused wave offline, reached level 3 and restored slot 10 offline with
both wins intact. The 320-pixel run also used high contrast, larger text,
reduced motion, disabled flashes and rotation. Browser cache 87 to 88 and
Android asset simulations retained the automatic and manual saves.

See [Android verification](docs/ANDROID.md) for code 84. The Maven OSV
snapshot fetched again on December 13 matched the December 12 digest.
No listed advisories matched the 130 build, 14 runtime or two additional
test coordinates. npm reported zero third-party dependencies. WebView,
the operating system and the toolchain need separate review.

### Campaign findings and next work

With default targeting, at most eight unupgraded Sprout cannons and up to
one placement every six active seconds, the engine won 283 of 300 trials
on seeds 73491, 42 and 24681357. All 150 assaults won. On 93 of 133 capture
wins the entire final hold followed source destruction. The script allowed
120 seconds beyond each required hold. Sixteen captures reached that limit
with no defender and Flood still on the flag. All 16 restored checkpoints
won after Nature’s pulse on the flag and a legal Sprout inside the ring,
both immediately and six seconds later. The single loss on level 87, seed
42, won with full home health using the existing adapted defense opening.
These are scripted outcomes. No automatic tactic or timer change shipped.

Next, use the saved cases to guide players from a contested capture report
to the pulse target and a legal defense site. Keep both actions explicit
and recheck live resources and occupancy. Review the long uncontested holds
without shortening the required timers. Physical Android upgrades, process
death, TalkBack, Switch Access and native Windows and macOS launcher checks
remain open. GitLab required authentication to inspect main. No push,
standing instruction or recurring schedule change was made.

## 0.83.0 · Reclaim the flag · 2026-12-13 UTC

Started at verified 0.82.0 commit
`26a621762354de3a2d7e03c0c3608326a51e6c19` on `rebuild/slimewar`.
Checked the local delivery pointer and all 86 files in its manifest.
Worked separately on `gameplay/flag-recovery`. The final game code is
`d0fc1513d5596c11dca256b3e80f5a0b279c707a`. The release manifest
identifies the documentation commit and the recoverable source tree.

### Player changes

- The [Mission briefing](docs/BATTLEFIELD-INSPECTION.md) can aim a
  charged pulse at the flag or suggest a clear Sprout site in its ring.
  The options reflect the current campaign or replay, including restored
  battles after the Flood source falls. The site closest to home comes
  first. Players can scout even when they need more resources.
- Both previews pause the battle. Resume and select the target to act.
  A missed or paused tap preserves the pulse. Stale controls cannot spend
  a charge. Building rechecks the site and balance and still respects
  planning mode. Maps, simulation, economy, hold times and saves are unchanged.
- The first version shortened the timer label. The level 11 browser
  check caught the missing word “seconds”. Restored the full unit and
  reran validation and all 15 browser suites against the corrected build.

### Verification

Node 24.22.1 and npm 11.9.0 passed the offline install and validation.
All 70 syntax checks, 637 Node tests in 66 files, eight launcher tests,
ten Android tooling tests and three JVM tests passed. Chromium 155 and
Playwright 1.62.1 passed 197 scenarios, retaining all 194 prior cases.
Three new browser scenarios cover touch, keyboard, stale input, cost
shortfalls and build confirmation. See the [review](docs/modernization/0.83.0.json).

The 34 runtime files total 520,675 bytes, up 5,390 across four files.
The ZIP grew by 1,739 to 163,320 bytes. The development server, extracted
launcher, integrity check, default address and 36 offline URLs passed.
Cache 88 to 89 and signed APK asset simulations in Chromium preserved
manual and automatic saves. See [Android checks](docs/ANDROID.md).
npm reported no dependencies. The Maven OSV snapshot fetched December 13
matched the December 12 digest. No listed advisories matched 130 build,
14 runtime or two additional test coordinates. This review excludes
the host operating system, WebView and the toolchain itself.

### Replay and next step

All 17 previous unresolved runs on three seeds matched their saved state
digests. All 16 timed-out captures won after aiming a pulse at the flag
and placing the suggested Sprout six active seconds later. The level 87
loss on seed 42 remained terminal. The guided controls never act on their own.

The extracted ZIP replayed level 83, seed 73491, offline in mobile Chromium
with touch input, a controlled frame clock, larger text and high contrast.
The four sampled states matched the former manual route. The pulse cleared
all nine flooded tiles. A 70-resource Sprout secured the flag. After an
offline reload five seconds into the hold, the game recorded a win at
440 seconds with 1,000 home health and no cheats.

At 390 × 844 the centered map was visible but the hold timer was above the
screen. Next, keep the current objective visible with the board, preserving
zoom, the full time requirement and the 48-pixel controls. Physical Android
upgrades, process death, TalkBack, Switch Access and native Windows and
macOS launcher tests remain open. GitLab required authentication to inspect
main. No push, schedule change or standing instruction change occurred.

## 0.84.0 · Keep the flag in sight · 2026-12-13 UTC

Started from the verified delivery and clean `rebuild/slimewar` checkout
at `b2578bc7296f996f2ebda700d81e0e089e5de73b`. Matched the Git tree,
the recorded manifest and all 65 files. Worked on the isolated
`gameplay/flag-hud` branch. The final source before verification notes is
`fc4102691bc4d2334090b6c7b1107c97261f7052`. The release manifest
records the documentation commit, tree and recovered builds.

### The map and the objective

In the extracted 0.83.0 ZIP, the timer on level 83 ended 19 pixels above
a 390 × 844 viewport. The player had centered the map with large text
and high contrast. The timer now sits between 116 and 135 pixels from
the top. The full board viewport remains below it. The persistent
strip uses 30–36 CSS pixels and takes some space from the map on short
displays. The 48-pixel navigation controls retain their positions when
pausing. The [input guide](docs/INPUT.md) describes the scroll offsets.

The counter shows whole seconds held, the exact target and the current
ring status. The game reuses the simulation result while running and
checks the ring before the next tick after a load or an order. Other
missions show core health or survival time. No maps, simulation code,
prices, timing rules or saved game fields changed.

The new tests caught a hidden flag icon on a 280-pixel screen and a
missing survival reference in an early build. A smaller icon and a
direct objective check fixed both. The level 100 pulse check also
caught a clipped scouting label. The game now reveals the instructions
before measuring the preview, keeps the map visible and uses compact
spacing on phones. At 320 × 700 the map, target, guidance and 48-pixel
Resume button fit on the first view with larger text. All three issues
were corrected before packaging the final build.

### Verification

Node 24.22.1, npm 11.9.0 and Python 3.12.14 on Linux passed the offline
install and validation. All 71 syntax checks, 637 Node tests in 66 files,
eight launcher tests, ten Android tooling tests and three JVM tests passed.
All 107 targeted Chromium 155 and Playwright 1.62.1 cases passed across the general
browser, inspection, build planning, rapid input, expansion and full hold
suites. They include 66 layouts, restored missions and offline cache
recovery. The release manifest lists individual reports and counts for
the full browser regression run.

The new `npm run test:hold-browser` reconstructs the seeded level 83
battle from the shared engine fixture without an external save. It plays
the entire 440-second hold offline through a reload and speed change.
Two additional touch runs on the extracted ZIP matched four earlier
checkpoint digests and won with 1,000 home health and no cheats. At
double speed the test sampled 44 points across 14 viewport sizes, with
the counter, map and all five controls in sight. These long replays use
controlled frame timestamps. Hardware performance remains unmeasured.

Four of 34 web assets changed. The site grew by 2,724 to 523,399 bytes.
The ZIP grew by 821 to 164,141 bytes. The development server, extracted
launcher, default origin, integrity check and 36 offline URLs passed.
Chromium preserved automatic and manual saves across browser cache 89
to 90 and a signed APK asset simulation from code 85 to 86.
See [Android verification](docs/ANDROID.md). npm reported zero third-party
dependencies. The December 13 Maven OSV download contained 7,322 records.
No listed advisories matched the 130 build, 14 runtime or two additional
test coordinates. The host, SDK and WebView need separate review.

### Next work

Make the source status clear after the campaign core falls. In 441
samples from the same level 83 hold, the expansion reserve stayed near
126.125 points. The growth multiplier rose from 71.3× to 228.8× while
occupied tiles fell from 48 to 38. Existing Flood still matters. Survival
sources can reform. Keep those cases distinct without changing the
generation clock. Carry the [review](docs/modernization/0.84.0.json)
forward to 0.90.0. Physical Android, TalkBack, Switch Access and native
Windows and macOS checks remain open. GitLab required authentication
to inspect main. No push, schedule or standing instruction change occurred.

## 0.85.0 · Flood source status · 2026-12-18 UTC

Resumed the clean canonical branch at
`e8737bd1d701ae7fa44996999881300336742112` from the 0.84.0 manifest.
Verified the Git tree, all 75 delivery files, links, recovered source and
extracted ZIP startup and offline recovery. The two older commits on
`fix/space-release-guard` already had equivalent patches in the current
history. Used a separate worktree on `gameplay/flood-status`. Final gameplay
and test source before these notes is
`e27478e4d24a76625e98b642d5e98825435f2221`. The release manifest records
the documentation commit, tree, remaining browser checks and recovered builds.

### What changed

The old panel showed a 71.3× multiplier and 126 / 500 points at zero HP
on level 83. It also showed 1.0× at zero HP on a paused survival save
with one second to reformation. Both failures were reproduced before the
fix. The battlefield now reports when the source stops generating points,
warns that remaining Flood can contest the flag and shows the survival
countdown where applicable. Inspection and taps on a defeated source
give the same explanation. An active freeze is visible. No new asset,
dependency, simulation change or save migration was needed.

While checking the first candidate, a test reproduced a map showing 20s
beside a 19s readout after 60 ticks of 1/60 second. The map now shares
the text display's rounding and source transitions refresh on the same
frame. The new renderer test checks that boundary and retirement.

A second check on the staged build found that the inspection summary
and accessible map label could still promise a return after enabling
Freeze Flood while paused. The world clock had not moved. Source
inspection now refreshes when the master switch or Freeze Flood changes.
The new expedition scenario exercises both switches while the clock stays
at zero. The separate offline touch check captured the before and after
states. Interrupted tests of superseded builds are excluded. The final
release uses targeted runs on the corrected game. See [Flood](docs/FLOOD.md).

### Verification and costs

Node 24.22.1, npm 11.9.0 and Python 3 on Linux passed offline installation,
71 syntax checks and all 643 Node tests in 67 files, including all 637 from
0.84.0. The launcher and Android tools passed 18 Python tests. The Android
debug build passed three JVM tests and lint with two existing warnings.
See [Android verification](docs/ANDROID.md).

The first packaged candidate matched the earlier level 83 replay at the start,
pulse, build and five seconds into the hold. It recovered offline and
won after 440 seconds with full health and no cheats. The map, goal and
message fit together at 390 × 844 with high contrast and larger text.
The standalone hold test sampled 44 positions across four viewport sizes.
The survival slot test verified one second left, a live return at 1,000 HP
and the pressure display. The browser cache upgrade from 90 to 91 and the
signed APK asset simulation from 86 to 87 preserved manual and automatic
saves. Timing used controlled frames for the long holds. The corrected
candidate passed all nine expedition tests, including the new paused
toggle scenario, and the four-display offline hold. The delivery manifest
requires fresh replay, both upgrade simulations, package and recovery
checks, and eight targeted Chromium suites before promotion. The full
16-suite baseline remains in the 0.84.0 archive.

Four of 34 runtime files changed. The site grew by 2,458 to 525,857 bytes,
the ZIP by 816 to 164,957 and the debug APK by 1,012 to 3,448,005. The local
launcher and the development server served the verified site. The extracted
ZIP restored a paused run and all 36 offline URLs. GitLab required sign-in
for branch inspection. No push or schedule change occurred.

### Next work

Investigate repeated Flood coverage reads during active play. A separate
Node measurement at one sample per 200 ms of the 440-second hold read
20,000 tiles per call. The exact ratio changed ten times across 2,200
samples. This models a regular display interval. Input and rendering
can change the actual frequency. Reuse the simulation count only if the
current board still matches it. In particular, survival reformation comes
after the loss check. Preserve exact loss order, edits, pulses, restores
and the direct coverage query. Keep physical Android, assistive technology
and native Windows and macOS testing open for the next review at 0.90.0.

## 0.86.0 · Live Flood coverage · 2026-12-18 UTC

### Starting point

The clean local `rebuild/slimewar` branch and the 0.85.0 delivery pointer
both identified `b3ff41f93e2d075f35008329b7d193e21cba65b5`. Verified all
67 files against that manifest and reproduced its coverage report exactly.
The previous validation log contained 643 passing Node checks. Review of
the other local branches found no newer verified delivery. GitLab still
required authentication to inspect remote branches. No push, schedule
change or standing instruction change occurred.

The first isolated build on `performance/live-coverage` at `16bcf20`
passed 646 Node tests and removed the live display scans. A separate
Chromium probe then found the HUD rounding 79.99% to 80% during a wave
and the home defeat report rounding the same value to 80.0%. Stopped
three in-progress browser runs on that intermediate build. The corrected
candidate on `fix/coverage-readout` includes the earlier commits. Its last
game and test commit is `850aca5edbe6f088f47e5185fda4a13151850e0f`.
The release manifest identifies the final documentation commit and tree.

### What changed

The HUD now uses the final simulation step’s count. A source returning
on clear grass contributes immediately, after the usual defeat check.
The direct query remains available after edits, pulses, reload or a
short-circuited step. No save format, campaign rules, damage, spawn
schedule or seeded decisions changed.

The player now sees the defeat threshold beside the current percentage.
The debrief and live label distinguish the last safe tile from defeat.
Chromium ignored native progress value text in its accessibility tree.
Linking the visible summary with `aria-describedby` exposed the percentage
and threshold on a 320-pixel display with larger text. A live wave,
paused save, reload, home loss and actual 80% loss all showed the expected
values. The Node formatter test covers every meadow size from 1 through
20,000 grass tiles.

### Verification

The [paired hold](docs/BOARD-PASS-PERFORMANCE.md) matched all 2,200
percentages and the initial, hold and victory save hashes from 0.85.0.
The probe measured 20,000 fewer indexed reads per display query. At one
update every 200 ms, that avoids 44 million reads over 440 seconds.
Chromium confirmed ten fewer scans at 1× and five fewer at 2× during
two active seconds each. Pulse, terrain, LOWTIDE and reload each used
one independent scan. A second comparison checked the first 3.6 seconds
of all 100 campaign levels and six expeditions with varying frame times.
All 3,392 readings, 106 complete states and 1,053 recorded events matched.

Offline installation, 72 syntax checks, 647 Node tests in 67 files,
18 Python tests, the modernization review and the browser build passed
on Linux with Node 24.22.1, npm 11.9.0 and Python 3.12.14. There were
no third-party npm dependencies. The development server and extracted
launcher served the same site at localhost port 3000. The ZIP resumed
offline with all 36 cached URLs verified. Its level 83 replay matched
four earlier battle states and won after 440 seconds with full home
health and no cheats. The separate offline hold checked 44 samples
across four viewport sizes using controlled frames.

Both the browser cache 91 to 92 and signed APK asset 87 to 88 upgrade
simulations preserved manual and automatic checkpoint digests and
matched the displayed percentage to each saved board. The initial
APK probe ran before packaging completed. It passed after the package
audit. See [Android verification](docs/ANDROID.md) for the signature,
three JVM tests, lint warnings, Maven audit and device limitations.

The verified build changes five of 34 runtime files. The site grew by
1,219 to 527,076 bytes, the ZIP by 421 to 165,378 bytes and the APK by
452 to 3,448,457 bytes. The release manifest records the final browser
suites, recovered source and byte comparisons. Promotion requires
successful clean recovery and canonical checks.

### Continue here

The coverage display no longer needs an extra pass during active play.
A separate probe of a level 2 opening still recorded two complete
20,000-tile traversals inside one 100 ms simulation step. Freeze Flood
needed one. Start at `assertGrid` in `src/flood.js` and `step` in
`src/engine.js`. Measure whether the water validation pass can also
collect occupancy and the locations of active slow timers. Keep the
full validation guarantees, timer decay after spread, all successful
spread increments, and parity through freeze, home loss and source
return. Compare dense slow effects and quiet play before accepting a
change. Keep the direct query for out-of-step edits. Phone performance,
assistive input, Android upgrades through code 88 and native desktop
launches remain open for the next modernization review at 0.90.0.

## 0.87.0 · Reuse water validation traversal · 2026-12-20 UTC

Resumed at candidate 0.86.0, `411c202bc14aaa230c956a1fb56a7af398af85fd`,
and completed its recovery and canonical builds. After publishing the
verified 0.86.0 artifacts locally, used that commit as the baseline for
`performance/water-board-pass`. Gameplay and test source for this
increment is `846f646ca80aa905626d528a4b2688a76b49919f`.

The live water scan now counts grass and collects active slow timers.
Spreading updates the count only after a successful seed. The timer
cap and fallback avoid a board-sized temporary array. The fallback
can bypass collection on subsequent dense steps. Save files contain
no new state. Combat and Flood ordering remain the same.

The 20,000-tile live opening required 20,000 fewer indexed reads in
each 100 ms step. The frozen and fully slowed fixtures retained their
previous read counts. The paired Node test found roughly equal median
times for the fully slowed board. Sparse timers, a thawing donor,
multiple funded seeds and a blocked spread keep their prior results.
The verified measurement and reproduction steps are in
[board pass performance](docs/BOARD-PASS-PERFORMANCE.md).

The package uses Android code 89 and offline cache 93. It includes
three changed runtime files and 528,594 web bytes. The release manifest
records the actual package, browser, recovery and upgrade checks.
Phone installation, upgrades through code 89, accessibility and
performance remain open for the 0.90.0 modernization review.

### Next work

Use a dense live combat trace to measure time in water relaxation,
tower targeting and soldier contact. Compare typical play with the
late-campaign and many-defender cases before selecting the next change.
Keep the verified coverage, thaw order and save recovery tests.

## 0.88.0 · Battle range checks · 2026-12-20 UTC

Resumed from the clean `rebuild/slimewar` checkout at
`13b46e717077e0cd31618f859690eb67dd91b707`. All 50 files in the
0.87.0 delivery matched the manifest. The runtime and tests for this
increment are at `cfd586540433f4b01bab3c01a552d985a6fb6508` on
`performance/combat-ranges`.

A sampled Node profile of the live combat fixture showed range iteration
and distance calculation among the heavier simulation calls. Range
iteration now calculates its bounds once and uses squared distance except
within a rounding margin of the radius. It retains row-major order and
uses the original distance calculation near the edge. A regression test
exercises fractional positions where squared distance alone would exclude
a valid attack or Flood contact.

The benchmark compares complete battle states and the returned coverage
after each 40-step batch. It runs 15 alternating pairs after six warmups.
The synthetic fixture had 240 towers and 400 soldiers. The other fixtures
cover a normal opening and level 98 under active Flood growth. Host
medians were about 0.765 to 0.752 ms for dense combat, 0.253 to 0.217 ms
for level 98 and 0.225 to 0.189 ms for a normal opening. The dense result
is small and should be treated cautiously. All compared states matched.
See `npm run benchmark:combat-ranges -- PATH_TO_0.87_ENGINE`. The optional
`--profile` argument runs a workload suitable for Node's `--cpu-prof`.

The version uses Android code 90 and offline cache 94. The release
manifest records the exact packaging, upgrade and recovery results.
Physical phone performance and accessibility checks remain open.

### Next work

Measure per-step water validation and liquid relaxation across different
occupied areas. The profile highlighted total validation cost in addition
to range iteration. Preserve invalid-data detection if sharing work
between validation and the solver. Use the established dense battle
and seeded replay checks before the 0.90.0 modernization review.

## 0.89.0 · Reuse depth during liquid relaxation · 2026-12-20 UTC

Development candidate based on verified 0.88.0
`3ada630bb9b448fa06a5be8f614a949bac5431e3`. Runtime and benchmark
source is `2bbba25a110deba4d229172c9028262288d66e5b` on
`performance/water-relaxation`.

Within a fixed water substep, the south transfer reuses the current
depth returned by the east transfer. The east edge still runs first.
An absent or dry east neighbor leaves the south edge to read the
current depth on demand. The existing solver validation, arithmetic
order and save format remain intact.

The transfer benchmark matched complete states in all 45 timed
pairs. At 4,010 wet cells it measured 47,232 to 35,640 depth reads
per 100 ms water call, with median time of about 1.446 to 1.351 ms.
The two standalone battle comparisons reproduced complete state and
showed faster medians for the two campaign fixtures. Dense combat
timing was mixed. Its first median was about 6% slower, and its repeat
was essentially flat. Phone performance remains unmeasured.

The build uses offline cache 95 and Android code 91. Node validation
passed 651 tests. The general and offline-hold Chromium suites passed
nine scenarios total, including a level 83 win after 440 active
seconds. All 2,200 coverage readings in the separate replay matched.
The extracted browser ZIP passed `play.py --check`. The browser cache
upgrade preserved automatic and manual saves and coverage. Eight
launcher, ten Android tooling and three JVM tests passed. The debug
APK matched the verified web build and kept the previous certificate.
Android lint reported zero errors and the two existing warnings.

This push is a development review for GitHub. The local verified
delivery pointer continues to identify 0.88.0. Before promoting the
next local release, finish recovery and device checks under the
established delivery process. The 0.90.0 modernization review is next.

## 0.89.1 · Mission help during battle · 2026-12-21 UTC

Continued from the GitHub 0.89.0 development snapshot at local
`e7d76fea7caf7422b62af51b0ccd907520d9425b`. The canonical verified
local delivery remains 0.88.0. The runtime change is
`f67fadfb455b4f5687e83caefe3fa50d5a548643` on
`gameplay/mission-playability`.

Campaign and replay players can open the live briefing from Help
beside the sticky objective. This reuses cannon scouting, assault
advice and contested flag recovery. Opening Help pauses the battle.
Closing it returns focus to Help while the battle remains paused.
The action spends no resources. The briefing remains available from
the mission strip and menu.

The first layout clipped the map in short landscape and wrapped the
objective at 280 pixels. The landscape map now fits below the taller
controls. On narrow screens the decorative flag yields space to
the objective text and the 48-pixel Help target. All 66 checked
layouts fit, with standard and large text and high contrast.

A normal-action audit won all 27 sampled campaign runs on three
seeds across levels 1, 2, 49, 50, 83, 97, 98, 99 and 100. Results
and checkpoint hashes matched 0.89.0. The level 83 offline hold
paused at five seconds when Help opened, resumed, and won at 440.
The browser cache upgrade from 95 to 96 retained both saves and
coverage. All 651 Node tests and eight Python launcher tests passed.
The Android code 92 build passed its three JVM tests and matched the
verified browser assets. Physical device and assistive-input checks
remain open.

## 0.89.2 · Resume from the mission briefing · 2026-12-23 UTC

Continued from `a4507fbf7695a19833ead3bcb9503b0e227e408a`, the
0.89.1 development snapshot on local branch
`gameplay/mission-playability`. The final runtime commit for this
increment is `8f1dbb4ff7ab682d73ff72eabed8ad20aa9c9b6a`.
The local verified release remains 0.88.0.

A paused active wave now offers **Resume battle** in the briefing.
The action closes the briefing, resumes through the existing pause
handler, and focuses the battlefield. During preparation, the
briefing cannot start a wave. The existing Close action leaves the
game paused and returns focus to its opener. Detached controls
cannot change the current battle.

The first offline hold test caught a scroll position left by changing
speed. Resume now uses the existing Map navigation to bring the
battlefield back into view. At double speed, the level 83 test resumed
at five seconds, restored map focus, and completed the 440-second hold
offline. Preparation and detached controls were checked in the flag
recovery browser suite.

The browser upgrade from cache 96 to 97 preserved the automatic and
manual saves and their coverage. The extracted package passed the
launcher integrity check. The Android code 93 debug build passed its
three JVM tests and matched the browser assets. Physical phone
installation and assistive input remain open.

## 0.89.3 · Flag capture recovery · 2026-12-23 UTC

Started from `25a6a58e27be5a1da55b641fabd08d6651be24aa`, the 0.89.2
development handoff. The runtime commit for this increment is
`85bb7da9d9d523c0b51f29b07ffc0358c1629964`. The local verified
delivery remains 0.88.0 at `3ada630bb9b448fa06a5be8f614a949bac5431e3`.

The mission briefing now explains how many Flood tiles Nature’s pulse can
clear. It directs players toward defenses if the source contests the ring.
After a cast, live map conditions determine whether players need to clear
remaining Flood, move a defender into the ring, or maintain their hold.
Forecasting uses the same damage and targeting rules as the cast.

The Chromium recovery case forecast one clear out of two Flood tiles.
After casting, the surviving tile kept the hold at zero and the HUD
reported a contested flag. A source-only case showed defense guidance
during recharge. The recovered level 83 offline hold still won at 440
seconds across rotation, pause and both simulation speeds. Normal-action
runs at levels 1, 2, 49, 50, 83, 97, 98, 99 and 100 all won on seeds
73491, 42 and 24681357. All 27 result records matched the 0.89.1 baseline,
including final state hashes and checkpoint round trips.

Validation passed 652 Node tests and eight Python launcher tests. The
166,807-byte browser ZIP passed the extracted launcher integrity check
and served the game at its default localhost address. Chromium upgraded
from cache 97 to 98, retired the old cache, and recovered automatic and
manual saves offline with their original Flood coverage.

The Android code 94 APK matches all 34 web files and their integrity
manifest. Its three JVM tests and ten tooling tests passed. Lint reported
zero errors and the existing two WebView and manifest warnings. Android
installation, upgrades and assistive input require device verification.

The next milestone is the 0.90.0 modernization review. Use the verified
0.80.0 milestone and this development snapshot for cycle and incremental
comparisons, following docs/MODERNIZATION.md.

## 0.90.0 · Assault scouting and cycle review · 2026-12-23 UTC

Continued from `5f1ddfa89bb57d978cec6859131f0f5a8bc6a814`, the
verified 0.89.3 development checkpoint. The gameplay and regression-test
commit is `86ada6741f65d895e18b8136420f2ae8c8c4c059`. The final
runtime commit is `4855ed830da7ca357fb7f89d2cc484bad1538ee2`. The cycle
review compares against the 0.80.0 milestone at
`bdf9a09491a628a8ef7b4be0533b429b77d568fe`. The local delivery
pointer identifies the separate 0.88.0 release.

An assault briefing can now scout a clear cannon site even when funds are
short. It shows the remaining price and recommends the cheaper viable site
when both cannon and mortar need funding. Scouting leaves the battle paused
and does not place or reserve a tower. The existing purchase validation
checks the live site and the current balance. With build planning enabled,
the preview points players to the confirmation in Orders.

Chromium reproduced the original failure on level 100 with 69 resources.
After the fix, the preview showed the one-point shortfall and pressing Enter
while paused preserved the saved battle. The phone mortar scenario staged a
draft only after Resume and paid exactly 140 points on confirmation. The
320 × 700 large-text pulse preview in 0.89.3 clipped about six pixels of
Resume. Scouting now uses the spare space above the map when it can reveal
the whole button and keep the map below the sticky bar. The same
Chromium scenario passed on the candidate and still required arming and
casting the pulse explicitly after Resume.

The normal-action breach route won all 100 missions on seed 73491 before
and after the update. Final hashes and checkpoint results matched in every
run. All 27 sampled missions on three seeds also matched the 0.89.1 audit.
The standard-seed breach finished each destroy map in 7.1 active seconds.
A separate test at levels 52, 98 and 100 won nine of nine strict rush runs
and seven of nine defense-first runs across three seeds. Defense-first
timed out on level 52 with seed 24681357 and lost the home on level 100
with seed 42. The next gameplay task is to measure early assault pacing
across chapters and preserve ordinary and saved-game routes.

The paired Linux benchmark matched state and coverage in all three scenes.
Median tick time changed from 8.13 to 5.76 ms for 240 towers and 400 soldiers,
from 3.06 to 2.54 ms in the opening scene, and from 1.92 to 1.98 ms in the
empty late scene. This measures the whole cycle against 0.80.0. The current
runtime is 532,078 bytes, up 302 from 0.89.3. The 166,912-byte browser ZIP
passed the extracted launcher integrity check and served the game on its
default address. Chromium upgraded from cache 98 to 99, retired the older
cache, and preserved automatic and manual saves and their Flood coverage.

The 0.90.0 validation passed 652 Node tests, eight launcher tests and ten
Android tooling tests. The initial browser run passed 8 general, 19 input,
23 inspection, 14 portable-save and 8 manual-slot scenarios. The wider
expansion suite stopped at the large-text pulse preview failure. The final
build passed all four targeted assault scenarios and the level 83 offline
hold. The first final hold run timed out while tapping Orders. The rerun
completed at both speeds across rotation and pause.

The code 95 debug APK passed three JVM URL-policy tests. Its 34 web assets
match the browser build. Lint had zero errors and two existing warnings.
Repackaging removed 67,396 bytes of incremental ZIP padding. The resulting
APK is 3,450,309 bytes, compared with 3,450,229 in 0.89.3 and 3,438,317 in
0.80.0. The December 23 OSV Maven scan matched zero advisories across 130
build, 14 runtime and two additional unit-test entries. Physical Android
installation, upgrade and assistive-input checks remain open.

## 0.90.1 · Late assault pacing · 2026-12-24 UTC

Continued from 0.90.0 at `0aa8c3d610714ead84754c65b79490af172f808b`.
The runtime commit is `8e565d5657dc401dc671eb3958ecb8ecfac56f85`.
The 0.88.0 local delivery remains separately indexed.

New late campaign and replay assaults give the 1,000-HP Flood source
temporary armor. Across chapters 6 through 10, the armor absorbs 50%,
60%, 70%, 80% and 90% of damage for 9, 10, 10, 12 and 25 active seconds.
The atlas previews the rule. The source readout and mission briefing show
the current protection and remaining time. Saved armor survives reload.
Legacy checkpoints continue using the rules recorded at their creation.

The standard-seed breach won all 100 missions. All 75 missions outside
the armor tiers matched 0.90.0, including final state hashes and
checkpoint results. Across three seeds, breach won all 75 armored maps
with full home health. Chapter breach times ranged from 9.5–9.7 seconds
in chapter 6 to 25.2–25.3 in chapter 10. Adapted defense-first also won
all 75 runs with full home health.

The first armor draft lowered cannon-only defense-first wins from 72 to
68 out of 75. Shortening the windows restored outcome parity in every
trial. The same two time limits in levels 52 and 66 and one home loss
in level 100 remain. Further pacing work should measure actual player
openings across chapters and use those established comparisons.

The 167,603-byte browser ZIP passed its extracted launcher check and
served the verified game at the default local address. Chromium moved
from cache 99 to 100, retired the previous cache, and recovered automatic
and manual saves offline with matching Flood coverage.

Validation passed 655 Node tests, eight Python launcher tests and ten
Android tooling tests. Final Chromium checks covered the four assault
scenarios and the mobile atlas armor preview. The Android code 96 debug
APK passed its three JVM tests, and its 34 web files matched the browser
build. Lint reported zero errors and the existing two warnings. The
December 24 OSV Maven check found zero matches across 130 build, 14
runtime and two additional test entries. Physical Android checks remain
open.

## 0.90.2 · Damage in tower target previews · 2026-12-24 UTC

Continued from 0.90.1 at `78c28fcde78835e7f9f4d8b755a5b19f168081b4`.
The runtime commit is `b1a63e90611c48a0bf39d6a73fd24de82588e57d`.
The 0.88.0 local release remains separately indexed.

The defense Orders panel shows the health a primary hit would remove
from the current target, including the source's temporary armor. The
preview and battle share the damage calculation. A preview does not
fire or issue a target order. On armor expiration, the Orders panel
updates on that frame.

The 0.90.1 browser case showed range and health without damage. On the
updated level 100 case, the mortar preview showed 3.6 damage through
90% armor. The actual hit reduced the source to 996.4 HP. The forecast
showed 36 damage on the frame the armor expired. The separate mobile
target preview checked targeting and focus without changing orders.

All 100 standard-seed audit runs won and matched every 0.90.1 result
and checkpoint hash. Validation passed 655 Node tests and eight general
Chromium checks. Eight launcher
tests and ten Android tooling tests passed. The extracted package
launched at its default local address. Chromium retired cache 100
after upgrading to 101, then recovered automatic and manual saves
and their Flood coverage offline.

The browser ZIP is 167,771 bytes. The code 97 debug APK is 3,451,445
bytes and contains the same 34 runtime files. Its three JVM tests
passed. Lint recorded zero errors and two existing warnings. Android
device installation, upgrades and assistive input remain open.

## 0.90.3 · Live target focus · 2026-12-25 UTC

Continued from 0.90.2 at `ac7dc7f34a28c9816ace8b73ec9379ba0c7ff76a`.
The runtime commit is `7b73d69a36a980233541b546be2776fb166540d0`.
The verified 0.88.0 local release remains separately indexed.

On 0.90.2, a cannon cleared the previewed 4-HP tile between regular
HUD draws. Activating Focus target then moved the cursor from the
chosen tower at column 7 to the empty tile at column 9. Queued target
focus now checks the current engine target before it moves the map.
A changed or unavailable target refreshes Orders. The preview only
rechecks the tower's neighborhood when processing a focus request.

The extracted 167,832-byte ZIP passed its launcher integrity check
and served the game on the default local address. Chromium upgraded
from cache 101 to 102 and preserved automatic and manual saves and
their Flood coverage during offline recovery.

The updated phone test kept the cursor, selected defense and autosave
request count stable while rejecting that stale command. The armor
and targeting regression passed in the same suite. A standard-seed
breach audit won all 100 missions and matched the 0.90.2 result and
checkpoint hashes.

Android code 98 uses the same 34 runtime files as the browser build.
The 3,451,545-byte debug APK passed three JVM tests and ten Android
tooling tests. Lint reported zero errors and the two existing warnings.
Physical Android installation, upgrades and assistive input remain
open.

Validation passed 655 Node tests, eight general Chromium scenarios,
19 rapid-input scenarios, two focused target cases and eight Python
launcher tests.

## 0.90.4 · Nature’s pulse feedback · 2026-12-26 UTC

Continued from 0.90.3 at `ea07ab0f9a1797fab7130572a8dcfdf95d089d48`.
Gameplay commit `61eb23782ae1948b23f305eb8c28de479498ffeb` counts the
tiles actually hit and cleared in the existing damage pass. This keeps
feedback accurate when a target survives or lifetime counters saturate.
A manual pulse used to claim a clear on empty ground. The preview now
warns that an empty cast spends the full 25-second recharge, and the
result reports a miss. Guided flag recovery keeps its zone-specific advice.

The focused Chromium practice scenario checked a touch clear and an
empty keyboard cast, including the saved cooldown. The standard breach
playthrough won all 100 levels with the same results and checkpoint
hashes as 0.90.3. Breach and adapted defense also won all 36 trials
across levels 52, 62, 72, 82, 92 and 100 with seeds 4, 42 and 24681357.

Validation passed 656 Node tests and eight launcher tests. The extracted
167,986-byte ZIP passed its integrity check and launched at the default
local address. Chromium moved from cache 102 to 103 and recovered both
automatic and manual checkpoints with unchanged Flood coverage offline.

All eight browser smoke checks passed. Android code 99 packages the
same 34 runtime files in a 3,451,693-byte debug APK with the previous
debug certificate. Ten tooling tests and three JVM tests passed. Lint
reported zero errors and the two existing warnings. Physical installation,
upgrades, TalkBack and Switch Access remain open.

The level 100 phone pulse check and 19 rapid-input cases passed. Only
the pulse scenario was rerun from the training suite after the copy
change. The next playability check is manual targeting during fast
combat on small screens with large text enabled.

## 0.90.5 · Pulse targeting on short screens · 2026-12-26 UTC

Continued from 0.90.4 at `3a8c709ae848230575c1252359651a918453d16c`.
Runtime commit `d7957746a15ee241a18a736bc433c6af46aa596d` reserves
space for the live target description when manual pulse aiming begins.
The aim instructions now stay with that description. The duplicate
floating message stays out of the way during aiming while the existing
screen-reader announcement and separate cast result remain available.

At 320 × 568 with large text and 2× speed the empty-cast warning used
to end at pixel 617. The floating instructions covered the view from
pixel 400. The revised caption ends at pixel 544. Controlled Chromium
checks also passed at 640 × 360 and 568 × 320, including arrow movement,
Enter, restoration of normal layout and the saved 25-second cooldown.
The level 100 touch scenario, tutorial pulse practice and announcement
test passed. These were selected cases from their respective suites.

The standard breach audit won all 100 missions with identical results
and checkpoint hashes to 0.90.4. Validation passed 656 Node tests and
verified 19 release records. The 34 runtime files grew by 1,156 bytes.

The extracted 168,367-byte ZIP passed its integrity check and launched
on the default local address. Eight Python launcher and eight general
Chromium checks passed. Chromium upgraded from cache 103 to 104 and
recovered automatic and manual checkpoints offline with unchanged Flood
coverage. Android build 100 packages the same files in a 3,452,149-byte
debug APK with the previous certificate. Ten tooling tests and three
JVM tests passed. Lint reported no errors and the same two warnings.

All 19 rapid-input scenarios passed.
Physical Android installation, upgrade and assistive input remain open.
Next check rotation while aiming and canceling targeting on a phone.

## 0.90.6 · Pulse targeting across rotation · 2026-12-26 UTC

Continued from 0.90.5 at `a7dcdeca6cd9b54591dc5d0273151d2ba4e3d39b`.
Runtime commit `5f93e58892f906cd8ac0efd33c5ea91e1f8e750a` restores
the visible manual pulse map on resize. Touch release can leave focus
on the document body, so the check also uses the previous map bounds
and viewport height. Orders retains focus and its scroll position is
left to the browser. The existing resize handler cancels stale input.

At 568 × 320 with large text the map used to start at pixel 8 behind
a 148-pixel battle bar. The level 100 Chromium regression now measures
a start at pixel 149 with the caption ending at pixel 307. Rotation
back to portrait keeps the caption visible. The held touch never casts
and cancellation from Orders leaves the saved cooldown at zero.

The three fixed viewport checks, level 100 touch scouting and pause
announcement checks also passed. The standard breach playthrough won
all 100 missions with identical results and checkpoint hashes to 0.90.5.

Validation passed 656 Node tests, eight launcher tests, eight browser
smoke cases, 19 rapid-input cases and the focused tutorial pulse practice. The extracted
168,539-byte ZIP passed integrity checks and launched at the default
local address. Chromium upgraded cache 104 to 105 and restored automatic
and manual saves offline with matching Flood coverage.

Android build 101 packages the same 34 files in a 3,452,381-byte debug
APK signed with the previous debug certificate. Ten tooling tests and
three JVM tests passed. Lint found zero errors and two existing warnings.
Physical Android rotation, upgrade and assistive input remain open.
Next check the prepaid ward preview on short screens during deployment.

## 0.90.7 · Foundry ward targeting · 2026-12-26 UTC

Continued from 0.90.6 at `20079d952eec6e3e38c81d6d77a8940ece812cf2`.
Runtime commit `5d08f126f26c761fd86a6cbc7e9eaf952a94285c` shares
the compact aiming layout with prepaid ward deployment. Stock, HP,
blocked-tile reasons and instructions stay below the map. Rotation
keeps the previous visible aim point in the camera at the current
zoom. The existing Enter safeguard still reveals a hidden cursor
before acting. No campaign rules or save fields changed.

At 320 × 568 with large text the ward readout ended at pixel 617 and
the floating instructions covered the screen from pixel 379. The new
readout ends at pixel 544 in portrait and pixel 307 at 568 × 320.
Chromium checked an occupied tile and rotated on a legal one. The
single prepaid charge survived rotation and Enter placed one 500-HP
ward at the cursor with zero coins available. Planned confirmation
rechecked Flood. Blocked, replaced and canceled drafts preserved stock.
The four existing small-screen pulse checks passed.

All 100 standard breach wins matched 0.90.6 results and checkpoint
hashes. Validation passed 656 Node tests and eight Python launcher tests.
The browser ZIP grew 249 bytes to 168,788 bytes. Android build 102
packages the same 34 files in a 3,452,681-byte debug APK signed with
the previous certificate. Ten tooling tests and three JVM tests passed.
Lint reported no errors and the same two warnings.

The extracted ZIP launched at the default local address. Chromium
upgraded cache 105 to 106 and restored both automatic and manual saves
offline with unchanged Flood coverage. Eight general and 19 rapid-input
checks passed alongside six focused expansion cases, a ward planning
case and the touch construction tutorial. Physical Android installation,
upgrades and assistive controls remain open. Next check ward preview
visibility after pausing and resuming with a staged tile on a small phone.

## 0.90.8 · Paused ward drafts · 2026-12-27 UTC

Continued from 0.90.7 at `2ce348e8ecff09c0b884f42357f032a12e5eb96a`.
Runtime commit `1d7d8d9f59c4876a04b0ef42dfc72d39fc494f8c` keeps
the compact ward layout while reviewing an ordinary paused draft.
The scouting overlay retains its own layout. On short landscape screens
the Resume button sits beside the pause text.

At 320 × 568 with large text, pausing used to reveal a temporary
instruction covering the staged caption from pixel 442. The revised
caption is fully visible through pixel 510. At 568 × 320 the initial
layout fix left Resume overlapping the caption by 20 pixels. Its bottom
now sits 24 pixels above the caption. Both Chromium regressions check
stable map bounds, disabled confirmation during pause, retained stock
on resume and exactly one 500-HP deployment after confirmation.
The rotation and live Flood confirmation scenarios also passed.

The standard breach audit won all 100 levels with the same results and
checkpoint hashes as 0.90.7. Validation passed 656 Node tests and eight
launcher tests. The extracted 168,956-byte ZIP passed integrity checks
and launched at the default local address.

Chromium upgraded cache 106 to 107 and restored automatic and manual
saves offline with matching Flood coverage. Eight smoke and 19 rapid
input checks passed alongside four focused expansion cases, two planning
cases and the touch construction tutorial.

Android code 103 bundles the same 34 game files in a 3,452,893-byte
debug APK signed with the prior certificate. Ten tooling tests and three
JVM tests passed. Lint reported zero errors and two existing warnings.
Physical Android installation, upgrades and assistive controls remain
open. Next check rotating a paused draft and returning from scout mode.

## 0.90.9 · Ward review across rotation · 2026-12-27 UTC

Continued from 0.90.8 at `65cd9559f5c2d5c9cfdba3afdbdafe73fb966e9f`.
Runtime commit `1d327369e12acd892e68044950b75624bdf67680` applies
the same visibility rules to a paused draft during rotation and layout.
The camera keeps an on-screen target visible when the pause controls
have focus. Resuming a placement scout restores the compact caption
before centering the map.

On 0.90.8, rotating a paused ward into 568 × 320 landscape positioned
Resume between pixels 50 and 98 behind a 148-pixel toolbar. After the
rotation fix, returning from scout mode still left the map starting
four pixels above the screen. The two extended large-text phone checks
now exercise both directions, enter and leave staged-tile scouting,
verify the visible ward marker and use one charge only on confirmation.

In landscape the map now starts at pixel 149 and Resume spans 191–239.
The caption ends at 305 after rotation and after leaving scout mode.
All 100 standard breach wins matched the 0.90.8 results and checkpoint
hashes. Validation passed 656 Node tests and eight launcher tests.
The extracted 169,127-byte ZIP launched at the default local address.
Chromium upgraded cache 107 to 108 and recovered automatic and manual
saves offline with unchanged Flood coverage.

Android code 104 packages the same 34 game files in a 3,453,113-byte
debug APK with the prior certificate. Ten tooling tests and three JVM
tests passed. Lint found no errors and the same two warnings. Physical
Android installation, upgrade and assistive input remain open.

The 35 Chromium cases comprised eight general checks, 19 rapid-input
checks, five focused expansion scenarios, two planning cases and the
touch construction tutorial. Next check the small-screen scouting
layout itself when the player focuses a nearby alternative to a blocked
ward, especially visibility of the map and Resume before scrolling.

## 0.90.10 · Nearby placement scouting · 2026-12-27 UTC

Continued from 0.90.9 at `b86d1a5bddbd026436557a8f43cc8023cf350022`.
Runtime commit `a168236c9da3b4c66a66d259181cd2cd1eba5dcd` fits the
paused placement map around the wrapped instructions and Resume button.
On rotation, the map tracks the suggested site when it differs from
the blocked draft. The original proposal and stock remain unchanged.

At 320 × 568 with large text, Resume previously ended at pixel 637.
The first layout fix left the marker hidden after rotation. The tests
now check the rendered marker and hit-test Resume before scrolling, in
both orientations and after rotating back. The same checks cover the
staged tile before resuming and deploying one ward.

The revised button ends at pixel 555 in portrait and 291 in landscape.
The landscape map is about 57 CSS pixels high in this large-text case
to leave room for guidance and a 48-pixel Resume button. This compact
layout applies only while scouting placement, when building is paused.

The standard breach audit won all 100 missions with identical results
and checkpoint hashes to 0.90.9. Validation passed 656 Node tests and
eight launcher tests. The extracted 169,405-byte ZIP launched at the
default address. Chromium upgraded cache 108 to 109 and recovered
automatic and manual saves offline with unchanged Flood coverage.

Android code 105 bundles the same 34 runtime files in a 3,453,445-byte
debug APK with the previous signing certificate. Ten tooling tests
and three JVM tests passed. Lint found no errors and the two existing
warnings. Physical Android installation and assistive input remain open.

All 35 Chromium cases passed, comprising eight smoke checks, 19 input
cases, five focused expansion tests, two planning tests and the touch
construction tutorial. Next check other paused scouting views on short
screens, starting with the capture flag and guided pulse.

## 0.90.11 · Capture scouting and guided pulses · 2026-12-27 UTC

Started from 0a996f0163332b0e548b76780219ee3384b4c469 on the verified
0.90.10 review line. Runtime and browser regression 3857841504007f7c941166f7d2bc85c25bb6c27c,
build metadata d6487ea17ff1607cc1a321dfdd272c1b9efa1eb6.

With large text on a 320 × 568 phone, capture scouting put the bottom
of Resume at CSS pixel 615. After fixing this, the live flag pulse text
still ended near pixel 573. Capture and flag pulse scouting now share
the compact placement layout. Live guided pulses reserve caption space
and follow the flag when rotating with the map in view. The regression
checks the visible tile and Resume before scrolling, preserves the paused
battle and casts by screen coordinate after rotating to 568 × 320.

The seed 73491 breach audit won 100 missions with identical recorded
results to 0.90.10. Validation passed 656 Node tests. Eight launcher
tests passed and the extracted 169,470-byte ZIP served the default URL.
Chromium upgraded cache 109 to 110 and restored automatic and manual
saves offline with unchanged Flood coverage.

The Android 106 debug APK is 3,453,545 bytes with the same debug
certificate and all 34 runtime files verified. Ten tooling and three
JVM tests passed. Lint retained two warnings about back navigation
on older Android versions and WebView JavaScript. Physical device
installation, rotation and assistive input remain unverified.

All 58 Chromium scenarios passed across inspection (24), input (19),
smoke (8) and focused expansion checks (7). Next check paused attack
target and Barracks rally previews on short screens with large text.

## 0.90.12 · Paused tower orders · 2026-12-27 UTC

Started from 608dc0f0f72f50363caeef6c6ebbe9381d88b9c4 on the verified
0.90.11 review line. Runtime and regression tests 8ed38e04ea7eea10a139d802f650c717d2ff4fa2,
build metadata 4c8583ca36eae408847b2ff94b1a582d7db0d57d.

On a 320 × 568 phone with large text, both attack and Barracks rally
previews put the bottom of Resume at pixel 637. Sharing the compact
layout brought it up to pixel 555 but pushed a top-row attack marker
off the map. Recalculate the camera bounds after the caption is laid
out, then focus the actual scout tile. All paused scouts now use the
same sizing and rotation handling. The two new touch cases check
the marker and Resume before any automated scrolling, rotate to
568 × 320, preserve the checkpoint and verify that only an explicit
rally confirmation changes the destination.

Validation passed 656 Node tests and eight launcher tests. Seed 73491
won all 100 campaign levels with identical breach results to 0.90.11.
The extracted 169,505-byte ZIP launched at the default URL. Chromium
upgraded cache 110 to 111 and restored automatic and manual saves
offline with unchanged Flood coverage.

Android build 107 passed ten tooling tests and three JVM tests. The
3,453,597-byte debug APK matched all 34 web files and the previous
signing certificate. Lint retained the back navigation and WebView
JavaScript warnings. Device installation and assistive input remain open.

All 63 Chromium scenarios passed across inspection (24), input (19),
smoke (8) and focused expansion checks (12). Next verify that changing
the text size or guidance while paused keeps edge markers and Resume
in view without pulling focus away from the player's current controls.

## 0.90.13 · 3D battlefield and physical combat · 2026-12-27 UTC

Continued the verified 0.90.12 review line at
0dd2917cf523d5711d3d9b6f6d710f6477efb1d7. The interrupted worktree
was recovered without replacing its changes. The release candidate
at 839e51b04b3f6dbd458f0a35e16b94e4f6f01a66 contains the following work.

- 0300ac1 restores edge scouts when closing a menu after a text or
  orientation change. Orders retains focus and its scroll position.
- afc4a74 adds 19 original meshes, a rotatable gallery, tactical
  miniatures and a standalone GLB exporter. Blender 4.3.2 imported
  all 19 meshes without corrections. The model ZIP is 233,266 bytes.
- ea7a93d adds optional physical combat. Projectiles travel under
  gravity and drag, collide with terrain and keep their flight progress
  across saves. The preview accounts for splash and armor expiry.
  Water loads affect walls and grades and wading affect guards.
- 4f85784 adds a paused, rotatable 7 × 7 cutaway. The live board
  retains its original touch grid. Classic combat remains the default.
  See docs/MODELS-AND-PHYSICS.md for units, assumptions and limits.

Validation passed 673 Node tests in 71 files and eight launcher tests.
All 70 Chromium cases passed across inspection (24), input (19),
focused expansion (14), smoke (8) and models and physics (5). The breach
playbook won all 100 missions on seed 73491 in each mode. Classic results
matched 0.90.12 exactly. This checks one strategy and seed.

The extracted 189,877-byte playable ZIP passed launcher checks at the
default URL. The browser upgraded cache 111 to 112, retired the old
cache and restored automatic and manual saves offline with unchanged
Flood coverage. Android build 108 produced a 3,476,363-byte debug APK
with all 41 web assets and the previous debug certificate. Ten tooling
tests and three JVM tests passed. Lint retained two warnings for back
navigation on older Android versions and WebView JavaScript.

Next profile frame time and memory while orbiting dense sectors and
switching model views on small screens. Android device installation,
upgrade, sustained play and assistive input still need device coverage.

## 0.90.14 · 3D model quality · 2026-12-27 UTC

Started from 48237ae8132be0232b102ea205f4c4cdb89fe58b, the verified
0.90.13 development checkout. The corresponding GitHub review parent
is 69e9541384cb82d5b407bcdefe06d8d2345bbd5a. The stable 0.88.0 pointer
remains separate. Work is isolated on gameplay/sculpt.

- 9500328 adds shared ellipsoid normals, material finishes and beveled
  edges. 22c3957 adds architectural detail, guard armor and crown
  settings. The 19 meshes grew from 15,482 to 22,046 triangles.
- 84d83a414fd9fabbcb69866018665f97e8251e37 is the final game runtime.
  Reusing curved vertex lighting within one frame matched all 60
  uncached RGBA comparisons (19 models and one fully wet sector at
  three angles). In one alternating Node CPU sample of 32 warmed
  400-pixel draws per version, median dense sector cost fell from
  46.8 to 31.3 ms against the uncached new geometry. The older, simpler
  models were faster in a separate run. Timings under concurrent builds
  are noisy and exclude canvas upload. Profile on phones next.
- 6ec561a adds an independent Blender check. Blender 4.3.2 imported
  all GLBs without repairs. The optional studio generator builds an
  editable scene with grouped assets, an orthographic camera and three
  lights. The scene reopened with 19 assets. Denoising is off for
  compatibility with Blender builds without OpenImageDenoise.

Node 24.22.1 and npm 11.9.0 passed validation with 675 tests in 71
files. The 41 web files total 599,756 bytes (+6,402). The extracted
192,154-byte ZIP launched at the default localhost URL. Eight launcher
checks passed. Chromium upgraded cache 112 to 113 and recovered the
auto checkpoint and manual save offline with unchanged Flood coverage.

Eight browser smoke and five 3D/physics checks passed in Chromium,
including the 320px gallery, keyboard and touch orbit, paused shots and
reload. The optional studio rendered successfully in Cycles after
spacing the rows to avoid overlaps. Model ZIP size is 272,936 bytes.

Android debug build 109 (3,478,907 bytes) matched the site and prior
debug certificate. Ten Android tooling tests and three JVM tests passed.
Lint reported zero errors and two existing warnings for the back
callback and WebView JavaScript. Device installation, upgrade, thermal
behavior and sustained orbit performance remain unverified. No game
rules or scheduling configuration changed.

## 0.90.15 · Tower modeling · 2026-12-28 UTC

Started from development checkpoint 736a689dfd7afa1475df789482ffc3ac257ae0ff
on gameplay/sculpt, matching the game tree on GitHub review/slimewar-0.90.14
at 9d5127fa6dce7305c93f539fc3c16b2a47ad5f8d. Isolated on gameplay/artillery.
The stable 0.88.0 pointer remains separate.

219af10 adds a closed surface of revolution with inward bore walls on
the Sprout cannon and Ember mortar. The Frost beacon has alternating
crystal shoulders and split prongs. Two continuous copper helices wrap
the Storm coil. A test checks closure and face orientation. Gameplay,
collision, saves and input are unchanged.

Runtime af58218cf28eb1b34ee1bc1f1b88bced7b028b92 has 41 web files
(602,643 bytes), 2,887 bytes more than 0.90.14. The 193,095-byte browser
ZIP grew by 941 bytes. Of 19 GLBs, 15 matched the previous exports
byte for byte. The model pack is 302,734 bytes. Blender 4.3.2 imported
all 23,740 triangles without repairs. The collection and separate
four-tower study are available through docs/MODELS-AND-PHYSICS.md.

Node 24.22.1 and npm 11.9.0 passed validation with 676 tests in 71
files. All eight launcher tests, eight Chromium smoke cases and five
model and physics cases passed. The extracted ZIP ran at its default
URL and the browser upgraded cache 113 to 114 with offline recovery
of the checkpoint, manual slot and Flood coverage. Both Blender scenes
reopened and rendered. The tower study has no external libraries.

Android debug 110 (3,480,059 bytes) matched the web files and previous
debug certificate. Ten tooling tests and three JVM cases passed. Lint
retained the two existing warnings for back navigation and WebView
JavaScript. Next check dense Storm coil sectors on physical phones for
orbit latency and aliasing. Android installation and upgrade still
need device testing. No recurring automation changed.

## 0.90.16 · Engineering towers · 2026-12-28 UTC

Started on gameplay/engineering from development checkpoint
a0d5af634e9ac8583fb2d75d22bb692399fc4e36, matching GitHub
review/slimewar-0.90.15 at 95ae46cd56ff60f9674d184d22a95abd46d0aa28.
The canonical 0.88.0 delivery remains separate.

49f6098 adds open flues and return pipes, a lattice boom, twin medical
medallions and four continuous signal receivers. A regression test
checks tile fit and mirror winding. The receivers use 352 fewer triangles
than the segmented prototype. Only these four GLBs changed. The 19
models now total 26,444 triangles and their ZIP is 334,887 bytes.
Blender 4.3.2 imported all meshes without repairs. 71696a7 adds the
engineering study option. Both study files reopened independently.
The game renderer produced an eight-second turntable for inspection.

Runtime e3ea6948a63d7f52091c32d6c198794f708f7c88 includes 41 files and
605,847 web bytes. Node 24.22.1 and npm 11.9.0 passed 677 tests in
71 files. Eight launcher checks passed. The 194,150-byte extracted
browser package launched at the default URL. Chromium retired cache 114
and restored automatic and manual progress offline on cache 115.

Android debug 111 (3,481,295 bytes) matched the web assets. Ten tooling
and three JVM tests passed. Lint retained two warnings for the back
callback and WebView JavaScript. Next profile repeated high-detail
towers on physical phones. Device installation, upgrades and thermal
performance remain unverified. No game rules or schedule changes.

All eight Chromium smoke scenarios and five model and physics scenarios
passed, including the 320px gallery and touch rotation.

## 0.90.17 — Connected 3D terrain and map navigation, 2026-12-28

Started from 8adef788b506e8bba6758fdcff897be9bb8433e0 on an isolated
worktree. 8e2db0b models exposed cliff layers, regional ground cover,
joined shores and Flood depth transitions. The paused 7 × 7 inspection
window can travel across the 200 × 100 map. Live battle controls, rules
and saves are unchanged. Runtime 5d937952bcdcdecfee09d512d8c8f1d30820608b
ships 41 files at 614,021 bytes (+8,174). f674b8f adds four reproducible
GLB sectors. Blender 4.3.2 validated each study and the 19 unchanged models.

Node 24.22.1 and npm 11.9.0 passed 680 tests across 71 files. Eight smoke
and six model Chromium scenarios passed, including locator input, edge
clamping and pause preservation. Eight launcher tests passed. The extracted
197,281-byte package opened at localhost:3000. Cache 116 replaced 115 and
offline recovery passed. Android debug 112 matched web assets. Ten tooling
and three JVM checks passed. Back callback and WebView JavaScript lint
warnings remain. Next test rapid sector navigation and sustained rendering
on a physical phone. Device installation and upgrade remain unverified.
This is a development candidate. Stable delivery and schedule are unchanged.

## 0.90.18 — Full-map review candidate, 2026-12-28

Started from a4566adef2c2d878d2be2c5339755b8be46919a8, matching the
0.90.17 GitHub review subtree. 29afc9f adds the paused strategic relief
and full campaign GLB export. 784ee2f2f2abb848b1d6f8d166a87a61177bc426
builds 41 web files, 617,955 bytes (+3,934). The map limit stays at
200 × 100. The overview uses simplified terrain, pins and defense tiles.
Detailed sectors, live play, simulation and save formats remain intact.

Node 24.22.1 and npm 11.9.0 passed 683 tests in 71 files. All eight smoke
and seven model scenarios reported PASS in Chromium. Eight launcher tests
passed. The extracted 198,738-byte ZIP opened at localhost:3000. The cache
116 to 117 upgrade restored automatic and manual saves offline. A clean
archive reproduced the ZIP and level 100 GLB byte for byte. All 2,000,000
campaign tile locations had exactly one top surface. All 100 GLBs exported
(6,260 to 16,924 triangles). Their separate ZIP passed integrity checks.
Android debug 113 matched web assets and the prior signing certificate.
Ten tooling and three JVM tests passed with two existing lint warnings
for the back callback and WebView JavaScript.

Prepared locally for review. No publication, schedule or stable pointer
change. Next profile dense edited maps and test upgrading on a phone.

## 0.90.19 — Faster relief construction and rotation, 2026-12-28

Started from 2479fa639be4c7122a50b503340aaa456109f732, matching GitHub
review 0.90.18. f9e73ab reuses exact axis normals, frame-local lighting
and projected coordinates. Runtime 42a890797a8dbbb4d750593c69a72d64213ca
ships 41 files and 619,645 bytes (+1,690). cd103ee adds a reproducible
benchmark with cross-checkout pixel comparisons.

The initial paired 480px Node 24.22.1 runs used twelve angles per map
and included frame hashing. Dense synthetic construction fell from 587
to 130 ms and median paint from 64 to 42 ms. Extreme construction fell
from 333 to 129 ms and median paint from 88 to 44 ms. Absolute timings
varied with host load. The committed benchmark excludes digest time.
All 36 map frames, 92 model and sector frames and 100 GLBs matched 0.90.18.

npm 11.9.0 validation passed 684 tests in 71 files. Eight browser smoke,
seven 3D browser and eight launcher checks passed. The 199,366-byte
extracted ZIP launched at localhost:3000. Cache 118 replaced 117 and
automatic and manual saves recovered offline. Android debug 114 matched
web assets and the previous signing certificate. Ten tooling and three
JVM tests passed with two existing back callback and JavaScript lint
warnings. Next measure sustained rotation, input latency and upgrades
on a physical phone. Stable delivery and recurrence remain unchanged.

## 0.90.20 — Rapid 3D locator input, 2026-12-28

Started at ebccf2d236ed3df573f1c4d11c83f0c232802d41, matching the
0.90.19 GitHub review. 4490071 applies each locator step at the map
bounds and shares a scheduled draw with rotation. Reset keeps the
inspected location. A new selection supersedes pending input and
closing the menu prevents stale draws. Runtime fc6b71ae5fcdc0760bba643efd96b3c827557ccd
ships 41 web files at 620,439 bytes (+794).

The new Chromium regression test observed 36 paints before the fix
and one after 35 locator steps and one rotation in a single burst.
Three further bursts on synthetic dense level 100 terrain produced
the same counts and matching final pixels and coordinates across
builds. No active simulation or save format changes.

Node 24.22.1 and npm 11.9.0 passed 684 tests across 71 files. Chromium
passed eight smoke, eight 3D and 19 rapid input and recovery scenarios.
Eight launcher tests passed. The 199,605-byte extracted ZIP launched
at localhost:3000 and cache 119 replaced 118 with offline save recovery.
Android debug 115 matched the web build and prior signing certificate.
Ten tooling and three JVM tests passed. Two existing lint warnings cover
the back callback and WebView JavaScript. ADB listed no connected device.
Next test rapid navigation on a phone and verify upgrades from 114.
Stable release and recurring schedule unchanged.

## 0.90.21 — Ten upgrades per defense, 2026-12-28

Started at 7efd19711449ac023a17ed75ad7416e61fcb76f3, matching GitHub
review 0.90.20. 47da666 extends all ten buildable towers and deployed
wards from level 1 through 11. Existing prices, the first two combat
upgrades, 100-HP soldiers and charge limits remain intact. Each new
purchase adds 35 maximum HP and fully repairs the structure. Utility
defenses gain four percentage points of contact protection per purchase.
Barracks intervals taper to 0.40 seconds. ff2a04a adds stat previews,
progress and mobile checks. Saves above level 3 need this build or newer.
Runtime 349f750b5fc718b1060232c88b407a551190cc98 ships 41 web files at
623,310 bytes (+2,871).

Node 24.22.1 and npm 11.9.0 passed 690 tests across 72 files. Tests
cover 110 purchases, compact and portable saves, refunds, armor, support
reach, chain limits, soldier timing and level 11 projectile recovery.
Eight smoke scenarios and four targeted upgrade scenarios passed in
Chromium. One hundred rapid barrier clicks stopped at exactly ten charges
for upgrades. Eight launcher checks passed. The extracted 200,488-byte
ZIP opened on localhost:3000. The offline upgrade from cache 119 to 120
restored automatic and manual saves. Android debug 116 matched web assets
and signing identity. Ten tooling and three JVM tests passed. Two existing
lint warnings cover the back callback and WebView JavaScript.

Next check late campaign balance with maximum towers and verify Android
upgrades from 115 on a phone. Physical device acceptance remains open.
Stable release and recurring schedule unchanged.

## 0.90.22 · Barracks maintain 25 soldiers · 2026-12-28 UTC

Started from 6368cfa2037699159fed87b728c6a028cb96ca7d, matching the
0.90.21 GitHub review subtree. Runtime 261bf07202c82ab2c5b25ab8c8249ab5da88563c
reserves 25 identifiers per barracks. The first soldier deploys immediately,
the last at 120 active seconds. All retain 100 HP and independent 100-second
respawns. Expand Squad to inspect each soldier. Resuming a complete legacy
five-slot squad queues 20 more recruits without resetting the original five.
Raw decoding and previews preserve older saves. Use 0.90.22 or newer for
expanded squads. Larger armies increase portable code size. The existing
limits remain unchanged and 10,000 soldiers round-tripped in both squad sizes.

Node 24.22.1 and npm 11.9.0 passed offline install, syntax checks, 695 tests
across 73 files and modernization. The 41 runtime files total 625,257 bytes.
Eight general, five upgrade and recovery, and six roster Chromium scenarios
passed, along with targeted mobile transfer and barracks training scenarios.
The eight launcher checks and extracted ZIP default launch passed. Offline
upgrade from cache 120 to 121 recovered automatic and manual checkpoints.
Android debug 117 matched the web assets and existing signing certificate.
Ten tooling and three JVM tests passed. Lint reported two existing warnings.

Next measure late campaign balance and dense squad performance on a phone,
including the Android 116 to 117 upgrade. No device test performed.
The stable delivery pointer and recurring schedule are unchanged.
