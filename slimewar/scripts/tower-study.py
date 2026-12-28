"""Create a four-tower lighting study using the exported studio assets."""
import sys
from math import radians
from pathlib import Path

import bpy
from mathutils import Vector

root = Path(__file__).resolve().parents[1] / "release"
engineering = "--engineering" in sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else False
output = root / ("slimewar-engineering.blend" if engineering else "slimewar-towers.blend")
if not bpy.app.background or bpy.data.filepath or output.exists():
    raise RuntimeError("Run in a fresh background process and move any previous tower study first")
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
poses = {
    "Barrier foundry": (-1.26, 2.02, -28),
    "Terrain works": (1.26, 2.02, -17),
    "Mender station": (-1.26, -2.02, -28),
    "Signal spire": (1.26, -2.02, -19),
} if engineering else {
    "Sprout cannon": (-1.26, 1.86, -56),
    "Frost beacon": (1.26, 1.86, -19),
    "Ember mortar": (-1.26, -1.86, 32),
    "Storm coil": (1.26, -1.86, -24),
}
with bpy.data.libraries.load(str(root / "slimewar-studio.blend"), link=False) as (source, target):
    if not set(poses).issubset(source.objects):
        raise ValueError("Studio is missing tower assets")
    target.objects = list(poses)
for obj in target.objects:
    scene.collection.objects.link(obj)
    x, y, angle = poses[obj.name]
    obj.location = (x, y, 0)
    obj.rotation_euler.z = radians(angle)

# A single matte receiver keeps contact shadows visible under each base.
bpy.ops.mesh.primitive_plane_add(size=100, location=(0, 0, -.002))
floor = bpy.context.object
floor.name = "Slate"
mat = bpy.data.materials.new("Slate")
mat.diffuse_color = (.018, .047, .069, 1)
floor.data.materials.append(mat)
scene.world = bpy.data.worlds.new("Blue hour")
scene.world.color = (.12, .19, .24)
scene.render.engine = 'CYCLES'
scene.cycles.samples = 96
scene.cycles.use_denoising = False
scene.render.resolution_x = 1400
scene.render.resolution_y = 1400
scene.render.resolution_percentage = 100


def point_at(data, position):
    obj = bpy.data.objects.new(data.name, data)
    scene.collection.objects.link(obj)
    obj.location = position
    obj.rotation_euler = (Vector((0, 0, .88)) - obj.location).to_track_quat('-Z', 'Y').to_euler()
    return obj


camera = bpy.data.cameras.new("Tower portraits")
camera.type = 'ORTHO'
camera.ortho_scale = 5.95 if engineering else 5.55
scene.camera = point_at(camera, (0, -12, 9.9))
for name, location, color, power, size in [
    ("Key", (-4, -4, 8), (1, .87, .72), 1050, 5),
    ("Fill", (5, -2, 4), (.49, .77, 1), 520, 4),
    ("Edge", (1, 5, 5), (.62, 1, .87), 820, 3),
]:
    light = bpy.data.lights.new(name, 'AREA')
    light.energy, light.color, light.size = power, color, size
    point_at(light, location)

bpy.ops.object.select_all(action="DESELECT")
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type == 'VIEW_3D':
            view = area.spaces.active
            view.overlay.show_overlays = False
            view.shading.color_type = 'MATERIAL'
            view.region_3d.view_perspective = 'CAMERA'
bpy.ops.wm.save_as_mainfile(filepath=str(output), compress=True)
