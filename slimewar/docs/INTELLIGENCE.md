# Defense roster and supply report — 0.7.0

Open **Defense roster** from Commands or the main menu. The menu pauses an active
battle. Its snapshot shows defenses, damage, last-reported supply, alive/waiting
soldiers, resource income, fixed upkeep and the next Flood escalation. Use
**Refresh roster** to capture a new report; the report never advances simulation.

Fixed upkeep is ten resources per active second for every living root barrier
and twelve for every living signal spire. Net income before repairs assumes all
of them are supplied. Menders, building, upgrades, charges and terrain edits have
additional variable costs. Anti-Flood wards have no ongoing upkeep. Supply flags
show the last update or initial construction status; they are not a guarantee of
future funding. Imported aggregate income above the numeric limit is shown as an
explicit lower bound in the report without changing simulation or the bank.

Filter by defense type, damage, supply outage or barracks; sort by position,
health fraction or defense name. Search names, types, #IDs or one-based coordinates
such as `12,8`, `column 12` or `row 8`. A search is limited to 64 characters. At
most 64 defender rows are displayed per page. Filters, search and paging coalesce
into one latest render per animation frame; controls retain identity and focus.
This bounds DOM and input work without limiting the playable army.

Barracks rows show alive, deploying and respawning soldiers with the next timer
for each waiting group, plus the rally point or patrol status. All five soldiers
retain their existing 100 HP, five-second initial intervals and individual
100-second respawn rules. The roster does not alter any timer or order.

**Inspect on map** selects and focuses that defender, then closes the report while
leaving the game paused. Resume to issue upgrades, recycling or tactical orders.
It does not move units, spend resources, change targeting or resume combat.
Detached controls, obsolete menus and filters queued before navigation cannot
select a defender in a newer run. Reporting is an O(defenses + soldiers) copied
snapshot; only one current snapshot is retained per roster page.

## Timer corruption protection

A malformed saved growth clock could previously request billions of catch-up
iterations; certain finite values could prevent addition/subtraction from making
progress, causing a loop to run forever. Wave clocks had the same problem.

Restore now rejects unsafe clock/counter ranges, nonprogressing schedules and
more than one supported tick (3,600 active seconds) of imported clock backlog.
Direct ticking checks the same constraints before changing the state and throws
`InvalidGameStateError` so the existing checkpoint protection can pause safely.
Normal saves have at most a substep of backlog. Modest older/accelerated records
remain supported. Original iterative growth arithmetic, fifteen-second escalation,
twenty-five-second wave clock and 3,600-second tick cap are unchanged; genuine
0.4/0.5 fingerprint checks retain their existing results.

This protects specific timer loops, not arbitrary malformed game state. An
invalid automatic record is left untouched during startup; valid manual saves
can still be loaded. Original record recovery archives, all ten slots, existing
campaign/expedition rules and schema-1 save transport remain in force.

## Verification

```sh
npm run validate
npm run test:intelligence-browser
```

Focused tests cover copied reports, income/demand semantics, five-soldier groups,
20,000-row filtering/paging, input normalization and numeric limits. Timer tests
use a child-process timeout regression, unchanged-state rejection, valid long
endless clocks, bounded catch-up and original-engine fingerprints. Browser
acceptance exercises actual IndexedDB, mobile menus, rapid inputs, stale controls,
corrupt timer recovery and offline bundles. Delivery reports list executed
counts and sizes. These checks do not establish physical Android performance,
long-session balance or assistive-technology acceptance.
