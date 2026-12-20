# Stand-alone expeditions — 0.6.0

Expeditions add thirty challenge contracts, ten regional endless defenses and a
seeded custom battle builder. All regions are available in this mode. The main
100-level campaign and its progression remain independent.

## Battles and control

Each region has a source breach, a continuous capture contract and a timed
survival trial. Contracts vary permitted defenses, Flood pressure, duration and
medal time targets. Endless profiles allow all ten defenses. Custom battles choose
region, capture/destroy/survive/endless objective, duration, pressure, loadout and a
whole seed from 0 through 4,294,967,295. Replaying the same configuration and seed
recreates the same starting world. Custom and cheat-assisted runs are practice.

Home/source HP remains 1,000, with ten starting resource nodes producing ten points
each per active second. Original soldier HP/deployment/respawn, terrain limits,
500-point expansion and fifteen-second escalation remain. Only an expedition's
explicit pressure multiplier, allowed arsenal and objective differ. A destroy
loadout must include an attack defense. Foundry wards require the foundry to be
allowed; rejected construction/orders do not spend resources.

Timed survival ends precisely at its active-time target if the home survives.
Endless survival continues until defeat or an explicitly confirmed end-run action.
A destroyed survival source reforms at its original position with 1,000 HP and
initial liquid depth after twenty active, unfrozen seconds. Repeated splash hits
on its empty cell cannot reset that countdown. The source location stays reserved
and displays a countdown/overview marker while reforming. Source kills create a
reinforcement opportunity; they do not finish survival.

Pause, blocking menus, hidden/background state, native hooks, ten manual slots
and automatic/emergency checkpoints work with every new mode. Manual rows show
expedition titles. New objectives, descriptors and source countdowns persist in
schema 1. Existing saves keep their layouts and rules. Genuine 0.4 data and full
0.5 support-battle fingerprints verify legacy continuity.

## Medals and personal bests

Records are local personal bests, not a network leaderboard. A run is eligible
only when its saved ranked-rule fields match the current catalog and it has no
cheat history or active cheat effects. Enabling cheats in an expedition marks it
as practice; turning them off later does not restore eligibility.

Completed fixed contracts award bronze; silver/gold also require sufficient home
health and their explicit time targets. Timed survival uses surviving home health.
Endless bronze/silver/gold thresholds are 120/300/600 active seconds. Finite scores
combine completion, health, capped defeats and timing. The immutable catalog and
score function document the exact formulas and provisional targets.

The strongest medal, then completion/score and deterministic timing tie-breaks,
select one best result per ranked profile. Lower or repeated results cannot erase
a stronger best. Seeds remain part of stored summaries. Custom runs do not write
ranked records or unlock campaign levels.

Before recording an eligible win, defeat or retirement, the controller journals
its actual terminal snapshot. It confirms durable personal-best comparison before
clearing recovery. A failed record write leaves the result pending and offers
**Retry saving result**. Repeated activation starts one attempt. Reload can recover
terminal expedition losses as well as wins and retry. Pending results cannot be
replaced by starting/loading another run. If all storage channels fail, keep the
game open and retry; durable recovery is not guaranteed in that situation.

## Persistence and bounded work

Forty known record categories share one bounded record in the existing database.
There is no DB version upgrade or added dependency. Inputs/results are copied,
validated and finite. Primary IndexedDB updates perform read/validate/merge/write
in one transaction, protecting bests across independent windows/store instances.
Corrupt records are reported and preserved, never silently replaced. The compact
localStorage fallback uses Web Locks when available; without them, cross-window
atomicity is not guaranteed. Within one window updates remain synchronous/ordered.

Region views show three contracts or one endless profile at a time. Personal-best
reads have one active/one latest pending request. Existing stable controls, lazy
checkpoint capture, operation epochs, effect limits and failure guards remain.
Custom loadout labels provide 48 CSS-pixel touch targets. Runtime diagnostics are
deep copies and cannot mutate live expedition state.

## Verification and continuation

```sh
npm run validate
npm run test:android-tools
CHROMIUM_PATH=/usr/bin/chromium npm run test:expeditions-browser
CHROMIUM_PATH=/usr/bin/chromium npm run test:browser
CHROMIUM_PATH=/usr/bin/chromium npm run test:input-browser
CHROMIUM_PATH=/usr/bin/chromium npm run test:expansion-browser
npm run android:build
```

New Node tests cover all forty profiles, invalid configurations, finite scoring,
loadout atomicity, timed/endless behavior, reformation/freeze/repeated splash,
compact recovery, retirement, record races/retries/corruption and exact 0.5 state
continuation. Real Chromium uses IndexedDB and test-only failure injection to
exercise builder bursts, slots, medals, campaign isolation, retirement, terminal
retry/reload, independent-store transactions and bundled offline recovery.

Acceptance: 181 Node tests, three Python SDK archive checks, three JVM tests and
36 real-browser scenarios pass. Android debug assembly and lint pass (zero errors,
three existing reviewed warnings). Final syntax, eight expedition browser cases
and native asset/signature checks were repeated after diagnostic-copy/touch-target
refinements. The web payload is 276,132 bytes; the debug APK is 3,391,161 bytes.
No new runtime dependency or downloaded art was added.

Contract balance, long survival sessions, dense combat/device profiling, installed
Android updates/process death, rotation and assistive-technology acceptance remain
unfinished. Saved rule IDs/version and record comparability must be preserved when
future tuning changes ranked rules. No scheduled automation is changed.

## Record recovery and stored-seed replay — 0.6.1

The Options/Expeditions recovery page can explicitly salvage damaged local bests
with an atomic original archive and stale-preview protection. Best cards show and
replay their stored seed using current rules. See [record recovery](RECORD-RECOVERY.md).
The 0.6.0 measurements above describe the previous checkpoint; current executed
verification and sizes are in the delivery manifest.
