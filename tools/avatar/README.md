# Elena v3 — how the avatar is built

The avatar is the team's own Blender character (MPFB / MakeHuman base). The `.blend` file and the
uncompressed reference exports are not in this repository. The optimised models (`elena-v3.glb`,
`daniela.glb`, `lucia.glb`, about 2 MB each) are in `apps/web/public/avatars/`. Which case uses
which model is set in `MODEL_FOR_CASE` in `apps/web/src/providers/avatar/tuning.ts`.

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

## Daniela and Lucia (variants of Elena)

Both are copies of Elena's export character inside the same `.blend`, with the same rig, vertex
order and facial shape keys, so lip-sync, expressions and gestures work unchanged.

1. `node tools/avatar/make_variant_textures.cjs <dir> <out>` — hair, eye, brow and top colours.
2. `build_variant.py` with a config from `variants.json` (replace `__CFG__`) — copies the character,
   changes the face (re-mixed MakeHuman macro shapes of the source character, a little of some
   expression shapes baked into the resting face, width changes in height bands), moves eyes,
   teeth, brows, lashes and hair with the skin, cuts or shortens the hair, sets skin tone and
   textures. `remove_variant.py` deletes a variant so it can be built again.
3. `retint_variant.py` — re-reads textures and skin tone after a colour change.
4. `export_glb.py` with `__ARM__` = `Armature.daniela` / `Armature.lucia`, then the same optimise
   and validate steps as above.

| Patient | Face | Hair | Eyes | Top |
|---------|------|------|------|-----|
| Elena Ruiz | as built by the team | dark brown, long | brown | charcoal |
| Daniela Weber | heart-shaped: narrower jaw and nose, arched brows, pink lips | dark blonde bob | blue-grey | slate blue |
| Lucia Ferri | rounder: fuller cheeks and lips, deeper lip colour | auburn, long | hazel-green | burgundy |

Three experimental male characters (branch `male-test`) are the same female rig reshaped by
position, because the source file has no male shape targets: wider jaw and nose, lower brows,
thicker neck, flat chest and straighter waist, the "old" macro shapes for age, a beard shadow in
the skin texture. Arms, hands, legs and the garment mesh are unchanged, so this is an
approximation, not a male base mesh.

| Patient | Model | Hair | Build and face | Top |
|---------|-------|------|----------------|-----|
| Ben Hartmann, 29 | `ben.glb` (variant `ben`: the `marek` build without the age shapes) | dark brown, cut above the ears | medium build | petrol blue |
| Paulo Mendes, 48 | `paulo.glb` (variant `stefan`) | bald | stocky, broad jaw and nose, blue eyes | navy with pale stripes, dark sleeves |
| Viktor Hartmann, 63 | `viktor.glb` | grey, cropped | lean, long chin | ochre with brown sleeves |

`trousers.py` turns the shorts of the men's garment into long trousers: each leg opening is
extruded to the ankle in rings that follow the leg underneath. The sleeves and trousers take the
second colour of the garment texture.

The three share one body and one garment mesh; Daniela's bob is the same hair mesh cut at the jaw.

## What was deliberately not done

- No skin normal map. The photographed skin texture has row noise at pore scale; a normal map
  derived from it rendered as streaks on the face. Procedural pore noise was not used instead.
- No geometry changes to face, hands or hair. The facial rig depends on the topology.
- No new hair asset: the existing hair cards are kept, with changed colour and shading only.

## Assets and licences

| Asset | Source | Licence | Status |
|-------|--------|---------|--------|
| Body mesh, rig, eyes, teeth, tongue, brows, lashes, hair `long01`, clothes `female_casualsuit02`, skin `toigo_light_skin_female_bronze` | MakeHuman / MPFB asset library, as used by the teammate who built the character | CC0 1.0 for every asset used, as recorded by the teammate who built the character in `THIRD_PARTY_NOTICES.md` | not re-checked independently for v3 |
| Top colour texture `elena_top_diffuse` | made by the team | team's own | — |
| All `elena_*` textures | derived from the textures above by `make_textures.cjs` | same as their source | — |
| Facial shape keys (ARKit set, Oculus visemes) | created in the teammate's export pipeline (TalkingHead MPFB workflow) | — | unchanged |

No paid, generated or scanned assets were added. No environment map or other third-party file
was downloaded for v3.
