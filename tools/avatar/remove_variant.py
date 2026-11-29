# Removes a variant (objects, meshes, armature, materials, collection) so it can be built again.
# Replace __NAME__.
import bpy
NAME = "__NAME__"; CAP = NAME.capitalize()
coll = bpy.data.collections.get(NAME)
if coll:
    for o in list(coll.objects):
        data = o.data
        bpy.data.objects.remove(o, do_unlink=True)
        if data and data.users == 0:
            if isinstance(data, bpy.types.Mesh): bpy.data.meshes.remove(data)
            elif isinstance(data, bpy.types.Armature): bpy.data.armatures.remove(data)
    bpy.data.collections.remove(coll)
for mat in [x for x in bpy.data.materials if x.name.startswith(CAP + ".")]:
    bpy.data.materials.remove(mat)
print("removed", NAME, "| left:", [o.name for o in bpy.data.objects if o.type == "ARMATURE"])
