"""Check exported meshes in a disposable background Blender process."""
from pathlib import Path

import bpy

if not bpy.app.background or bpy.data.filepath:
    raise RuntimeError("Run in a fresh background process with --factory-startup")

folder = Path(__file__).resolve().parents[1] / "release" / "models"
files = sorted(folder.glob("*.glb"))
if len(files) != 19:
    raise RuntimeError(f"Expected 19 models in {folder}. Run npm run export:models first.")

triangles = 0
for file in files:
    before = set(bpy.data.meshes)
    result = bpy.ops.import_scene.gltf(filepath=str(file))
    imported = set(bpy.data.meshes) - before
    if "FINISHED" not in result or len(imported) != 1:
        raise RuntimeError(f"{file.name} did not import as one mesh")
    mesh = imported.pop()
    if mesh.validate(verbose=True):
        raise RuntimeError(f"{file.name} required mesh repairs")
    if not mesh.materials or not mesh.polygons:
        raise RuntimeError(f"{file.name} has no materials or faces")
    if any(len(face.vertices) != 3 or face.area <= 0 for face in mesh.polygons):
        raise RuntimeError(f"{file.name} contains a non-triangle or collapsed face")
    triangles += len(mesh.polygons)

print(f"Validated {len(files)} meshes and {triangles} triangles in Blender")
