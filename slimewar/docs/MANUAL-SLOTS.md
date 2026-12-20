# Manual-slot safety and recovery — 0.14.0

Open **Save & load · 10 slots** from the main menu, or press F5 outside an editable
field. The ten manual slots remain separate from the automatic checkpoint,
campaign progress, settings and expedition records. Opening the save page pauses
play. Manual saves capture the current battle and speed when their action is
accepted; later asynchronous work does not substitute a newer mutable state.

## Read the slot state

Each of the ten rows reports one state:

| State | Meaning and available actions |
| --- | --- |
| **Empty** | A successful read found no record. **Save** rechecks emptiness when committing the write. |
| Saved level or expedition title | The saved display details are readable. **Load** still decodes and validates the actual battle; the label is not proof that the full checkpoint is healthy. **Overwrite** and **Delete** require confirmation. |
| **Damaged save details** | A version-1 record exists but its display metadata is damaged. **Recover checkpoint** appears when a snapshot is present; this means recovery can be attempted, not that the snapshot is valid. **Replace save** and **Delete** require confirmation. |
| **Unrecognized save** | The record uses an unsupported format. The game does not guess how to load or migrate it. **Replace save** and **Delete** remain explicit destructive choices. |
| **Unavailable** | A read failed or persistent storage is unavailable. The row offers no save, load, replacement or deletion. Use **Refresh save slots** to try reading it again. |

A failed read never means Empty. A malformed record remains occupied, preserving
the distinction between missing data and existing data that this version cannot
currently use. Listing reads compact record summaries without decoding ten full
maps or armies. A refreshed list remains subject to the same bounded menu-reader
and stale-view guards as the existing save screen.

## Recover damaged display details

Choose **Recover checkpoint**, inspect the confirmation, then choose **Confirm**.
Recovery attempts to decode the snapshot of a known version-1 record while
ignoring its damaged display metadata and timestamp. The usual game-state
restore validation must pass before the run can be adopted. Unsupported record
or transport versions, invalid tile data and invalid game states do not replace
the current run. Recovery starts paused and retains the existing pending-result
protection: save an eligible current victory/result before replacing that run.

Recovery reads the original slot; it does not repair, rewrite or remove it.
After a successful recovery, save into another empty slot to keep a healthy copy.
A healthy copy can also be exported through **Backup & restore** as a portable
checkpoint. Keep the original until the new copy has been checked. This feature
cannot recreate a missing or damaged battle snapshot, migrate an unknown future
format, or recover data that the browser or owner has already deleted.

**Replace save** explicitly replaces the original contents with the current run.
Its confirmation explains that recovery or backup should come first when
possible. **Cancel** preserves the slot. Ordinary **Overwrite**, **Replace save**
and **Delete** intentionally act on the slot's contents at confirmation; they
are not pinned to a revision of an older listing. Do not interpret this increment
as universal protection against conflicting explicit changes in other windows.

## Empty-slot writes and storage failures

The plain **Save** action uses `saveSlotIfEmpty(index, state)`. It captures the
snapshot synchronously, enters the existing per-key write queue, and checks that
the slot is still empty at the mutation boundary. If another save filled it
since listing, the write rejects and the game refreshes the list. The newer
checkpoint is preserved; replacing it requires an explicit confirmation.

IndexedDB performs this condition and insertion within one read/write
transaction. The localStorage fallback uses Web Locks to coordinate conditional
empty-slot writes when available. Existing direct replacement/deletion writes do
not acquire those locks. A custom adapter without atomic updates, or localStorage
without Web Locks, still rechecks before writing but cannot promise cross-window
atomicity. The fallback remains usable; use one game window when managing
replacements through localStorage. Explicit destructive actions retain their
existing separate semantics.

Slot labels use the theme's dark text color. Chromium measured label contrast
at 11.8:1 normally and 15.5:1 with high contrast enabled; the targeted test requires
at least 4.5:1 in both modes. Other accessibility and hardware checks remain
separate acceptance gates.

Read and quota failures are reported rather than announced as successful saves.
A failed local write leaves the prior committed checkpoint intact, and failed
queued work does not poison later retries. A list-read failure cannot silently
authorize an overwrite. Stale menus, detached confirmations and superseded
recovery completions retain their existing ownership checks; rapid input does
not bypass explicit confirmation or adopt a different run.

No save-format version, saved field, full-profile migration, automatic repair or
new local-slot size cap was added. The existing compact transport, automatic
checkpoint, emergency recovery and portable-code limits remain separate.

## Campaign-history protection — 0.15.0

The separate campaign-history defect identified during the manual-slot work is
addressed by strict history inspection and a latest-record completion merge.
An unavailable read no longer authorizes treating the campaign as empty, and a
victory adopts the authoritative history returned after a durable save. Unknown
counts have a refresh action; pending victories retain their journals and
replacement guard. This does not change the maps or states inside manual slots.
See [campaign-history protection](CAMPAIGN-HISTORY.md) for the implementation,
backend limits and verification results.

## Verification

```sh
node tests/storage.test.mjs
node tests/manual-slot-integrity.test.mjs
node tests/legacy-expansion.test.mjs
node tests/legacy-0.5.test.mjs
npm run validate
CHROMIUM_PATH=/usr/bin/chromium npm run test:slots-browser
```

The baseline source reproduction confirmed three prior risks: read errors and
damaged metadata appeared Empty, and an old Empty listing could overwrite a
checkpoint inserted by another store. This is Node/source evidence, not an old
browser execution. Final checks passed: 437 Node tests, three Python SDK tests,
three JVM policy tests (443 total), syntax/static build and all 113 Chromium
scenarios, including eight manual-slot scenarios. Android assembly and lint pass
with zero errors and three existing warnings; all 31 runtime files/integrity
match source/build/APK and the existing signing certificate is preserved.
The browser harness writes `release/slots-browser/results.json`.
Physical-device storage/lifecycle, assistive-technology and long-session
acceptance remain NOT RUN.
