import type { CameraTarget, ClinicalGesture, EmotionLabel } from '@vip/shared';
import type {
  AudioClip,
  AvatarActivity,
  AvatarCapabilities,
  AvatarEvent,
  AvatarInitOptions,
  AvatarProvider,
  PlaybackResult,
} from '../types';

/**
 * Fallback used when no visual avatar can render. It still owns playback, so the conversation
 * keeps working with voice and the on-screen emotion indicator.
 */
export class AudioOnlyAvatarProvider implements AvatarProvider {
  readonly id = 'audio-only';
  readonly capabilities: AvatarCapabilities = {
    audioInputs: ['clip', 'mediastream'],
    ownsPlayback: true,
    lipSync: 'none',
    emotions: [],
    playbackProgress: true,
    visual: false,
    cameraTargets: [],
    clinicalGestures: [],
  };

  private ctx: AudioContext | null = null;
  private listeners = new Set<(event: AvatarEvent) => void>();
  private queue: Promise<unknown> = Promise.resolve();
  private generation = 0;
  private current: { source: AudioBufferSourceNode; startedAt: number; durationMs: number; stop: () => void } | null =
    null;
  private streamElement: HTMLAudioElement | null = null;

  async init(_options: AvatarInitOptions): Promise<void> {
    this.ctx = new AudioContext();
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    this.emit({ type: 'ready' });
  }

  speak(clip: AudioClip): Promise<PlaybackResult> {
    const generation = this.generation;
    const run = async (): Promise<PlaybackResult> => {
      const ctx = this.ctx;
      if (!ctx || generation !== this.generation) return { completed: false, heardMs: 0 };
      let buffer: AudioBuffer;
      try {
        if (!clip.data) throw new Error('This provider plays complete clips only.');
        buffer = await ctx.decodeAudioData(clip.data.slice(0));
      } catch {
        this.emit({ type: 'error', message: 'Could not decode patient audio.', fatal: false });
        return { completed: false, heardMs: 0 };
      }
      if (generation !== this.generation) return { completed: false, heardMs: 0 };
      return new Promise<PlaybackResult>((resolve) => {
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);
        const durationMs = buffer.duration * 1000;
        const startedAt = performance.now();
        let settled = false;
        const finish = (completed: boolean) => {
          if (settled) return;
          settled = true;
          this.current = null;
          const heardMs = Math.min(durationMs, performance.now() - startedAt);
          const result = { completed, heardMs, durationMs };
          this.emit({ type: 'speaking_ended', segmentIndex: clip.segmentIndex, result });
          resolve(result);
        };
        source.onended = () => finish(true);
        this.current = {
          source,
          startedAt,
          durationMs,
          stop: () => {
            finish(false);
            try {
              source.stop();
            } catch {
              /* already stopped */
            }
          },
        };
        source.start();
        this.emit({ type: 'speaking_started', segmentIndex: clip.segmentIndex });
      });
    };
    const next = this.queue.then(run, run);
    this.queue = next;
    return next;
  }

  async attachStream(stream: MediaStream): Promise<() => void> {
    const element = new Audio();
    element.srcObject = stream;
    element.autoplay = true;
    this.streamElement = element;
    await element.play().catch(() => undefined);
    return () => {
      element.pause();
      element.srcObject = null;
      if (this.streamElement === element) this.streamElement = null;
    };
  }

  interrupt(): PlaybackResult | null {
    this.generation += 1;
    const current = this.current;
    if (!current) return null;
    const heardMs = Math.min(current.durationMs, performance.now() - current.startedAt);
    current.stop();
    return { completed: false, heardMs, durationMs: current.durationMs };
  }

  setActivity(_activity: AvatarActivity): void {}

  setEmotion(_emotion: EmotionLabel): boolean {
    return false;
  }

  setCameraTarget(_target: CameraTarget): boolean {
    return false;
  }

  playClinicalGesture(_gesture: ClinicalGesture): boolean {
    return false;
  }

  stopClinicalGesture(): void {}

  reset(): void {
    this.interrupt();
  }

  dispose(): void {
    this.interrupt();
    this.streamElement?.pause();
    this.streamElement = null;
    void this.ctx?.close();
    this.ctx = null;
    this.listeners.clear();
  }

  on(listener: (event: AvatarEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: AvatarEvent): void {
    for (const listener of this.listeners) listener(event);
  }
}
