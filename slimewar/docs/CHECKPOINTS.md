# Bounded autosaves under rapid input

`createCheckpointScheduler` in `src/checkpoints.js` separates frequent input
notifications from expensive whole-world snapshots. It retains one active
storage operation, one replaceable pending snapshot factory and at most one
queued reset fence. Requests in a pending batch share the same Promise; there
is no array of per-request waiters or already-encoded save objects.

```js
const checkpoints = createCheckpointScheduler({
  write: snapshot => store.saveAuto(snapshot),
  delay: 75,
  maxWait: 500,
  onSettled: outcome => {
    // Only current-generation writes are reported here.
    if (outcome.ok) showSaved(outcome.tag);
    else showSaveError(outcome.error);
  },
});

checkpoints.request(() => currentState, { tag: currentRun });
// After pausing and writing the synchronous emergency snapshot:
await checkpoints.flush();
```

Factories run only when their batch begins writing, and must return a synchronous
snapshot input. `write` must capture its input before its first asynchronous wait,
as the existing `store.saveAuto` does. A factory may deliberately read current
mutable state at that moment; the scheduler does not promise a separate save at
the instant of each coalesced request. Manual slots remain direct explicit
`store.saveSlot` calls and keep their existing immutable, per-click semantics.

The normal trailing delay is 75 ms. Continuous requests cannot postpone the
pending batch beyond 500 ms while storage is free. A slow active writer can
extend this latency; the scheduler never starts concurrent autosave writes to
hide a stalled backend. `urgent: true` or `flush()` invokes the factory and writer
synchronously if no operation/fence is active. While an old writer is active,
one latest batch waits and further requests replace its factory, not its Promise.

`flush()` is a **latest-at-call barrier**: it starts the currently pending batch
after older active work/fences. Later requests join that batch until capture;
requests after capture form a later batch and are not covered by the old flush.
Repeated flush calls return the relevant existing operation/batch Promise.

## Level boundaries and clears

`invalidate()` increments the generation, cancels queued factories and queued
reset work, suppresses stale completion feedback, and returns a settle barrier
for the old active operation. It cannot abort an already-started database write.
Its returned barrier alone does not protect a later external clear from a new
checkpoint submitted between separate awaits.

Use a fenced reset when clearing the automatic slot:

```js
await checkpoints.invalidate({
  after: () => {
    if (currentState === completedState) return store.clearAuto();
  },
});
```

An active old write finishes before the reset; new-generation snapshots wait
until the reset finishes. This lets a new run accept input while preventing an
old completion from clearing the new run's checkpoint. Callers still own the
state-identity guard shown above. Only the latest not-yet-started reset is kept:
reset callbacks must be idempotent invalidation/clear operations, not unrelated
mutations whose every invocation must run. An already active reset finishes
before any newer pending reset/write. No unbounded chain of resets is retained.

Canceled requests resolve with `{ok:false,canceled:true}` and never report a
successful save. Failed factories/writes reject; explicit `ok:false` or
`durable:false` writer results reject too. Original Promises have internal
rejection observers so ignored autosave notifications do not generate global
unhandled-rejection events; callers awaiting them still receive the rejection.
Write failures do not poison later batches. Observer failures are counted and
isolated from persistence. Old active write Promises include `current:false`
after invalidation, and do not invoke `onSettled`.

`close()` rejects new requests and flushes the current latest batch/fence.
`close({flush:false})` cancels queued work but waits for an active operation;
neither path claims to cancel database I/O already in progress. Both are
idempotent and clear scheduler timers. Host termination may still interrupt
uncommitted storage, so this is not a last-frame recovery guarantee.

## Verification

`node tests/checkpoints.test.mjs` exercises thousand-request bursts, delayed
writers, continuous input/max wait, synchronous lifecycle flush, invalidation,
fenced resets, quota/factory/observer failures and close races. A real 20,000-tile
save-store integration checks latest autosave immutability while two independent
manual slots retain their own values. `getStats()` exposes request/coalescing/
capture/write/cancellation counters and current/maximum queue bounds for browser
stress acceptance. Timing tests use a deterministic injected clock, not sleeps.

## Static periodic checkpoints in 0.35.0

The five-second timer retains a confirmed automatic checkpoint for an
unchanged preparation or paused run. The game records a local revision at
capture. It remembers that revision only after the scheduler confirms a
durable write for the current run.

Before skipping a periodic write, the game reads the automatic record and
compares the opaque receipt assigned to that commit. The check reads the
record without restoring its board. A replaced, deleted or unreadable record
triggers the normal save path. Writes without a receipt use the regular timer.
Failures keep later retries eligible.

Active simulation, player-triggered saves, lifecycle saves and explicit manual
slots continue to use their existing paths. Capture validation, serialized
writes and emergency snapshot ordering still apply.

The Chromium comparison used real IndexedDB and four windows of 51 animation
frames delivered at 100 ms steps. Each trial covered 20.4 logical seconds.
Three alternating pairs per fixture matched the expected full checkpoint every
window. The unchanged fixtures kept their original checkpoint timestamp.

| Fixture | Durable writes | Receipt reads | Candidate receipt-read time |
| --- | ---: | ---: | ---: |
| Unchanged preparation | 4 → 0 | 0 → 4 | 10.5 ms |
| Paused wave | 4 → 0 | 0 → 4 | 6.1 ms |
| Active wave | 4 → 4 | 0 → 0 | 0 ms |

Receipt-read time is the median total per trial. The old static paths spent
5.2–6.5 ms encoding and 9.8–10.7 ms waiting for commits. The new static paths
perform those receipt reads without capture validation, encoding or writes.
These host browser timings are separate from physical device latency.

```sh
baseline_tree=$(mktemp -d)
git archive ca1c1d1ebadd085d9d3a32f229dabbc34654cece | tar -x -C "$baseline_tree"
node scripts/benchmark-idle-autosave-browser.cjs --baseline-only "$baseline_tree" /tmp/autosave-baseline.json
node scripts/benchmark-idle-autosave-browser.cjs "$baseline_tree" . /tmp/autosave-comparison.json
npm run test:idle-browser
```
