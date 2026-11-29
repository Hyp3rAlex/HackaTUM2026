# Re-reads a variant's regenerated textures and applies its skin tint again (after colour changes).
# Replace __NAME__ and __TINT__ (r, g, b).
import bpy
NAME = "__NAME__"; CAP = NAME.capitalize(); TEX = "C:\\Users\\user\\Documents\\Sentia\\work\\textures\\"
for suffix in ("hair", "eye", "brow", "top", "skin", "lash"):
    im = bpy.data.images[NAME + "_" + suffix + "_color.png"]
    if im.packed_file: im.unpack(method="REMOVE")
    im.filepath = TEX + NAME + "_" + suffix + "_color.png"; im.reload(); im.pack()
for nd in bpy.data.materials[CAP + ".body"].node_tree.nodes:
    if nd.type == "MIX":
        for i in nd.inputs:
            if i.enabled and i.type == "RGBA" and not i.is_linked: i.default_value = (__TINT__, 1.0)
print("retinted", NAME)
