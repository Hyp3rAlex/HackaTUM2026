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
  /** Never logged, never sent to the browser. Only its presence is used in V0.1. */
  OPENAI_API_KEY: z.string().min(1).optional(),
  VIP_MAX_SESSIONS: z.coerce.number().int().min(1).default(50),
  VIP_SESSION_TTL_MINUTES: z.coerce.number().int().min(1).default(120),
});

export interface Config {
  host: string;
  port: number;
  casesDir: string;
  cacheDir: string;
  localTts: boolean;
  instructorKey?: string;
  hasOpenAiKey: boolean;
  maxSessions: number;
  sessionTtlMs: number;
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
    maxSessions: parsed.VIP_MAX_SESSIONS,
    sessionTtlMs: parsed.VIP_SESSION_TTL_MINUTES * 60_000,
  };
}
