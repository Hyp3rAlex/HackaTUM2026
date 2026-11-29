// Derives the v3 texture set from the textures packed in the model (extracted from the baseline GLB).
// usage (from the repo root, needs sharp): node make_textures.cjs <dir with extracted textures> <output dir>
const sharp = require('sharp'); const fs = require('fs'); const path = require('path');
const [src, out] = process.argv.slice(2);
const find = (re) => path.join(src, fs.readdirSync(src).find((f) => re.test(f) && !f.startsWith('_')));
const raw = async (file, size, ch = 4) => { const im = sharp(file).resize(size, size, { kernel: 'lanczos3' }); const { data } = await (ch === 4 ? im.ensureAlpha() : im.removeAlpha()).raw().toBuffer({ resolveWithObject: true }); return data; };
const gray = async (buf, n, sigma) => new Float32Array(await sharp(Buffer.from(buf.buffer), { raw: { width: n, height: n, channels: 1 } }).blur(sigma).raw().toBuffer());
const blob = (x, y, cx, cy, rx, ry) => Math.exp(-(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2));
const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

async function skin() {
  const N = 2048; const px = await raw(find(/Bronze/), N); const lum = new Uint8Array(N * N);
  for (let i = 0; i < N * N; i++) lum[i] = Math.round(0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2]);
  const deband = new Uint8Array(await sharp(Buffer.from(lum.buffer), { raw: { width: N, height: N, channels: 1 } }).convolve({ width: 3, height: 7, kernel: [0,1,0, 0,6,0, 0,15,0, 0,20,0, 0,15,0, 0,6,0, 0,1,0] }).raw().toBuffer());
  const fine = await gray(deband, N, 1.1); const low = await gray(deband, N, 7); const mid = await gray(deband, N, 3); const low2 = await gray(deband, N, 18);
  // Height from the photographed skin itself: pores and fine creases (fine - low) plus softer folds (mid - low2).
  const h = new Float32Array(N * N); for (let i = 0; i < N * N; i++) h[i] = mid[i] - low2[i]; // folds and creases only: the source has row noise at pore scale
  const normal = Buffer.alloc(N * N * 3); const K = 0.55;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const xm = Math.max(0, x - 1), xp = Math.min(N - 1, x + 1), ym = Math.max(0, y - 1), yp = Math.min(N - 1, y + 1);
    const dx = (h[y * N + xp] - h[y * N + xm]) * K, dy = (h[yp * N + x] - h[ym * N + x]) * K;
    const l = Math.hypot(dx, dy, 1); const i = (y * N + x) * 3;
    normal[i] = Math.round((-dx / l * 0.5 + 0.5) * 255); normal[i + 1] = Math.round((dy / l * 0.5 + 0.5) * 255); normal[i + 2] = Math.round((1 / l * 0.5 + 0.5) * 255);
  }
  await sharp(normal, { raw: { width: N, height: N, channels: 3 } }).png({ compressionLevel: 9 }).toFile(path.join(out, 'elena_skin_normal.png'));
  // Face island (rotated 90 degrees in this UV layout): forehead towards -x, chin towards +x.
  const color = Buffer.alloc(N * N * 3); const orm = Buffer.alloc(N * N * 3);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x; let r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2];
    const inFace = x > 1300 && y > 380 && y < 1740 ? 1 : 0;
    const red = (r - (g + b) / 2) / 255;
    const lips = inFace * smooth(0.15, 0.26, red) * blob(x, y, 1872, 1056, 75, 150);
    const cheeks = inFace * (blob(x, y, 1795, 905, 70, 75) + blob(x, y, 1795, 1203, 70, 75));
    const nose = inFace * blob(x, y, 1808, 1056, 55, 60);
    const underEye = inFace * (blob(x, y, 1742, 979, 20, 48) + blob(x, y, 1742, 1128, 20, 48));
    const tzone = inFace * Math.min(1, blob(x, y, 1600, 1056, 130, 260) + blob(x, y, 1770, 1056, 90, 50));
    // Colour variation: warmer cheeks and nose, slightly darker and cooler under the eyes, softer lips.
    const warm = cheeks * 0.55 + nose * 0.4;
    r += 7 * warm; g -= 5 * warm; b -= 4 * warm;
    r -= 4 * underEye; g -= 4 * underEye; b -= 2 * underEye;
    // A little more local contrast so pores read at consultation distance.
    const d = (mid[i] - low2[i]) * 0.25; r += d; g += d; b += d;
    color[i * 3] = Math.max(0, Math.min(255, Math.round(r))); color[i * 3 + 1] = Math.max(0, Math.min(255, Math.round(g))); color[i * 3 + 2] = Math.max(0, Math.min(255, Math.round(b)));
    // Roughness: skin 0.58, oilier T-zone and nose, moist lips, pores slightly rougher.
    let rough = 0.6 - 0.07 * tzone - 0.22 * lips + Math.max(-0.05, Math.min(0.07, -(mid[i] - low2[i]) * 0.012));
    orm[i * 3] = 255; orm[i * 3 + 1] = Math.round(Math.max(0.2, Math.min(0.85, rough)) * 255); orm[i * 3 + 2] = 0;
  }
  await sharp(color, { raw: { width: N, height: N, channels: 3 } }).png({ compressionLevel: 9 }).toFile(path.join(out, 'elena_skin_color.png'));
  await sharp(orm, { raw: { width: N, height: N, channels: 3 } }).resize(1024, 1024).png({ compressionLevel: 9 }).toFile(path.join(out, 'elena_skin_orm.png'));
}

async function eyes() {
  const N = 1024; const px = await raw(find(/brown_eye/), N); const o = Buffer.from(px);
  for (let i = 0; i < N * N; i++) {
    const r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2]; const sat = (Math.max(r, g, b) - Math.min(r, g, b)) / 255; const L = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    const iris = px[i * 4 + 3] > 128 ? smooth(0.07, 0.18, (r - b) / 255) : 0;
    if (iris > 0) { // red-brown iris -> natural dark brown with the original fibre detail kept
      const k = Math.pow(L, 0.9) * 255; o[i * 4] = Math.round(r + (k * 0.62 - r) * iris); o[i * 4 + 1] = Math.round(g + (k * 0.5 - g) * iris); o[i * 4 + 2] = Math.round(b + (k * 0.4 - b) * iris);
    } else if (px[i * 4 + 3] > 200 && L > 0.45) { // sclera: a touch warmer and less grey
      o[i * 4] = Math.min(255, Math.round(r * 1.04)); o[i * 4 + 1] = Math.min(255, Math.round(g * 1.02)); o[i * 4 + 2] = Math.round(b * 0.99);
    }
  }
  await sharp(o, { raw: { width: N, height: N, channels: 4 } }).png({ compressionLevel: 9 }).toFile(path.join(out, 'elena_eye_color.png'));
}

async function top() {
  const N = 2048; const px = await raw(find(/top_diffuse/), N, 3); const o = Buffer.alloc(N * N * 3); const T = [0.16, 0.165, 0.18]; // charcoal, as in the reference image
  let mean = 0; for (let i = 0; i < N * N; i++) mean += 0.299 * px[i * 3] + 0.587 * px[i * 3 + 1] + 0.114 * px[i * 3 + 2]; mean /= N * N;
  for (let i = 0; i < N * N; i++) { const L = (0.299 * px[i * 3] + 0.587 * px[i * 3 + 1] + 0.114 * px[i * 3 + 2]) / mean; const v = Math.pow(L, 1.25); for (let c = 0; c < 3; c++) o[i * 3 + c] = Math.max(0, Math.min(255, Math.round(v * T[c] * 255))); }
  await sharp(o, { raw: { width: N, height: N, channels: 3 } }).png({ compressionLevel: 9 }).toFile(path.join(out, 'elena_top_color.png'));
  await sharp(find(/casualsuit02_normal/)).resize(2048, 2048, { kernel: 'lanczos3' }).png({ compressionLevel: 9 }).toFile(path.join(out, 'elena_top_normal.png'));
}

async function hair() {
  const N = 2048; const px = await raw(find(/long01/), N); const o = Buffer.from(px);
  for (let i = 0; i < N * N; i++) { // tame the painted gloss band and move the red-brown towards dark brown
    const r = px[i * 4] / 255, g = px[i * 4 + 1] / 255, b = px[i * 4 + 2] / 255; const L = 0.299 * r + 0.587 * g + 0.114 * b; const L2 = L < 0.3 ? L : 0.3 + (L - 0.3) * 0.45; const k = L > 0.001 ? L2 / L : 1;
    const R = r * k, G = g * k, B = b * k; o[i * 4] = Math.round((R * 0.86 + L2 * 0.1) * 255); o[i * 4 + 1] = Math.round((G * 0.9 + L2 * 0.08) * 255); o[i * 4 + 2] = Math.round((B * 0.92 + L2 * 0.07) * 255);
  }
  await sharp(o, { raw: { width: N, height: N, channels: 4 } }).png({ compressionLevel: 9 }).toFile(path.join(out, 'elena_hair_color.png'));
}

async function teeth() {
  const N = 1024; const px = await raw(find(/teeth/), N); const o = Buffer.from(px);
  for (let i = 0; i < N * N; i++) { o[i * 4] = Math.round(px[i * 4] * 0.86); o[i * 4 + 1] = Math.round(px[i * 4 + 1] * 0.84); o[i * 4 + 2] = Math.round(px[i * 4 + 2] * 0.8); }
  await sharp(o, { raw: { width: N, height: N, channels: 4 } }).png({ compressionLevel: 9 }).toFile(path.join(out, 'elena_teeth_color.png'));
}

async function brows() {
  const N = 512; const px = await raw(find(/eyebrow001/), N); const o = Buffer.from(px);
  for (let i = 0; i < N * N; i++) { o[i * 4] = Math.round(px[i * 4] * 0.42); o[i * 4 + 1] = Math.round(px[i * 4 + 1] * 0.36); o[i * 4 + 2] = Math.round(px[i * 4 + 2] * 0.32); o[i * 4 + 3] = Math.min(255, Math.round(px[i * 4 + 3] * 1.35)); }
  await sharp(o, { raw: { width: N, height: N, channels: 4 } }).png({ compressionLevel: 9 }).toFile(path.join(out, 'elena_brow_color.png'));
}

(async () => { fs.mkdirSync(out, { recursive: true }); await Promise.all([skin(), eyes(), top(), hair(), brows(), teeth()]); for (const f of fs.readdirSync(out)) console.log(f, (fs.statSync(path.join(out, f)).size / 1024).toFixed(0) + ' KB'); })();
