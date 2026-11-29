# One level of subdivision on the hair cards for a rounder silhouette (the hair has no shape keys).
# Keeps an untouched low-poly backup object outside the export set. Runs once.
import bpy
name = "Elena.long01_export_copy"
o = bpy.data.objects[name]
if bpy.data.objects.get(name + ".lowpoly"):
    print("already subdivided")
else:
    backup = o.copy(); backup.data = o.data.copy(); backup.name = name + ".lowpoly"
    bpy.data.collections["export copy"].objects.link(backup)
    backup.parent = None; backup.hide_viewport = True; backup.hide_render = True
    m = o.modifiers.new("v3_subdiv", "SUBSURF"); m.levels = 1; m.render_levels = 1; m.subdivision_type = "CATMULL_CLARK"; m.boundary_smooth = "PRESERVE_CORNERS"
    # the subdivision has to sit before the armature modifier to be applied to the rest shape
    bpy.context.view_layer.objects.active = o
    while o.modifiers.find("v3_subdiv") > 0:
        bpy.ops.object.modifier_move_up(modifier="v3_subdiv")
    if o.data.shape_keys: bpy.ops.object.shape_key_remove(all=True)   # only an unused Basis key
    bpy.ops.object.modifier_apply(modifier="v3_subdiv")
    print("hair now", len(o.data.vertices), "verts", sum(len(p.vertices) - 2 for p in o.data.polygons), "tris", "vgroups", len(o.vertex_groups), "mods", [x.type for x in o.modifiers])
