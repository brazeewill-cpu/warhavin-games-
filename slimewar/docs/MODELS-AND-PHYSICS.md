# Models, battlefield inspection and combat physics

## Playing

Open **3D model gallery** from the main menu. Rotate or tilt with a drag,
arrow keys or the four buttons. Previous and Next wrap around the collection.
Reset restores the starting angle. Each figure can also be selected by name.

During a mission, open **Menu → 3D battlefield** and select **Full map**.
Rotate the whole paused 200 × 100 map. The teal pin marks home, red marks
the Flood core and gold marks the capture flag when present. Dark tiles
show defenses. The relief doubles elevation and uses four Flood depth
bands for visibility. Rocks rise 1.5 metres and water sits half a metre
below ground in this view. These display offsets never affect simulation.
The view reuses the paused mesh until leaving the gallery.

Tap the locator to inspect a sector or select Home base, Flood
core, Capture flag (when present) or Map position. Map position uses the
cursor, falling back to the camera center. Tap the 200 × 100 locator to jump
to any region. Focus it and use arrows for one tile or Shift + arrow for
seven. Direction buttons work without a keyboard. Rapid moves apply in
order, with each step stopping at the map edge. Only the last sector of
each frame is drawn. Reset restores the angle and keeps that sector.
Choosing another destination supersedes pending movement. The game
remains paused and this view issues no orders. The sector shows seven rows
and seven columns, shifting inward at map edges. It includes current terrain,
defenses, Flood, guards and airborne rounds. Co-located guards share a figure.
The displayed liquid thickness is limited to 4–85 cm for readability. The
simulation always uses the actual depth.

The active map keeps its original tile hitboxes. At a zoom of 16 CSS pixels
per tile or more, it draws cached orthographic views of the meshes. Distant
views, elevation overlays and high contrast use the original symbols.
Alternate Flood palettes retain their readable Flood symbols. To switch off
miniatures, open **Options → 3D battlefield models**.

Open **Battle physics** in the main menu or Options. Select **Physical combat
for new battles** to change your default. During preparation, **Physical
combat in this battle** changes only the current mission. Starting defense
locks its rules. Classic combat is the initial default so earlier runs and
recorded strategies remain reproducible. Loading a checkpoint restores its
rules independently of the default. Start a new battle or restart to apply
a different default after a wave begins.

- A Sprout cannon fires fast direct rounds. Frost beacons and Ember mortars
  launch area attacks. Select a tower to see flight time or the intercepting
  terrain tile. A ridge can stop a shot and a nearby explosion can still hit
  the original target. Higher arcs clear more terrain.
- A launched round continues even if its tower falls. It travels to the
  original aim point. A cleared target can waste a shot. Changing terrain
  during flight can move the impact. Arc chains, pulse and guard melee retain
  immediate resolution.
- Select a Root barrier or ward to read the combined Flood load in kN.
  Higher water accelerates wear. Uphill movement and deep Flood slow guards.
  Pause freezes projectiles. Reduced motion suppresses moving projectiles
  on the active map without changing when damage occurs.

## Simulation boundaries

The optional solver in `src/physics.js` maps one tile to 2 m and one height
or depth unit to 1 cm. The units and coefficients below are gameplay tuning
assumptions. They have no effect on classic battles.

The launch solution integrates linear air drag (0.16 per second) and gravity
(9.80665 m/s²) analytically. The target is 12 cm above the original surface.
Horizontal travel time uses nominal speeds of 22, 14 and 9 m/s respectively
for cannon, frost and mortar rounds, with a 120 ms minimum and an additional
720 ms of loft for mortars. Each step sweeps the intervening terrain cells.
A point projectile can hit a raised face or ground. It passes through
friendly units. Contact time determines source armor. The combat step
resolves the hit and existing splash, slowing and scoring rules. Previews
assume an immediate shot and the current terrain. Later changes to the
board can change the outcome.

Each wall face carries the integral of hydrostatic pressure over its
submerged area up to 1.75 m. Assumed density is 1,000 kg/m³. The simulation
sums the face loads for wear, scaled from half to three times ordinary
contact damage. At one metre against one face the wear is unchanged. Ground
speed uses a constant power approximation with a 75 kg guard, 90 N baseline
resistance and up to 60 cm of wading resistance. The normal running speed
caps downhill movement. Orthogonal route and step limits still apply.

The [Flood solver](FLOOD.md) handles volume and head on the grid. The separate
[water laboratory](WATER.md) demonstrates free rectangular bodies and buoyancy.
The game approximates physics at tactical scale. It does not simulate arbitrary
rigid-body destruction, full fluid turbulence or deformable solids.

Physical saves store version 1 and a bounded list of shots with launch and aim
tiles, launch and target elevations, level, type and active flight age. Velocities,
damage and collisions are derived. The existing compact, automatic, manual and
portable save transports carry this state. Older saves without the field use
classic rules. Use this release or newer to resume physical battles.

## Models and verification

The 19 original meshes use 26,444 triangles in total. The board, sector
viewer and exporter use the same Z-up source geometry. The interactive
turntable uses a depth buffer and only repaints on input. Its software
renderer works offline without an external 3D engine.

Ellipsoids use shared gradient normals. Metal fittings, crystal, gel and
matte surfaces have distinct roughness and metallic values. The game
interpolates vertex lighting for curves and retains flat shading for
cut faces. GLB viewers use their own lights and PBR shaders. Model boxes
at least 0.08 units thick have chamfered edges. Sector tiles stay square.

Run these commands from the checkout with the README toolchain.

```sh
npm run export:models
CHROMIUM_PATH=/usr/bin/chromium npm run test:models-browser
node --test --test-isolation=none tests/model-export.test.mjs tests/physics.test.mjs tests/physical-combat.test.mjs
node scripts/audit-campaign-progression.mjs --physics --strategy breach --levels all --seeds 73491 --require-wins
```

The exporter writes 19 self-contained Y-up glTF 2.0 binary files to
`release/models/`. Each has indexed geometry, surface normals and material
colors. Open the GLBs in Blender or another glTF editor. They are separate
from the playable ZIP to avoid shipping redundant geometry.

For an optional independent import check after export, use Blender 4.3.2
in a fresh background process. The check rejects models that need repairs,
collapsed faces and missing materials. It does not save a scene.

```sh
blender --background --factory-startup --python-exit-code 1 --python scripts/check-models-blender.py
```

To inspect all 19 assets together, run this command after export.

```sh
blender --background --factory-startup --python-exit-code 1 --python scripts/model-studio.py
```

Open `release/slimewar-studio.blend` in Blender. Each mesh is a separate
asset grouped by role. The studio collection holds the camera and three
area lights. Use F12 to render the arrangement. Move an existing studio
file before regenerating it. Edits to the scene stay in Blender and do
not modify the procedural game models.

### Tower close-ups

After generating the studio, use Blender 4.3.2 to isolate the four
artillery and energy towers under three area lights.

```sh
blender --background --factory-startup --python-exit-code 1 --python scripts/tower-study.py
```

Open `release/slimewar-towers.blend` and press F12 to render. The scene
contains independent copies of the four assets. Move an existing study
before regenerating it. Neither Blender scene ships with the game.

The cannon and mortar use a closed revolved profile. Profile entries
specify distance along the unnormalized barrel vector, radius and the
color of the band from the previous ring. Start and finish on the axis.
After the lip, decrease distance to form the bore. The cap at the bore
floor faces the muzzle. The Storm coil uses two mirrored sweeps with
opposite winding to keep both copper surfaces facing outward.

For the Barrier foundry, Terrain works, Mender station and Signal spire,
use the same studio with the engineering option. The two studies have
separate output names so both can coexist.

```sh
blender --background --factory-startup --python-exit-code 1 --python scripts/tower-study.py -- --engineering
```

Open `release/slimewar-engineering.blend` to inspect the flues, lattice
boom, medallions and curved receivers. The signal receivers use shared
cross-sections and mirrored face winding for visibility from both sides.

## Editable battlefield samples

Run `node scripts/export-maps.mjs` to regenerate four GLBs under
`release/maps/`. These are reproducible 7 × 7 snapshots from the same
scene builder used during missions. The meadow demonstration uses extra
resources to place defenses and raise terraces. Silverwater shows the
shoreline and Frost Basin shows the Flood core. No save is read or changed.

To assemble the four studies with Blender 4.3.2, run

```sh
blender --background --factory-startup --python-exit-code 1 --python scripts/map-studio.py
```

Move any existing `release/slimewar-maps.blend` aside before running.
The editable objects and terrain are separate. Neither Blender nor the
sample files are needed to play.

## Maximum-size maps

Run `node scripts/export-maps.mjs --full 100` for the last campaign map
or `node scripts/export-maps.mjs --full all` for all 100. The exporter
writes one default-seed starting layout at a time to
`release/maps/campaign-LEVEL.glb`, replacing matching generated files.
Allow about 60 MB for the full set. Use a glTF 2.0 viewer or Blender.
These relief meshes use the same surfaces as Full map. They omit
individual props, soldiers and projectiles. Use the sector studies
for close-ups. The playable build generates its own meshes on demand.

## Profile full-map rotation

Run `node scripts/benchmark-relief.mjs` from the checkout root. Supply the
path to an earlier trusted checkout as an argument to compare all rendered
pixels. The command fails on a digest mismatch. It measures mesh construction
and twelve 480-pixel rotations on level 100 and two synthetic heavily edited
maps. Pixel hashing happens outside the paint timer. Repeat on an idle host
before comparing timings. Phone graphics, input and compositing need separate
device tests.
