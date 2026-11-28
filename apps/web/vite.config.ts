import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const apiTarget = process.env.VIP_API_URL ?? 'http://localhost:3001';
const fromRoot = (file: string) => fileURLToPath(new URL(file, import.meta.url));

// avatar-lab.html is a dev page (`/avatar-lab.html` on the dev server). It is left out of
// production builds unless VIP_BUILD_LAB=1, which is how the avatar's build path is verified.
const labInput: Record<string, string> = { 'avatar-lab': fromRoot('avatar-lab.html') };
if (existsSync(fromRoot('index.html'))) labInput.main = fromRoot('index.html');

export default defineConfig({
  plugins: [react()],
  // A second dev server (the end-to-end tests) needs its own cache, or Vite refuses to start it.
  ...(process.env.VIP_VITE_CACHE_DIR ? { cacheDir: process.env.VIP_VITE_CACHE_DIR } : {}),
  server: { port: 5173, strictPort: true, proxy: { '/api': apiTarget } },
  preview: { port: 4173, proxy: { '/api': apiTarget } },
  // TalkingHead locates its audio worklet with `new URL('./playback-worklet.js', import.meta.url)`;
  // pre-bundling would move the module and break that relative URL in dev.
  optimizeDeps: { exclude: ['@met4citizen/talkinghead'] },
  build: process.env.VIP_BUILD_LAB === '1' ? { rollupOptions: { input: labInput } } : {},
});
