# Campaign-history protection — 0.15.0

Campaign completion is stored separately from each saved battle. The game now
reads that history explicitly and merges a newly completed level into the latest
stored record. A temporary read failure cannot authorize replacing earlier
completions with an empty history.

## Read and refresh history

The main menu, replay page and atlas show the current completion count when
history can be read. **Refresh campaign history** checks it again, including
completions recorded by another game window. Only a successful read that finds
no record means a new, empty history.

| Read state | Meaning |
| --- | --- |
| Ready | A supported history was read; its completed levels are available. |
| Missing | A successful read found no history record; the count is zero. Reading does not create a record. |
| Unavailable | Storage is unavailable or a read failed. The count is unknown. |
| Corrupt | Existing data does not satisfy the supported history shape. It is preserved. |
| Unsupported | An explicit version marker identifies an unrecognized format. It is preserved without guessing a migration. |

When history is unknown, the interface says so instead of showing zero completed
levels. Starting a campaign mission or replay through history-dependent controls
is disabled until a successful refresh or completion save confirms the history.
Atlas briefings remain available to preview. Current-run Resume, tutorial and
expedition controls, manual saves and recovery retain their normal behavior;
a pending victory still blocks replacing that run.

Refresh work uses the existing bounded scheduler: one active read and one latest
pending request. Menu/run ownership and a campaign revision fence late results.
A delayed refresh cannot overwrite a newer authoritative completion result in
memory, and detached controls cannot apply a read to another view or run.

## Recording a victory

A victory that needs recording first journals its won checkpoint. The controller
then calls `completeCampaignLevel(level)`, which validates the requested level
and the latest stored history at the mutation boundary. It adds that level,
preserves supported extra JSON fields, and returns a copied, authoritative
history. The controller adopts that returned history only after an explicit
durable acknowledgment.
It never builds the stored replacement from a stale UI completion list.

The supported history remains an unversioned JSON object with a `completed`
array of level integers from 1 through 100. Reads and acknowledgment copies
normalize completion order and duplicates. Recording an already included level
is idempotent: it returns the authoritative history without rewriting the
existing record. No timestamp, format version or other saved field was added.

Read, parse, validation and write failures leave existing history unchanged.
Corrupt or unsupported history is not automatically cleared or salvaged. The
won checkpoint and emergency journal remain protected, and the result offers
**Retry saving progress**. A refresh that happens to see the winning level does
not bypass a still-pending or failed completion acknowledgment. The existing
run-replacement guard remains until the save is confirmed. Keep the game open
and retain its checkpoints while a storage problem is unresolved.

## Storage and compatibility scope

IndexedDB performs the completion merge within one read/write transaction.
The localStorage fallback coordinates participating completion updates through
Web Locks when available. An unlocked fallback or custom adapter without atomic
updates still checks the latest data but cannot guarantee cross-window atomicity;
use one game window with such storage.

`readCampaignProgress()` is the strict inspection boundary used by the game.
It distinguishes missing history from unavailable, corrupt or unsupported data.
`completeCampaignLevel()` returns the confirmed history, whether or not it needed
a new write. Returned objects do not alias the store's records.

The older `readProgress()` and unconditional `writeProgress()` interfaces remain
for compatibility and deliberate fixture/admin replacement. Gameplay completion
no longer uses them. An explicit replacement is not a cooperative merge, and
other clients that still replace history are outside the new merge guarantee.
This change adds no reset action, automatic repair, profile migration, local-save
size cap, unlock rule, gameplay balance change or expedition-scoring rule.

## Verification

```sh
node tests/campaign-progress-integrity.test.mjs
node tests/storage.test.mjs
node tests/legacy-expansion.test.mjs
node tests/legacy-0.5.test.mjs
npm run validate
CHROMIUM_PATH=/usr/bin/chromium npm run test:progress-browser
```

The baseline source reproduction showed `[1,2,3]` becoming `[4]` after a failed
history read followed by a successful completion write. Two paired source
reproductions and ten candidate checks confirm preservation. Chromium exercised
eight campaign history scenarios using IndexedDB, including simultaneous
completions, read and quota failures, pending victory retry, refresh bursts and
offline resume. All 121 browser scenarios and 469 automated checks passed
(463 Node, three Python SDK and three JVM policy tests). Android assembly and
lint passed. The browser harness writes `release/progress-browser/results.json`.
Physical device, assistive technology and long session acceptance remain pending.
