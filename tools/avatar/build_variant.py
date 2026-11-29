# Builds a variant of Elena's export character inside the same .blend: a copy of the armature and
# the eight meshes with their shape keys, a different face (MakeHuman macro shape mix, head only),
# different hair length and colour, eyes, brows, skin tone and clothing colour.
# The rig, the vertex order and every facial shape key stay as they are, so lip-sync and expressions
# work unchanged. Replace __CFG__ with a dict literal (see variants.json). Runs once per name.
import bpy
from mathutils import kdtree, Vector

CFG = __CFG__
NAME = CFG["name"]; CAP = NAME.capitalize()
TEX = "C:\\Users\\user\\Documents\\Sentia\\work\\textures\\"
SCALE = 1.18411          # export character = source character x this (hips at 1.0 m)
NECK_LO, NECK_HI = 1.27, 1.36   # source-space heights between which the face change fades in

def smooth(a, b, v):
    t = min(1.0, max(0.0, (v - a) / (b - a)))
    return t * t * (3 - 2 * t)

def build():
    src_arm = bpy.data.objects["Armature"]
    coll = bpy.data.collections.new(NAME); bpy.context.scene.collection.children.link(coll)
    arm = src_arm.copy(); arm.data = src_arm.data.copy(); arm.name = "Armature." + NAME; coll.objects.link(arm)
    parts = {}
    for o in [c for c in bpy.data.objects if c.parent == src_arm and c.type == "MESH"]:
        c = o.copy(); c.data = o.data.copy(); c.name = o.name.replace("Elena.", CAP + ".").replace("_export_copy", "")
        coll.objects.link(c); c.parent = arm; c.matrix_parent_inverse = o.matrix_parent_inverse.copy()
        for m in c.modifiers:
            if m.type == "ARMATURE": m.object = arm
        for i, slot in enumerate(c.material_slots):
            if slot.material:
                m2 = slot.material.copy(); m2.name = slot.material.name.replace("Elena.", CAP + "."); slot.material = m2
        parts[o.name.split(".")[1].split("_export")[0]] = c

    # --- face: delta of the macro shape mix on the source mesh, mapped onto the export vertices
    src = bpy.data.objects["Elena.body"]; sme = src.data; keys = sme.shape_keys.key_blocks
    n = len(sme.vertices)
    basis = [0.0] * (3 * n); keys["Basis"].data.foreach_get("co", basis)
    mixed_z = [basis[3 * i + 2] for i in range(n)]
    delta = [0.0] * (3 * n)
    for k in keys:
        if k.name == "Basis": continue
        c = [0.0] * (3 * n); k.data.foreach_get("co", c)
        dw = CFG["face"].get(k.name, 0.0)
        if abs(k.value) > 1e-6:
            for i in range(n): mixed_z[i] += k.value * (c[3 * i + 2] - basis[3 * i + 2])
        if abs(dw) > 1e-6:
            for i in range(3 * n): delta[i] += dw * (c[i] - basis[i])
    gb = src.vertex_groups["body"].index; gd = src.vertex_groups["Delete.female_casualsuit02"].index
    kept = []
    for v in sme.vertices:
        wb = 0.0; hidden = False
        for g in v.groups:
            if g.group == gb: wb = g.weight
            elif g.group == gd: hidden = True
        if wb > 0.0 and not hidden: kept.append(v.index)
    body = parts["body"]; bme = body.data
    assert len(kept) == len(bme.vertices), (len(kept), len(bme.vertices))
    m = len(kept)
    bdelta = [0.0] * (3 * m)
    for j, i in enumerate(kept):
        f = smooth(NECK_LO, NECK_HI, mixed_z[i]) * SCALE
        bdelta[3 * j] = delta[3 * i] * f; bdelta[3 * j + 1] = delta[3 * i + 1] * f; bdelta[3 * j + 2] = delta[3 * i + 2] * f
    old = [0.0] * (3 * m); bme.shape_keys.key_blocks["Basis"].data.foreach_get("co", old)
    # A little of some expression shapes becomes part of the resting face (rounder cheeks, arched brows).
    for kname, w in CFG.get("bake", {}).items():
        c = [0.0] * (3 * m); bme.shape_keys.key_blocks[kname].data.foreach_get("co", c)
        for i in range(3 * m): bdelta[i] += w * (c[i] - old[i])
    # Proportion changes in the export character's own space: x scaled within a height band, on the
    # front of the head only. z = [from, strongest, to]; xmax limits it to the middle (nose).
    for op in CFG.get("shape", []):
        lo, peak, hi = op["z"]; xmax = op.get("xmax")
        for j in range(m):
            x, y, z = old[3 * j], old[3 * j + 1], old[3 * j + 2]
            if z <= lo or z >= hi: continue
            w = (smooth(lo, peak, z) if z < peak else 1.0 - smooth(peak, hi, z)) * smooth(0.0, -0.05, y)
            if xmax is not None: w *= 1.0 - smooth(xmax * 0.6, xmax, abs(x))
            if op["type"] == "width": bdelta[3 * j] += x * op["amount"] * w
            elif op["type"] == "forward": bdelta[3 * j + 1] -= op["amount"] * w
            elif op["type"] == "up": bdelta[3 * j + 2] += op["amount"] * w
    for kb in bme.shape_keys.key_blocks:
        c = [0.0] * (3 * m); kb.data.foreach_get("co", c)
        kb.data.foreach_set("co", [c[i] + bdelta[i] for i in range(3 * m)])
    bme.vertices.foreach_set("co", [old[i] + bdelta[i] for i in range(3 * m)]); bme.update()
    print("face: largest vertex move (mm)", round(1000 * max((bdelta[3 * j] ** 2 + bdelta[3 * j + 1] ** 2 + bdelta[3 * j + 2] ** 2) ** 0.5 for j in range(m)), 1))

    # --- everything worn on the head follows the skin it sits on
    tree = kdtree.KDTree(m)
    for j in range(m): tree.insert((old[3 * j], old[3 * j + 1], old[3 * j + 2]), j)
    tree.balance()
    def skin_delta(co):
        acc = Vector((0.0, 0.0, 0.0)); total = 0.0
        for _, j, dist in tree.find_n(co, 4):
            w = 1.0 / (dist + 1e-4); total += w
            acc += Vector((bdelta[3 * j], bdelta[3 * j + 1], bdelta[3 * j + 2])) * w
        return acc / total
    def shift(obj, deltas):
        me = obj.data; cnt = len(me.vertices)
        flat = [x for d in deltas for x in d]
        if me.shape_keys:
            for kb in me.shape_keys.key_blocks:
                c = [0.0] * (3 * cnt); kb.data.foreach_get("co", c)
                kb.data.foreach_set("co", [c[i] + flat[i] for i in range(3 * cnt)])
        c = [0.0] * (3 * cnt); me.vertices.foreach_get("co", c)
        me.vertices.foreach_set("co", [c[i] + flat[i] for i in range(3 * cnt)]); me.update()
    for key, obj in parts.items():
        if key == "body": continue
        verts = obj.data.vertices
        per = [skin_delta(v.co) for v in verts]
        if key in ("high-poly", "teeth_base", "tongue01"):
            # rigid parts: one move per eyeball (left/right), one for teeth and tongue
            sides = [0] * len(verts) if key != "high-poly" else [0 if v.co.x >= 0 else 1 for v in verts]
            for s in set(sides):
                idx = [i for i in range(len(verts)) if sides[i] == s]
                mean = Vector((0.0, 0.0, 0.0))
                for i in idx: mean += per[i]
                mean /= len(idx)
                for i in idx: per[i] = mean
        shift(obj, per)

    # --- torso proportions, by position, on the skin and the garment alike (there is no skin under
    # the garment to carry it along): girth scales around the spine within a height band, chest pulls
    # the front of the chest back towards a flat line.
    def reshape_torso(obj):
        me = obj.data; cnt = len(me.vertices)
        co = [0.0] * (3 * cnt); me.vertices.foreach_get("co", co)
        d = [0.0] * (3 * cnt)
        for op in CFG.get("torso", []):
            lo, peak, hi = op["z"]
            for i in range(cnt):
                x, y, z = co[3 * i], co[3 * i + 1], co[3 * i + 2]
                if z <= lo or z >= hi: continue
                w = smooth(lo, peak, z) if z < peak else 1.0 - smooth(peak, hi, z)
                if "xmax" in op: w *= 1.0 - smooth(op["xmax"] * 0.75, op["xmax"], abs(x))
                if op["type"] == "girth":
                    d[3 * i] += x * op["amount"] * w; d[3 * i + 1] += (y - op.get("centre_y", -0.02)) * op["amount"] * w
                elif op["type"] == "chest" and y < op["line"]:
                    d[3 * i + 1] += (op["line"] - y) * op["amount"] * w
        if me.shape_keys:
            for kb in me.shape_keys.key_blocks:
                c = [0.0] * (3 * cnt); kb.data.foreach_get("co", c)
                kb.data.foreach_set("co", [c[i] + d[i] for i in range(3 * cnt)])
        me.vertices.foreach_set("co", [co[i] + d[i] for i in range(3 * cnt)]); me.update()
    if CFG.get("torso"):
        reshape_torso(parts["body"]); reshape_torso(parts["female_casualsuit02"])

    # --- hair length: everything below ear level is drawn up towards it
    hair = parts["long01"]; hf = CFG.get("hair_length", 1.0); zc = 1.70
    cut = CFG.get("hair_cut")
    if CFG.get("bald"):
        me = hair.data
        bpy.data.objects.remove(hair, do_unlink=True); bpy.data.meshes.remove(me)
        del parts["long01"]
    elif cut:
        # A bob: everything below the cut height is removed and the ends turn in slightly.
        import bmesh
        bm = bmesh.new(); bm.from_mesh(hair.data)
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < cut], context="VERTS")
        for v in bm.verts:
            t = 1.0 - smooth(cut, cut + 0.07, v.co.z)
            v.co.x *= 1.0 - 0.10 * t; v.co.y = -0.03 + (v.co.y + 0.03) * (1.0 - 0.08 * t)
        bm.to_mesh(hair.data); bm.free(); hair.data.update()
    elif hf < 1.0:
        for v in hair.data.vertices:
            if v.co.z < zc: v.co.z = zc - (zc - v.co.z) * hf
        hair.data.update()

    # --- materials
    def img(name, cs):
        im = bpy.data.images.get(name)
        if im is None:
            im = bpy.data.images.load(TEX + name); im.name = name
        else:
            # built before: read the file again, the colours may have changed
            if im.packed_file: im.unpack(method="REMOVE")
            im.filepath = TEX + name; im.reload()
        im.colorspace_settings.name = cs; im.pack()
        return im
    def swap(mat, prefixes, image):
        for nd in mat.node_tree.nodes:
            if nd.type == "TEX_IMAGE" and nd.image and any(nd.image.name.startswith(p) for p in prefixes): nd.image = image
    def tint(mat, rgb):
        for nd in mat.node_tree.nodes:
            if nd.type == "MIX":
                for i in nd.inputs:
                    if i.enabled and i.type == "RGBA" and not i.is_linked: i.default_value = (rgb[0], rgb[1], rgb[2], 1.0)
    mats = {key: obj.material_slots[0].material for key, obj in parts.items()}
    tint(mats["body"], CFG["skin_tint"])
    swap(mats["body"], ["elena_skin_color"], img(NAME + "_skin_color.png", "sRGB"))
    swap(mats["eyelashes01"], ["eyelashes01"], img(NAME + "_lash_color.png", "sRGB"))
    if "long01" in mats:
        swap(mats["long01"], ["elena_hair"], img(NAME + "_hair_color.png", "sRGB")); tint(mats["long01"], (0.92, 0.92, 0.92))
    swap(mats["high-poly"], ["elena_eye"], img(NAME + "_eye_color.png", "sRGB"))
    swap(mats["eyebrow001"], ["elena_brow"], img(NAME + "_brow_color.png", "sRGB"))
    swap(mats["female_casualsuit02"], ["elena_top_color"], img(NAME + "_top_color.png", "sRGB"))
    print("built", NAME, sorted(o.name for o in coll.objects))

if bpy.data.objects.get("Armature." + NAME):
    print("already built:", NAME)
else:
    build()
