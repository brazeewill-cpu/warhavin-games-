# Flood liquid and elevation

The Flood now has independent liquid volume on the existing orthogonal 2D map.
Tile elevation is the floor. A wet tile's surface/head is its elevation plus
`flood.depths[tileIndex]`. The sparse depth table and fixed-step remainder are
ordinary JSON metadata, preserved by the existing compact save transport. No
tile count, terrain-edit price, source health, resource node or soldier health
rule changes. Negative elevation works without clamping.

The source's existing generated expansion points feed both its existing budget
and its liquid source; this is one production stream, not an extra currency or
second charge. Each newly occupied cell still costs exactly 500 points. It also
receives up to 10 depth units transferred from a qualifying wet neighbor. Its
health is initialized using the existing wave/difficulty rule, independently
of that transferred volume. Defeating a cell removes its remaining Flood liquid.

The expansion reserve saturates at the largest safely representable integer
during an active update from a living source. At that bound it can still
record each 500-point payment exactly. Finite older reserves load at their
saved values and reach the bound on the next active, unfrozen source update
if necessary. Ordinary campaign balances use the existing fractional income.

## Reading a defeated source

At zero HP, the source stops generating points and supplying water.
A saved balance can remain. The growth clock keeps its 15-second schedule.
The panel hides inactive pressure and explains why expansion has stopped.
A capture still requires a defender at the flag. Existing Flood can still
contest the ring, flow and cause damage.

Only a live survival run can bring the source back. The map marker, detail
panel, expedition header and tile description use the same remaining time.
An enabled Freeze Flood cheat holds the return. The first unfrozen step
after the timer expires restores 1,000 HP. Active pressure becomes visible
again. Completed and retired runs show no future return.

The Freeze Flood setting can change while the game is paused. Inspection
updates the selected source even if the battle clock has not advanced.
The [expedition browser test](../scripts/expeditions-browser.cjs) checks
both the tile summary and the accessible map label while toggling the
master switch and the individual setting.

The [source report tests](../tests/flood-report.test.mjs) check the display
before and after recovery. The [renderer test](../tests/placement-render.test.mjs)
advances 60 frames at 1/60 second. Rounding must show 19 seconds at that
boundary even when the internal value is just above 19. The display rounds
without changing the saved timer.

## Liquid transfer

Liquid exchanges volume between already occupied cardinal neighbors using a
bounded head-gradient relaxation. Each pair transfer cannot exceed available
depth or equalization volume. Closed-grid transfers conserve volume and remain
nonnegative. The source adds volume; combat removes it. The solver is a light
gameplay liquid-head model, not a full free-surface/Navier–Stokes simulation.

**Provisional tunable balance:** initially occupied cells contain 100 depth
units. Each 500 generated points produces 200 depth units at the source; new
cells transfer at most 10 units; flow relaxation rate is 4/second. These values
are explicit in `FLOOD_WATER`, not inferred from HP. Long campaign balance and
Android hardware measurements remain required before release.

A healthy grass neighbor is eligible only when the neighboring liquid surface
strictly exceeds its elevation. Equal-height water does not overtop a tile.
The home's +100 initial elevation therefore provides real initial protection;
continued impounded source production can eventually overtop it. Home, wall,
tower and soldier damage also require liquid to reach the victim's ground.
Powered barriers retain their existing path blocking/500-HP/upkeep behavior;
Frost still suppresses propagation from chilled cells. Freeze Flood suppresses
liquid pumping, transfer, expansion and incoming damage together.

Player terrain edits retain existing liquid volume while changing its head;
the next flow step redistributes it. A lowered basin can accept Flood earlier,
while a raised edge can divert/delay it. Editing does not create or delete water.
Water/rock terrain remain impassable to the Flood under established rules.

Flow advances at 1/30-second steps. `waterRemainder` retains fractional time and
associated generated points across frames and save/load. Paused game time does
not call the simulation. Missing liquid metadata in legacy saves migrates each
occupied tile to the initial 100-unit depth. Malformed depth/remainder metadata
is rejected at the game restore boundary. A present map's missing entry denotes
an occupied but currently dry cell; it does not generate water from its HP.

The expansion frontier is collected once per funded burst. After each seed,
only edges around the new cell and donor are refreshed. Sorted row-major choices
and the existing seeded RNG calls remain intact; terrain/head eligibility is
the intentional new gameplay condition. No whole-world scan occurs per seed.

`src/flood.js` exposes read-only depth/surface/contact helpers for accessible
inspection as well as source/flow/seed functions. `tests/flood.test.mjs` checks
volume, partial spill, negative heights, initial protection/overtopping,
fixed-step subdivision, freeze/Frost, source defeat, compact old/new saves and
actual 500-point expansion integration. Device behavior is not established by
these Node tests.
