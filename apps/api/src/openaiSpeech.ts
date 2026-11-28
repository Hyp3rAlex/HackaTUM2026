import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { CallBudget } from './llm/openai';
import { keepAliveFetch } from './llm/transport';
import type { SpeechContext, SpeechSynthesizer } from './tts';

/**
 * OpenAI text-to-speech (`gpt-4o-mini-tts`) for live mode. Faster than the local CPU voice and it
 * takes a speaking instruction, so the patient's mood can be heard. Only ever given text the
 * patient engine produced and validated. The key stays on the server; errors never contain it.
 *
 * Audio is requested as raw 24 kHz 16-bit mono PCM and wrapped in a WAV header here, so every
 * browser decodes it the same way. Results are cached on disk by model, voice, instruction and text.
 */

export interface OpenAiSpeechOptions {
  apiKey: string;
  model: string;
  baseUrl?: string;
  timeoutMs: number;
  cacheDir: string;
  budget?: CallBudget;
  fetch?: typeof fetch;
  log?: (message: string) => void;
}

const SAMPLE_RATE = 24_000;

// Mood only colours the delivery. Words like "shaky" or "breathless" change the voice itself,
// which made one patient sound like several people, so they are avoided.
const MOOD_VOICE: Record<NonNullable<SpeechContext['mood']>, string> = {
  neutral: 'calm',
  guarded: 'a little more reserved',
  worried: 'a little worried',
  scared: 'more anxious, slightly faster',
  relieved: 'a little more relaxed and warmer',
};

/** A 44-byte WAV header for 16-bit mono PCM. */
export function wavFromPcm16(pcm: Buffer, sampleRate = SAMPLE_RATE): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

export function speakingInstruction(context: SpeechContext | undefined): string {
  const style = context?.style ?? 'natural, conversational';
  const mood = context?.mood ? ` Mood: ${MOOD_VOICE[context.mood]}.` : '';
  return `Voice: ${style}. Keep exactly the same voice, pitch and accent in every line.${mood} A patient talking to her doctor on a video call; natural and conversational, not an announcer.`;
}

export class OpenAiSpeech implements SpeechSynthesizer {
  readonly available = true;
  private readonly inFlight = new Map<string, Promise<Buffer>>();

  constructor(private readonly options: OpenAiSpeechOptions) {}

  synthesize(text: string, _localVoice: string, speed: number, _urgent = true, context?: SpeechContext): Promise<Buffer> {
    const voice = context?.realtimeVoice ?? 'marin';
    const instructions = speakingInstruction(context);
    const key = createHash('sha256').update(`${this.options.model}|${voice}|${speed}|${instructions}|${text}`).digest('hex');
    const running = this.inFlight.get(key);
    if (running) return running;
    const job = this.cachedOrFetch(key, text, voice, speed, instructions).finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, job);
    return job;
  }

  warm(lines: readonly string[], localVoice: string, speed: number, context?: SpeechContext): void {
    for (const line of lines) this.synthesize(line, localVoice, speed, false, context).catch(() => undefined);
  }

  private async cachedOrFetch(key: string, text: string, voice: string, speed: number, instructions: string): Promise<Buffer> {
    const file = join(this.options.cacheDir, 'openai-tts', `${key}.wav`);
    try {
      return await readFile(file);
    } catch {
      // not cached yet
    }
    try {
      return await this.request(file, text, voice, speed, instructions);
    } catch (error) {
      // One more try before another voice takes over: a different voice mid-reply is worse than a
      // short extra wait. HTTP 4xx errors (bad request, key, quota) will not get better on retry.
      if (error instanceof Error && /HTTP 4\d\d/.test(error.message)) throw error;
      this.options.log?.(`retrying once: ${error instanceof Error ? error.message : String(error)}`);
      return this.request(file, text, voice, speed, instructions);
    }
  }

  private async request(file: string, text: string, voice: string, speed: number, instructions: string): Promise<Buffer> {
    this.options.budget?.take();
    const doFetch = this.options.fetch ?? keepAliveFetch;
    let response: Response;
    try {
      response = await doFetch(`${this.options.baseUrl ?? 'https://api.openai.com'}/v1/audio/speech`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${this.options.apiKey}` },
        body: JSON.stringify({ model: this.options.model, voice, input: text, instructions, response_format: 'pcm', speed }),
        signal: AbortSignal.timeout(this.options.timeoutMs),
      });
    } catch (error) {
      const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
      throw new Error(timedOut ? `OpenAI speech timed out after ${this.options.timeoutMs} ms.` : 'OpenAI speech could not be reached.');
    }
    if (!response.ok) {
      let detail = '';
      try {
        const parsed = (await response.json()) as { error?: { message?: unknown } };
        if (typeof parsed.error?.message === 'string') detail = `: ${parsed.error.message.slice(0, 200)}`;
      } catch {
        // no JSON body
      }
      throw new Error(`OpenAI speech returned HTTP ${response.status}${detail}`);
    }
    const wav = wavFromPcm16(Buffer.from(await response.arrayBuffer()));
    try {
      await mkdir(join(this.options.cacheDir, 'openai-tts'), { recursive: true });
      await writeFile(`${file}.tmp`, wav);
      await rename(`${file}.tmp`, file);
    } catch (error) {
      this.options.log?.(`could not cache speech: ${error instanceof Error ? error.message : String(error)}`);
    }
    return wav;
  }
}

/** Use `primary`; when it fails, say the same line with `fallback` so the patient never goes silent. */
export class FallbackSpeech implements SpeechSynthesizer {
  readonly available = true;

  constructor(
    private readonly primary: SpeechSynthesizer,
    private readonly fallback: SpeechSynthesizer,
    private readonly log: (message: string) => void = () => undefined,
  ) {}

  async synthesize(text: string, localVoice: string, speed: number, urgent = true, context?: SpeechContext): Promise<Buffer> {
    try {
      return await this.primary.synthesize(text, localVoice, speed, urgent, context);
    } catch (error) {
      this.log(`primary voice failed, using fallback: ${error instanceof Error ? error.message : String(error)}`);
      if (!this.fallback.available) throw error;
      return this.fallback.synthesize(text, localVoice, speed, urgent, context);
    }
  }

  warm(lines: readonly string[], localVoice: string, speed: number, context?: SpeechContext): void {
    this.primary.warm(lines, localVoice, speed, context);
  }
}
