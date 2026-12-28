# Guided tutorial practice

Tutorial runs now include an optional **Learn by playing** panel. Enter Tutorial
from the main menu, read the reference, then choose **Start practice**. The badge
identifies the run as `TUTORIAL · PRACTICE`. Campaign, replay and expedition runs
do not display the panel; tutorial victories do not unlock campaign levels.

The lesson selector and **Next lesson** allow any order. **Hide guidance** closes
the panel. **Full tutorial guide** opens the reference that covers the mission,
economy, defenses, Nature’s pulse, tactical orders, campaign atlas, Flood pressure,
saves and expeditions.

## Five core goals

| Lesson | What the checkpoint establishes |
| --- | --- |
| Build a living defense | At least one defense currently has positive HP. Recycling or losing it removes this check. |
| Start the defense | The phase is a wave, or its wave/elapsed counters show that defense started. |
| Observe five active seconds | At least five seconds have elapsed in this run. The detail reports actual node count and gross income; upkeep can reduce retained points. |
| Position a friendly at the objective | Any living defense or alive soldier is within 1.5 tiles of the actual neutral flag. Friendly presence and uncontested holding are separate checks. |
| Win the practice objective | The checkpoint is won. A recorded capture/source reason is explained; an unspecified reason does not establish which actions occurred. |

These are observations, not an action-history checklist or a new victory gate.
The panel recommends an available lesson but does not force progression. A won
checkpoint does not invent earlier construction, five elapsed seconds or friendly
presence. Ended runs retain supported observations and direct incomplete actions
to reference/restart guidance.

The home remains at 1,000 maximum HP. Its initial ten nodes each produce ten
points per active second; ten Flood defeats earn one node/upgrade credit. Fresh
level 1 uses the existing 30-second continuous hold, increasing by five seconds
per level. Losing friendly presence or a contested flag resets holding on the
next active simulation check. Pauses and blocking menus freeze these timers.
Contested status describes the last active engine check; guidance does not scan
or independently simulate the Flood while paused.

## Navigation and input

The lesson action selects existing controls or focuses the real map position.
Build guidance selects a Sprout cannon and quotes at most 80 nearby cells for a
clear tile. It spends nothing and does not build automatically. Normal placement
still checks the current map and the 70-point starting cost. If paused, resume
before building. Start guidance focuses the start control, or Pause/Resume when
appropriate. Supplies opens the home panel; objective navigation focuses the
actual neutral node or Flood source. Navigation can be used while paused.

Focus requests retain only the latest pending request and flush once per frame.
The flush rechecks run epoch, selected lesson, panel visibility, menu state and
fault state. Run adoption, lesson changes, hiding, menu entry and lifecycle
suspension cancel obsolete requests. The focus button also uses the existing
press-intent guard with lesson and visibility included. Native keyboard controls
remain available. Explicit lesson feedback uses the existing announcement setting.

Changes in lesson copy or visibility can move the Canvas. The UI records those
layout changes and refreshes bounds after rendering, so hover and wheel anchors
use the new position without requiring a scroll or resize.

## Optional construction

The lesson selector groups three extra lessons under **Optional construction**.
The summary and recommendation use the five core goals.

| Lesson | How to complete it |
| --- | --- |
| Craft a Foundry charge | Build a Barrier foundry for 180 points. Use **Craft 1** to store a charge for 50 points. The lesson recognizes a stored charge or a living ward. |
| Deploy a prepaid ward | Choose **Deploy charge** at a stocked Foundry, then aim at a tile to preview the 500-HP ward. With **Preview before building** enabled, choose a tile and use **Confirm deployment**. With planning off, release a touch on eligible ground or press Enter at the cursor to deploy. A ward requires no ongoing upkeep. The lesson recognizes a living ward. |
| Review and apply a terrain edit | Build Terrain works for 180 points. Choose **Select tiles**, select one tile, set +10, and review. Confirm when the reserve covers the 30-point example. The lesson recognizes a committed edit on a living Terrain works. |

Focus can find a nearby building site or open a living defense’s controls.
The ward preview shows current stock and explains blocked tiles. Rotating
the phone keeps a visible target in view without using a charge. On touch,
hold on a tile to inspect it before releasing. Choose **Deploy charge** again
to stop aiming.
With planning enabled, **Cancel preview** discards the staged tile and keeps
the Foundry ready to aim. A paused battle lets you review the staged tile.
After resuming, confirmation checks the tile and stock before using one charge.
If a tower or ward draft is blocked, a diamond marks a suggested legal tile
within two steps. If the Flood reaches it, the diamond moves to the next legal
tile. If there is no replacement, the build preview explains why the diamond
disappeared. The notice clears when another site opens or you change the draft.
**Focus nearby tile** brings the suggestion into view during defense or pause
and keeps the current draft. **Focus staged tile** returns to the original
tile, including when there is no nearby suggestion.
**Use nearby tile** stages the alternative.
Review the new draft, then confirm to place the defense.
Root barrier and Signal spire previews show the purchase price and the
recurring upkeep per active second. They compare the current full-supply
balance with the balance after construction, before any variable repairs.
Upkeep starts after construction when defense is active.
When forecast demand exceeds income, the preview shows the shortfall per
active second. **Review home supply** keeps the draft while you inspect
production or use available credits to improve it. Home base shows the
draft's forecast alongside live supply and updates it when production changes.
**Return to draft** opens the placement preview with that updated balance.
Terrain focus follows the current selection or open review. Paused and unavailable
controls stay disabled, and focus opens the defense details for reading. Use the
regular controls to place defenses, spend resources or confirm edits.

## Optional Barracks

| Lesson | How to complete it |
| --- | --- |
| Set a Barracks rally point | Build a Grove barracks for 160 points. Use **Show defense controls** to open the coordinate fields. Review the route to reachable grass within four tiles, then press **Set rally point**. **Clear rally point** returns the squad to patrol and clears the lesson check. |
| Upgrade a Barracks | Review the price and projected base attack interval, then choose **Upgrade**. The first upgrade costs 168 points and shortens the interval from 1.20 to 1.00 seconds. The lesson recognizes a living Barracks at levels 2 through 11. |

With no rally in place, focus can suggest adjacent grass using the soldier
movement rule. It fills the draft when the fields still show the Barracks
coordinates and preserves a custom draft. **Focus route on map** frames the
proposed destination while defending or paused. Reachable routes show the
steps from the Barracks and blocked destinations show an × and a reason.
During active play, choose **Pick rally on map** to draft a destination by
tapping or using the arrow keys and Enter. A tap or Enter at overview zoom
first centers the tile. **Review rally draft** returns you to the coordinate
fields. Escape or pressing **Pick rally on map** again ends picking and keeps
the draft. The order takes effect when you choose **Set rally point**. The five
soldiers retain a 100-HP maximum and their independent respawn timers through
upgrades. The five core goals drive the practice summary.

## Optional targeting

Use **Set an attack tower priority** to open the normal selector on a living
Sprout cannon, Frost beacon, Ember mortar or Storm coil. Focus can find a
nearby cannon site before you build one. Each priority chooses among targets
within that tower’s range.

| Priority | What it aims at |
| --- | --- |
| Nearest the home | The threat closest to the home base. |
| Strongest Flood | The target with the most remaining health. |
| Weakest Flood | The target with the least remaining health. |
| Flood source first | The Flood core when it is in range, with **Nearest the home** as the fallback. |

Equal-health targets are ranked toward the home. A current custom order on
a living attack tower completes the lesson. Returning every tower to **Nearest
the home** reopens the check, including after loading a saved practice run.

## Optional pulse

**Cast Nature’s pulse** points to **Start defending** in preparation. During
active defense, **Find a Flood patch** can focus a Flood tile near the
source, objective, or home, excluding the core tile. If those areas are clear, use **Overview** to
find another patch. Select **Nature’s pulse** and then tap the tile to cast.
The pulse clears Flood within 2.2 tiles. Attack towers can damage the core.

While aiming, the map shades the affected area and outlines the Flood tiles
the pulse would hit. An empty preview warns that casting still starts the
25-second recharge. After a manual cast, the message reports how many tiles
cleared, including any difference between hits and clears.
Move the mouse or use the arrow keys to preview another tile. On touch, hold
on a tile to see the preview before releasing. A normal tap or **Enter** casts
through the usual controls. The live caption stays below the map while
manual targeting is active. On short screens the map makes room for the
caption. Cancel targeting to put the pulse away.

The lesson displays the 25-active-second recharge from the saved battle.
Pausing or opening a blocking menu freezes the timer. A positive cooldown
shows the current cast observation. Once the timer reaches zero, the lesson
is ready again. Lesson focus can show the patch while paused or bring the
pulse control into view during recharge.

## Saves and compatibility

`src/training.js` derives a fresh, copied report in
O(defenses + soldiers + resource nodes), without reading map tiles or mutating
state. It adds no engine rule, save field, resource grant or stored lesson history.
Manual saves, automatic resume and portable tutorial checkpoints reconstruct the
checks from the same gameplay state. Selected lesson and panel visibility are
transient UI choices and reset when a run is adopted or the page reloads.

Older capture checkpoints use their stored hold requirement and actual flag.
Valid older tutorial checkpoints with a source objective and no neutral node
explain that source objective instead of inventing a flag. Their occupation check
is unavailable; their actual victory condition remains unchanged.

## Verification scope

Targeted report tests cover live and restored tutorial states, actual income and
presence, capture rules, copied reports, and optional construction observations.
The report derives its data from saved defenses and battle fields in one pass
over defenses, without reading tiles or transient effects.

```sh
node tests/training.test.mjs
npm run validate
npm run test:training-browser
```

The browser harness covers mobile entry and real construction, income and pause,
keyboard navigation, layout-aware hover and zoom, capture outcomes, manual saves,
legacy source tutorials, rapid controls and bundled offline guidance. The optional
construction case uses touch and IndexedDB to verify seven focus operations,
ordinary purchases, one terrain commit and lesson recovery after reload.
The Barracks case checks a reachable suggestion and preserved user draft, a
confirmed rally, one upgrade, and recovery of both observations after reload.
The targeting case uses ordinary selector changes, restores a saved order,
and reopens the lesson when the player returns to the default priority.
