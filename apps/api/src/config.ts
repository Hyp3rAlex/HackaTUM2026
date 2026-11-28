import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const Env = z.object({
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  /** Directory holding case JSON files. */
  VIP_CASES_DIR: z.string().optional(),
  /** `off` disables the local mock voice (Kokoro). */
  VIP_LOCAL_TTS: z.enum(['on', 'off']).default('on'),
  /** When set, the instructor endpoint requires this value in the `x-instructor-key` header. */
  INSTRUCTOR_KEY: z.string().min(1).optional(),
  /** Never logged, never sent to the browser. Enables the model-backed interpreter and phraser. */
  OPENAI_API_KEY: z.string().min(1).optional(),
  /** `off` keeps the deterministic engine even when a key is set. */
  VIP_LLM: z.enum(['auto', 'off']).default('auto'),
  VIP_LLM_INTERPRETER: z.enum(['on', 'off']).default('on'),
  VIP_LLM_PHRASER: z.enum(['on', 'off']).default('on'),
  /** `single`: one model call per turn (reads the student and writes the reply). `two`: separate calls. */
  VIP_LLM_CALLS: z.enum(['single', 'two']).default('single'),
  /** Chat model for both helpers. Check that the key includes it. */
  OPENAI_TEXT_MODEL: z.string().min(1).default('gpt-4.1-mini'),
  /** Only for reasoning models, e.g. `minimal` or `low`. */
  OPENAI_REASONING_EFFORT: z.string().min(1).optional(),
  OPENAI_BASE_URL: z.string().url().optional(),
  VIP_LLM_TIMEOUT_MS: z.coerce.number().int().min(500).default(5000),
  /** Hard cap on model calls per server run, to protect a capped key. */
  VIP_LLM_MAX_CALLS: z.coerce.number().int().min(0).default(400),
  /**
   * Patient voice. auto (default): OpenAI speech in live mode (streamed, so it starts on the first
   * piece), local otherwise. local: Kokoro on this machine, no network. openai: OpenAI speech with
   * the local voice as fallback.
   */
  VIP_TTS: z.enum(['auto', 'local', 'openai']).default('auto'),
  OPENAI_TTS_MODEL: z.string().min(1).default('gpt-4o-mini-tts'),
  /**
   * on (default): the model's reply is streamed and its first sentence is sent to the voice while
   * the rest is still being written. off: wait for the whole reply first (the earlier behaviour).
   */
  VIP_SPEECH_HEADSTART: z.enum(['on', 'off']).default('on'),
  VIP_TTS_TIMEOUT_MS: z.coerce.number().int().min(500).default(10000),
  /** Hard cap on OpenAI speech calls per server run (one per spoken sentence; cached lines are free). */
  VIP_TTS_MAX_CALLS: z.coerce.number().int().min(0).default(600),
  VIP_MAX_SESSIONS: z.coerce.number().int().min(1).default(50),
  /** Where finished exams are stored. Default apps/api/.data. */
  VIP_DATA_DIR: z.string().optional(),
  /** Length of an exam consultation. */
  VIP_EXAM_MINUTES: z.coerce.number().min(1).max(120).default(10),
  VIP_SESSION_TTL_MINUTES: z.coerce.number().int().min(1).default(120),
  /** `on` also lists cases marked `listed: false` (the test suite's case). */
  VIP_LIST_HIDDEN_CASES: z.enum(['on', 'off']).default('off'),
});

export interface LlmConfig {
  apiKey: string;
  model: string;
  reasoningEffort?: string;
  baseUrl?: string;
  timeoutMs: number;
  maxCalls: number;
  interpreter: boolean;
  phraser: boolean;
  singleCall: boolean;
  speechHeadStart: boolean;
}

export interface Config {
  host: string;
  port: number;
  casesDir: string;
  cacheDir: string;
  localTts: boolean;
  instructorKey?: string;
  hasOpenAiKey: boolean;
  /** Null when the deterministic engine is used (no key, or VIP_LLM=off). */
  llm: LlmConfig | null;
  maxSessions: number;
  sessionTtlMs: number;
  examDurationMs: number;
  dataDir: string;
  listHiddenCases: boolean;
  /** Null: local voice only. */
  cloudTts: { apiKey: string; model: string; timeoutMs: number; maxCalls: number } | null;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  // A blank value (`KEY=`) means "not set", not an invalid empty string.
  const parsed = Env.parse(Object.fromEntries(Object.entries(env).filter(([, value]) => value !== '')));
  return {
    host: parsed.HOST,
    port: parsed.PORT,
    casesDir: parsed.VIP_CASES_DIR ?? fileURLToPath(new URL('../../../cases', import.meta.url)),
    cacheDir: fileURLToPath(new URL('../.cache', import.meta.url)),
    localTts: parsed.VIP_LOCAL_TTS === 'on',
    instructorKey: parsed.INSTRUCTOR_KEY,
    hasOpenAiKey: parsed.OPENAI_API_KEY !== undefined,
    llm:
      parsed.OPENAI_API_KEY && parsed.VIP_LLM !== 'off'
        ? {
            apiKey: parsed.OPENAI_API_KEY,
            model: parsed.OPENAI_TEXT_MODEL,
            reasoningEffort: parsed.OPENAI_REASONING_EFFORT,
            baseUrl: parsed.OPENAI_BASE_URL,
            timeoutMs: parsed.VIP_LLM_TIMEOUT_MS,
            maxCalls: parsed.VIP_LLM_MAX_CALLS,
            interpreter: parsed.VIP_LLM_INTERPRETER === 'on',
            phraser: parsed.VIP_LLM_PHRASER === 'on',
            singleCall: parsed.VIP_LLM_CALLS === 'single',
            speechHeadStart: parsed.VIP_SPEECH_HEADSTART === 'on',
          }
        : null,
    maxSessions: parsed.VIP_MAX_SESSIONS,
    sessionTtlMs: parsed.VIP_SESSION_TTL_MINUTES * 60_000,
    examDurationMs: parsed.VIP_EXAM_MINUTES * 60_000,
    dataDir: parsed.VIP_DATA_DIR ?? fileURLToPath(new URL('../.data', import.meta.url)),
    listHiddenCases: parsed.VIP_LIST_HIDDEN_CASES === 'on',
    cloudTts:
      parsed.OPENAI_API_KEY && (parsed.VIP_TTS === 'openai' || (parsed.VIP_TTS === 'auto' && parsed.VIP_LLM !== 'off'))
        ? { apiKey: parsed.OPENAI_API_KEY, model: parsed.OPENAI_TTS_MODEL, timeoutMs: parsed.VIP_TTS_TIMEOUT_MS, maxCalls: parsed.VIP_TTS_MAX_CALLS }
        : null,
  };
}
