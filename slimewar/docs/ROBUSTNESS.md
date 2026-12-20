# Input, persistence and recovery acceptance — 0.3.0

This increment preserves the campaign, Flood physics, save format and native
shell. It changes how the controller handles bursts and asynchronous work.
All measurements below are from Linux headless Chromium 155.0.8059.79, not from
an Android device. No new dependency was added.

## Contracts

- Valid game commands execute synchronously. Presentation is coalesced to one
  animation frame; controls keep their DOM identity and native focus.
- Pointer state has bounded contacts and accumulators. Coalesced motion and the
  release position contribute to the final pan. Dragging out and back remains a
  drag. Canceled, ambiguous multi-contact and stale-context gestures cannot build.
- Costly buttons capture their target at press time. Changing the target before
  release cancels that press; a fresh press still works. Keyboard/native click
  activation is preserved.
- Automatic checkpoints use lazy capture after 75 ms without a new request, or
  after 500 ms when requests continue and the writer is available. Only one write
  and one latest pending capture are retained. Pause/exit requests are urgent.
  Manual saves capture the exact current session independently of pending auto
  writes. Preferences use their own bounded scheduler.
- New runs invalidate old menu/load intents. Completion/reset fences preserve
  write order. An old completion cannot remove a newer emergency checkpoint.
- Unexpected simulation/render exceptions pause execution, cancel pending work
  and offer checkpoint recovery. Faulted state cannot replace a good checkpoint.
  Recovery can lose changes made since the last successful save.
- Cosmetic events are limited to 300, including commands between ticks. Terrain
  events contain a compact summary; full quote/history/replay data remains intact.
  Selected tiles and resource nodes are displayed in pages of 64 controls. These
  are presentation bounds, not game-selection or resource-node limits.
- Terrain preview quotes are reused until their relevant state changes. Actual
  review/confirmation always validates the complete current transaction.
- Live announcements and sound feedback have rate caps. They do not debounce
  game commands. Volume changes do not resize the canvas.

Component interfaces and boundary tests are documented in [INPUT.md](INPUT.md),
[CHECKPOINTS.md](CHECKPOINTS.md), [OPERATIONS.md](OPERATIONS.md) and
[STRESS.md](STRESS.md). `getRuntimeStats()` exposes read-only counters for
diagnostics; it does not expose mutable simulation state.

## Reproduce

```sh
npm ci --offline --ignore-scripts --no-audit --no-fund
npm run validate
npm run test:android-tools
CHROMIUM_PATH=/usr/bin/chromium npm run test:input-browser
CHROMIUM_PATH=/usr/bin/chromium npm run test:browser
```

The browser harnesses require the separately installed Playwright 1.62.1 and
Chromium described in the README. The explicit async polling helper awaits the
resolved predicate: the installed browser runtime was observed accepting a
Promise before its condition resolved. Four harness regression tests cover
false results, eventual success, stalled evaluation and surfaced errors.

## Observed acceptance

At the 0.3.0 checkpoint, `npm run validate` passed 122 Node tests plus syntax and static build checks.
Three SDK archive tests passed. The separate suites passed eleven stress scenarios and
the eight existing browser scenarios, including three viewport sizes, native
keyboard controls, the water laboratory, ten full IndexedDB slots and offline
resume. Test-only injected delays/failures wrap the real IndexedDB store; they
do not add a production fault-injection API.
For subsequent campaign and economy acceptance, see [CAMPAIGN.md](CAMPAIGN.md).

| Browser scenario | Observed result |
| --- | --- |
| 1,000 rapid resource commands | All applied; one checkpoint capture; persisted total 1,000,100 points |
| Failed auto write followed by new intent | Previous 100-point checkpoint retained; next write recovered to 2,100 |
| 1,000 volume inputs | One preference capture; volume 77 retained; zero canvas dimension mutations |
| Manual save during blocked auto acknowledgment | Current 2× session speed retained |
| 1,000 taps and 10,000 pan moves | All independent taps accepted; exact net pan preserved; native control focus retained |
| Queued wheel input followed by a camera reset/restart in the same task | Old input canceled; new camera retained; fresh wheel zoom still accepted |
| Held Recycle while selected tower changes | Stale action canceled; fresh action accepted |
| 300 selected tiles and 1,000 confirmation clicks | At most 64 tile controls; one transaction/revision and one charge |
| 100 superseded save views and repeated confirmations | At most one active list read and one latest pending read; one load; stale load ignored |
| Delayed old level completion | New level's emergency checkpoint retained |
| Injected renderer exception | Game paused; good checkpoint retained; reload recovered paused |

These are reproducible functional and bounded-work checks, not a universal input
rate, frame-rate, memory ceiling or crash-proof guarantee. Android installation,
rotation, process death, update retention, assistive technology and sustained
hardware profiling remain NOT RUN. Arbitrary OS termination can interrupt saves.
