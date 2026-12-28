# Slimewar — Hold the Flood

A fresh, dependency-free JavaScript/Canvas implementation for the owner-designated
GitLab project: <https://gitlab.com/herogames-group/slimewar>. The linked project
file is `Game code`. This rebuild serves the game from `index.html`.

## 3D models and physical combat

Open **3D model gallery** to rotate the 19 figures. During play, **Menu →
3D battlefield → Full map** shows all 20,000 tiles as a rotatable relief
map. Tap the locator below it to inspect a detailed 7 × 7 sector.
The live map uses the same models as miniatures and keeps its tile controls.

Choose **Battle physics** before defending to turn on projectile flight,
terrain interception, water pressure on barriers and travel resistance for
guards. Classic battles keep their original timing. See the
[controls, simulation assumptions and GLB export guide](docs/MODELS-AND-PHYSICS.md).

## Play the downloaded browser build

Extract the complete playable ZIP and open a terminal in the extracted folder.
Run `python3 play.py` on Linux or macOS, or `py play.py` on Windows. The launcher
checks the game files and opens <http://localhost:3000/>. Keep it running while
you play. Python 3 is the only launcher dependency. See
[START-HERE.txt](docs/BROWSER-START.txt) for port and save details.

## Run and verify

Tested with Node.js 24.22.1, npm 11.9.0, Python 3.12.14 and Git 2.52.0 on Linux.

```sh
npm ci --offline --ignore-scripts --no-audit --no-fund
npm run validate
npm run dev
```

Open <http://localhost:3000>. `npm run validate` runs syntax checks, unit tests,
the release review and the static build. `npm run check` discovers JavaScript files directly in
`src/` and `scripts/` plus `sw.js`. `npm test` runs each `tests/*.test.mjs` file
in a separate process in filename order and stops at the first failure.

### Modernization at every tenth minor release

The [modernization standard](docs/MODERNIZATION.md) starts with the
[0.80.0 review](docs/modernization/0.80.0.json). The next full reviews
fall at 0.90.0 and 0.100.0. Intervening releases use a shorter change
record and carry unresolved items forward. Use `npm run modernization:prepare`
after updating release metadata, then complete the draft and run
`npm run validate`. Run `npm run modernization` to recheck the record and
build alone. Local development still uses `npm run dev`.

### Browser builds and checks

`npm run build` produces the static application in
`release/site/`, with a deterministic SHA-256 integrity manifest. Serve the
complete directory, including `integrity.json`, from an HTTPS static host for
offline installation. The service worker verifies the incoming files before
activating the update and retiring the previous cache.

If the browser evicts the offline files, open the game online once. It
rebuilds the missing cache in the background when the hosted version matches
the last verified installation. Keep the game open while it downloads.
This works after a worker restart if the browser kept the installation
digest in IndexedDB. Clearing site data can remove that digest and your
saves. Offline repair cannot restore deleted saves.
See [offline recovery](docs/OFFLINE-RECOVERY.md) for limits and tests.

The development launcher binds to loopback and serves the verified game assets.
Run `npm run test:browser-launcher` for its integrity and serving checks.
The launcher accepts the advertised port on localhost, 127.0.0.1 and IPv6
loopback. Its pages run at the top level and its assets stay on that origin.
Use the canonical URL above for the same save data across updates.

To recreate the browser download, run `npm run package:browser`. It builds
the site, checks the manifest and writes `release/slimewar-playable.zip`.
The archive includes the verified files, `play.py` and `START-HERE.txt`.
Fixed entry order, times and permissions make repeat builds byte-identical
with the same source and compression toolchain. The packager replaces its
own ZIP only after writing a complete replacement. Move any unrelated ZIP
at that path before running it.

The offline worker stores only the installed inventory and its start page.
Use a trusted HTTPS host. Each deployed path gets its own offline cache.
New deployments must advance the worker generation when changing the
inventory. File hashes detect incomplete uploads and damaged refills.
The online server and local browser profile remain trusted.

For the native debug build and local Maven advisory check, see
[Android verification](docs/ANDROID.md#checking-published-android-dependency-advisories).

There are no npm production or test dependencies. The optional browser harness
requires Playwright 1.62.1 and Chromium (preinstalled in the authoring executor):

```sh
CHROMIUM_PATH=/usr/bin/chromium npm run test:browser
CHROMIUM_PATH=/usr/bin/chromium npm run test:input-browser
CHROMIUM_PATH=/usr/bin/chromium npm run test:expansion-browser
CHROMIUM_PATH=/usr/bin/chromium npm run test:expeditions-browser
CHROMIUM_PATH=/usr/bin/chromium npm run test:record-recovery-browser
CHROMIUM_PATH=/usr/bin/chromium npm run test:intelligence-browser
CHROMIUM_PATH=/usr/bin/chromium npm run test:planning-browser
CHROMIUM_PATH=/usr/bin/chromium npm run test:portable-browser
CHROMIUM_PATH=/usr/bin/chromium npm run test:idle-browser
CHROMIUM_PATH=/usr/bin/chromium npm run test:training-browser
CHROMIUM_PATH=/usr/bin/chromium npm run test:inspection-browser
CHROMIUM_PATH=/usr/bin/chromium npm run test:hold-browser
CHROMIUM_PATH=/usr/bin/chromium npm run test:supply-browser
CHROMIUM_PATH=/usr/bin/chromium npm run test:results-browser
CHROMIUM_PATH=/usr/bin/chromium npm run test:slots-browser
CHROMIUM_PATH=/usr/bin/chromium npm run test:progress-browser
```

It uses isolated contexts and local test records, producing screenshots and
`release/browser/results.json`. The managed sandbox required explicit network
permission for browser sockets. It starts an isolated headless browser with
`--no-sandbox`; the harness loads only the local game. CI configuration is
prepared in `.gitlab-ci.yml`; no GitLab pipeline has been executed here.
The separate input suite writes `release/input-browser/results.json` and covers
rapid commands, pointer bursts, delayed saves, stale menus and recovery faults.
The expansion suite writes `release/expansion-browser/results.json`, covering the
atlas, tactical controls, genuine 0.4 save recovery and bundled offline play.

To check one full late campaign hold, run `npm run test:hold-browser`.
The test launches the verified site on a temporary port with an isolated
Chromium profile. It reconstructs level 83 from seed 73491, clears the
flag with a pulse and places a Sprout six seconds later. It takes the
browser offline and plays the 440-second hold with touch controls,
larger text and high contrast. It reloads at five seconds, switches to
double speed and checks the timer and progress across four viewport
sizes. The frame clock is controlled. Results and a screenshot go to
`release/hold-browser/`. No previous build or downloaded save is needed.

The Flood contact benchmark compares dense live battles against the previous engine
and checks complete battle state. See [Flood contact performance](docs/FLOOD-CONTACT-PERFORMANCE.md)
for the measured work reduction and reproduction command.

The Flood display shows how much grass the Flood occupies and the 80%
defeat threshold. At 79.99% you can still fight back. The live percentage
comes from the last simulation step. The
[board pass benchmarks](docs/BOARD-PASS-PERFORMANCE.md) cover slow timers,
dense combat and all 2,200 readings of a level 83 hold. The idle browser
suite checks the visible percentage and the progress bar’s accessible
description at 320 pixels, plus updates at both game speeds.

The Flood relaxation benchmark measures solver work as occupied area grows. See
[Flood solver performance](docs/FLOOD-SOLVER-PERFORMANCE.md) for the measurements
and reproduction commands.

The Flood grid benchmark measures coordinate checking within the solver. See
[Flood grid performance](docs/FLOOD-GRID-PERFORMANCE.md) for the measured effect
and validation coverage.

The Flood depth benchmark checks volume calculations and measures the cost of
validating stored depths during a solver step. See
[Flood depth performance](docs/FLOOD-DEPTH-PERFORMANCE.md) for the measurements
and reproduction commands.

The Flood transfer benchmark measures the flow between occupied tiles. See
[Flood transfer performance](docs/FLOOD-TRANSFER-PERFORMANCE.md) for the results
and reproduction commands.

The Flood pruning benchmark checks cleanup of dry-cell entries and legacy
depth initialization. See [Flood pruning performance](docs/FLOOD-PRUNING-PERFORMANCE.md)
for measurements and reproduction commands.

The Flood frontier benchmark measures full battle ticks during funded
expansion. See [Flood frontier performance](docs/FLOOD-FRONTIER-PERFORMANCE.md)
for the measured costs and reproduction commands.

The same benchmark measures the cost of keeping candidates ordered across a
burst. See [Flood candidate ordering](docs/FLOOD-ORDER-PERFORMANCE.md) for the
paired timings and checks for seeded target selection.

See [Flood home-distance reuse](docs/FLOOD-DISTANCE-PERFORMANCE.md) for the
distance calculation counts and the paired timing results during expansion.

See [Flood local refresh](docs/FLOOD-REFRESH-PERFORMANCE.md) for the work
needed to update candidates after each expansion and the paired timing results.

See [Flood seed donors](docs/FLOOD-DONOR-PERFORMANCE.md) for depth-read counts,
paired timings and checks for tie order and exact transfer amounts.

See [compact save performance](docs/COMPACT-SAVE-PERFORMANCE.md) for encoding,
restoration and cross-version checks on 20,000-tile campaign boards.

See [checkpoint validation](docs/CHECKPOINT-VALIDATION-PERFORMANCE.md) for the
board checks and timing before a checkpoint reaches storage.

See [portable save parsing](docs/PORTABLE-SAVE-PERFORMANCE.md) for scan and
checksum measurements, cross-version round trips and reproduction commands.

See [portable UTF-8 checks](docs/PORTABLE-UTF8-PERFORMANCE.md) for export
timings and the exact byte-limit tests.

The idle-rendering suite compares delivered Canvas work, paused input, lifecycle
saves, overview caching and active-wave behavior. See
[rendering and generation guards](docs/IDLE-RENDERING.md) for the implementation,
measurement scope and acceptance commands.

## Android

An offline native shell packages these game assets into an Android debug APK.
See [Android setup and verification](docs/ANDROID.md) for the pinned toolchain,
SDK installation and `npm run android:build`. Android 10/API 29 and WebView 99
or newer are required. Native compilation, JVM tests and lint have passed in
the managed Linux executor; phone/emulator acceptance has not been performed.
This is a debug testing package, with a provisional application identifier.

## Play

Tutorial includes five core hands-on lessons plus optional construction,
Barracks, targeting and Nature’s pulse practice. Guidance uses the map and game
controls, works with resumed tutorial saves and can be hidden. See [guided practice](docs/GUIDED-PRACTICE.md).

Start Campaign, practice in Tutorial, preview missions in the Campaign atlas,
or replay completed levels. The 100 missions span ten regions with named
briefings, distinct procedural layouts, palettes and attack directions. All
levels have exactly 200×100 tiles. Odd levels capture and continuously hold a
neutral node for `30 + 5 × (level − 1)` active seconds; even levels destroy the
1,000-HP Flood core. Your home also has 1,000 HP. Lose if it falls or Flood
coverage reaches 80%.

The base starts with 100 spendable points and ten nodes, each producing 10
points per active second. Each ten defeated Flood cells earns one credit to add
a node or multiply a node's production by 1.2. The Flood spends 500 accumulated
points per orthogonal expansion. Its generation multiplier gains 0.1, then 0.2,
then 0.3, and so on every 15 active seconds. All simulation timers freeze while
paused, in a blocking menu, or when the page is hidden.
On destroy missions, eliminating the central node wins immediately. On capture
missions the flag still needs a defender and a full uninterrupted hold after
the source falls. Remaining Flood can still contest it.

Open the **Home base** tab to see gross production, required fixed upkeep,
reserve points and balance before variable repairs while the battle runs.
Selecting a node previews its exact +20% output and one-credit upgrade. Paused
previews stay readable. See [home supply and resource quotes](docs/HOME-SUPPLY.md)
for supply flags, numeric limits and the existing credit rules.

| Defense | Construction | Behavior |
| --- | ---: | --- |
| Sprout cannon | 70 | Rapid single-target attacks |
| Frost beacon | 100 | Slowing and area damage |
| Ember mortar | 140 | Heavy area damage |
| Grove barracks | 160 | Exactly 25 100-HP soldiers |
| Root barrier | 100 | 500 HP; blocks a tile while supplied at 10 points/sec |
| Barrier foundry | 180 | Stores 100 charges, each costing 50 points |
| Terrain works | 180 | Reviewed multi-tile elevation edits |
| Storm coil | 220 | Chains through 3 to 13 Flood cells. Each jump retains 65% damage |
| Mender station | 200 | Repairs living nearby defenders; costs 0.4 points per HP restored |
| Signal spire | 170 | Costs 12 points/sec; strongest nearby attack-rate boost applies |

Select a tower or a deployed ward and choose **Upgrade**. Each starts at
level 1 with ten upgrades available. The panel shows the price, progress
and the effect of the next purchase. Every purchase adds 35 maximum HP
and fully repairs the structure. The cap is level 11.

- Cannons, Frost beacons, mortars and Storm coils gain damage, range and firing speed.
- Barracks deploy 25 soldiers at five-second intervals. The base attack interval
  goes from 1.20 to 1.00 to 0.80 seconds, then drops by 0.05 per upgrade to
  0.40 seconds. Soldiers keep 100 HP and individual 100-second respawn timers.
  The first soldier deploys immediately and the last at 120 active seconds.
  Resume a five-soldier squad to queue 20 reinforcements behind its original
  recruits. Expand Squad on a selected barracks to inspect each soldier.
- Barriers, wards, foundries and terrain works gain four percentage points of
  Flood damage reduction per upgrade, up to 40%. Wards still start at 500 HP
  and require no upkeep. Armor does not change crafting or terrain prices.
- Menders gain range, pulse speed, nine HP per repair and one additional target.
  Each Signal spire upgrade increases its range and adds 0.10 to its multiplier.

Select a cannon, Frost beacon, mortar or Storm coil to prioritize home pressure,
strongest Flood, weakest Flood or the central source. Source priority falls back
to home protection outside range. Barracks rally orders hold reachable grass
within four tiles, respect cliffs and do not teleport soldiers. Clear the order
to resume normal pursuit. Menders cannot repair the home, themselves or defeated
units. Signal multipliers range from 1.15 to 2.15 and do not stack. The Field guide and expanded Tutorial explain all ten defenses.

During a capture mission, open **Mission briefing → Capture zone**. The map
shows the flag and the eight surrounding tiles, including diagonals. **Ready**
means a living defense or soldier is in range and the Flood is clear.
**Holding** shows that the timer has started. **Contested** marks Flood in
the ring. **Unoccupied** means the ring is clear but needs a friendly unit.
Keep the ring secure continuously. Losing it at an active check resets the
clock. Soldier counts use their exact positions as they move between tiles.

In campaign and replay, use **Aim pulse at flag** if Flood remains inside the
ring. The map stays paused. Resume and tap the flag or press Enter to cast.
Only the flag accepts this guided pulse. To aim elsewhere, cancel targeting
in **Orders**, then select Nature’s pulse normally. If the ring needs a
defender, reopen **Mission briefing** and choose **Scout a cannon position**.
Resume and select the marked grass tile. A Sprout costs 70 resources.
With build planning enabled, confirm the draft in Orders.

Choose a tile by touch or keyboard to inspect the battlefield while paused.
Tap another tile or use the arrow keys to look around. Resume and choose a
defense when you want to build. The briefing uses the current saved terrain
and flag position, including on older maps.

Atlas briefings can be previewed before unlocking a level; completed levels, the
next campaign expedition and the current run are available to start. Levels 1–10
keep their original layouts. New expeditions in levels 11–100 use regional maps;
existing saves retain their exact terrain and encounter positions. See
[campaign regions](docs/CAMPAIGN-REGIONS.md) and [expansion rules](docs/EXPANSION.md).

Ended campaign, replay and tutorial runs show a **Battle debrief** with current
health, objective progress, defenders and resources. **Battle report** reopens
it from the main menu. Campaign continuation selects the first unfinished
mission; replay has a separate next-completed-level action. Retry/restart retain
known seeds, including zero, using current layouts; legacy unknown seeds use the
standard seed with an explanation. See [battle reports and continuation](docs/BATTLE-DEBRIEF.md)
for saved-result safety, cheat metadata and recovery limits.

Terrain starts at zero, with the single home tile at +100. Heights can range
from −1000 to +1000. Select terrain tiles, choose a signed change in steps of 10,
review all original/proposed heights and total cost, then confirm once. Raising
or lowering costs exactly 30 points per 10 units **per tile**. Invalid edits do
not spend points or partially modify the selection. Persistent confirmation
IDs prevent repeat charging. Terrain works construction cost/HP use provisional
180-point/180-HP balance values; the edit rate is the specified fixed rule.

The top bar keeps base health, resources, Save and Pause within reach.
The strip below it shows the objective while you watch the map or review
orders. On a capture mission, the counter shows whole seconds held and the
required time. Check the flag status before resuming. **Ready** means the
hold can start. Only active battle time counts. On other missions the strip
shows the Flood core’s remaining health or your survival time.
Choose **Map** to focus the battlefield or **Orders** to return to your
current Defenses or Home base tab. Your selection and build preview stay
in place. Neither button commits an order or changes the pause state.

Pan, zoom, Overview and direct column/row navigation work on the full map.
Overview taps focus before building; Pan view suppresses placement. Optional
follow and smoothing have reduced-motion alternatives. Direction buttons allow
panning without dragging. Keyboard: 1–9 and 0 select ten towers, arrows move the tile
cursor, Enter selects, +/− zoom, Home opens Overview, Space pauses, M opens
menus, F5 opens saves and C opens cheats. Editable fields keep their own keys.

## Stand-alone expeditions

The Expeditions menu adds 30 tactical contracts, ten endless survival profiles and
custom seeded battles. Choose objectives, region, pressure and permitted towers;
win medals and improve local personal bests. Survival sources return after 20
active, unfrozen seconds. End an endless run explicitly to check its record.
Custom and cheat-assisted battles are practice. Expedition results never unlock
campaign levels. All modes support pause, ten slots and checkpoint recovery,
including retries after a failed result write. See [expedition rules](docs/EXPEDITIONS.md).

Live soldiers sharing a patrol/rally query reuse its route within the same
simulation phase; combat hits invalidate it. Existing routes and movement rules
are preserved. See [routing measurements and verification](docs/SOLDIER-ROUTING.md).

**Inspect tiles** (or **I** on the map) lets you tap or use arrows/Enter to read
terrain, Flood depth/health, defenders, soldiers and neighboring path access,
including while paused. Details appear below the map. Choose a defense to return
to building, or use Pan view to drag. Home base, Objective and Flood source buttons
focus the actual nodes in the current map. See [battlefield inspection](docs/BATTLEFIELD-INSPECTION.md).

## Terrain and Flood water

Soldiers traverse orthogonal grass edges with height differences up to 10 units.
They route around cliffs; an edit during movement makes them retreat smoothly
before rerouting. Keyboard tile descriptions report open neighboring paths.

The readout below the map shows the live source's health, expansion points,
pressure multiplier and depth. Destroying the source stops new expansion
points. In a capture mission, keep defending the flag against the remaining
Flood. In survival, watch the countdown for the source to return. Pause
and Freeze Flood both stop the countdown.

Flood depth is separate from health. Liquid moves downhill between occupied
cells; a newly claimed cell still costs exactly 500 points and receives water
from its neighbor. A raised tile blocks entry/contact until the liquid head rises
over it, making the initial +100 home elevation protective. Source generation
also supplies water, so impounded Flood can eventually overtop higher ground.
Depths persist in compact saves, and the height overlay shows `W` depth labels.
The initial 100-unit depth, 10-unit seed and 200 depth units per 500 generated
points are explicit provisional balance values. See [the Flood model](docs/FLOOD.md).

Developers can open `water-lab.html` on the same development server for a separate,
paused test scene with native controls, readable measurements, float/sink/current
examples and collision checks. Its rectangle is a sample body, separate from the
campaign Flood. See [water subsystem scope](docs/WATER.md).

## Saves, options and access

Ten manual slots and a separate automatic checkpoint use IndexedDB by default.
Manual snapshots capture the current game and speed at activation. Automatic
checkpoints combine bursts before capturing: a 75 ms quiet period or a 500 ms
maximum wait starts the next write when the writer is available. One active
write and one latest pending checkpoint bound the queue. Snapshots are captured
before asynchronous writes and writes are ordered. A
compact localStorage fallback reports quota failures; it does not pretend a
failed save succeeded. A synchronous emergency checkpoint supplements normal
saves on page exit. Restored active levels start paused. Site data is local to
the current browser/origin; clearing it removes progress. OS/process termination
can interrupt pending writes, so absolute last-frame recovery is not claimed.

Slot rows distinguish Empty, readable saved details, damaged details, an
unrecognized format and an unavailable read. **Refresh save slots** retries a
failed read. **Recover checkpoint** can load a valid saved battle behind damaged
details, starts paused and preserves the original slot. Plain **Save** checks
that an empty slot is still empty before writing; replacements require explicit
confirmation. See [manual-slot safety and recovery](docs/MANUAL-SLOTS.md) for
backend concurrency limits and ways to keep a healthy recovered copy.

Campaign-history reads distinguish missing data from a read failure. Unknown
history shows an unknown count with **Refresh campaign history**; campaign and
replay starts wait for a confirmed history while current play and previews keep
their normal behavior. Victory saves merge the latest stored completions and
adopt the acknowledged result, preserving earlier levels after a failed read.
See [campaign-history protection](docs/CAMPAIGN-HISTORY.md) for retry behavior,
pending-victory guards and backend concurrency limits.

Valid gameplay commands apply immediately; the display updates once per frame.
Pointer motion accumulates without a per-event queue, and stable controls retain
focus during updates. Ambiguous gestures and costly presses whose target changes
are canceled. Large terrain/node lists show 64 controls per page without limiting
the underlying selection. Unexpected simulation/render failures pause the game
and offer recovery from the last checkpoint. See [robustness evidence](docs/ROBUSTNESS.md).

A newly won level retains its winning checkpoint until campaign progress is
stored successfully. If storage fails, the result offers **Retry saving progress**;
reload can retry a retained winning checkpoint without replaying the level. Save
the pending victory before starting/loading another run. If every storage channel
fails, keep the game open and retry. See [campaign recovery and sustained play](docs/CAMPAIGN.md).

Options include audio/volume and 144p, 240p, 360p, 480p, 540p, 720p, 900p and
1080p rendering. Accessibility has a separate page with high contrast, larger
text, reduced motion, disabled combat flashes, announcement controls and three
color-vision palettes. Canvas keyboard descriptions include coordinates,
occupancy, health and height. Cheat master/effect toggles and four documented
codes are available in any level. Original procedural art/icons and system-font
fallbacks need no downloaded assets or external requests.

Record recovery in Options and Expeditions previews damaged local bests, retains
the original data in one archive, and repairs valid entries without changing saved
games. Personal-best cards can replay their stored seed using current rules. See
[record recovery](docs/RECORD-RECOVERY.md).

Use **Defense roster** to review supply demand, damaged defenses and squad timers,
filter large armies, and select a defender directly on the map while paused. See
[the roster guide](docs/INTELLIGENCE.md).

Enable **Preview before building** to inspect a tile’s cost, health and range,
then explicitly confirm the placement. Planning works while paused; confirmation
requires resuming. The preference persists, and unfinished previews are discarded
at navigation/recovery boundaries. See [build planning](docs/BUILD-PLANNING.md).

**Backup & restore** creates portable checkpoint codes from the current run or a
manual slot. Paste a code to validate and preview it, then explicitly load paused.
Codes contain one run; progression, settings, records and other slots remain local.
See [portable checkpoints](docs/PORTABLE-SAVES.md) for limits and recovery.

## Source and readiness

- `src/engine.js`: deterministic simulation, towers, Flood and terrain transactions.
- `src/campaign.js`: ten original regional generators and 100 immutable mission profiles.
- `src/navigation.js`: height-aware routes, bounded per-step search reuse and safe interrupted movement.
- `src/training.js`: copied tutorial goals derived from the current run.
- `src/inspection.js`: bounded copied tile facts and actual mission landmarks.
- `src/flood.js`: conserved Flood liquid depth, pressure, spill and legacy save migration.
- `src/water.js`: reusable buoyancy/current/collision subsystem and development test scene.
- `src/camera.js`, `src/view.js`: world/screen transforms, culling, cached overview and Canvas art.
- `src/paint.js`: bounded dirty/signature gate and final-effect clearing.
- `src/intelligence.js`: copied supply/squad reports and bounded defense roster queries.
- `src/supply.js`: bounded live Home supply figures and resource-node upgrade proposals.
- `src/debrief.js`: bounded terminal battle facts without adding save history or scores.
- `src/portable.js`: bounded checkpoint codes, checksums and validated previews.
- `src/storage.js`: IndexedDB, compact transport, ordered saves, checked empty-slot writes and read-only metadata recovery.
- `src/checkpoints.js`: bounded lazy checkpoint scheduling and lifecycle fences.
- `src/input.js`, `src/operations.js`: bounded gestures and stale-operation guards.
- `src/events.js`: bounded cosmetic effects with atomic terrain rollback.
- `src/main.js`: controls, lifecycle, menus, saves, settings, cheats and feedback.
- `src/validate.js`: the restore boundary uses the simulation's validation.
- `tests/`: deterministic gameplay, navigation, water, storage, recovery and build checks; browser flows run separately.

The game has a verified browser build and Android debug APK. Flood is the
canonical enemy name. Physical Android acceptance, TalkBack/Switch Access,
disabled-user evaluation, long-campaign balance and sustained hardware performance
remain unfinished. No ADA/WCAG/Google Play conformance claim is made. See
[the rebuild log](REBUILD_LOG.md) and [readiness register](docs/READINESS.md).

The GitLab URL redirected to sign-in and authenticated Git access was unavailable
in this executor. This checkout is staged source with a GitLab origin, **not a
clone of inspected remote contents**. No push or merge request is claimed. Once
authorized access exists, inspect the real repository and its instructions,
import the rebuild on a review branch, preserve existing files and resolve
conflicts deliberately. Never force-push over unseen work.

For an authenticated GitLab import, see [safe delivery](docs/GITLAB-DELIVERY.md).
