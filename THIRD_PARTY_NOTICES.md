# Third-party notices

Third-party software and assets used by the browser avatar and its test fixtures. Licence texts
ship with each npm package under `node_modules/<package>/LICENSE`.

## Software (npm dependencies of `apps/web`)

| Component | Version | Licence | Copyright | Source |
|---|---|---|---|---|
| TalkingHead (`@met4citizen/talkinghead`) | 1.8.2 | MIT | Copyright (c) 2023-2024 Mika Suominen | https://github.com/met4citizen/TalkingHead |
| HeadAudio (`@met4citizen/headaudio`), including its viseme model `dist/model-en-mixed.bin` | 1.1.0 | MIT | Copyright (c) 2025 Mika Suominen | https://github.com/met4citizen/HeadAudio |
| three.js (`three`) | 0.186 | MIT | Copyright © 2010-2026 three.js authors | https://github.com/mrdoob/three.js |

## Assets

| Asset | Licence | Origin | How it gets here |
|---|---|---|---|
| Placeholder avatar `mpfb.glb` | CC0 1.0 (public domain dedication), as stated in the TalkingHead README | Created by the TalkingHead author with Blender and the MPFB (MakeHuman) extension; https://github.com/met4citizen/TalkingHead/blob/v1.8.2/avatars/mpfb.glb | NOT committed. `node scripts/fetch-assets.mjs` downloads it to `apps/web/public/avatars/` (gitignored). `--optimize` writes a recompressed copy `mpfb.opt.glb` of the same asset. |
| Patient avatar `elena.glb` (Elena Ruiz) | CC0 1.0: built from MakeHuman/MPFB 2 system assets (base mesh, skin, eyes, brows, lashes, teeth, tongue, `long01` hair, `female_casualsuit02` top), which are CC0; our own changes (tints, cleaned top texture, TalkingHead rig export, Meshopt/WebP compression) are released under the same terms | Built with Blender 5.3, MPFB 2.0.18 and the TalkingHead Blender add-on (tools only; their licences do not apply to the exported model) | Committed at `apps/web/public/avatars/elena.glb` (2.2 MB, force-added past the `avatars/` ignore rule). |
| Speech fixtures `apps/web/public/fixtures/patient-test.wav`, `patient-test-2.wav` | Generated audio; the synthesis model Kokoro-82M is Apache-2.0 | Synthesized locally with Kokoro for lip-sync testing | Committed test fixtures. |

## Clinical source material

| Material | Licence | Origin | Use |
|---|---|---|---|
| PriMock57 consultation `day4_consultation06` (transcript and clinician's note) | CC BY 4.0 | Babylon Health; Papadopoulos Korfiatis, Moramarco, Sarac, Savkov: "PriMock57: A Dataset Of Primary Care Mock Consultations", ACL 2022. https://github.com/babylonhealth/primock57 | Adapted into `cases/headache-primock-06.json`: the medical facts and the patient's wording follow the source; each fact names its transcript time or note line. Changes: the patient's name and date of birth are replaced, and her backstory, lifestyle answers (marked "authored"), personality and emotion rules are written for VIP. The source data itself is not committed. |

## Tools run on demand (not dependencies)

| Tool | Licence | Use |
|---|---|---|
| glTF Transform CLI (`@gltf-transform/cli`) | MIT | Only when `node scripts/fetch-assets.mjs --optimize` is run (fetched via `npx`). |
