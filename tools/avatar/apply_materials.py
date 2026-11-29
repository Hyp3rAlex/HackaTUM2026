# Applies the v3 texture set to Elena's materials. Idempotent: safe to run again.
import bpy
TEX = "C:\\Users\\user\\Documents\\Sentia\\work\\textures\\"

def load(name, colorspace):
    img = bpy.data.images.get(name)
    if img is None:
        img = bpy.data.images.load(TEX + name)
        img.name = name
    else:
        img.filepath = TEX + name
        if img.packed_file: img.unpack(method="REMOVE")
        img.reload()
    img.colorspace_settings.name = colorspace
    return img

def nodes_of(mat): return bpy.data.materials[mat].node_tree
def bsdf(nt): return next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
def swap(nt, old_prefix, img):
    n_done = 0
    for n in nt.nodes:
        if n.type == "TEX_IMAGE" and n.image and (n.image.name.startswith(old_prefix) or n.image.name == img.name):
            n.image = img; n_done += 1
    return n_done
def get_or_new(nt, idname, name):
    n = nt.nodes.get(name)
    if n is None:
        n = nt.nodes.new(idname); n.name = name; n.label = name
    return n

# --- skin
nt = nodes_of("Elena.body"); b = bsdf(nt)
print("skin swap", swap(nt, "young_lightskinned", load("elena_skin_color.png", "sRGB")))
for n in nt.nodes:
    if n.type == "MIX":
        print("skin mix", n.blend_type, n.data_type, [(i.name, i.is_linked) for i in n.inputs if i.enabled])
        for i in n.inputs:
            if i.enabled and i.type == "RGBA" and not i.is_linked:
                i.default_value = (0.78, 0.67, 0.59, 1.0)   # warm olive tint, less yellow than before
orm = get_or_new(nt, "ShaderNodeTexImage", "v3_orm"); orm.image = load("elena_skin_orm.png", "Non-Color"); orm.location = (b.location.x - 700, b.location.y - 300)
sep = get_or_new(nt, "ShaderNodeSeparateColor", "v3_orm_split"); sep.location = (b.location.x - 400, b.location.y - 300)
nt.links.new(orm.outputs["Color"], sep.inputs["Color"])
nt.links.new(sep.outputs["Green"], b.inputs["Roughness"])
# No skin normal map: the photographed skin texture carries row noise at pore scale, and a normal map
# derived from it showed as streaks on the face in the browser. Remove one if an earlier run added it.
for name in ("v3_normal", "v3_normal_map"):
    n = nt.nodes.get(name)
    if n: nt.nodes.remove(n)
b.inputs["Specular IOR Level"].default_value = 0.3
bpy.data.materials["Elena.body"].use_backface_culling = True

# --- eyes
nt = nodes_of("Elena.high-poly"); b = bsdf(nt)
print("eye swap", swap(nt, "brown_eye", load("elena_eye_color.png", "sRGB")))
b.inputs["Roughness"].default_value = 0.12; b.inputs["Specular IOR Level"].default_value = 0.6

# --- top
nt = nodes_of("Elena.female_casualsuit02"); b = bsdf(nt)
print("top swap", swap(nt, "elena_top_diffuse", load("elena_top_color.png", "sRGB")), swap(nt, "female_casualsuit02_normal", load("elena_top_normal.png", "Non-Color")))
print("top base linked from", b.inputs["Base Color"].links[0].from_node.image.name if b.inputs["Base Color"].is_linked else None)
b.inputs["Roughness"].default_value = 0.92; b.inputs["Sheen Weight"].default_value = 0.0; b.inputs["Specular IOR Level"].default_value = 0.25  # sheen washed the dark knit out to light grey in the browser

# --- hair
nt = nodes_of("Elena.long01"); b = bsdf(nt)
print("hair swap", swap(nt, "long01_diffuse", load("elena_hair_color.png", "sRGB")))
for n in nt.nodes:
    if n.type == "MIX":
        for i in n.inputs:
            if i.enabled and i.type == "RGBA" and not i.is_linked:
                print("hair tint was", tuple(round(v, 2) for v in i.default_value)); i.default_value = (0.50, 0.42, 0.38, 1.0)
    if n.type == "MATH": print("hair alpha math", n.operation, [round(i.default_value, 3) for i in n.inputs if not i.is_linked])
b.inputs["Roughness"].default_value = 0.62

# --- brows: darker and denser, as dark-haired brows read
nt = nodes_of("Elena.eyebrow001"); b = bsdf(nt)
print("brow swap", swap(nt, "eyebrow001", load("elena_brow_color.png", "sRGB")))

# --- teeth, tongue
nt = nodes_of("Elena.teeth_base")
print("teeth swap", swap(nt, "teeth", load("elena_teeth_color.png", "sRGB")))
bsdf(nt).inputs["Roughness"].default_value = 0.42
for im in ("elena_skin_color.png", "elena_skin_orm.png", "elena_eye_color.png", "elena_top_color.png", "elena_top_normal.png", "elena_hair_color.png", "elena_brow_color.png", "elena_teeth_color.png"):
    if not bpy.data.images[im].packed_file: bpy.data.images[im].pack()
for m in bpy.data.materials:
    if m.name.startswith("Elena."): print(m.name, "blend", m.blend_method)
print("done")
