"""Assemble an editable collection from the GLBs using background Blender."""
from math import radians
from pathlib import Path

import bpy
from mathutils import Vector

release = Path(__file__).resolve().parents[1] / "release"
destination = release / "slimewar-studio.blend"
if not bpy.app.background or bpy.data.filepath or destination.exists():
    raise RuntimeError("Use a fresh background process and move any previous studio file first")

rows = [
    ("Landmarks and units", "home neutral soldier slime flood"),
    ("Defenses", "bolt frost mortar arc barracks"),
    ("Engineering", "barrier ward foundry terraform medic relay"),
    ("Terrain", "grass rock water"),
]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.world = bpy.data.worlds.new("Twilight")
scene.world.color = (.028, .065, .086)
scene.render.engine = 'CYCLES'
scene.cycles.samples = 64
scene.cycles.use_denoising = False
scene.render.resolution_x = 1600
scene.render.resolution_y = 1100
scene.render.resolution_percentage = 100

for row, (label, names) in enumerate(rows):
    collection = bpy.data.collections.new(label)
    scene.collection.children.link(collection)
    models = names.split()
    for column, name in enumerate(models):
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=str(release / "models" / (name + ".glb")))
        obj, = set(bpy.data.objects) - before
        if obj.type != 'MESH' or obj.data.validate():
            raise RuntimeError(f"Invalid mesh for {name}")
        for parent in list(obj.users_collection):
            parent.objects.unlink(obj)
        collection.objects.link(obj)
        obj.location = ((column - (len(models) - 1) / 2) * 2.55, (1.5 - row) * 4.95, 0)
        obj.rotation_euler.z = radians(23)
        obj.asset_mark()
        obj.asset_data.tags.new("Slimewar")
        obj.asset_data.tags.new(label)

studio = bpy.data.collections.new("Studio")
scene.collection.children.link(studio)
target = Vector((0, 0, .95))


def aim(data, location):
    obj = bpy.data.objects.new(data.name, data)
    studio.objects.link(obj)
    obj.location = location
    obj.rotation_euler = (target - obj.location).to_track_quat('-Z', 'Y').to_euler()
    return obj


camera = bpy.data.cameras.new("Collection")
camera.type = 'ORTHO'
camera.ortho_scale = 16.7
scene.camera = aim(camera, (0, -20, 13.8))
for name, location, color, power in [
    ("Honey key", (-6, -6, 11), (1, .86, .67), 2400),
    ("Sky fill", (7, -3, 7), (.52, .8, 1), 1450),
    ("Rim", (0, 8, 9), (.68, 1, .89), 2600),
]:
    light = bpy.data.lights.new(name, 'AREA')
    light.energy = power
    light.color = color
    light.size = 8
    aim(light, location)

bpy.ops.object.select_all(action='DESELECT')
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type == 'VIEW_3D':
            space = area.spaces.active
            space.overlay.show_overlays = False
            space.shading.color_type = 'MATERIAL'
            space.shading.show_cavity = True
            space.region_3d.view_perspective = 'CAMERA'
            space.region_3d.view_camera_zoom = 0
bpy.ops.wm.save_as_mainfile(filepath=str(destination), compress=True)
