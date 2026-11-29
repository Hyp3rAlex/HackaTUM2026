# Move the teeth 3 mm back into the mouth (all shape keys alike) so their edge no longer shows between closed lips.
# Run once: guarded by a custom property on the object.
import bpy
o = bpy.data.objects["Elena.teeth_base_export_copy"]
if o.get("v3_teeth_shift"):
    print("already shifted")
else:
    dy = 0.003
    for kb in o.data.shape_keys.key_blocks:
        for p in kb.data: p.co.y += dy
    for v in o.data.vertices: v.co.y += dy
    o["v3_teeth_shift"] = dy
    o.data.update()
    print("teeth shifted", dy)
