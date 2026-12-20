# Live Home supply and resource quotes — 0.12.0

The **Home base** tab shows current production, required upkeep, reserve points and a
preview of the selected resource node's next upgrade. Opening Home base leaves an
active battle running. Pause remains available while reading or planning.

## Reading the supply panel

| Figure | Meaning |
| --- | --- |
| Gross output | Sum of all resource-node outputs per active second. The initial ten nodes produce 100 points per active second. |
| Fixed upkeep | Required demand for every living Root barrier at 10 points and Signal spire at 12 points per active second. |
| Full-supply balance | Gross output minus all fixed upkeep, before variable Mender repairs. |
| Reserve | The run's current whole-point balance for purchases. |

The HUD, Home reserve and debrief use the same whole-point boundary as
construction, upgrades, foundry charges and terrain edits. A tiny rounding
remainder below a whole point counts at that boundary. Continuous upkeep and
repairs use the fractional balance recorded in the checkpoint. They require a
price that reduces the stored reserve, with normal fractional rounding. A
barrier or spire shows as unsupplied if its upkeep is too small to change an
exceptionally large balance. The checkpoint can still be loaded.

Point-priced construction, tower upgrades, Foundry batches and terrain edits
also check that the reserve can represent their listed debit. At unusually
large reserves, an inexact price shows a precision message and leaves the
battle unchanged. Prices that still debit exactly remain available. Existing
checkpoints retain their saved reserve and the ordinary near-price tolerance.

Dead defenses contribute no upkeep. Prepaid foundry wards have no ongoing
upkeep. A depleted barrier or ward also stops blocking Flood expansion when a
recovered battle advances. Mender stations spend an additional 0.4 points per HP
actually restored. A repair that fails to produce its intended gain within the
engine's rounding tolerance leaves the reserve and pulse slots available for
other targets. Repair spending is excluded from the fixed figures. Three living
barriers and two living spires require 54 points per active second, leaving 46
from the initial 100-point production.

The balance assumes every fixed consumer is supplied, including defenses marked
unsupplied. It is not the exact realized change in reserve: repairs,
construction, unpowered defenses and numeric limits can affect actual spending.
There is no reserve-depletion prediction. Rates apply during active defense;
pausing, blocking menus and page suspension stop simulation timers.

Supply flags describe initial construction or the last active engine update.
Only a stored boolean `false` counts as an outage; missing or nonboolean legacy
flags remain explicitly unknown. Reading a paused checkpoint does not rerun
supply. Build, paused, active and ended runs receive appropriate guidance; an
ended mission does not ask the player to resume it.

With **Unlimited resources** enabled, point spending is disabled. Displayed
production and full-supply demand still describe the network, and node upgrades
still require earned credits. A negative balance has a signed number and dashed
border, so its meaning does not depend on color alone. Continuously refreshed
figures do not generate continuous screen-reader announcements.

## Selected-node upgrade preview

`quoteResourceNodeUpgrade(state, id)` in `src/engine.js` is the pure proposal used
by both the Home preview and the upgrade action. It copies the selected node's
current output, its exact next output (`output × 1.2`), current total production,
proposed total production and the cost of exactly **one upgrade credit**. A
zero-credit run can still preview 10 → 12 and total production 100 → 102 without
claiming affordability. Ten Flood defeats earn one credit under the existing
economy; adding a node is the existing alternative use of that credit.

The quote never consumes credits or changes a node. `upgradeResourceNode()`
checks the current state again when invoked, so an earlier displayed quote
cannot spend a credit already used elsewhere. Paused controls remain disabled
while their preview stays readable. Native button-intent guards reject a held
key when the selected node changes.

Stage a Root barrier or Signal spire and choose **Review home supply** to
compare node upgrades against that draft. The selected node quote shows the
draft's projected balance before and after its next upgrade. Both figures
include the planned defense's fixed upkeep and exclude variable repairs.
The quote also shows the draft balance if the same credit adds a fresh node
producing 10 points per active second. Select a different node to compare
gains, including while paused or waiting for a credit. Each live purchase
spends one earned credit, and the draft remains available to confirm at its
normal construction price.

Unavailable or unrepresentable proposal numbers are `null`, keeping the quote
JSON-safe. The action keeps the credit if the selected node lacks a next
positive safe-integer level or if the next output or total would overflow.
Previously saved runs still load. An unsupported level has an unavailable
upgrade forecast. Invalid credit counters retain their existing diagnostic
precedence.

An imported valid run can already have finite individual outputs whose sum
overflows. The supply report presents `Number.MAX_VALUE` as an **At least** lower
bound, with explicit capped metadata; it does not rewrite the run's node values.
An exact finite maximum remains distinct from an overflowing sum. Unsupported
nonfinite values produce an unavailable figure instead of a positive forecast.

## Foundry and Terrain Works purchases

The Foundry inspector offers batches of one and ten charges for 50 and 500
points. Each batch shows its current shortfall or available storage when it
cannot be crafted. The quote and craft action check the live reserve and the
100-charge limit. A completed batch can fund 500-HP prepaid wards.

Terrain Works previews valid height changes as soon as you select the tiles
and choose **Review edit**. The review shows the total price and stays open
if upkeep reduces the reserve. **Confirm edit** becomes available again when
the reserve covers that price. Confirmation checks the current revision,
heights and balance before applying one atomic edit. A shortfall leaves the
review open even when it occurs between HUD updates.

Both panels use the same whole-point boundary as the HUD. Reviews and quotes
are temporary interface state. Manual saves and automatic checkpoints keep the
funds, stored charges and terrain edits that have already been applied.

## Tower upgrades

Select a defense to see the resource price and maximum health at its next
level. Attack towers and Barracks also show their base attack interval
before signal boosts. The Barracks gains structure health when upgraded.
Its five soldiers retain a 100-HP maximum and their own deployment and respawn timers.

The inspector shows the exact shortfall and refreshes the next tier as soon
as a purchase completes. A paused quote stays readable and upgrading requires
resuming the battle. `quoteTowerUpgrade(state, id)` and the purchase use the
same price and projected stats. Only living defenses can be upgraded.

## Bounded capture work and compatibility

`createSupplyReport()` in `src/supply.js` copies aggregate facts and one selected
node in O(defenses + resource nodes), without accessing map tiles or soldiers.
The 10,000-node/10,000-defense fixture produces a report smaller than 2,000 JSON
characters. Returned node and quote objects do not expose mutable game state.

Home captures through the existing 200 ms active HUD cadence; explicit actions
can refresh sooner, coalesced by the frame loop. A hidden Home panel performs
zero supply captures. An unchanged paused panel performs zero recurring
captures. `getRuntimeStats().supply` exposes copied diagnostics and capture
counts; adopting another run invalidates the previous snapshot.

Denied upgrade actions check phase and credit availability before traversing
nodes. For each tested build/wave zero-credit and won/lost one-credit state,
1,000 denied calls with 10,000 nodes perform zero indexed node reads and leave
the battle unchanged. This measures rejected action work. An explicit public
zero-credit quote still visits nodes to compute the complete preview.

No supply report, counter or quote is added to saves. Existing manual slots,
automatic recovery, game rules and legacy checkpoint validation remain intact.

## Related verified corrections

- Recycling retains the existing 60% refund. Valid finite bank-plus-refund
  overflow now saturates at `Number.MAX_VALUE`, preserving checkpoint validity
  and save round trips. Invalid direct bank/spending totals reject before
  removing a defense, its soldiers or changing events.
- Campaign access uses completed missions and the first unfinished mission.
  A valid tutorial checkpoint at level 71 cannot unlock campaign level 71 in
  the atlas. Loaded campaign/replay runs retain access to their current mission;
  completed levels remain replayable. Practice checkpoints and progress are
  neither rewritten nor invalidated.

The refund reproduction compares the previous engine with this engine under
Node. The campaign reproduction runs the old helper through Node's VM against
baseline commit `3df70ebf53e90234bb8961e979bdd70d8a1b9021`. These are source-level
before/after reproductions, not browser or device baselines.

## Verification

```sh
npm run validate
CHROMIUM_PATH=/usr/bin/chromium npm run test:supply-browser
```

The recorded validation run passes 383 Node tests, including 47 additions:
20 recycling/upgrade tests, 16 supply-report tests and 11 campaign-access tests.
It also checks JavaScript syntax and builds the static application. The supply
browser harness requires the optional Playwright/Chromium setup described in
the README and defines eight integration scenarios covering mobile layout,
active/pause behavior, upgrades, rapid input, campaign access, saves and offline
recovery. All eight scenarios passed, along with the 89 existing browser cases.
Android assembly, three JVM policy checks and asset/signature audit also passed.
Physical-device, assistive-technology and long-session acceptance remain NOT RUN.
The delivery handoff retains actual logs, reproduction proofs and the inspected
mobile screenshot.
