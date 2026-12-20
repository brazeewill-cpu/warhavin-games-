# Battlefield inspection and landmark navigation — 0.11.0

**Inspect tiles** adds a visible tile report for touch and keyboard play. Turn it
on with the button or press **I** while the map has focus. Tap a tile, move the
cursor with the arrow keys, or press Enter to read it. The details appear below
the map. Inspection also works while paused: the pause overlay allows map input
in this mode, while simulation timers remain frozen.

Entering inspection clears construction, terrain-review and deployment selections.
Taps and Enter read the map without building or spending resources. Choosing a
defense returns to normal construction. Pan view switches out of inspection and
supports dragging; inspection supports tile taps. Turning inspection off leaves
construction unselected until the player chooses a defense. Inspection does not
pause a running battle automatically.

## Facts in a tile report

The report contains copied facts from the current run:

- One-based column/row, terrain and elevation.
- Home, neutral-node or Flood-source identity at the actual saved position.
  Home/source health is separate from Flood health on the same tile.
- Flood health, maximum health, liquid depth and wet surface height. Dry or
  negligible-depth surfaces retain the water model's `null` surface value.
- The first defense at that tile: name, ID, level, health and known supply state.
  Supply describes the stored update, not a promise of future funding.
- Aggregate living and injured soldiers at their rounded map positions, matching
  existing tile selection. Injury uses the established fixed 100-HP rule.
- Capture progress/contest flags or destroy/survival instructions when the tile
  is the actual objective position.
- Four directional soldier-path rows, including explicit map-edge rows.

Path results come from `soldierEdge()` and retain its grass, height-step and
boundary reasons. Counts include only neighbors inside the map. An open path
means terrain access; it does not promise safety from Flood damage or nearby
combat. Inspection neither changes route choices nor adds a movement rule.
Capture/contest flags describe the last active engine check. Reading while paused
does not resimulate the flag or advance its hold timer.

## Inspect the capture zone

On an active capture mission, open **Mission briefing**. The game pauses.
Each button in **Capture zone** corresponds to one tile in the flag ring.
The center is the neutral flag. The ring includes all eight neighbors.
At a map edge, a missing neighbor leaves a blank space in its direction.
Level previews, survival missions and attacks on the Flood source omit the map.

The briefing uses the current board, so a placement, sale or clearing pulse
since the last simulation check appears immediately. A living defense or
soldier within 1.5 tiles qualifies. Every Flood tile in that radius contests
the flag, including the flag itself. The map counts soldiers by their exact
moving positions. A tile report groups soldiers by the tile they appear on.

The timer counts active seconds. **Ready** means the requirements are met
before the first increment. **Holding** means time is accruing. At the next
active check, **Contested** or **Unoccupied** resets the timer if the
condition persists. The current hold time remains visible until that check.

Tap a button or activate it with Enter or Space to focus the corresponding
tile in inspection mode. The first target stays selected while the pointer
moves. Another tap or an arrow key changes the target. The battle stays
paused, and selecting a tile spends nothing. Choosing a defense exits
inspection as usual. Closing the briefing without choosing a tile preserves
the current selection.

## Restoring the keyboard cursor to view

The Home key and the Overview button stop camera following and cancel
landmark or tutorial jumps still waiting for the next frame. After moving or
zooming the map, Enter checks whether the cursor tile's center is visible in
detail view. If it is outside the viewport or the map is in overview, the
first press brings the tile into focus. Release and press Enter again to act.
Holding Enter cannot confirm the action.

## Home, Objective and Flood-source shortcuts

Three permanent navigation buttons focus the actual current landmarks. Home and
Flood source use the run's stored nodes. Objective uses its neutral flag for
capture, Flood source for destroy, and home for survival. Legacy and custom maps
retain their own positions. A missing or invalid target remains unavailable and
its button is disabled; no catalog position is substituted.

Navigation changes the camera/cursor, clears an uncommitted build preview and
focuses the map. It does not spend resources, build, move units or resume a paused
battle. It preserves the inspection mode currently selected.

## Input work and accessible descriptions

Only the latest pending landmark request is retained and it flushes once per
frame. Run/menu/lifecycle transitions, explicit tile focus and inspection-mode changes
cancel obsolete requests. Press-intent guards include the view generation,
rejecting holds across those guarded transitions. Landmark and tutorial navigation
cancel each other's older pending requests.

Cursor changes coalesce into one report refresh per visible frame. During active
inspection, changing world facts refresh through the existing 200 ms HUD cadence;
explicit cursor/action updates can refresh sooner. An unchanged paused view does
not continuously rebuild its report. The runtime diagnostics return copied reports
and counters, without exposing mutable game state.

Canvas accessible text refreshes after cursor changes from arrows, pointer hover,
coordinate jumps, roster focus, tutorial focus and landmark navigation. Action
hints also reflect Inspect, Pan and ordinary selection modes even if the cursor
has not moved. Explicit navigation announcements use the existing announcement
preference; pointer movement does not continuously announce every tile.

## Cursor reset and save compatibility

Version 0.10.0 could retain a distant cursor across run adoption. A real Chromium
baseline navigated to zero-based `(199, 99)`, restarted level 1 with home at
`(5, 8)`, then pressed Enter. The old cursor survived and an offscreen cannon
spent 70 points. The retained baseline JSON records that reproduction.

Run configuration now clears the old cursor, inspection mode and report. An unset
cursor describes the new home and Enter uses that normal safe fallback. New runs,
restarts and manual-load adoption cannot reuse the previous map's tile. No
simulation rule, save field or schema was added. Inspection mode, cursor and
pending navigation are transient UI state; saved battles and portable checkpoints
continue using their existing gameplay data.

## Verification and reproduction

All 18 report tests and the full 336-check Node suite passed during integration.
The interior 20,000-tile fixture performs nine indexed grid reads and no map scan;
landmark lookup performs zero grid reads. The 10,000-unit fixture aggregates counts
into four path rows and a report serialized below 2,500 JSON bytes. Report size
in that fixture does not grow into a unit list. Capturing a report takes
O(defenses + soldiers) work, with fixed neighboring grid access.

```sh
npm run validate
npm run test:inspection-browser
```

The current suite adds two cases to the original eight. One moves the cursor
offscreen in five directions, checks held Enter and confirms a single purchase
in the saved battle. The other queues a landmark or practice jump immediately
before the Home key or Overview button and checks the camera and input focus
after the next frame. A later landmark command must still work.

The original eight browser scenarios cover cursor reset, paused touch/keyboard reads,
exact tile facts, regional/legacy/survival landmarks, rapid and stale input,
existing construction/Pan/terrain behavior, active/manual-save recovery and offline
assets. All eight passed with the final Pan action-hint checks, alongside all
81 existing browser scenarios. Android assembly, three JVM checks and asset/signature
audit also passed. Physical-device and assistive-technology acceptance remain
NOT RUN. The delivery retains actual logs, before/after JSON and the inspected
mobile screenshot.

To reproduce only the old cursor behavior, keep a trusted complete 0.10.0 checkout
available and run the current harness against it:

```sh
BASELINE_CURSOR=1 SLIMEWAR_ROOT=/path/to/slimewar-0.10.0 node scripts/inspection-browser.cjs
```

That mode measures the old defect and writes `baseline.json`; its PASS result
means the specified defect was reproduced, not that the old behavior is correct.

## Reclaiming a contested flag

The campaign and replay briefing checks the current ring even when the
Flood source is gone. The live report determines which actions to offer.

- **Aim pulse at flag** appears during active waves with a charged pulse
  and removable Flood in the ring. A warm-up or cooldown message explains
  when the ability will be available. The source itself resists the pulse.
  Aiming clears any previous tool and focuses the flag while paused. Resume
  and tap the flag or press Enter on it. Off-target activation preserves
  the charge. Casting checks the ring again. Cancel to restore free aiming
  with the ordinary Nature’s pulse button.
- **Scout a cannon position** checks the nine ring tiles in order of
  distance from home. Occupied, flooded and obstructed sites are excluded.
  If the only issue is cost, the briefing shows the shortfall. The action
  confirms the site is still current before it moves the camera. Resume
  and select the marked tile to build. Planning mode requires confirmation
  in Orders. Both paths recheck the live balance and tile before purchase.

The guidance uses the same pulse area, placement quotes and capture zone
as the battle. It makes no reservation or change to a timer. The choice of
target is temporary. Loading a saved battle reconstructs the available
actions from the current map. Tutorial and expedition briefings keep their
existing inspection and loadout rules.

Run `node tests/flag-recovery.test.mjs` to replay the flooded level 83
save and `npm run test:inspection-browser` to exercise the controls.
