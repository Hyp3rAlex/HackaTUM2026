import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from '@playwright/test';

// Separate ports from `npm run dev`, so the tests can run while a dev server is up.
const API_PORT = 3101;
const WEB_PORT = 5273;
// A fresh exam archive per run, so test exams never pile up in (or read from) the real one.
const DATA_DIR = mkdtempSync(join(tmpdir(), 'vip-e2e-'));

export default defineConfig({
  testDir: '.',
  timeout: 60_000,
  retries: 0,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: 'retain-on-failure',
    launchOptions: { args: ['--autoplay-policy=no-user-gesture-required', '--enable-unsafe-swiftshader', '--use-angle=swiftshader'] },
  },
  webServer: [
    {
      // Text-only patient: the journey test must not depend on speech synthesis or WebGL.
      command: 'npx tsx apps/api/src/main.ts',
      cwd: '../..',
      // Always the deterministic engine: tests must never spend OpenAI credit, even with a key in .env.
      env: { PORT: String(API_PORT), VIP_LOCAL_TTS: 'off', VIP_LLM: 'off', VIP_DATA_DIR: DATA_DIR, VIP_LIST_HIDDEN_CASES: 'on' },
      url: `http://127.0.0.1:${API_PORT}/api/health`,
      reuseExistingServer: false,
    },
    {
      command: `npx vite --port ${WEB_PORT} --strictPort`,
      cwd: '../../apps/web',
      // Its own Vite cache, so the tests also run while `npm run dev` is up.
      env: { VIP_API_URL: `http://127.0.0.1:${API_PORT}`, VITE_AVATAR_PROVIDER: 'audio-only', VIP_VITE_CACHE_DIR: join(DATA_DIR, 'vite-cache') },
      url: `http://localhost:${WEB_PORT}`,
      reuseExistingServer: false,
    },
  ],
});
