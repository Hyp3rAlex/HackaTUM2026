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
| Patient avatar `elena.glb` (Elena Ruiz; also shown for Daniela Weber and Lucia Ferri) | CC0 1.0 for every asset used, as stated in the asset files and pack metadata | MakeHuman/MPFB system assets (base mesh, `high-poly` eyes, `eyebrow001`, `eyelashes01`, `teeth_base`, `tongue01`, `long01` hair, `female_casualsuit02` top); skin `toigo_light_skin_female_bronze` by MargaretToigo (MakeHuman pack skins01, http://www.makehumancommunity.org/node/1133); ARKit face units and visemes by Mika Suominen (packs faceunits01, visemes02) | Committed at `apps/web/public/avatars/elena.glb` (2.2 MB, force-added past the ignore rule). Built with Blender, MPFB and the TalkingHead add-on; colours changed, top texture cleaned (logo removed), compressed with glTF-Transform. |
| Patient avatars `elena-v3.glb`, `daniela.glb`, `lucia.glb` | Same assets and licences as `elena.glb` in the row above | Built from the same Blender character; textures recoloured and face shape re-mixed with the scripts in `tools/avatar/`. No further third-party asset was added |
| Consultation background `apps/web/public/backgrounds/home.webp` | CC0 1.0 | "Lythwood Room" HDRI from Poly Haven, https://polyhaven.com/a/lythwood_room | A crop of the tone-mapped panorama, blurred, desaturated and tinted (14 KB). |
| Speech fixtures `apps/web/public/fixtures/patient-test.wav`, `patient-test-2.wav` | Generated audio; the synthesis model Kokoro-82M is Apache-2.0 | Synthesized locally with Kokoro for lip-sync testing | Committed test fixtures. |

## Clinical source material

| Material | Licence | Origin | Use |
|---|---|---|---|
| PriMock57 consultation `day4_consultation06` (transcript and clinician's note) | CC BY 4.0 | Babylon Health; Papadopoulos Korfiatis, Moramarco, Sarac, Savkov: "PriMock57: A Dataset Of Primary Care Mock Consultations", ACL 2022. https://github.com/babylonhealth/primock57 | Adapted into `cases/headache-primock-06.json`: the medical facts and the patient's wording follow the source; each fact names its transcript time or note line. Changes: the patient's name and date of birth are replaced, and her backstory, lifestyle answers (marked "authored"), personality and emotion rules are written for VIP. The same medical history is used for two more patients, Daniela Weber (`cases/headache-primock-06b-daniela.json`) and Lucia Ferri (`cases/headache-primock-06c-lucia.json`): the facts and their sources are unchanged, their names, backstories, wording, personalities and emotion rules are written for VIP, and unlike the source patient they do not call themselves hypochondriac. The source data itself is not committed. |
| PriMock57 consultation `day1_consultation06` (transcript and clinician's note) | CC BY 4.0 | Babylon Health; Papadopoulos Korfiatis et al., ACL 2022; https://github.com/babylonhealth/primock57 | Adapted into `cases/breathless-primock-01.json` (Viktor Hartmann). Every fact names its source line; name, age, personality and wording are authored. No dataset file is copied into this repository. |
| PriMock57 consultations `day5_consultation09` and `day4_consultation05` (transcripts and clinicians' notes) | CC BY 4.0 | Same dataset and citation as above | Adapted into `cases/fatigue-primock-09.json` (Ben Hartmann) and `cases/tummy-primock-05.json` (Paulo Mendes): each medical fact names its transcript time or note line. Changes: names and dates are replaced or made relative; backstories, answers the source does not cover (marked "authored"), wording, personalities and emotion rules are written for VIP. The source data itself is not committed. |

## Tools run on demand (not dependencies)

| Tool | Licence | Use |
|---|---|---|
| glTF Transform CLI (`@gltf-transform/cli`) | MIT | Only when `node scripts/fetch-assets.mjs --optimize` is run (fetched via `npx`). |

## Geist (typeface)

- Package: `@fontsource-variable/geist` (self-hosted variable font files).
- Licence: SIL Open Font License 1.1. Copyright 2024 The Geist Project Authors.
- Bundled into the web build.
