import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { type CallBudget, redactKeys } from './llm/openai';
import { keepAliveStream } from './llm/transport';
import { type SpeechContext, type SpeechStream, type SpeechSynthesizer, pcm16FromWav } from './tts';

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
  /** Test seam for the streaming transport. */
  stream?: typeof keepAliveStream;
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

/**
 * One synthesis in progress. Audio arrives in pieces; any number of readers can follow it from the
 * start, whether they joined before the first piece or after the last. This is what lets the voice
 * get a head start: synthesis begins while the model is still writing, and the browser's request
 * simply joins the job that is already running.
 */
class SpeechJob {
  private readonly pieces: Buffer[] = [];
  private finished = false;
  private failure: unknown;
  private waiting: (() => void)[] = [];
  /** The complete audio as 16-bit PCM. */
  readonly whole: Promise<Buffer>;
  private settle!: { resolve: (pcm: Buffer) => void; reject: (error: unknown) => void };

  constructor() {
    this.whole = new Promise<Buffer>((resolve, reject) => {
      this.settle = { resolve, reject };
    });
    this.whole.catch(() => undefined); // read by whoever needs it; never an unhandled rejection
  }

  get started(): boolean {
    return this.pieces.length > 0;
  }

  push(piece: Buffer): void {
    if (piece.length === 0) return;
    this.pieces.push(piece);
    this.wake();
  }

  end(): void {
    this.finished = true;
    this.settle.resolve(Buffer.concat(this.pieces));
    this.wake();
  }

  fail(error: unknown): void {
    this.failure = error;
    this.settle.reject(error);
    this.wake();
  }

  async *read(): AsyncGenerator<Buffer> {
    for (let next = 0; ; ) {
      while (next < this.pieces.length) yield this.pieces[next++] as Buffer;
      if (this.failure) throw this.failure;
      if (this.finished) return;
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    }
  }

  private wake(): void {
    const waiting = this.waiting;
    this.waiting = [];
    for (const resolve of waiting) resolve();
  }
}

export class OpenAiSpeech implements SpeechSynthesizer {
  readonly available = true;
  private readonly jobs = new Map<string, SpeechJob>();

  constructor(private readonly options: OpenAiSpeechOptions) {}

  async synthesize(text: string, _localVoice: string, speed: number, _urgent = true, context?: SpeechContext): Promise<Buffer> {
    const request = this.describe(text, speed, context);
    const cached = await this.cached(request.file);
    if (cached) return cached;
    return wavFromPcm16(await this.job(request).whole);
  }

  warm(lines: readonly string[], localVoice: string, speed: number, context?: SpeechContext): void {
    for (const line of lines) this.synthesize(line, localVoice, speed, false, context).catch(() => undefined);
  }

  /** Raw PCM, piece by piece. Joins a synthesis that is already running for the same line. */
  stream(text: string, _localVoice: string, speed: number, context?: SpeechContext): SpeechStream {
    const request = this.describe(text, speed, context);
    const running = this.jobs.get(request.key);
    const self = this;
    async function* chunks(): AsyncGenerator<Buffer> {
      if (running) {
        yield* running.read();
        return;
      }
      const cached = await self.cached(request.file);
      if (cached) {
        yield cached.subarray(44); // our own cache files: a 44-byte header, then the PCM
        return;
      }
      yield* self.job(request).read();
    }
    return { sampleRate: SAMPLE_RATE, chunks: chunks() };
  }

  private describe(text: string, speed: number, context: SpeechContext | undefined) {
    const voice = context?.realtimeVoice ?? 'marin';
    const instructions = speakingInstruction(context);
    const key = createHash('sha256').update(`${this.options.model}|${voice}|${speed}|${instructions}|${text}`).digest('hex');
    return { key, text, voice, speed, instructions, file: join(this.options.cacheDir, 'openai-tts', `${key}.wav`) };
  }

  private async cached(file: string): Promise<Buffer | null> {
    try {
      return await readFile(file);
    } catch {
      return null;
    }
  }

  /** The running synthesis for this line, or a new one. Exactly one API call per line. */
  private job(request: ReturnType<OpenAiSpeech['describe']>): SpeechJob {
    const running = this.jobs.get(request.key);
    if (running) return running;
    const job = new SpeechJob();
    this.jobs.set(request.key, job);
    void this.run(job, request).finally(() => this.jobs.delete(request.key));
    return job;
  }

  private async run(job: SpeechJob, request: ReturnType<OpenAiSpeech['describe']>): Promise<void> {
    try {
      try {
        await this.request(job, request);
      } catch (error) {
        // One more try before another voice takes over, but only if nothing was heard yet and the
        // error can get better: HTTP 4xx (bad request, key, quota) will not.
        if (job.started || (error instanceof Error && /HTTP 4\d\d/.test(error.message))) throw error;
        this.options.log?.(`retrying once: ${error instanceof Error ? error.message : String(error)}`);
        await this.request(job, request);
      }
      // An empty 200 is a failure: never cache silence, let another voice take over.
      if (!job.started) throw new Error('OpenAI speech returned no audio');
      job.end();
    } catch (error) {
      job.fail(error);
      return;
    }
    try {
      const wav = wavFromPcm16(await job.whole);
      await mkdir(join(this.options.cacheDir, 'openai-tts'), { recursive: true });
      await writeFile(`${request.file}.tmp`, wav);
      await rename(`${request.file}.tmp`, request.file);
    } catch (error) {
      this.options.log?.(`could not cache speech: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private async request(job: SpeechJob, request: ReturnType<OpenAiSpeech['describe']>): Promise<void> {
    this.options.budget?.take();
    const url = `${this.options.baseUrl ?? 'https://api.openai.com'}/v1/audio/speech`;
    const headers = { 'content-type': 'application/json', authorization: `Bearer ${this.options.apiKey}` };
    const body = JSON.stringify({ model: this.options.model, voice: request.voice, input: request.text, instructions: request.instructions, response_format: 'pcm', speed: request.speed });
    const signal = AbortSignal.timeout(this.options.timeoutMs);
    let status: number;
    let errorBody = '';
    try {
      if (this.options.fetch) {
        // Test seam and proxies: no streaming transport, the audio arrives in one piece.
        const response = await this.options.fetch(url, { method: 'POST', headers, body, signal });
        status = response.status;
        if (response.ok) job.push(Buffer.from(await response.arrayBuffer()));
        else errorBody = await response.text().catch(() => '');
      } else {
        const response = await (this.options.stream ?? keepAliveStream)(url, { method: 'POST', headers, body, signal }, (piece) => job.push(piece));
        status = response.status;
        if (status < 200 || status >= 300) errorBody = response.body.toString('utf8');
      }
    } catch (error) {
      const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
      throw new Error(timedOut ? `OpenAI speech timed out after ${this.options.timeoutMs} ms.` : 'OpenAI speech could not be reached.');
    }
    if (status < 200 || status >= 300) {
      let detail = '';
      try {
        const parsed = JSON.parse(errorBody) as { error?: { message?: unknown } };
        if (typeof parsed.error?.message === 'string') detail = `: ${redactKeys(parsed.error.message).slice(0, 200)}`;
      } catch {
        // no JSON body
      }
      throw new Error(`OpenAI speech returned HTTP ${status}${detail}`);
    }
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

  /** Stream from the primary voice; if it fails before any sound, say the whole line with the fallback. */
  stream(text: string, localVoice: string, speed: number, context?: SpeechContext): SpeechStream {
    const primary = this.primary.stream?.(text, localVoice, speed, context);
    const { fallback, log } = this;
    const whole = this.primary;
    async function* chunks(): AsyncGenerator<Buffer> {
      let heard = false;
      try {
        if (primary) {
          for await (const piece of primary.chunks) {
            heard = true;
            yield piece;
          }
          return;
        }
      } catch (error) {
        // Once sound has gone out, switching to another voice mid-sentence would be worse than stopping.
        if (heard) throw error;
        log(`primary voice failed, using fallback: ${error instanceof Error ? error.message : String(error)}`);
        if (!fallback.available) throw error;
      }
      const wav = await (primary ? fallback : whole).synthesize(text, localVoice, speed, true, context);
      yield pcm16FromWav(wav).pcm;
    }
    return { sampleRate: primary?.sampleRate ?? SAMPLE_RATE, chunks: chunks() };
  }
}
