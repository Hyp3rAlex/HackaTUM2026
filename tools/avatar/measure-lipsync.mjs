// usage: node tools/avatar/measure-lipsync.mjs [/avatars/model.glb] [0|1]   (needs the dev server on :5173; plays a fixture clip, no API calls)
// Measures how far the mouth trails (+) or leads (-) the sound: plays a fixture clip in the avatar lab,
// records mouth openness per rendered frame on the audio clock, and cross-correlates it with the clip's loudness.
import { chromium } from 'playwright';
const [model = '/avatars/elena-v3.glb', fixture = '0'] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 500, height: 400 }, deviceScaleFactor: 1 });
await page.routeWebSocket(/.*/, () => {});
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto(`http://localhost:5173/avatar-lab.html?model=${model}&view=head&t=${Date.now()}`);
await page.addStyleTag({ content: 'body{grid-template-columns:96px 1fr !important}' });
await page.click('#init');
await page.waitForFunction(() => /Ready in|Init failed/.test(document.querySelector('#status')?.textContent ?? ''), null, { timeout: 240000 });
const out = await page.evaluate(async (fixtureIndex) => {
  const a = window.__vipAvatar; const head = a.head; const ctx = head.audioCtx;
  head.renderer.shadowMap.enabled = false; head.renderer.setPixelRatio(0.5);
  const names = a.headAudio.visemeNames.filter((n) => n !== 'viseme_sil');
  // Drive the lip-sync update from a 10 ms timer instead of the (slow, headless) render loop, and
  // record the values it asks for: the timing of the control signal, independent of frame rate.
  const frames = []; const original = head.opt.update; head.opt.update = () => {};
  let last = performance.now();
  const timer = setInterval(() => { const now = performance.now(); original(now - last); last = now; let v = 0; for (const n of names) v = Math.max(v, head.mtAvatar[n]?.newvalue ?? 0); frames.push([ctx.currentTime, v, head.mtAvatar.jawOpen?.realtime ?? 0, 0, a.current ? a.current.startedAtCtx : -1]); }, 10);
  const url = [...document.querySelectorAll('script')].length && (await (await fetch('/src/lab/avatarLab.ts')).text()).match(/FIXTURES[^\[]*\[([^\]]*)\]/)[1].split(',').map((s) => s.trim().replace(/['"`]/g, '')).filter(Boolean)[fixtureIndex];
  const data = await (await fetch(url)).arrayBuffer();
  const decoded = await ctx.decodeAudioData(data.slice(0));
  const done = a.speak({ data, text: 'lag', segmentIndex: 99 });
  await done; await new Promise((r) => setTimeout(r, 300));
  clearInterval(timer); head.opt.update = original;
  const start = frames.find((f) => f[4] > 0)?.[4] ?? 0;
  const ch = decoded.getChannelData(0); const sr = decoded.sampleRate; const hop = Math.round(sr * 0.005); const env = [];
  for (let i = 0; i + hop <= ch.length; i += hop) { let s = 0; for (let k = i; k < i + hop; k++) s += ch[k] * ch[k]; env.push(Math.sqrt(s / hop)); }
  return { url, duration: decoded.duration, start, frames: frames.filter((f) => f[4] > 0 || f[0] < start + decoded.duration + 0.3).map((f) => [f[0] - start, f[1], f[2], f[3]]), env };
}, Number(fixture));
await browser.close();
const fr = out.frames.filter((f) => f[0] > -0.2 && f[0] < out.duration + 0.2);
const fps = fr.length / (fr[fr.length - 1][0] - fr[0][0]);
const peak = Math.max(...out.env); const loud = out.env.map((v) => Math.min(1, Math.max(0, (20 * Math.log10(Math.max(v / peak, 1e-4)) + 30) / 23)));
const loudAt = (t) => { const i = Math.round(t / 0.005); return i >= 0 && i < loud.length ? loud[i] : 0; };
function lag(series) { // series: [t, value]; returns lag (ms) maximising correlation of value(t) with loudness(t - lag)
  let best = [-1, 0];
  for (let ms = -200; ms <= 300; ms += 5) { let sxy = 0, sx = 0, sy = 0, sxx = 0, syy = 0, n = 0; for (const [t, v] of series) { const l = loudAt(t - ms / 1000); sxy += v * l; sx += v; sy += l; sxx += v * v; syy += l * l; n++; } const c = (n * sxy - sx * sy) / Math.sqrt(Math.max(1e-9, (n * sxx - sx * sx) * (n * syy - sy * sy))); if (c > best[0]) best = [c, ms]; }
  return { lagMs: best[1], correlation: Number(best[0].toFixed(2)) };
}
const open = fr.map((f) => [f[0], Math.max(f[1], f[2] * 3)]);
// onset delay: first moment the mouth is asked to open, relative to the first audible sound
const firstSound = loud.findIndex((v) => v > 0.25) * 0.005; const firstOpen = (open.find((f) => f[1] > 0.15) ?? [NaN])[0];
console.log(JSON.stringify({ model, clip: out.url, seconds: Number(out.duration.toFixed(2)), frames: fr.length, samplesPerSecond: Number(fps.toFixed(0)), mouthVsSound: lag(open), shapesOnly: lag(fr.map((f) => [f[0], f[1]])), jawOnly: lag(fr.map((f) => [f[0], f[2]])), onsetMs: Math.round((firstOpen - firstSound) * 1000), peakShape: Number(Math.max(...fr.map((f) => f[1])).toFixed(2)), peakJaw: Number(Math.max(...fr.map((f) => f[2])).toFixed(2)) }));
