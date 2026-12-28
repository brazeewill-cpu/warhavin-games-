# Regional tactics expansion — 0.5.0

The owner clarified that the 10 GB request means a major gameplay expansion with
a lean download. This release adds playable systems and original procedural
content within that budget. The final delivery records actual source/site/APK
sizes; no new runtime dependency or external art download is required.

## Campaign and planning

The main campaign remains 100 levels of 200×100 tiles. Ten regions now provide
100 named mission profiles, tactical briefings, regional palettes and distinct
procedural terrain patterns. Ninety encounters after the first region move and
rotate around the map. The Campaign atlas previews every mission and starts
completed, next-unlocked or current expeditions. Field guide and Tutorial pages
explain all ten constructible defenses and tactical controls.

All starting heights remain zero except the single +100 home tile. Home and Flood
source keep 1,000 HP, and the capture timer remains `30 + 5 × (level − 1)` active
seconds. Existing resource generation, twenty-percent node upgrades, 500-point
expansion, fifteen-second escalation and five-soldier/100-HP/100-second respawn
rules are preserved. Regional patterns protect required routes without requiring
soldiers to cross the raised home. See [CAMPAIGN-REGIONS.md](CAMPAIGN-REGIONS.md).

Fresh regional views frame the actual saved home, Flood source and neutral node
with a margin, including rotated phone encounters. First-region and legacy views
retain their original framing. Pan, Overview, direct coordinates, keyboard and
non-drag controls remain available.

## New defenses

All ten buildable defenses and deployed wards start at level 1. Each of
ten purchases adds 35 maximum HP and restores full structure health.
For current level L, the price is `Math.round(baseCost * (.7 + L * .35))`.
Recycling still refunds 60% of total spend rounded down. Higher levels
use the existing tower record. Older clients cannot load levels above 3.

Run `node scripts/expansion-browser.cjs --tower-upgrades` after building
for the touch and reload checks. Run without the flag for the full suite.

| Defense | Cost / starting HP | Behavior |
| --- | --- | --- |
| Storm coil (`arc`, key 8) | 220 / 110 | Base 28 damage, range 3.6, interval 1.4s; chains through 3 to 13 distinct cells, up to 2.25 tiles per hop, retaining 65% damage each hop |
| Mender station (`medic`, key 9) | 200 / 130 | Base range 3.4, pulse 1.5s; repairs 18 to 108 HP per target, reaching 3 to 13 living recipients, costing 0.4 points per actual restored HP |
| Signal spire (`relay`, key 0) | 170 / 110 | Base range 3.5; upkeep 12 points per active second; strongest local attack-rate multiplier between 1.15 and 2.15 applies |

Upgrade ranges gain 0.4 tiles per level. Arc damage and interval use the existing
attack upgrade formulas; Mender intervals use `1.5 / (1 + .12 × (level − 1))`.
Arc never revisits a cell in one chain and stops immediately on a source victory.

Menders choose the lowest health fraction, then distance, kind and ID for stable
ties. They cannot repair the home, themselves or defeated defenders. A repair
packet must be affordable; only actual healing is charged, with no overheal.
Several medics can cooperate, but already restored health is rechecked before
spending. Relays pay before combat and go offline without supplies; overlap does
not multiply bonuses. Signals change attack cooldowns, leaving movement,
deployment, respawn and objective timers unchanged.

All simulation/support timers stop while paused or in a blocking menu. Original
procedural symbols, range circles, relay state, rally flags and chain/repair cues
distinguish these roles. Reduced motion and disabled flashes suppress transients.
Pressed-button hover colors retain readable contrast.

## Tactical orders

Cannon, Frost beacon, mortar and Storm coil targeting supports:

- **Home:** nearest Flood approach to the home, preserving existing behavior.
- **Strongest / weakest:** highest / lowest current health, with home pressure
  breaking equal-health ties.
- **Source:** the central source if in range, otherwise home protection.

The selected attack tower’s inspector shows its current primary target, the
tile’s column and row, remaining HP and the tower’s effective range. When
source-first falls back, the preview distinguishes an out-of-range core from
a defeated one. An empty range shows **No Flood in range**.

The preview uses the same selector as combat and reads at most 81 nearby tile
positions for a supported tower. It refreshes with the active HUD and stays
readable during pause. To reopen a tower’s inspector on a paused restored run,
select it from the Defense roster. The preview reflects the current board.
When a tower fires, it selects its target again using the board at that moment.

A ring marks the previewed tile in detail and overview. **Focus target on map**
brings that tile into view and keeps the current tower selected. In a paused
battle, the map stays visible above the pause controls. The button is available
while the displayed preview contains a target. A held press follows the tower
and tile visible when it began. If either changes, the player can press again
to focus the new preview.

Select a barracks, enter a one-based column/row and set its rally point. It must
be reachable grass within the four-tile patrol disk and use orthogonal steps of
at most ten height units. Soldiers fight nearby enemies and then hold that point;
clearing it resumes normal pursuit. Orders do not teleport or reset soldier HP
or timers. Later terrain changes can block an order; movement safely retreats
from an invalidated edge and waits/reroutes without crossing the new cliff.

Tactical orders apply immediately and persist in normal saves. Display/saves
remain coalesced. Native controls keep their identity; stale target presses are
rejected. Selected diagnostics copy nested points instead of exposing live state.

## Compatibility and bounded work

Schema 1 remains supported. Mission metadata, priority and rally fields are
optional. Loading old data preserves its exact map and node positions, rather
than regenerating a current region. A genuine save generated by the committed
0.4 engine includes level 42, three towers, five soldiers, seven charges, edits,
liquid and speed. Node/browser tests verify recovery; full-state hashing after a
subsequent 0.3s matches the original engine. The fixture is test-only and excluded
from installed web/native assets. This does not establish installed APK updating.

Relay lookups share a spatial index per step, and damaged repair recipients are
indexed only when a medic pulse is due. Chain work is bounded to five hops. The
existing soldier-parent map, effect budget, lazy checkpoint scheduler, run/menu
epochs, completion journal and recovery guards remain in use. The atlas renders
one chapter's ten mission rows at a time. No unbounded input history is added.

## Reproduce

```sh
npm ci --offline --ignore-scripts --no-audit --no-fund
npm run validate
npm run test:android-tools
CHROMIUM_PATH=/usr/bin/chromium npm run test:expansion-browser
CHROMIUM_PATH=/usr/bin/chromium npm run test:input-browser
CHROMIUM_PATH=/usr/bin/chromium npm run test:browser
npm run android:build
```

Browser tools and Android SDK/JDK requirements are documented in README and
[ANDROID.md](ANDROID.md). Core checks cover regions, route bounds, chains,
support payment/exclusions/nonstacking, tactical choices, upgrades, terminal wins
and authentic legacy recovery. Browser acceptance uses real IndexedDB, actual UI
events, save/load and service-worker offline regional recovery. Mock-Canvas checks
are recorded separately from real-browser evidence.

Final 0.5.0 acceptance passes 161 Node tests, three Python SDK checks, three JVM
tests, Android assembly/lint and 28 browser scenarios (8 existing, 14 input/recovery,
6 expansion). Lint has zero errors and three existing reviewed warnings. The
23-file web payload is 237,353 bytes before integrity.json; the verified debug APK
is 3,372,916 bytes, an increase of 39,884 bytes from 0.4.0. No new dependency or
toolchain was installed. All APK assets match source/build, the debug certificate
is unchanged, and no test fixture, private key, Git data or permission is bundled.

Long-campaign balance, new-defense tuning, sustained live-combat/device profiling,
Android installation/update/process death, rotation, TalkBack/Switch Access and
disabled-user evaluation remain unfinished. No hardware FPS, crash-proof storage,
store release or accessibility conformance claim is made. The recurring work
schedule and standing automation configuration are unchanged.
