#!/usr/bin/env node
/**
 * Checks an avatar GLB against what Sentia's TalkingHead runtime needs: skeleton, lip-sync and
 * expression morph targets (with a real deformation, not just a name), geometry and texture budget.
 *
 *   node scripts/validate-avatar.mjs [file.glb ...]     default: apps/web/public/avatars/elena-v3.glb
 *
 * Reads the GLB itself (JSON chunk and image headers). Plain Node, no dependencies. A pass here
 * means the file is structurally usable; how it looks and moves is checked in the browser.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const files = process.argv.slice(2);
if (files.length === 0) files.push(join(root, 'apps/web/public/avatars/elena-v3.glb'));

const VISEMES = ['aa', 'CH', 'DD', 'E', 'FF', 'I', 'kk', 'nn', 'O', 'PP', 'RR', 'sil', 'SS', 'TH', 'U'].map((v) => `viseme_${v}`);
const ARKIT = ['browDownLeft', 'browDownRight', 'browInnerUp', 'browOuterUpLeft', 'browOuterUpRight', 'cheekPuff', 'cheekSquintLeft', 'cheekSquintRight', 'eyeBlinkLeft', 'eyeBlinkRight', 'eyeLookDownLeft', 'eyeLookDownRight', 'eyeLookInLeft', 'eyeLookInRight', 'eyeLookOutLeft', 'eyeLookOutRight', 'eyeLookUpLeft', 'eyeLookUpRight', 'eyeSquintLeft', 'eyeSquintRight', 'eyeWideLeft', 'eyeWideRight', 'jawForward', 'jawLeft', 'jawOpen', 'jawRight', 'mouthClose', 'mouthDimpleLeft', 'mouthDimpleRight', 'mouthFrownLeft', 'mouthFrownRight', 'mouthFunnel', 'mouthLeft', 'mouthLowerDownLeft', 'mouthLowerDownRight', 'mouthPressLeft', 'mouthPressRight', 'mouthPucker', 'mouthRight', 'mouthRollLower', 'mouthRollUpper', 'mouthShrugLower', 'mouthShrugUpper', 'mouthSmileLeft', 'mouthSmileRight', 'mouthStretchLeft', 'mouthStretchRight', 'mouthUpperUpLeft', 'mouthUpperUpRight', 'noseSneerLeft', 'noseSneerRight', 'tongueOut'];
const BONES = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'LeftEye', 'RightEye', 'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot',
  ...['Left', 'Right'].flatMap((s) => ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'].flatMap((f) => [1, 2, 3].map((n) => `${s}Hand${f}${n}`)))];
const LIMITS = { triangles: 100_000, megabytes: 25, textureSize: 2048, drawCalls: 20 };

function imageSize(bytes, mime) {
  if (mime === 'image/png') return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  if (mime === 'image/webp') {
    const kind = bytes.toString('ascii', 12, 16);
    if (kind === 'VP8X') return [1 + bytes.readUIntLE(24, 3), 1 + bytes.readUIntLE(27, 3)];
    if (kind === 'VP8 ') return [bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff];
    if (kind === 'VP8L') { const b = bytes.readUInt32LE(21); return [1 + (b & 0x3fff), 1 + ((b >> 14) & 0x3fff)]; }
  }
  if (mime === 'image/jpeg') { let i = 2; while (i < bytes.length) { const m = bytes[i + 1]; const len = bytes.readUInt16BE(i + 2); if (m >= 0xc0 && m <= 0xc3) return [bytes.readUInt16BE(i + 7), bytes.readUInt16BE(i + 5)]; i += 2 + len; } }
  return [0, 0];
}

export function inspectAvatar(file) {
  const glb = readFileSync(file);
  if (glb.readUInt32LE(0) !== 0x46546c67) throw new Error('not a GLB file');
  const jsonLength = glb.readUInt32LE(12);
  const gltf = JSON.parse(glb.subarray(20, 20 + jsonLength).toString('utf8'));
  const bin = glb.subarray(20 + jsonLength + 8);
  const problems = [];
  const notes = [];

  const joints = new Set((gltf.skins ?? []).flatMap((skin) => skin.joints.map((j) => gltf.nodes[j].name)));
  const missingBones = BONES.filter((b) => !joints.has(b));
  if (missingBones.length) problems.push(`missing bones: ${missingBones.join(', ')}`);
  if (!joints.has('Jaw')) notes.push('no Jaw bone (the jaw is morph-driven)');

  let triangles = 0;
  const morphs = new Map(); // name -> largest displacement over all meshes (model units), or null when unknown
  const meshes = [];
  const compressed = (gltf.extensionsUsed ?? []).includes('EXT_meshopt_compression');
  for (const mesh of gltf.meshes ?? []) {
    const names = mesh.extras?.targetNames ?? [];
    let meshTriangles = 0;
    for (const primitive of mesh.primitives) {
      meshTriangles += (gltf.accessors[primitive.indices]?.count ?? 0) / 3;
      (primitive.targets ?? []).forEach((target, index) => {
        const accessor = gltf.accessors[target.POSITION];
        const name = names[index] ?? `#${index}`;
        let reach = null;
        if (accessor?.min && accessor?.max) reach = Math.max(...accessor.min.map(Math.abs), ...accessor.max.map(Math.abs));
        // Quantised accessors are integers; the node scale converts them, so only zero/non-zero is meaningful there.
        const previous = morphs.get(name);
        morphs.set(name, reach === null ? previous ?? null : Math.max(previous ?? 0, reach));
      });
    }
    triangles += meshTriangles;
    meshes.push({ name: mesh.name, triangles: meshTriangles, morphs: names.length, skinned: mesh.primitives.every((p) => p.attributes.JOINTS_0 !== undefined && p.attributes.WEIGHTS_0 !== undefined) });
  }
  const required = [...VISEMES, ...ARKIT];
  const missingMorphs = required.filter((name) => !morphs.has(name));
  if (missingMorphs.length) problems.push(`missing morph targets: ${missingMorphs.join(', ')}`);
  // viseme_sil is the closed, silent mouth: no deformation is correct for it.
  const empty = required.filter((name) => name !== 'viseme_sil' && morphs.get(name) === 0);
  if (empty.length) problems.push(`morph targets without any deformation: ${empty.join(', ')}`);
  const unskinned = meshes.filter((m) => !m.skinned).map((m) => m.name);
  if (unskinned.length) problems.push(`meshes without skin weights: ${unskinned.join(', ')}`);
  if (triangles > LIMITS.triangles) problems.push(`${triangles} triangles exceed ${LIMITS.triangles}`);

  const textures = (gltf.images ?? []).map((image) => {
    const view = gltf.bufferViews[image.bufferView];
    const bytes = bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
    const [width, height] = imageSize(bytes, image.mimeType);
    if (Math.max(width, height) > LIMITS.textureSize) problems.push(`texture ${image.name} is ${width}x${height}`);
    return { name: image.name, format: image.mimeType.replace('image/', ''), width, height, kilobytes: Math.round(view.byteLength / 1024) };
  });
  const megabytes = glb.length / 1_048_576;
  if (megabytes > LIMITS.megabytes) problems.push(`${megabytes.toFixed(1)} MB exceed ${LIMITS.megabytes} MB`);
  const drawCalls = (gltf.meshes ?? []).reduce((n, m) => n + m.primitives.length, 0);
  if (drawCalls > LIMITS.drawCalls) problems.push(`${drawCalls} draw calls exceed ${LIMITS.drawCalls}`);
  // Decoded texture memory with mipmaps (4 bytes per pixel x 4/3), which a small compressed file hides.
  const textureMemoryMb = textures.reduce((sum, t) => sum + (t.width * t.height * 4 * 4) / 3, 0) / 1_048_576;

  return { file, megabytes, extensions: gltf.extensionsUsed ?? [], bones: joints.size, meshes, triangles, drawCalls, materials: (gltf.materials ?? []).length, textures, textureMemoryMb, morphTargets: morphs.size, deformationChecked: !compressed, problems, notes };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let failed = false;
  for (const file of files) {
    if (!existsSync(file)) { console.log(`MISSING ${file}`); failed = true; continue; }
    const r = inspectAvatar(file);
    console.log(`\n${r.file}`);
    console.log(`  ${r.megabytes.toFixed(2)} MB, ${r.triangles} triangles, ${r.drawCalls} draw calls, ${r.materials} materials, ${r.bones} bones, ${r.morphTargets} distinct morph targets`);
    console.log(`  extensions: ${r.extensions.join(', ') || 'none'}`);
    for (const m of r.meshes) console.log(`  mesh ${m.name.padEnd(26)} ${String(m.triangles).padStart(6)} tris  ${String(m.morphs).padStart(2)} morphs  ${m.skinned ? 'skinned' : 'NOT SKINNED'}`);
    for (const t of r.textures) console.log(`  texture ${String(t.name).padEnd(22)} ${t.format.padEnd(5)} ${t.width}x${t.height}  ${t.kilobytes} KB`);
    console.log(`  decoded texture memory about ${r.textureMemoryMb.toFixed(0)} MB`);
    console.log(`  morph deformation ${r.deformationChecked ? 'checked from accessor bounds' : 'present in all targets (quantised file: check exact reach on the reference export)'}`);
    for (const note of r.notes) console.log(`  note: ${note}`);
    if (r.problems.length) { failed = true; for (const p of r.problems) console.log(`  FAIL ${p}`); } else console.log('  OK   skeleton, 15 visemes, 52 expression shapes, skinning and budgets');
  }
  process.exit(failed ? 1 : 0);
}
