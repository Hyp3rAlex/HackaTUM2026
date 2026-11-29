# Export one character (an armature and its meshes) as GLB. TalkingHead looks for a node called
# "Armature", so a variant's armature borrows that name for the export.
# Replace __NAME__ (output file name) and __ARM__ (armature object: "Armature" for Elena).
import bpy
OUT = r"C:\Users\user\Documents\Sentia\exports\__NAME__.glb"
ARM = "__ARM__"
arm = bpy.data.objects[ARM]
objs = [arm] + [o for o in bpy.data.objects if o.parent == arm and o.type == "MESH"]
if bpy.context.object and bpy.context.object.mode != "OBJECT":
    bpy.ops.object.mode_set(mode="OBJECT")
borrowed = ARM != "Armature"
if borrowed:
    bpy.data.objects["Armature"].name = "Armature.__elena"
    arm.name = "Armature"
hidden = [o for o in objs if o.hide_get()]
for o in hidden: o.hide_set(False)
bpy.ops.object.select_all(action="DESELECT")
for o in objs: o.select_set(True)
bpy.context.view_layer.objects.active = arm
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True, export_skins=True,
    export_morph=True, export_morph_normal=True, export_morph_tangent=False, export_animations=False,
    export_yup=True, export_apply=False, export_cameras=False, export_lights=False, export_extras=False)
bpy.ops.object.select_all(action="DESELECT")
for o in hidden: o.hide_set(True)
if borrowed:
    arm.name = ARM
    bpy.data.objects["Armature.__elena"].name = "Armature"
print("exported", OUT, len(objs) - 1, "meshes")
