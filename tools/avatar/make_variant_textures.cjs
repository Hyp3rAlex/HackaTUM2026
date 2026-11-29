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
  daniela: { hair: [[0.26, 0.19, 0.11], [0.80, 0.66, 0.44]], iris: [0.50, 0.66, 0.82], irisGain: 1.25, brow: [1.0, 0.82, 0.6], browAlpha: 0.8, top: [0.19, 0.26, 0.37], lips: [0.74, 0.40, 0.42], lipMix: 0.5, blush: 0.9 },
  // Lucia Ferri: copper-auburn hair, hazel-green eyes, burgundy top.
  lucia: { hair: [[0.11, 0.045, 0.03], [0.44, 0.2, 0.115]], iris: [0.60, 0.62, 0.34], irisGain: 1.1, brow: [0.45, 0.29, 0.22], browAlpha: 0.85, top: [0.40, 0.14, 0.18], lips: [0.68, 0.27, 0.30], lipMix: 0.52, blush: 1.2 },
  // Marek Nowak, 52: short dark hair going grey, brown eyes, grey-green T-shirt.
  marek: { hair: [[0.07, 0.06, 0.055], [0.42, 0.39, 0.36]], iris: [0.62, 0.5, 0.4], irisGain: 0.85, brow: [0.36, 0.31, 0.28], browAlpha: 1.6, top: [0.22, 0.27, 0.24], lips: [0, 0, 0], lipMix: 0, blush: 0, lash: 1.0, beard: 0.2 },
  // Ben Hartmann, 29: Marek's build and cut, younger: dark brown hair without grey, lighter beard shadow, petrol-blue T-shirt.
  ben: { hair: [[0.06, 0.04, 0.03], [0.34, 0.24, 0.16]], iris: [0.62, 0.5, 0.4], irisGain: 0.85, brow: [0.36, 0.3, 0.26], browAlpha: 1.4, top: [0.13, 0.27, 0.33], lips: [0, 0, 0], lipMix: 0, blush: 0.2, lash: 1.0, beard: 0.12 },
  // Stefan Brandt, 58: bald, blue eyes, heavier beard shadow, navy shirt with pale stripes over dark lower pieces.
  stefan: { hair: [[0.2, 0.18, 0.16], [0.5, 0.47, 0.44]], iris: [0.46, 0.6, 0.74], irisGain: 1.15, brow: [0.5, 0.44, 0.38], browAlpha: 1.5, top: [0.13, 0.18, 0.3], topStripe: { color: [0.62, 0.66, 0.7], period: 96, width: 20 }, topLower: [0.1, 0.11, 0.13], lips: [0, 0, 0], lipMix: 0, blush: 0.6, lash: 1.0, beard: 0.3 },
  // Viktor Hartmann, 63: cropped grey hair, grey-green eyes, ochre shirt with brown lower pieces.
  viktor: { hair: [[0.3, 0.3, 0.3], [0.82, 0.82, 0.8]], iris: [0.52, 0.6, 0.5], irisGain: 1.0, brow: [0.75, 0.73, 0.7], browAlpha: 1.5, top: [0.5, 0.36, 0.13], topLower: [0.2, 0.14, 0.1], lips: [0, 0, 0], lipMix: 0, blush: 0.3, lash: 1.0, beard: 0.18 },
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
    for (let i = 0; i < N * N; i++) { for (let c = 0; c < 3; c++) o[i * 4 + c] = Math.round(px[i * 4 + c] * v.brow[c]); o[i * 4 + 3] = Math.min(255, Math.round(px[i * 4 + 3] * v.browAlpha)); }
    await save(o, N, 4, `${name}_brow_color.png`);
  }
  { // lashes: darker and denser
    const N = 512; const px = await raw(find(/eyelashes01/), N); const o = Buffer.from(px);
    for (let i = 0; i < N * N; i++) { for (let c = 0; c < 3; c++) o[i * 4 + c] = Math.round(px[i * 4 + c] * 0.45); o[i * 4 + 3] = Math.min(255, Math.round(px[i * 4 + 3] * (v.lash ?? 1.8))); }
    await save(o, N, 4, `${name}_lash_color.png`);
  }
  { // skin: the v3 skin with lip colour and a little blush (face island: forehead towards -x, chin towards +x)
    const N = 2048; const px = await raw(path.join(out, 'elena_skin_color.png'), N, 3); const o = Buffer.from(px);
    const blob = (x, y, cx, cy, rx, ry) => Math.exp(-(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2));
    for (let y = 600; y < 1500; y++) for (let x = 1650; x < 2048; x++) {
      const i = (y * N + x) * 3; let r = px[i], g = px[i + 1], b = px[i + 2];
      // lips are told from skin by their lower green-to-red ratio, inside a tight area around the mouth
      const lips = smooth(0.69, 0.62, g / Math.max(1, r)) * Math.min(1, 1.3 * blob(x, y, 1870, 1056, 34, 78)) * v.lipMix;
      if (lips > 0) { const L = lum(r, g, b) / 0.62; r += (Math.min(255, v.lips[0] * L * 255) - r) * lips; g += (Math.min(255, v.lips[1] * L * 255) - g) * lips; b += (Math.min(255, v.lips[2] * L * 255) - b) * lips; }
      const cheek = (blob(x, y, 1790, 900, 75, 85) + blob(x, y, 1790, 1208, 75, 85)) * v.blush;
      r += 4 * cheek; g -= 3 * cheek; b -= 2 * cheek;
      if (v.beard) { // beard shadow: chin, jaw and upper lip a little darker and greyer, lips left alone
        const lipArea = smooth(0.71, 0.63, g / Math.max(1, r)) * Math.min(1, 1.4 * blob(x, y, 1870, 1056, 36, 92));
        const beard = Math.min(1, Math.max(blob(x, y, 1945, 1056, 95, 200), 0.8 * blob(x, y, 1846, 1056, 16, 75))) * (1 - lipArea) * v.beard;
        const grey = 0.299 * r + 0.587 * g + 0.114 * b;
        r = (r + (grey - r) * 0.35 * beard / v.beard * 0.6) * (1 - beard); g = (g + (grey - g) * 0.2 * beard / v.beard * 0.6) * (1 - beard); b = (b + (grey * 1.04 - b) * 0.2 * beard / v.beard * 0.6) * (1 - beard);
      }
      o[i] = Math.max(0, Math.min(255, Math.round(r))); o[i + 1] = Math.max(0, Math.min(255, Math.round(g))); o[i + 2] = Math.max(0, Math.min(255, Math.round(b)));
    }
    await save(o, N, 3, `${name}_skin_color.png`);
  }
  { const N = 2048; const px = await raw(find(/top_diffuse/), N, 3); const o = Buffer.alloc(N * N * 3); let mean = 0;
    for (let i = 0; i < N * N; i++) mean += lum(px[i * 3], px[i * 3 + 1], px[i * 3 + 2]); mean /= N * N;
    for (let i = 0; i < N * N; i++) { const k = Math.pow(lum(px[i * 3], px[i * 3 + 1], px[i * 3 + 2]) / mean, 1.25); const y = Math.floor(i / N); let col = v.top;
      // The upper part of the layout holds the two large body panels: a second colour below it and
      // optional stripes on the panels give a different garment look on the same mesh.
      if (v.topLower && y > N * 0.42) col = v.topLower;
      else if (v.topStripe && y % v.topStripe.period < v.topStripe.width) col = v.topStripe.color;
      for (let c = 0; c < 3; c++) o[i * 3 + c] = Math.max(0, Math.min(255, Math.round(k * col[c] * 255))); }
    await save(o, N, 3, `${name}_top_color.png`);
  }
}
(async () => { fs.mkdirSync(out, { recursive: true }); for (const [name, v] of Object.entries(VARIANTS)) await variant(name, v); console.log(fs.readdirSync(out).filter((f) => new RegExp(`^(${Object.keys(VARIANTS).join('|')})_`).test(f)).length, 'files'); })();
