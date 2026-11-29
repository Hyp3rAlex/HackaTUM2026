// Hair, eye, brow and clothing textures for the variants of Elena's model (same UVs, new colours).
// usage (needs sharp): node make_variant_textures.cjs <dir with extracted textures> <output dir>
const sharp = require('sharp'); const fs = require('fs'); const path = require('path');
const [src, out] = process.argv.slice(2);
const find = (re) => path.join(src, fs.readdirSync(src).find((f) => re.test(f) && !f.startsWith('_')));
const raw = async (file, size, ch = 4) => { const im = sharp(file).resize(size, size, { kernel: 'lanczos3' }); const { data } = await (ch === 4 ? im.ensureAlpha() : im.removeAlpha()).raw().toBuffer({ resolveWithObject: true }); return data; };
const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const lum = (r, g, b) => (0.299 * r + 0.587 * g + 0.114 * b) / 255;
const save = (buf, n, ch, name) => sharp(buf, { raw: { width: n, height: n, channels: ch } }).png({ compressionLevel: 9 }).toFile(path.join(out, name));

const VARIANTS = {
  // Daniela Weber: dark-blonde hair, blue-grey eyes, slate-blue top.
  daniela: { hair: [[0.26, 0.19, 0.11], [0.80, 0.66, 0.44]], iris: [0.50, 0.66, 0.82], irisGain: 1.25, brow: [1.05, 0.86, 0.62], top: [0.19, 0.26, 0.37] },
  // Lucia Ferri: copper-auburn hair, hazel-green eyes, burgundy top.
  lucia: { hair: [[0.11, 0.045, 0.03], [0.44, 0.2, 0.115]], iris: [0.60, 0.62, 0.34], irisGain: 1.1, brow: [0.42, 0.27, 0.2], top: [0.40, 0.14, 0.18] },
};

async function variant(name, v) {
  { // hair: luminance of the original (gloss band tamed) mapped onto the new colour ramp
    const N = 2048; const px = await raw(find(/long01/), N); const o = Buffer.from(px);
    for (let i = 0; i < N * N; i++) { let L = lum(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]); L = L < 0.3 ? L : 0.3 + (L - 0.3) * 0.5; const t = Math.pow(Math.min(1, L / 0.5), 0.85); for (let c = 0; c < 3; c++) o[i * 4 + c] = Math.round((v.hair[0][c] + (v.hair[1][c] - v.hair[0][c]) * t) * 255); }
    await save(o, N, 4, `${name}_hair_color.png`);
  }
  { // eyes: the original iris fibres in a new colour
    const N = 1024; const px = await raw(find(/brown_eye/), N); const o = Buffer.from(px);
    for (let i = 0; i < N * N; i++) { const r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2]; const iris = px[i * 4 + 3] > 128 ? smooth(0.07, 0.18, (r - b) / 255) : 0;
      if (iris > 0) { const k = Math.pow(lum(r, g, b), 0.8) * 255 * v.irisGain; o[i * 4] = Math.min(255, Math.round(r + (k * v.iris[0] - r) * iris)); o[i * 4 + 1] = Math.min(255, Math.round(g + (k * v.iris[1] - g) * iris)); o[i * 4 + 2] = Math.min(255, Math.round(b + (k * v.iris[2] - b) * iris)); }
      else if (px[i * 4 + 3] > 200 && lum(r, g, b) > 0.45) { o[i * 4] = Math.min(255, Math.round(r * 1.04)); o[i * 4 + 1] = Math.min(255, Math.round(g * 1.02)); } }
    await save(o, N, 4, `${name}_eye_color.png`);
  }
  { const N = 512; const px = await raw(find(/eyebrow001/), N); const o = Buffer.from(px);
    for (let i = 0; i < N * N; i++) { for (let c = 0; c < 3; c++) o[i * 4 + c] = Math.round(px[i * 4 + c] * v.brow[c]); o[i * 4 + 3] = Math.min(255, Math.round(px[i * 4 + 3] * 1.3)); }
    await save(o, N, 4, `${name}_brow_color.png`);
  }
  { const N = 2048; const px = await raw(find(/top_diffuse/), N, 3); const o = Buffer.alloc(N * N * 3); let mean = 0;
    for (let i = 0; i < N * N; i++) mean += lum(px[i * 3], px[i * 3 + 1], px[i * 3 + 2]); mean /= N * N;
    for (let i = 0; i < N * N; i++) { const k = Math.pow(lum(px[i * 3], px[i * 3 + 1], px[i * 3 + 2]) / mean, 1.25); for (let c = 0; c < 3; c++) o[i * 3 + c] = Math.max(0, Math.min(255, Math.round(k * v.top[c] * 255))); }
    await save(o, N, 3, `${name}_top_color.png`);
  }
}
(async () => { fs.mkdirSync(out, { recursive: true }); for (const [name, v] of Object.entries(VARIANTS)) await variant(name, v); console.log(fs.readdirSync(out).filter((f) => /^(daniela|lucia)_/.test(f)).join(' ')); })();
