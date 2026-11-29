# Elena v3 — how the avatar is built

The avatar is the team's own Blender character (MPFB / MakeHuman base). The `.blend` file and the
exported models are not in this repository; `apps/web/public/avatars/` is ignored by git. Put
`elena-v3.glb` there and Sentia picks it up automatically (see `AVATAR_CANDIDATES` in
`apps/web/src/providers/avatar/local.ts`).

## Pipeline

All Blender steps run in Blender 5.3 on the "export copy" character (armature `Armature`, hips at
1.0 m as TalkingHead expects). Paths at the top of each script point to the working folder and
need adjusting on another machine.

1. `export_glb.py` — exports only the export character as GLB (skin, 67 shape keys, no animation).
   Replace `__NAME__` with the output name.
2. `node tools/avatar/extract-textures.mjs <baseline.glb> <dir>` — dumps the packed textures.
3. `node tools/avatar/make_textures.cjs <dir> <out>` (needs `sharp`) — derives the v3 textures:
   skin colour with subtle variation, a skin roughness map, natural brown eyes, darker brows,
   a charcoal top, darker hair without the painted gloss band, slightly less white teeth.
4. `apply_materials.py` — loads those textures into the materials (idempotent).
5. `teeth_back.py` — moves the teeth 3 mm back in every shape key (runs once).
   `hair_smooth.py` — one subdivision level on the hair cards for a round silhouette (runs once).
6. `export_glb.py` again → `elena-v3-reference.glb`, then
   `npx @gltf-transform/cli@4 optimize ref.glb elena-v3.glb --compress meshopt --texture-compress webp --texture-size 2048 --simplify false --join false --flatten false --instance false --palette false --prune false`
7. `npm run validate:avatar -- <file.glb>` — skeleton, 15 visemes, 52 expression shapes, budgets.

## What was deliberately not done

- No skin normal map. The photographed skin texture has row noise at pore scale; a normal map
  derived from it rendered as streaks on the face. Procedural pore noise was not used instead.
- No geometry changes to face, hands or hair. The facial rig depends on the topology.
- No new hair asset: the existing hair cards are kept, with changed colour and shading only.

## Assets and licences

| Asset | Source | Licence | Status |
|-------|--------|---------|--------|
| Body mesh, rig, eyes, teeth, tongue, brows, lashes, hair `long01`, clothes `female_casualsuit02`, skin `toigo_light_skin_female_bronze` | MakeHuman / MPFB asset library, as used by the teammate who built the character | MakeHuman core assets are CC0; the licence of each community asset has NOT been re-checked for this release | to confirm before any public distribution of the model file |
| Top colour texture `elena_top_diffuse` | made by the team | team's own | — |
| All `elena_*` textures | derived from the textures above by `make_textures.cjs` | same as their source | — |
| Facial shape keys (ARKit set, Oculus visemes) | created in the teammate's export pipeline (TalkingHead MPFB workflow) | — | unchanged |

No paid, generated or scanned assets were added. No environment map or other third-party file
was downloaded for v3.
