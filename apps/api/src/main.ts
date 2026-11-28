import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type AppDeps, buildApp } from './app';
import { loadCases } from './cases';
import { loadConfig } from './config';
import { ExamArchive } from './examArchive';
import { RunArchive } from './runArchive';
import { LlmInterpreter, LlmPhraser } from './llm/helpers';
import { CallBudget, type OpenAiOptions } from './llm/openai';
import { KokoroSpeech, NoSpeech } from './tts';

// Optional repo-root .env. Real environment variables take precedence.
const envFile = fileURLToPath(new URL('../../../.env', import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

const config = loadConfig();
const cases = loadCases(config.casesDir);

const ttsReady = config.localTts && KokoroSpeech.isInstalled();
const speech = ttsReady ? new KokoroSpeech(config.cacheDir, (message) => console.log(`[tts] ${message}`)) : new NoSpeech();

let llm: AppDeps['llm'];
if (config.llm) {
  const options: OpenAiOptions = {
    apiKey: config.llm.apiKey,
    model: config.llm.model,
    reasoningEffort: config.llm.reasoningEffort,
    baseUrl: config.llm.baseUrl,
    timeoutMs: config.llm.timeoutMs,
  };
  const budget = new CallBudget(config.llm.maxCalls);
  // The key is never part of these messages; the turn itself falls back to the pre-written wording.
  const logLlm = (helper: string, message: string) => console.warn(`[llm] ${helper} failed, using fallback: ${message}`);
  llm = {
    interpreter: config.llm.interpreter ? new LlmInterpreter(options, budget, logLlm) : undefined,
    phraser: config.llm.phraser ? new LlmPhraser(options, budget, logLlm) : undefined,
    describe: () => `${config.llm?.model}, ${budget.count}/${budget.limit} calls used`,
  };
}

const app = buildApp({
  cases,
  listHiddenCases: config.listHiddenCases,
  speech,
  llm,
  instructorKey: config.instructorKey,
  maxSessions: config.maxSessions,
  sessionTtlMs: config.sessionTtlMs,
  examDurationMs: config.examDurationMs,
  examArchive: new ExamArchive(join(config.dataDir, 'exams'), (message) => console.warn(`[exams] ${message}`)),
  runArchive: new RunArchive(join(config.dataDir, 'runs'), (message) => console.warn(`[runs] ${message}`)),
});

await app.listen({ host: config.host, port: config.port });
console.log(`[api] http://${config.host}:${config.port}  cases: ${[...cases.keys()].join(', ')}`);
if (config.llm) {
  const parts = [config.llm.interpreter && 'interpreter', config.llm.phraser && 'phraser'].filter(Boolean).join(' + ');
  console.log(`[api] mode: LIVE (${config.llm.model}: ${parts || 'no helpers'}; max ${config.llm.maxCalls} calls). local voice: ${ttsReady ? 'on' : 'off'}`);
} else {
  console.log(`[api] mode: MOCK (deterministic engine${config.hasOpenAiKey ? ', VIP_LLM=off' : ''}).  local voice: ${ttsReady ? 'on' : 'off'}`);
}
if (!config.instructorKey) console.log('[api] instructor endpoint is open (set INSTRUCTOR_KEY to require a key).');

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => void app.close().then(() => process.exit(0)));
}
