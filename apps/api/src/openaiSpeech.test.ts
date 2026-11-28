import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadConfig } from './config';
import { CallBudget } from './llm/openai';
import { FallbackSpeech, OpenAiSpeech, speakingInstruction, wavFromPcm16 } from './openaiSpeech';
import type { SpeechSynthesizer } from './tts';

const SECRET = 'sk-test-secret-value';

function fakeFetch(status = 200) {
  const calls: { url: string; body: Record<string, unknown>; auth: string }[] = [];
  const impl = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)), auth: (init.headers as Record<string, string>).authorization ?? '' });
    if (status !== 200) return new Response(JSON.stringify({ error: { message: 'bad voice' } }), { status });
    return new Response(new Uint8Array([1, 0, 2, 0]), { status: 200 });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

const make = (fetchImpl: typeof fetch, budget?: CallBudget) =>
  new OpenAiSpeech({ apiKey: SECRET, model: 'gpt-4o-mini-tts', timeoutMs: 1000, cacheDir: mkdtempSync(join(tmpdir(), 'vip-tts-')), fetch: fetchImpl, budget });

describe('OpenAI speech', () => {
  it('asks for PCM in the persona voice with a mood instruction and returns a WAV', async () => {
    const fake = fakeFetch();
    const wav = await make(fake.impl).synthesize('Um, this morning.', 'af_sarah', 0.95, true, { realtimeVoice: 'marin', style: 'quiet', mood: 'worried' });
    expect(wav.subarray(0, 4).toString()).toBe('RIFF');
    expect(wav.length).toBe(44 + 4);
    const call = fake.calls[0]!;
    expect(call.url).toBe('https://api.openai.com/v1/audio/speech');
    expect(call.body).toMatchObject({ model: 'gpt-4o-mini-tts', voice: 'marin', input: 'Um, this morning.', response_format: 'pcm', speed: 0.95 });
    expect(String(call.body.instructions)).toMatch(/quiet.*worried/);
    expect(call.auth).toBe(`Bearer ${SECRET}`);
  });

  it('serves a repeated line from the cache and respects the call budget', async () => {
    const fake = fakeFetch();
    const speech = make(fake.impl, new CallBudget(1));
    await speech.synthesize('Mm.', 'af_sarah', 1);
    await speech.synthesize('Mm.', 'af_sarah', 1);
    expect(fake.calls).toHaveLength(1);
    await expect(speech.synthesize('Um...', 'af_sarah', 1)).rejects.toThrow(/budget/);
  });

  it('reports HTTP errors without the key, and the fallback voice takes over', async () => {
    const failing = make(fakeFetch(400).impl);
    const error = await failing.synthesize('Hello.', 'af_sarah', 1).catch((e: Error) => e);
    expect(String(error)).toMatch(/HTTP 400: bad voice/);
    expect(String(error)).not.toContain(SECRET);
    const local: SpeechSynthesizer = { available: true, synthesize: async () => Buffer.from('RIFFlocal'), warm: () => undefined };
    expect((await new FallbackSpeech(failing, local).synthesize('Hello.', 'af_sarah', 1)).toString()).toBe('RIFFlocal');
  });

  it('tries once more before giving up, but not on a 4xx error', async () => {
    let calls = 0;
    const flaky = (async () => {
      calls += 1;
      return calls === 1 ? new Response('{}', { status: 503 }) : new Response(new Uint8Array([1, 0]), { status: 200 });
    }) as unknown as typeof fetch;
    expect((await make(flaky).synthesize('Hello.', 'af_sarah', 1)).subarray(0, 4).toString()).toBe('RIFF');
    expect(calls).toBe(2);
    const bad = fakeFetch(400);
    await expect(make(bad.impl).synthesize('Hello.', 'af_sarah', 1)).rejects.toThrow(/HTTP 400/);
    expect(bad.calls).toHaveLength(1);
  });

  it('builds a valid header and a mood-aware instruction', () => {
    const wav = wavFromPcm16(Buffer.alloc(10));
    expect(wav.readUInt32LE(24)).toBe(24_000);
    expect(wav.readUInt32LE(40)).toBe(10);
    expect(speakingInstruction({ style: 'gruff', mood: 'guarded' })).toMatch(/gruff.*same voice.*reserved/);
    // Moods must not change the voice itself.
    for (const mood of ['neutral', 'guarded', 'worried', 'scared', 'relieved'] as const) {
      expect(speakingInstruction({ style: 'x', mood })).not.toMatch(/shaky|breathless|deep|whisper/i);
    }
  });

  it('config: local voice by default; OpenAI voice with VIP_TTS=openai, or auto in live mode', () => {
    expect(loadConfig({ OPENAI_API_KEY: SECRET }).cloudTts).toBeNull();
    expect(loadConfig({ OPENAI_API_KEY: SECRET, VIP_TTS: 'openai' }).cloudTts?.model).toBe('gpt-4o-mini-tts');
    expect(loadConfig({ OPENAI_API_KEY: SECRET, VIP_TTS: 'auto' }).cloudTts?.model).toBe('gpt-4o-mini-tts');
    expect(loadConfig({ OPENAI_API_KEY: SECRET, VIP_TTS: 'auto', VIP_LLM: 'off' }).cloudTts).toBeNull();
    expect(loadConfig({}).cloudTts).toBeNull();
  });
});
