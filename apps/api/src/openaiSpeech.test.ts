import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadConfig } from './config';
import { CallBudget } from './llm/openai';
import { FallbackSpeech, OpenAiSpeech, speakingInstruction, wavFromPcm16 } from './openaiSpeech';
import { type SpeechSynthesizer, pcm16FromWav } from './tts';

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

  it('treats an empty 200 as a failure and never caches silence', async () => {
    let calls = 0;
    const empty = (async () => {
      calls += 1;
      return new Response(new Uint8Array(0), { status: 200 });
    }) as unknown as typeof fetch;
    const speech = make(empty);
    await expect(speech.synthesize('Hello there my friend.', 'af_sarah', 1, true)).rejects.toThrow(/no audio/);
    // Not cached: asking again calls the service again instead of replaying silence.
    await expect(speech.synthesize('Hello there my friend.', 'af_sarah', 1, true)).rejects.toThrow(/no audio/);
    expect(calls).toBe(2);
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

  it('config: OpenAI voice by default in live mode; local with VIP_TTS=local or when the model is off', () => {
    expect(loadConfig({ OPENAI_API_KEY: SECRET }).cloudTts?.model).toBe('gpt-4o-mini-tts');
    expect(loadConfig({ OPENAI_API_KEY: SECRET, VIP_TTS: 'local' }).cloudTts).toBeNull();
    expect(loadConfig({ OPENAI_API_KEY: SECRET, VIP_LLM: 'off' }).cloudTts).toBeNull();
    expect(loadConfig({}).cloudTts).toBeNull();
    expect(loadConfig({ OPENAI_API_KEY: SECRET, VIP_TTS: 'openai' }).cloudTts?.model).toBe('gpt-4o-mini-tts');
    expect(loadConfig({ OPENAI_API_KEY: SECRET, VIP_TTS: 'auto' }).cloudTts?.model).toBe('gpt-4o-mini-tts');
    expect(loadConfig({ OPENAI_API_KEY: SECRET, VIP_TTS: 'auto', VIP_LLM: 'off' }).cloudTts).toBeNull();
    expect(loadConfig({}).cloudTts).toBeNull();
  });
});

describe('streamed speech', () => {
  const pcm = (ms: number, value = 1000) => {
    const buffer = Buffer.alloc(ms * 48);
    for (let at = 0; at < buffer.length; at += 2) buffer.writeInt16LE(value, at);
    return buffer;
  };
  const collect = async (chunks: AsyncIterable<Buffer>) => {
    const parts: Buffer[] = [];
    for await (const chunk of chunks) parts.push(chunk);
    return parts;
  };
  function gated() {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    return { gate, release };
  }

  it('delivers audio piece by piece, and a second listener joins the same call', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vip-tts-'));
    const { gate, release } = gated();
    let calls = 0;
    const speech = new OpenAiSpeech({
      apiKey: 'test-key-not-real',
      model: 'gpt-4o-mini-tts',
      timeoutMs: 1000,
      cacheDir: dir,
      stream: async (_url, _init, onChunk) => {
        calls += 1;
        onChunk(pcm(100));
        await gate;
        onChunk(pcm(50));
        return { status: 200, body: Buffer.alloc(0) };
      },
    });
    // Head start: synthesis begins before anybody listens.
    speech.warm(['Hello there.'], 'x', 1, { realtimeVoice: 'marin' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    const stream = speech.stream('Hello there.', 'x', 1, { realtimeVoice: 'marin' });
    const reader = stream.chunks[Symbol.asyncIterator]();
    // The first piece is available while the call is still running.
    expect((await reader.next()).value?.length).toBe(4800);
    release();
    expect((await reader.next()).value?.length).toBe(2400);
    expect((await reader.next()).done).toBe(true);
    expect(calls).toBe(1);
    expect(stream.sampleRate).toBe(24000);

    // Afterwards the line is cached: no further call, and the stream is the cached audio.
    await new Promise((resolve) => setTimeout(resolve, 30));
    const again = await collect(speech.stream('Hello there.', 'x', 1, { realtimeVoice: 'marin' }).chunks);
    expect(Buffer.concat(again).length).toBe(7200);
    expect((await speech.synthesize('Hello there.', 'x', 1, true, { realtimeVoice: 'marin' })).length).toBe(7200 + 44);
    expect(calls).toBe(1);
  });

  it('falls back to the local voice only if nothing was heard yet', async () => {
    const failing = (heardFirst: boolean) =>
      new OpenAiSpeech({
        apiKey: 'test-key-not-real',
        model: 'm',
        timeoutMs: 1000,
        cacheDir: mkdtempSync(join(tmpdir(), 'vip-tts-')),
        stream: async (_url, _init, onChunk) => {
          if (heardFirst) onChunk(pcm(40));
          throw new Error('socket hang up');
        },
      });
    const local = {
      available: true,
      calls: 0,
      async synthesize() {
        this.calls += 1;
        return wavFromPcm16(pcm(30, 7));
      },
      warm() {},
    };
    const silent = new FallbackSpeech(failing(false), local);
    const pieces = Buffer.concat(await collect(silent.stream('Hi.', 'v', 1).chunks));
    expect(pieces.length).toBe(1440);
    expect(pieces.readInt16LE(0)).toBe(7);
    expect(local.calls).toBe(1);

    const midway = new FallbackSpeech(failing(true), local);
    await expect(collect(midway.stream('Hi.', 'v', 1).chunks)).rejects.toThrow();
    expect(local.calls).toBe(1);
  });

  it('reads 16-bit and 32-bit float WAV files', () => {
    expect(pcm16FromWav(wavFromPcm16(pcm(10, -5))).pcm.readInt16LE(0)).toBe(-5);
    const float = Buffer.alloc(44 + 8);
    float.write('RIFF', 0); float.writeUInt32LE(36 + 8, 4); float.write('WAVE', 8); float.write('fmt ', 12); float.writeUInt32LE(16, 16);
    float.writeUInt16LE(3, 20); float.writeUInt16LE(1, 22); float.writeUInt32LE(24000, 24); float.writeUInt32LE(96000, 28); float.writeUInt16LE(4, 32); float.writeUInt16LE(32, 34);
    float.write('data', 36); float.writeUInt32LE(8, 40); float.writeFloatLE(0.5, 44); float.writeFloatLE(-2, 48);
    const { sampleRate, pcm: out } = pcm16FromWav(float);
    expect(sampleRate).toBe(24000);
    expect([out.readInt16LE(0), out.readInt16LE(2)]).toEqual([16384, -32767]);
  });
});
