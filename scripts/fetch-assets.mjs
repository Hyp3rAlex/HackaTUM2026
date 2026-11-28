#!/usr/bin/env node
/**
 * Downloads third-party runtime assets that are deliberately NOT committed.
 *
 *   node scripts/fetch-assets.mjs              download the placeholder avatar (idempotent)
 *   node scripts/fetch-assets.mjs --force      download again even if a valid copy exists
 *   node scripts/fetch-assets.mjs --optimize   additionally write a compressed copy
 *                                              (mpfb.opt.glb, meshopt + WebP) with gltf-transform
 *
 * Avatar: `mpfb.glb` from the TalkingHead repository (CC0, made with Blender + MPFB), pinned to
 * the v1.8.2 tag. It lands in apps/web/public/avatars/, which is gitignored.
 * HeadAudio's worklet and model are NOT copied here: the web app imports them from node_modules
 * with Vite's `?url`, which works in both `vite dev` and `vite build`.
 *
 * Plain Node (>= 20), no dependencies.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const avatarDir = join(repoRoot, 'apps', 'web', 'public', 'avatars');

const AVATAR = {
  name: 'mpfb.glb',
  url: 'https://raw.githubusercontent.com/met4citizen/TalkingHead/v1.8.2/avatars/mpfb.glb',
  bytes: 36_815_920,
  /** Git blob id of the file at tag v1.8.2 (sha1 of "blob <size>\0" + content). */
  gitBlobSha1: 'cd2ebbe1fe8bcbf3d5b2dfbf1262a7f76814e68f',
};
const OPTIMIZED_NAME = 'mpfb.opt.glb';

const args = new Set(process.argv.slice(2));
const force = args.has('--force');
const optimize = args.has('--optimize');

const rel = (path) => relative(repoRoot, path);
const mb = (bytes) => `${(bytes / 1_048_576).toFixed(1)} MB`;

async function gitBlobSha1(path) {
  const hash = createHash('sha1');
  hash.update(`blob ${statSync(path).size}\0`);
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}

async function isValid(path, spec) {
  if (!existsSync(path)) return false;
  if (statSync(path).size !== spec.bytes) return false;
  return (await gitBlobSha1(path)) === spec.gitBlobSha1;
}

async function download(spec, target) {
  const partial = `${target}.part`;
  console.log(`Downloading ${spec.url}`);
  const response = await fetch(spec.url, { redirect: 'follow' });
  if (!response.ok || !response.body) {
    throw new Error(`Download failed: HTTP ${response.status} ${response.statusText}`);
  }
  const total = Number(response.headers.get('content-length')) || spec.bytes;
  let received = 0;
  let lastPrinted = -10;
  const progress = new TransformStream({
    transform(chunk, controller) {
      received += chunk.byteLength;
      const percent = Math.floor((received / total) * 100);
      if (percent >= lastPrinted + 10) {
        lastPrinted = percent - (percent % 10);
        console.log(`  ${String(lastPrinted).padStart(3)}%  ${mb(received)} / ${mb(total)}`);
      }
      controller.enqueue(chunk);
    },
  });
  try {
    await pipeline(Readable.fromWeb(response.body.pipeThrough(progress)), createWriteStream(partial));
    if (!(await isValid(partial, spec))) {
      throw new Error(
        `Downloaded file failed verification (got ${statSync(partial).size} bytes, expected ${spec.bytes}).`,
      );
    }
    renameSync(partial, target);
  } catch (error) {
    rmSync(partial, { force: true });
    throw error;
  }
}

/** Reads the JSON chunk of a GLB and reports what matters for TalkingHead. */
async function inspectGlb(path) {
  const { open } = await import('node:fs/promises');
  const file = await open(path, 'r');
  try {
    const header = Buffer.alloc(20);
    await file.read(header, 0, 20, 0);
    if (header.toString('latin1', 0, 4) !== 'glTF') throw new Error('not a GLB file');
    const jsonLength = header.readUInt32LE(12);
    const json = Buffer.alloc(jsonLength);
    await file.read(json, 0, jsonLength, 20);
    const gltf = JSON.parse(json.toString('utf8'));
    const morphNames = new Set();
    for (const mesh of gltf.meshes ?? []) {
      for (const name of mesh.extras?.targetNames ?? []) morphNames.add(name);
    }
    const nodeNames = new Set((gltf.nodes ?? []).map((node) => node.name));
    return { morphNames, nodeNames, extensions: gltf.extensionsUsed ?? [] };
  } finally {
    await file.close();
  }
}

async function optimizeAvatar(source, target) {
  if (existsSync(target) && !force) {
    console.log(`OK   ${rel(target)} already exists (${mb(statSync(target).size)}); use --force to rebuild.`);
    return;
  }
  const temporary = join(dirname(target), `tmp-${OPTIMIZED_NAME}`);
  console.log('Optimizing with @gltf-transform/cli (first run downloads the tool via npx) ...');
  // Conservative: geometry is not simplified, joined, flattened or pruned, so the armature,
  // the bone names and every morph target TalkingHead needs are preserved.
  const result = spawnSync(
    'npx',
    [
      '--yes',
      '@gltf-transform/cli@4',
      'optimize',
      source,
      temporary,
      '--compress',
      'meshopt',
      '--texture-compress',
      'webp',
      '--texture-size',
      '2048',
      '--simplify',
      'false',
      '--join',
      'false',
      '--flatten',
      'false',
      '--instance',
      'false',
      '--palette',
      'false',
      '--prune',
      'false',
    ],
    { stdio: 'inherit', cwd: repoRoot },
  );
  if (result.status !== 0 || !existsSync(temporary)) {
    rmSync(temporary, { force: true });
    throw new Error('gltf-transform failed; the original mpfb.glb is untouched and remains the default.');
  }
  const before = await inspectGlb(source);
  const after = await inspectGlb(temporary);
  const lostMorphs = [...before.morphNames].filter((name) => !after.morphNames.has(name));
  const lostNodes = ['Armature', 'Hips', 'Head', 'Neck', 'LeftEye', 'RightEye'].filter(
    (name) => before.nodeNames.has(name) && !after.nodeNames.has(name),
  );
  if (lostMorphs.length > 0 || lostNodes.length > 0 || after.morphNames.size === 0) {
    rmSync(temporary, { force: true });
    throw new Error(
      `Optimized file lost data (morph targets: ${lostMorphs.join(', ') || 'none'}; nodes: ${lostNodes.join(', ') || 'none'}). Discarded.`,
    );
  }
  renameSync(temporary, target);
  console.log(
    `OK   ${rel(target)}  ${mb(statSync(source).size)} -> ${mb(statSync(target).size)}, ${after.morphNames.size} morph targets kept.`,
  );
  console.log(`     To use it: VITE_AVATAR_MODEL_URL=/avatars/${OPTIMIZED_NAME}`);
}

async function main() {
  mkdirSync(avatarDir, { recursive: true });
  const target = join(avatarDir, AVATAR.name);

  if (!force && (await isValid(target, AVATAR))) {
    console.log(`OK   ${rel(target)} already present and verified (${mb(AVATAR.bytes)}).`);
  } else {
    if (existsSync(target)) console.log(`${rel(target)} is missing, incomplete or --force was given; fetching.`);
    await download(AVATAR, target);
    console.log(`OK   ${rel(target)} downloaded and verified (${AVATAR.bytes} bytes, blob ${AVATAR.gitBlobSha1}).`);
  }

  if (optimize) await optimizeAvatar(target, join(avatarDir, OPTIMIZED_NAME));
}

main().catch((error) => {
  console.error(`FAILED: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
