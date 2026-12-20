# Optional build planning — 0.8.0

Enable **Preview before building** in Commands. Choose a constructible defense,
then tap a tile or press Enter on the map. One latest proposal shows its name,
one-based coordinates, resource cost, starting health and radius. A static ghost,
dashed target and ✓ PLAN / × BLOCKED label identify the tile; overview uses a
compact marker. Text and glyphs supplement color, including color-vision palettes.

Planning spends nothing, reserves no tile and changes no gameplay timers. It can
be used while paused. **Confirm build** requires resuming and checks the current
tile, supplies, expedition loadout and safe identifier capacity again. Flood,
occupancy or resources can change after a preview. A blocked/unaffordable proposal
explains why and cannot confirm. A successful confirmation consumes the proposal;
rapid repeated confirmations cannot build more than once.

Barracks radius is the four-tile patrol limit; terrain can still block soldier
routes. Menders show repair reach, spires signal reach and combat towers attack
reach. Foundry, terrain works and barriers have no attack circle. Wards remain a
foundry-charge deployment and do not become directly constructible.

Choose another tile to replace the proposal, or use **Cancel preview**. Selecting
another defense, switching modes, opening a menu, backgrounding, loading or starting
a run clears it. Manual pause preserves the read-only proposal but disables
confirmation. A held pointer or Space confirmation begun for one proposal cannot commit a
later proposal. Repeated held activation keys do not issue extra paid actions. The preference persists on the device; pending proposals are UI state
and are never written into manual, automatic or emergency game saves.

The feature starts off for existing and new settings, preserving immediate
single-tap construction. Turn it off at any time to return to that behavior.
Preview rendering remains static under reduced motion or disabled combat flashes.
The panel updates through existing coalesced UI work; there is no input history
or per-event queue. Renderer statistics expose only a copied visibility counter.

## Identifier integrity

Old validation accepted finite but fractional/nonfresh allocation counters and
reused identities. A normal build could then spend resources and create an
unsavable tower; duplicate barracks IDs could merge squads so recycling one removed
both squads. Restore now requires unique positive safe integer IDs and fresh
positive safe counters for towers, soldiers and resource nodes.

Construction, all five barracks soldier IDs, charged ward deployment and extra
resource nodes reserve capacity before changing money, inventory, credits or
events. Representable exhausted counters remain loadable; further allocation is
refused safely. Sparse ID histories and partial older squads remain supported.
This does not impose new soldier-count or parent-reference schema requirements.
The same pure quote function supplies UI reports and actual construction checks.
Quote evaluation never spends or marks a cheat-assisted run; actual construction
retains the existing cheat and scoring semantics.

## Verification

```sh
npm run validate
npm run test:planning-browser
```

Targeted tests cover ID corruption/collisions, exhaustion and pre-debit failure,
all ten constructible types, quote/commit parity, changed tiles/banks/loadouts,
cheat side effects, static detail/overview rendering, culling and invalid payloads.
Browser scenarios use actual IndexedDB, mobile input, paused/keyboard planning,
rapid confirmation, held-target changes, mode/navigation/reload boundaries and
bundled offline recovery. Genuine 0.4/0.5 fingerprints remain acceptance gates.
Exact executed totals and artifact sizes are in the delivery report. Installed
Android input/lifecycle and assistive-technology acceptance remain separate gates.
