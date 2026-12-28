"""Arrange exported campaign sectors in an editable Blender scene."""
from pathlib import Path

import bpy
from mathutils import Vector

root = Path(__file__).resolve().parents[1] / "release"
destination = root / "slimewar-maps.blend"
if not bpy.app.background or bpy.data.filepath or destination.exists():
    raise RuntimeError("Use a fresh background process and move any previous map studio first")

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
for name, x, y in [
    ("meadow-home", -8, 10), ("meadow-flood", 8, 10),
    ("silverwater-shore", -8, -10), ("frost-basin", 8, -10),
]:
    collection = bpy.data.collections.new(name)
    scene.collection.children.link(collection)
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(root / "maps" / (name + ".glb")))
    objects = set(bpy.data.objects) - before
    if len(objects) < 2 or not any(o.name.startswith("Columns ") for o in objects):
        raise RuntimeError(f"Incomplete import of {name}")
    for obj in objects:
        if obj.type != 'MESH' or obj.data.validate(verbose=True):
            raise RuntimeError(f"Invalid geometry for {obj.name}")
        for source in list(obj.users_collection):
            source.objects.unlink(obj)
        collection.objects.link(obj)
        obj.location += Vector((x, y, 0))
    print(f"Validated {name} with {len(objects)} objects")

scene.world = bpy.data.worlds.new("Twilight")
scene.world.color = (.028, .065, .086)
scene.render.engine = 'CYCLES'
scene.cycles.samples = 64
scene.cycles.use_denoising = False
scene.render.resolution_x = scene.render.resolution_y = 1600
scene.render.resolution_percentage = 100


def aim(data, position):
    obj = bpy.data.objects.new(data.name, data)
    scene.collection.objects.link(obj)
    obj.location = position
    obj.rotation_euler = (-obj.location).to_track_quat('-Z', 'Y').to_euler()
    return obj


camera = bpy.data.cameras.new("Campaign")
camera.type = 'ORTHO'
camera.ortho_scale = 34
scene.camera = aim(camera, (0, -34, 40))
for name, position, color, energy in [
    ("Sun", (-20, -15, 30), (1, .91, .76), 3.3),
    ("Sky", (15, 0, 20), (.65, .87, 1), 1.4),
]:
    light = bpy.data.lights.new(name, 'SUN')
    light.color, light.energy, light.angle = color, energy, .16
    aim(light, position)

bpy.ops.object.select_all(action='DESELECT')
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type == 'VIEW_3D':
            space = area.spaces.active
            space.overlay.show_overlays = False
            space.shading.color_type = 'MATERIAL'
            space.shading.show_cavity = True
            space.region_3d.view_perspective = 'CAMERA'
bpy.ops.wm.save_as_mainfile(filepath=str(destination), compress=True)
