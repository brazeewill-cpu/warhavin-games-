# Portable checkpoints — 0.9.0

Open **Backup & restore** from the main menu or ten-slot save page. Back up the
current run, or select one of the ten manual slots and choose **Create save code**.
The game pauses while this menu is open. Creating or previewing a code does not
replace the active run or change a manual slot. Use **Copy save code**, or select
all text and use your device's Copy command if clipboard access is unavailable.
Keep the complete code outside this installation and retain the original save.

Since 0.33.0, manual-slot exports read the selected snapshot after pending writes
to that slot, then restore and encode it in a worker. Changing the selected slot,
leaving the menu or backgrounding the game cancels the pending export. If the
worker fails, the direct encoder uses the same captured snapshot. Current-run
exports use the direct encoder, and copying the finished code remains a separate
action.

Paste a code into **Restore a checkpoint** and choose **Preview save code**. The
preview derives its title, mode, level, phase, active time, defenses, soldiers,
health, seed and cheat-history indicator from validated game data. It never trusts
separate imported summary metadata. The same code can be reviewed repeatedly
without reparsing; editing it invalidates the preview.

Since 0.32.0, preview sends codes above 98,304 UTF-16 code units to a dedicated
worker. Compact codes use the same decoder directly. Editing, clearing,
backgrounding the game or leaving the menu ends a pending worker preview.
If the worker cannot start or respond, a current preview can use the direct
decoder. This routing threshold leaves the 8 MiB UTF-8 format limit in place.

**Load this checkpoint** explicitly replaces the current run and starts paused.
The actual input must still match the inspected code. Obsolete/detached controls
cannot load a newer run, and the existing pending-result protection applies:
save an eligible current result before loading another checkpoint. Completed
imports use normal campaign/expedition result handling. **Keep current run** or
**Clear pasted code** discards only the proposed import.

A code contains **one run**, including its map, elevations, Flood, resource bank,
resource nodes, defenses, soldiers/health/timers, objective, mode, rules and seed.
It does not migrate campaign-completion history, settings, personal bests,
recovery archives, other slots, build proposals or menus. Existing local profile
records are preserved; normal completion may still add a victory or best result.
Exporting a manual slot can be done without loading or replacing the active run.
Transferred ranked runs retain the existing eligibility rules and current catalog
comparison; codes are not an online leaderboard or proof of authenticity.

## Bounds and format

Codes use a versioned `slimewar-checkpoint` envelope containing the existing compact
transport and an eight-character CRC32 of its UTF-8 payload. CRC32 detects accidental
damage. It is not a signature or authentication mechanism. Do not treat a matching
checksum as proof that a run was unedited. No network account, server, runtime
library, file permission or native JavaScript bridge is required.

The optional portable boundary is limited to 8 MiB UTF-8, 64 nesting levels and
500,000 values. Export preflight and import parsing are bounded; oversized/deep/
unsupported data is refused rather than truncated. Invalid JSON, nonfinite values,
duplicate or unsafe object keys, checksum errors, unsupported versions and invalid
game state reject without adoption. Events are discarded; restored objects and
summary fields do not alias the supplied game or external preferences.

Very dense valid armies may exceed portable limits. A measured 2,000-barracks /
10,000-soldier state fits; a maximum stationary army exceeded 22 MiB before
wrapping. Continue using the ten local slots for states beyond portable bounds.
The existing local save system has not been replaced or given this portable cap.
Clipboard limits depend on the actual device/browser; installed Android transfer
and very large clipboard handling remain acceptance gates, not verified claims.

## Defeat counter integrity

Prior validation omitted `kills` and `cleared`, allowing a missing field to become
NaN on the next defeat and poison a checkpoint. All four defeat/credit counters
now require nonnegative safe integers at restore. Direct tick/purge and node-credit
operations reject invalid counters before mutation. Valid totals saturate at the
representable ceiling; a credit requires the resource-defeat total to advance onto
a multiple of ten. No repeated ceiling awards or decreasing history is introduced.
Normal counters, rules and genuine 0.4/0.5 state fingerprints are unchanged.

## Verification

```sh
npm run validate
npm run test:portable-browser
```

Node tests cover standard UTF-8 CRC32, campaign/expedition/legacy round trips and
next steps, terrain/foundry/squad retention, copy isolation, malformed/future/
corrupt/oversized/deep input, safe export preflight, dense armies and counter
boundaries. Browser scenarios use real IndexedDB and isolated contexts, preview
versus explicit adoption, manual slots, stale responses/confirmations, bursts,
clipboard fallback, pending results and bundled offline reload. Normal automatic
checkpoint metadata can advance while a menu is open; battle state and unrelated
records are the preservation assertions. Counts/sizes are in the final delivery.
Physical Android lifecycle, assistive technology and long-session balance remain
separate gates. All-channel storage failure can still lose unsaved state.
