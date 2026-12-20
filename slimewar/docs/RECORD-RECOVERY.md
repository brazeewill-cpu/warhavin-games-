# Expedition record recovery — 0.6.1

Open **Record recovery** from Options, the expedition hub, personal bests or a
failed expedition result. Inspection reads the actual stored record table, rather
than the safe empty fallback used when the bests page cannot decode it.

**Review repair** previews the valid entries retained and damaged entries set
aside. **Confirm repair** compares the inspected revision inside one atomic
storage update. If any record changed in another window, confirmation refuses
and asks for a refreshed inspection. Repair never modifies automatic/manual
saved games, campaign progress, settings or the emergency checkpoint.

A repair retains the exact original JSON record data as one recovery archive in
the same record key as the repaired bests. Both commit together or neither does.
Ordinary result comparisons preserve the archive. Read-only text and Copy controls
allow saving its contents elsewhere; if clipboard access is unavailable, the text
is selected for the device's Copy command. There is no native file-export bridge.

The archive is not silently overwritten or recursively archived. Copy it before
using **Review archive removal** and its separate destructive confirmation. This
removes only the archived original and keeps active bests. A newer concurrent
result invalidates that removal preview too. Repairing records does not count a
pending result as saved: return to the result and use **Retry saving result**.
Its existing terminal journal remains until normal durable result saving succeeds.

Recovery accepts recognized version-1 record tables containing JSON-compatible
values within a 256-KiB UTF-8 archive limit. Inspection is bounded to 1 MiB,
64 nesting levels and 20,000 values. Valid known results are salvaged; unknown
or malformed entries stay in the original archive. Unsupported future versions,
non-JSON values and oversized originals are read-only. Repair requires atomic
IndexedDB updates or localStorage with Web Locks. Without atomic support it
refuses safely; existing gameplay persistence is still available.

Normal version-1 records continue to read and write. Repaired tables use a
version-2 envelope under the existing `expedition-records-v1` key, with one original
JSON string archive. Public reads return the same version-1 best-table interface.
No database upgrade, saved-game schema change, runtime dependency or permission
is added. Downgrading to 0.6.0 while a recovery archive exists is unsupported;
copy and explicitly remove the archive before doing so. Saves themselves remain
schema 1 and retain 0.4/0.5 compatibility checks.

Personal-best cards show their stored seed and **Replay best seed**. Replay uses
the current catalog's rules and the normal pending-result gate. The seed reproduces
the starting world for the same catalog configuration; it is not an action replay
or a guarantee of identical rules across future catalog revisions.

Verification commands:

```sh
npm run validate
npm run test:record-recovery-browser
```

Targeted Node tests exercise salvage, transaction failure, revision races, archive
retention/removal, unsupported data and unrelated-key preservation. Browser checks
use real IndexedDB transactions and isolated test fixtures; accelerated terminal
fixtures are not human playthroughs or installed Android tests. The delivery
report records executed counts and artifacts. Physical Android lifecycle/storage
failure, assistive technology and long-session balance remain separate gates.
