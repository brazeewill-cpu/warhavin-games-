# Campaign completion and sustained play — 0.4.0

The campaign rules, Flood model, tower balance and save schema are unchanged.
This increment fixes completion correctness and improves sustained simulation.

## A terminal outcome ends the step

A final hit on the Flood source wins a destroy objective immediately. Remaining
splash targets, later towers/upkeep, soldiers, Flood generation/contact and
objective work do not execute after that outcome. Work before the winning hit
keeps its established order. Subsequent ticks on a completed level do nothing.
This prevents a later contact check from overwriting a victory with a defeat.
Capture and ordinary defeat processing keep their existing behavior.

Four engine regressions reproduce lethal home contact after a final source shot,
later work after victory, remaining splash and a soldier's winning attack. All
four failed before the correction and pass afterward.

## Recoverable campaign progress

For the current merge and refresh behavior, see
[campaign history protection](CAMPAIGN-HISTORY.md). The following records the
original completion journal introduced in 0.4.0.

Winning and saving campaign progress are distinct operations. For a newly beaten
campaign/replay level, completion now performs these ordered steps:

1. Pause and show a result that says progress is being saved. Attempt a synchronous
   emergency checkpoint, preserving the previous record if the attempt fails.
2. Fence older automatic writes and store the actual winning snapshot.
3. Write the completed-level list. Only after acknowledgment does the in-memory
   completed list change and the result claim that progress is saved.
4. Clear the automatic/emergency recovery records, with the existing run guards.

If the winning checkpoint or progress write fails, the result reports unsaved
progress and offers **Retry saving progress**. Repeated activation starts one
attempt. A main-menu launch, restart or manual load cannot replace the pending
victory. Options and manual saves remain available. Once progress is durable,
normal run replacement is available even if old cleanup acknowledgment is delayed.

A winning checkpoint can be restored in the existing save format. Startup retries
the missing progress commit and shows the result without replaying the level.
If cleanup alone fails after progress is durable, the result truthfully reports
saved progress; a later recovery can repeat cleanup safely. Already completed
levels and the tutorial do not need a new campaign-progress commit.

When the winning journal write succeeds but progress fails, the winning checkpoint
survives reload. If all storage channels fail, the result may exist only in memory:
keep the game open and retry. Absolute durability across arbitrary OS termination
is not promised. Browser tests inject failures into the real IndexedDB wrapper;
no production test API or privileged native bridge was added.

## Continuous economy and soldier work

Resource upgrades still multiply one node's production by 1.2 and spend one
defeat credit. There is no gameplay node-level cap. A proposed individual or
aggregate output that exceeds finite numeric representation is rejected before
spending the credit. The resource bank saturates at `Number.MAX_VALUE` instead of
becoming Infinity and corrupting JSON saves. Floating point precision at extreme
magnitudes is inherent. Counters/income at or above 10¹² use scientific notation
so phone layouts remain readable. Three tests cover atomic rejection, aggregate
overflow and extreme production through compact save/reload.

Soldier-parent lookup now builds one temporary map per step when soldiers exist.
That lookup work is O(towers + soldiers), replacing a tower scan per soldier.
Current tower references and first-match behavior are preserved; no serialized
cache is introduced. Four tests cover lifecycle, sparse/reordered identifiers,
upgrades and sell/rebuild behavior. Pathfinding and combat have their own costs.

## Reproduce and scope

```sh
npm run validate
npm run test:android-tools
CHROMIUM_PATH=/usr/bin/chromium npm run test:input-browser
CHROMIUM_PATH=/usr/bin/chromium npm run test:browser
node scripts/benchmark-soldiers.mjs /absolute/baseline/src/engine.js
```

The portable benchmark excludes setup/cloning from timing, compares actual engine
modules and requires complete state equality at 100, 500, 1,000 and 2,000 barracks.
It records source hashes, five warmups, fifteen alternating paired samples and raw
timings. Frozen Flood/invincibility and respawning soldiers isolate parent lookup.
These Linux measurements do not establish live-combat FPS or Android latency.

Final integrated acceptance: 133 Node tests plus syntax/build, three Python SDK
archive tests, fourteen input/recovery browser scenarios and eight existing browser
scenarios pass. Android 0.4.0 debug assembly, three JVM tests and lint pass (zero
errors, three existing reviewed warnings). The APK assets/signature match the
verified source/build. Screenshots of failed progress and extreme mobile economy
were inspected. Delivery evidence retains raw failures, corrected runs and hashes.

Physical Android update retention, process-death/rotation/input, assistive
technology and sustained hardware/campaign balance acceptance remain separate
unfinished gates. No recurring automation configuration is changed.

## Campaign scouting and progression in 0.36.0

**Scout a cannon position** in the active campaign or replay briefing selects
the Sprout cannon and focuses a legal, affordable tile. Candidate tiles are
ordered by distance from home. Capture looks within 1.5 tiles of the live
neutral node. Assault looks within the cannon's starting range of the live
Flood core. The game stays paused so the player can review the tile before
resuming and building. If the site search fails, the briefing explains the
shortfall and remains open.

The engine audit won all 100 missions on the default seed and all 66 trials
across 22 levels and three seeds. It uses normal income, legal placements,
source targeting, upgrades and Nature’s pulse. Each victory round-tripped
through the checkpoint codec. Unlock calculations reached the next level
after each victory and campaign completion after level 100.

The playbook defeated all 50 default-seed assault cores in 7.1 active seconds,
with full home health. Default-seed captures took 31 to 539.7 active seconds.
This establishes a viable route through all ten regions and records how strongly
the early core attack can compress later assault difficulty. These outcomes
describe the sampled strategy and seeds.

```sh
node scripts/audit-campaign-progression.mjs --output /tmp/campaign-representative.json --require-wins
node scripts/audit-campaign-progression.mjs --levels all --seeds 73491 --output /tmp/campaign-default.json --require-wins
npm run test:expansion-browser
```

## Late assault approaches in 0.37.0

New campaign and replay assaults in Chapters 6–10 begin with additional Flood
on grass around the source. The opening increases from Chapters 6–7 to
Chapters 8–9 and again in Last Grove. It retains five, three and two cannon
positions respectively where that much clear ground exists. Last Grove still
has dry ground within Ember mortar range. The mission briefing points to
Nature’s pulse and the mortar as ways to open a crowded approach.

Starting resources and the Flood source's 1,000 HP follow the existing rules.
Capture, tutorial and expedition maps use their original opening Flood.
The added cells consume zero random draws. Restoring a checkpoint uses its
stored board, and a restart regenerates the current layout from its known seed.

The strict rush and defense-first scripts begin with 100 resources and use
ordinary income. A direct rush still won all 100 missions on the default seed.
On the three sampled Level 100 seeds, the direct rush took 9.5 active seconds,
up from 7.1. A separate early pulse strategy retained a 7.1-second route.
The results apply to the sampled openings and seeds.

The extended strict defense-first script won 37 of 39 trials. It reached its
time limit on Level 52 with seed 24681357 and lost the home on Level 100 with
seed 42. The adapted script uses a funded mortar or a pulse only when its
relevant cannon positions are unavailable. It won all 54 trials, including
those two cases in 17.5 and 16.5 seconds respectively with full home health.
The separate breach route won all 36 trials and used the source pulse in 31.

```sh
node scripts/audit-campaign-progression.mjs --strategy compare --levels 1,2,49,50,99,100 --output /tmp/assault-comparison.json
node scripts/audit-campaign-progression.mjs --strategy adapted-defense --levels 52,100 --output /tmp/assault-adapted.json --require-wins
```

## Mortar and pulse scouting in 0.38.0

The active assault briefing in campaign and replay offers two ways to scout
while paused. **Scout a mortar position** selects the Ember mortar and focuses
a clear site toward the far edge of its range, beyond the Sprout cannon's
3.05-tile reach. Sites equally far from the core are ranked by distance to home.
The mortar reaches 4.1 tiles and costs 140 resources. You can scout before you
have enough resources. When funds are short, the game reports how many more you
need. Resume play and start defending if the wave has yet to begin and you need
income. Select the tile when you are ready to build.

**Show pulse target** focuses the Flood core when there is Flood nearby. Resume
the active wave, choose **Nature’s pulse** to arm it, then select the marked
tile to cast. The pulse clears Flood within 2.2 tiles, spares the core and
recharges after 25 active seconds. **Cancel pulse targeting** is available
while armed, even while paused, and canceling leaves the pulse ready to use.

## Paused scouting in 0.39.0

Scouting a cannon or mortar site or showing the pulse target from the mission
briefing keeps the battle paused and highlights the target tile. The pause
panel below the battlefield names the target and lists its column and row.
The panel also keeps the next action and any resource shortfall in view.
Tapping the map or pressing Enter during this preview leaves the battle frozen.

Choose **Resume defense** below the map, then select the scouted building site
or arm Nature’s pulse during the active wave and select the target. If Flood
reaches a building site after resuming, scout again to find another opening.
Navigating to another tile or entering Pan view or tile inspection dismisses
the preview. Ordinary pauses still show the usual battlefield overlay.

## Scouting guidance and input in 0.40.0

Changing cheat settings or applying a cheat code refreshes an open scouting
preview. A valid building site stays marked, and its instructions reflect the
current resource shortfall. **LOWTIDE** dismisses a pulse preview when it
clears nearby Flood.

If keyboard navigation dismisses a scout during a held touch, lift your finger
and tap again to stage a plan with **Preview before building** enabled. Resume
defense before choosing **Confirm build**.

## Assault options in 0.41.0

Open **Mission briefing** during a campaign or replay assault to see whether
cannons and mortars have clear sites within range of the Flood core. The
briefing shows any resource shortfall and reports Nature’s pulse recharge in
active seconds when there is Flood around the core.

The first button recommends a funded cannon site, then a funded mortar site,
then a ready pulse with Flood in range. If those options are unavailable, it
can recommend scouting a clear mortar site while you save resources.

When none of those options is available, **Review home defenses** focuses the
home base in a read-only preview while the battle stays paused. Resume defense
before placing a tower or casting a pulse.

## Pulse recharge and restored waves in 0.42.0

Nature’s pulse is ready after 25 active seconds at both 1× and 2× speed,
including when recharge ends at a wave boundary. Pause freezes the wave clock,
resource income and pulse recharge.

Reopening an automatic checkpoint or loading a manual slot starts the battle
paused at its saved speed. If an older save contains a tiny rounding remainder
after recharge, the pulse is ready to use when you resume the active wave.

## Capture checkpoints in 0.43.0

Pause or save while holding a flag to keep the current hold time. A restored
checkpoint opens paused at its saved speed. Resume to finish the remaining
hold. After the victory is saved, **Next campaign level** opens the next
available mission.

The battlefield and debrief display whole seconds using the simulation’s
timer tolerance. A completed 30-second hold displays `0:30` in the debrief
even when the saved elapsed time has a tiny rounding remainder.

## Opening source armor in 0.90.1

New campaign and replay assaults in chapters 6 through 10 start with
temporary armor on the Flood source. It still has 1,000 HP and takes damage
during the opening. After the listed active time, attacks deal their full
damage. Preparation and pause do not advance that clock.

| Chapter | Damage absorbed | Active seconds |
| --- | ---: | ---: |
| 6 | 50% | 9 |
| 7 | 60% | 10 |
| 8 | 70% | 10 |
| 9 | 80% | 12 |
| 10 | 90% | 25 |

The atlas previews the opening rule. During play, the briefing and source
readout show the remaining time. Nature’s pulse can still clear nearby
Flood to open firing positions. Defenses can use the opening to build,
upgrade, or cut pressure while the armor lasts.

Legacy checkpoints keep their original source rules. Restarting the
mission starts a fresh map with the current campaign rules. Capture
missions, the tutorial, and expeditions use their existing openings.

The selected defense’s target preview shows how much health its primary
hit would remove under current conditions. It includes the source’s armor
and remaining time when the source is the target. A mortar’s other splash
hits or a Storm coil’s later jumps can deal different damage.
