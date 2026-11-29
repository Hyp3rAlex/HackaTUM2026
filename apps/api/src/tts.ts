import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';

/** Extra voice details a cloud voice can use; the local voice ignores them. */
export interface SpeechContext {
  /** Voice name for the cloud provider (the persona's `voice.realtime`). */
  realtimeVoice?: string;
  /** The persona's speaking style. */
  style?: string;
  /** The patient's mood for this line. */
  mood?: 'neutral' | 'guarded' | 'worried' | 'scared' | 'relieved';
}

/** Speech synthesis. Only ever given text the patient engine produced. */
export interface SpeechSynthesizer {
  readonly available: boolean;
  /** WAV bytes for `text`. Urgent requests jump ahead of background warm-up work. */
  synthesize(text: string, voice: string, speed: number, urgent?: boolean, context?: SpeechContext): Promise<Buffer>;
  /** Synthesize in the background so later requests are served from cache. */
  warm(lines: readonly string[], voice: string, speed: number, context?: SpeechContext): void;
  /**
   * Optional: the same audio as raw 16-bit mono PCM, delivered piece by piece while it is still
   * being produced, so playback can begin on the first piece. Absent when a voice cannot stream.
   */
  stream?(text: string, voice: string, speed: number, context?: SpeechContext): SpeechStream;
}

export interface SpeechStream {
  sampleRate: number;
  /** Throws if the voice fails; a failure before the first piece lets the caller fall back. */
  chunks: AsyncIterable<Buffer>;
}

/** 16-bit mono PCM out of a WAV file (16-bit PCM or 32-bit float, as the local voice writes). */
export function pcm16FromWav(wav: Buffer): { sampleRate: number; pcm: Buffer } {
  let offset = 12;
  let format = 1;
  let channels = 1;
  let sampleRate = 24_000;
  let bits = 16;
  while (offset + 8 <= wav.length) {
    const id = wav.toString('ascii', offset, offset + 4);
    const size = wav.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (id === 'fmt ') {
      format = wav.readUInt16LE(start);
      channels = wav.readUInt16LE(start + 2);
      sampleRate = wav.readUInt32LE(start + 4);
      bits = wav.readUInt16LE(start + 14);
    } else if (id === 'data') {
      const data = wav.subarray(start, Math.min(wav.length, start + size));
      const frame = (bits / 8) * channels;
      const frames = Math.floor(data.length / frame);
      const pcm = Buffer.alloc(frames * 2);
      for (let index = 0; index < frames; index += 1) {
        const at = index * frame; // first channel only
        const sample = format === 3 && bits === 32 ? Math.round(Math.max(-1, Math.min(1, data.readFloatLE(at))) * 32767) : bits === 16 ? data.readInt16LE(at) : 0;
        pcm.writeInt16LE(sample, index * 2);
      }
      return { sampleRate, pcm };
    }
    offset = start + size + (size % 2);
  }
  throw new Error('Not a WAV file with audio data.');
}

export class NoSpeech implements SpeechSynthesizer {
  readonly available = false;
  async synthesize(): Promise<Buffer> {
    throw new Error('Local speech synthesis is not available.');
  }
  warm(): void {}
}

interface Job {
  key: string;
  text: string;
  voice: string;
  speed: number;
  resolve: (wav: Buffer) => void;
  reject: (error: unknown) => void;
}

const MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX';
/** Generous: the first job also loads (and on first run downloads) the model. */
const JOB_TIMEOUT_MS = 180_000;

/**
 * Local neural TTS (Kokoro-82M via kokoro-js, Apache-2.0). Runs on CPU at roughly real time on a
 * laptop, so results are cached on disk and a persona's fixed lines are warmed in the background.
 */
export class KokoroSpeech implements SpeechSynthesizer {
  readonly available = true;
  private worker: Worker | null = null;
  private readonly waiting = new Map<number, { resolve: (wav: Buffer) => void; reject: (error: unknown) => void }>();
  private nextId = 0;
  private readonly urgent: Job[] = [];
  private readonly background: Job[] = [];
  private readonly inFlight = new Map<string, Promise<Buffer>>();
  private running = false;

  constructor(
    private readonly cacheDir: string,
    private readonly log: (message: string) => void = () => undefined,
  ) {}

  /** True when the optional `kokoro-js` dependency is installed. */
  static isInstalled(): boolean {
    try {
      import.meta.resolve('kokoro-js');
      return true;
    } catch {
      return false;
    }
  }

  synthesize(text: string, voice: string, speed: number, urgent = true): Promise<Buffer> {
    const key = createHash('sha256').update(`${MODEL_ID}|${voice}|${speed}|${text}`).digest('hex');
    const existing = this.inFlight.get(key);
    if (existing) {
      if (urgent) this.promote(key);
      return existing;
    }
    const promise = this.fromCache(key).then(
      (cached) =>
        cached ??
        new Promise<Buffer>((resolve, reject) => {
          (urgent ? this.urgent : this.background).push({ key, text, voice, speed, resolve, reject });
          void this.drain();
        }),
    );
    this.inFlight.set(key, promise);
    const forget = () => this.inFlight.delete(key);
    promise.then(forget, forget);
    return promise;
  }

  warm(lines: readonly string[], voice: string, speed: number): void {
    for (const line of lines) this.synthesize(line, voice, speed, false).catch(() => undefined);
  }

  private promote(key: string): void {
    const index = this.background.findIndex((job) => job.key === key);
    if (index >= 0) this.urgent.push(...this.background.splice(index, 1));
  }

  private path(key: string): string {
    return join(this.cacheDir, 'tts', `${key}.wav`);
  }

  private async fromCache(key: string): Promise<Buffer | null> {
    try {
      return await readFile(this.path(key));
    } catch {
      return null;
    }
  }

  /** The model lives in a worker thread, so synthesis never blocks request handling. */
  private run(job: Job): Promise<Buffer> {
    if (!this.worker) {
      this.log('Starting local speech model (first run downloads about 90 MB)...');
      const worker = new Worker(new URL('./ttsWorker.mjs', import.meta.url));
      worker.on('message', (message: { type: string; id?: number; wav?: ArrayBuffer; message?: string; ms?: number }) => {
        if (message.type === 'ready') return this.log(`Local speech model ready in ${message.ms} ms.`);
        const pending = message.id === undefined ? undefined : this.waiting.get(message.id);
        if (!pending || message.id === undefined) return;
        this.waiting.delete(message.id);
        if (message.type === 'result' && message.wav) pending.resolve(Buffer.from(message.wav));
        else pending.reject(new Error(message.message ?? 'Speech synthesis failed.'));
      });
      const crashed = (error: unknown) => {
        if (this.worker !== worker) return;
        this.worker = null;
        for (const pending of this.waiting.values()) pending.reject(error);
        this.waiting.clear();
      };
      worker.on('error', crashed);
      worker.on('exit', (code) => crashed(new Error(`Speech worker exited with code ${code}.`)));
      this.worker = worker;
    }
    const id = this.nextId++;
    return new Promise<Buffer>((resolve, reject) => {
      // A stalled model must not block every later request: give up and start a fresh worker.
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        const stalled = this.worker;
        this.worker = null;
        void stalled?.terminate();
        reject(new Error('Speech synthesis timed out.'));
      }, JOB_TIMEOUT_MS);
      this.waiting.set(id, {
        resolve: (wav) => {
          clearTimeout(timer);
          resolve(wav);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      this.worker?.postMessage({ id, text: job.text, voice: job.voice, speed: job.speed });
    });
  }

  /** One synthesis at a time: the model is not safe to run concurrently and would only thrash. */
  private async drain(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      for (let job = this.urgent.shift() ?? this.background.shift(); job; job = this.urgent.shift() ?? this.background.shift()) {
        try {
          const wav = await this.run(job);
          await mkdir(join(this.cacheDir, 'tts'), { recursive: true });
          const target = this.path(job.key);
          await writeFile(`${target}.tmp`, wav);
          await rename(`${target}.tmp`, target);
          job.resolve(wav);
        } catch (error) {
          job.reject(error);
        }
      }
    } finally {
      this.running = false;
    }
  }
}
