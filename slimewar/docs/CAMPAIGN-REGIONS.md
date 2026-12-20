# Ten campaign regions

The expansion keeps the main campaign at 100 levels, grouped into ten regions of
ten missions. Every mission has an original name and a tactical briefing. Later
regions move and rotate the encounter inside the existing 200 × 100 map, so the
initial camera and objective markers should use the actual saved node positions.

| Region | Terrain focus | Tactical use |
| --- | --- | --- |
| First Meadow | Original isolated obstacles and open grass | Learn construction, range and objective control |
| Silverwater Crossings | Repeated canals and bridge openings | Defend crossings before advancing |
| Quarry Spine | Stone seams with cleared cuts | Concentrate fire along the open lanes |
| Reedfen Pools | Wetland pools and dry islands | Connect pockets of buildable ground |
| Sunken Causeway | Broad water belts and narrow dry routes | Layer defenses along causeways |
| Glass Dunes | Rock crescents with open ends | Cover gaps while preserving movement space |
| Rootmaze | Dense stone groves and intersections | Hold junctions rather than spread thinly |
| Cinder Reach | Long diagonal stone rifts | Support both sides of a cleared breach |
| Frost Basin | Diamond-shaped basins and dry approaches | Keep the firing line connected |
| Last Grove | Concentric stone works with gates | Overlap defenses along the final approaches |

There is no new terrain type or implicit movement exception. Water and rock
remain unavailable for construction and soldier ground travel; Flood expansion
still enters grass only. Every profile protects clear ground around the home,
the objective, the initial Flood wedge and a route between them. The raised home
itself is not needed as a soldier shortcut. Tests verify connectivity on all 100
maps after removing that home tile from the walkable graph.

All starting heights remain zero except the home tile at +100. Home and Flood
central-node health stay at 1,000. Odd missions still require a continuous neutral
hold of `30 + 5 × (level − 1)` active seconds, and even missions still destroy the
Flood source. Existing economy, generation escalation and soldier timers remain
simulation rules rather than regional overrides.

Levels 1–10 preserve the original home/source/neutral positions, ten seed cells
and every original terrain decision for the same random sample. The terrain API
uses exactly one pre-existing sample per tile and never draws extra randomness.
Levels 11–100 supply 90 distinct encounter placements/orientations. Layouts and
colors are code/procedural content; no downloaded art or audio is required.

Profiles returned by `getMission` are frozen. Copy their point values into mutable
simulation objects. `floodSeeds` returns a fresh list of ten coordinates.
`missionTerrain` is a pure decision for a profile, coordinate and sample.
`CAMPAIGN_REGIONS` exposes immutable region names, descriptions and RGB palettes
for the atlas/renderer, with no effect on simulation.

Legacy saved levels keep their existing tiles and node positions. Loading a save
must not regenerate its map from a current profile. The profile catalog describes
newly created missions; it does not migrate an old layout invisibly.

Reproduce the content checks with `node tests/campaign.test.mjs`. They validate
all profiles, seeded determinism, exact legacy compatibility, unique content,
valid source wedges, required connectivity, palette bounds and immutable data.

## Opening view on short screens

The opening camera fits the complete home, flag and Flood tiles whenever the
viewport changes. First Meadow still shows at least fourteen columns. Its zoom
now also respects the available height. Later regions keep the original
two-and-a-half tile margin. Older saves without a mission profile keep their
home-centered view. After a pan, zoom, landmark jump, Overview or Follow
command, resizing preserves the chosen view within the map boundaries.
