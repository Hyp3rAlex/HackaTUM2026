import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type AppDeps, buildApp } from './app';
import { loadCases } from './cases';
import { loadConfig } from './config';
import { ExamArchive } from './examArchive';
import { LlmComposer, LlmInterpreter, LlmResponder } from './llm/helpers';
import { CallBudget, type OpenAiOptions } from './llm/openai';
import { FallbackSpeech, OpenAiSpeech } from './openaiSpeech';
import { KokoroSpeech, NoSpeech } from './tts';

// Optional repo-root .env. Real environment variables take precedence.
const envFile = fileURLToPath(new URL('../../../.env', import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

const config = loadConfig();
const cases = loadCases(config.casesDir);

const ttsReady = config.localTts && KokoroSpeech.isInstalled();
const localSpeech = ttsReady ? new KokoroSpeech(config.cacheDir, (message) => console.log(`[tts] ${message}`)) : new NoSpeech();
// Live mode speaks with OpenAI's voice (faster, mood in the voice); the local voice is the fallback.
const speech =
  config.cloudTts
    ? new FallbackSpeech(
        new OpenAiSpeech({
          apiKey: config.cloudTts.apiKey,
          model: config.cloudTts.model,
          timeoutMs: config.cloudTts.timeoutMs,
          cacheDir: config.cacheDir,
          budget: new CallBudget(config.cloudTts.maxCalls),
          log: (message) => console.warn(`[tts] ${message}`),
        }),
        localSpeech,
        (message) => console.warn(`[tts] ${message}`),
      )
    : localSpeech;
const voiceLabel = config.cloudTts ? `OpenAI ${config.cloudTts.model}${ttsReady ? ' (local fallback)' : ''}` : ttsReady ? 'local' : 'off';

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
  const describe = () => `${config.llm?.model}, ${budget.count}/${budget.limit} calls used`;
  // Default: one call per turn. VIP_LLM_CALLS=two keeps the separate interpreter and phraser.
  llm = config.llm.singleCall
    ? { responder: new LlmResponder(options, budget, logLlm), describe }
    : {
        interpreter: config.llm.interpreter ? new LlmInterpreter(options, budget, logLlm) : undefined,
        phraser: config.llm.phraser ? new LlmComposer(options, budget, logLlm) : undefined,
        describe,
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
});

await app.listen({ host: config.host, port: config.port });
console.log(`[api] http://${config.host}:${config.port}  cases: ${[...cases.keys()].join(', ')}`);
if (config.llm) {
  const parts = config.llm.singleCall ? 'one call per turn' : [config.llm.interpreter && 'interpreter', config.llm.phraser && 'phraser'].filter(Boolean).join(' + ');
  console.log(`[api] mode: LIVE (${config.llm.model}: ${parts || 'no helpers'}; max ${config.llm.maxCalls} calls). voice: ${voiceLabel}`);
} else {
  console.log(`[api] mode: MOCK (deterministic engine${config.hasOpenAiKey ? ', VIP_LLM=off' : ''}).  voice: ${voiceLabel}`);
}
if (!config.instructorKey) console.log('[api] instructor endpoint is open (set INSTRUCTOR_KEY to require a key).');

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => void app.close().then(() => process.exit(0)));
}
