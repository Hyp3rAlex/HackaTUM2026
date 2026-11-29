# Turns the shorts of a variant's garment into long trousers: each leg opening is extruded down to
# the ankle in rings that follow the leg underneath (centre and radius are measured on the body
# mesh), weighted to the thigh above the knee and to the lower leg below it. Runs once per variant.
# Replace __NAME__ with the variant name (e.g. ben).
import bpy, bmesh
from mathutils import Vector

NAME = "__NAME__"; CAP = NAME.capitalize()
obj = bpy.data.objects[CAP + ".female_casualsuit02"]
body = bpy.data.objects[CAP + ".body"].data
arm = bpy.data.objects["Armature." + NAME].data
ANKLE_RADIUS = 0.082     # hem width at the ankle: straight-leg trousers
CLEARANCE = 0.016        # cloth stays this far outside the skin
STEP = 0.055

def smooth(a, b, v):
    t = min(1.0, max(0.0, (v - a) / (b - a)))
    return t * t * (3 - 2 * t)

def leg_at(z, side):
    """Centre and radius of the leg skin at height z on one side (side = +1 patient's left)."""
    band = [v.co for v in body.vertices if abs(v.co.z - z) < 0.016 and v.co.x * side > 0.02]
    if not band: return None
    cx = sum(c.x for c in band) / len(band); cy = sum(c.y for c in band) / len(band)
    return Vector((cx, cy, z)), max(((c.x - cx) ** 2 + (c.y - cy) ** 2) ** 0.5 for c in band)

def build():
    me = obj.data
    bpy.context.view_layer.objects.active = obj
    if me.shape_keys: bpy.ops.object.shape_key_remove(all=True)   # only an unused Basis key
    for group in ("LeftLeg", "RightLeg"):
        if obj.vertex_groups.get(group) is None: obj.vertex_groups.new(name=group)
    gi = {g.name: g.index for g in obj.vertex_groups}
    bm = bmesh.new(); bm.from_mesh(me)
    dl = bm.verts.layers.deform.verify(); uvl = bm.loops.layers.uv.verify()

    # the two leg openings: the lowest boundary loops
    seen = set(); loops = []
    for e in bm.edges:
        if not e.is_boundary or e in seen: continue
        ring = [e.verts[0], e.verts[1]]; seen.add(e)
        while True:
            nxt = None
            for cand in ring[-1].link_edges:
                if cand.is_boundary and cand not in seen:
                    nxt = cand; break
            if nxt is None: break
            seen.add(nxt); other = nxt.other_vert(ring[-1])
            if other == ring[0]: break
            ring.append(other)
        loops.append(ring)
    legs = sorted([r for r in loops if len(r) >= 20], key=min_z)[:2]

    made = 0
    for ring in legs:
        centre = Vector((sum(v.co.x for v in ring), sum(v.co.y for v in ring), sum(v.co.z for v in ring))) / len(ring)
        side = 1 if centre.x > 0 else -1
        thigh = gi["LeftUpLeg" if side > 0 else "RightUpLeg"]; shin = gi["LeftLeg" if side > 0 else "RightLeg"]
        knee = arm.bones["LeftLeg" if side > 0 else "RightLeg"].head_local.z
        ankle = arm.bones["LeftFoot" if side > 0 else "RightFoot"].head_local.z + 0.045
        hem_radius = max(((v.co.x - centre.x) ** 2 + (v.co.y - centre.y) ** 2) ** 0.5 for v in ring)
        uvs = []; mats = []
        for v in ring:
            loop = v.link_loops[0]; uvs.append(loop[uvl].uv.copy()); mats.append(loop.face.material_index)
        prev = ring; top = centre.z; z = top - STEP; count = len(ring)
        while True:
            last = z <= ankle
            if last: z = ankle
            t = (top - z) / (top - ankle)
            measured = leg_at(z, side)
            c = measured[0] if measured else Vector((centre.x, centre.y, z))
            # the first rings stay close to the opening so the cloth does not kink at the old hem
            c = Vector((centre.x + (c.x - centre.x) * smooth(0.0, 0.25, t), centre.y + (c.y - centre.y) * smooth(0.0, 0.25, t), z))
            radius = max(hem_radius + (ANKLE_RADIUS - hem_radius) * t, (measured[1] if measured else 0.0) + CLEARANCE)
            new = []
            for v in ring:
                offset = Vector((v.co.x - centre.x, v.co.y - centre.y, 0.0)) * (radius / hem_radius)
                nv = bm.verts.new((c.x + offset.x, c.y + offset.y, z + (v.co.z - centre.z) * (1.0 - smooth(0.0, 0.4, t))))
                w = smooth(knee + 0.07, knee - 0.07, nv.co.z)      # 0 above the knee, 1 below
                if w < 1.0: nv[dl][thigh] = 1.0 - w
                if w > 0.0: nv[dl][shin] = w
                new.append(nv)
            for i in range(count):
                j = (i + 1) % count
                face = bm.faces.new((prev[i], prev[j], new[j], new[i]))
                face.smooth = True; face.material_index = mats[i]
                for loop in face.loops:
                    k = i if loop.vert in (prev[i], new[i]) else j
                    loop[uvl].uv = uvs[k]
                made += 1
            prev = new
            if last: break
            z -= STEP
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(me); bm.free(); me.update()
    obj["v3_trousers"] = True
    print("trousers for", NAME, ": faces added", made, "| verts now", len(me.vertices))

def min_z(ring):
    return min(v.co.z for v in ring)

if obj.get("v3_trousers"):
    print("already has trousers:", NAME)
else:
    build()
