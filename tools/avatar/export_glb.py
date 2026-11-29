# Export only the "export copy" character (armature "Armature" + its meshes) as GLB.
import bpy
OUT = r"C:\Users\user\Documents\Sentia\exports\__NAME__.glb"
arm = bpy.data.objects["Armature"]
objs = [arm] + [o for o in bpy.data.objects if o.parent == arm and o.type == "MESH"]
if bpy.context.object and bpy.context.object.mode != "OBJECT":
    bpy.ops.object.mode_set(mode="OBJECT")
prev_sel = [o.name for o in bpy.context.selected_objects]
prev_active = bpy.context.view_layer.objects.active
bpy.ops.object.select_all(action="DESELECT")
for o in objs:
    o.select_set(True)
bpy.context.view_layer.objects.active = arm
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_skins=True,
    export_morph=True, export_morph_normal=True, export_morph_tangent=False, export_animations=False,
    export_yup=True, export_apply=False, export_cameras=False, export_lights=False, export_extras=False)
bpy.ops.object.select_all(action="DESELECT")
for n in prev_sel:
    if n in bpy.data.objects: bpy.data.objects[n].select_set(True)
bpy.context.view_layer.objects.active = prev_active
print("exported", OUT, [o.name for o in objs])
