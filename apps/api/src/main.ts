import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildApp } from './app';
import { loadCases } from './cases';
import { loadConfig } from './config';
import { KokoroSpeech, NoSpeech } from './tts';

// Optional repo-root .env. Real environment variables take precedence.
const envFile = fileURLToPath(new URL('../../../.env', import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

const config = loadConfig();
const cases = loadCases(config.casesDir);

const ttsReady = config.localTts && KokoroSpeech.isInstalled();
const speech = ttsReady ? new KokoroSpeech(config.cacheDir, (message) => console.log(`[tts] ${message}`)) : new NoSpeech();

const app = buildApp({
  cases,
  speech,
  instructorKey: config.instructorKey,
  maxSessions: config.maxSessions,
  sessionTtlMs: config.sessionTtlMs,
});

await app.listen({ host: config.host, port: config.port });
console.log(`[api] http://${config.host}:${config.port}  cases: ${[...cases.keys()].join(', ')}`);
console.log(`[api] mode: MOCK (deterministic engine).  local voice: ${ttsReady ? 'on' : 'off'}`);
if (config.hasOpenAiKey) console.log('[api] OPENAI_API_KEY is set, but live voice is not implemented in V0.1; it is not used.');
if (!config.instructorKey) console.log('[api] instructor endpoint is open (set INSTRUCTOR_KEY to require a key).');

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => void app.close().then(() => process.exit(0)));
}
