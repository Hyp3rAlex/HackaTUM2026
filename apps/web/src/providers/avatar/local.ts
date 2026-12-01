import type { CameraTarget, ClinicalGesture, EmotionLabel } from '@vip/shared';
import type { HeadAudio } from '@met4citizen/headaudio/dist/headaudio.min.mjs';
import type { TalkingHead, TalkingHeadMood } from '@met4citizen/talkinghead';
// HeadAudio's worklet and viseme model are served straight from node_modules. `?url` makes Vite
// hand out a dev URL and emit hashed assets in `vite build`, so nothing is copied into public/.
import headAudioModelUrl from '@met4citizen/headaudio/dist/model-en-mixed.bin?url';
import headAudioWorkletUrl from '@met4citizen/headaudio/dist/headworklet.min.mjs?url';
import { ClinicalLens, LOCAL_CAMERA_TARGETS, LOCAL_GESTURES } from './clinicalLens';
import { MouthEnvelope } from './mouthEnvelope';
import { BODY_GESTURES, registerGestures, type BodyGesture } from './gestures';
import { modelTuning, scaleEyelids } from './tuning';
import type {
  PcmStream,
  AudioClip,
  AvatarActivity,
  AvatarCapabilities,
  AvatarEvent,
  AvatarInitOptions,
  AvatarProvider,
  CameraOptions,
  GestureOptions,
  PlaybackResult,
} from '../types';

/**
 * Browser-rendered 3D avatar: TalkingHead (three.js) for the head, idle motion, blinking, gaze
 * and moods; HeadAudio for lip-sync derived from the SOUND itself (no text timing needed), so the
 * same path serves fetched clips and a live WebRTC stream.
 *
 * Audio graph (all inside TalkingHead's AudioContext):
 *
 *   clip BufferSource ─┐
 *                      ├─> head.audioAnalyzerNode ─> head.audioSpeechGainNode ─> reverb ─> speakers
 *   stream ─> gate ────┘                                        └─> HeadAudio (analysis only, no output)
 *
 * Every source has exactly one path to the speakers. The <audio> element created for a stream is
 * muted and exists only for a Chrome bug (see attachStream); un-muting it would double the audio.
 *
 * Settings (all optional, via `init({ settings })`):
 *   modelUrl       GLB to load. Default: VITE_AVATAR_MODEL_URL, else /avatars/mpfb.glb
 *                  (downloaded by `node scripts/fetch-assets.mjs`, not committed).
 *   body           'F' | 'M' — selects TalkingHead's pose variants. Default 'F' (the placeholder is female).
 *   cameraView     'head' | 'upper' | 'mid' | 'full'. Default 'upper'.
 *   cameraDistance Camera offset in metres added to the view's distance (negative = closer). Default -0.4
 *                  (head and shoulders).
 *   maxPixelRatio  Cap for the render resolution. Default 1.5.
 *   fps            Animation/render rate. Default 30.
 */

/** Our emotion labels -> TalkingHead mood names. `neutral` is built in, the rest are registered in init(). */
const EMOTION_TO_MOOD: Readonly<Record<EmotionLabel, string>> = {
  neutral: 'neutral',
  guarded: 'guarded',
  worried: 'worried',
  scared: 'scared',
  relieved: 'relieved',
};

const SUPPORTED_EMOTIONS: readonly EmotionLabel[] = ['neutral', 'guarded', 'worried', 'scared', 'relieved'];

/** Scared: brows up and drawn together, eyes wide, lips stretched. */
const SCARED_FACE: Readonly<Record<string, number>> = {
  browInnerUp: 1,
  browOuterUpLeft: 0.35,
  browOuterUpRight: 0.35,
  eyeSquintLeft: 0,
  eyeSquintRight: 0,
  eyeWideLeft: 0.8,
  eyeWideRight: 0.8,
  mouthStretchLeft: 0.4,
  mouthStretchRight: 0.4,
  mouthFrownLeft: 0.25,
  mouthFrownRight: 0.25,
  mouthShrugLower: 0.3,
};

/**
 * A short visible reaction when the mood changes, so the student sees the effect of what they just
 * said: TalkingHead's built-in animated expressions ('yes' is a nod). The lasting face is the mood.
 */
const MOOD_REACTION: Readonly<Partial<Record<EmotionLabel, { gesture: string; seconds: number }>>> = {
  guarded: { gesture: '😒', seconds: 1.6 },
  worried: { gesture: '😔', seconds: 1.6 },
  scared: { gesture: '😳', seconds: 1.6 },
  relieved: { gesture: 'yes', seconds: 1.4 },
};

/** How long HeadAudio output is ignored after an interrupt, so the tail of the audio cannot reopen the mouth. */
const MOUTH_HOLD_MS = 250;
/** How long a live stream is gated to silence after an interrupt (covers the remote buffer-clear round trip). */
const STREAM_GATE_MS = 350;

export interface LocalAvatarDebugStats {
  /** Animation frames processed since init (one per rendered frame). */
  frames: number;
  /** three.js renderer frame counter, when available. */
  rendererFrames: number | null;
  /** Largest viseme weight HeadAudio is currently requesting (0 when the mouth is at rest). */
  visemeValue: number;
  /** Largest viseme weight actually applied to the avatar's morph targets in the last frame. */
  visemeApplied: number;
  /** Highest `visemeApplied` seen since the last `resetDebugPeak()`. */
  visemePeak: number;
  /** Name of the strongest current viseme, e.g. `viseme_aa`. */
  activeViseme: string | null;
  mood: string | null;
  emotion: EmotionLabel;
  activity: AvatarActivity;
  audioContextState: AudioContextState | 'none';
  sampleRate: number | null;
  isSpeaking: boolean;
  /** Clips waiting behind the current one. */
  queuedClips: number;
  streamAttached: boolean;
  modelUrl: string | null;
}

/**
 * How far the lip-sync analysis runs ahead of the sound, in ms. Measured on the fixture clip
 * (mouth opening relative to the first audible sound): no lead +101 ms (mouth late), 60 ms -13 ms,
 * 90 ms -41 ms, 120 ms -68 ms. Rendering adds up to a frame (33 ms at 30 fps), so 90 ms puts the
 * mouth on the sound or a touch ahead of it, as in real speech. Override: VITE_LIPSYNC_LEAD_MS.
 */
const DEFAULT_LIP_SYNC_LEAD_MS = 100;
/**
 * The jaw follows the loudness of the audio that is about to be heard (see mouthEnvelope.ts). It is
 * read this far ahead of the audio clock: about one rendered frame, so the frame on screen when a
 * syllable sounds already shows the open mouth.
 */
const MOUTH_ANTICIPATION_S = 0.03;
/** Jaw opening at full loudness, on top of the mouth shape. */
const JAW_OPEN_MAX = 0.06;
/**
 * Strength of the detector's mouth shapes. Together with the jaw, 1.15 looked exaggerated in a
 * consultation; conversational speech moves the mouth less than the shapes' full range.
 */
const VISEME_GAIN = 0.8;
/** Streamed speech is scheduled in pieces of about this length. */
const PCM_PIECE_S = 0.06;
const PCM_START_SLACK_S = 0.03;

function envLipSyncLeadMs(): number {
  const raw = Number(import.meta.env?.VITE_LIPSYNC_LEAD_MS);
  return Number.isFinite(raw) && raw >= 0 ? raw : DEFAULT_LIP_SYNC_LEAD_MS;
}

interface CurrentClip {
  startedAtCtx: number;
  durationMs: number;
  heardMs: () => number;
  stop: () => void;
}

interface AttachedStream {
  detach: () => void;
  gate: GainNode;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  // three.js loaders reject with the failed Response/ProgressEvent in some cases.
  if (typeof error === 'object' && error !== null && 'status' in error) {
    return `HTTP ${String((error as { status: unknown }).status)}`;
  }
  return 'unknown error';
}

function webglAvailable(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

export function defaultAvatarModelUrl(): string {
  const configured = import.meta.env.VITE_AVATAR_MODEL_URL as string | undefined;
  return configured && configured.trim() !== '' ? configured : `${import.meta.env.BASE_URL}avatars/mpfb.glb`;
}

/** Models looked for in `public/avatars/`, best first, when no model is configured explicitly. */
export const AVATAR_CANDIDATES = ['elena-v3.glb', 'elena.glb', 'elena-v2.glb', 'mpfb.opt.glb', 'mpfb.glb'] as const;

/**
 * The team's own Elena model is not in the repository (binary, delivered separately). Dropping it
 * into `apps/web/public/avatars/` is enough: the first candidate that is really there is used.
 * A missing file is answered with the app's HTML page by the dev server, so the type is checked.
 */
export async function resolveAvatarModelUrl(
  fetchHead: (url: string) => Promise<Response> = (url) => fetch(url, { method: 'HEAD' }),
  preferred: string | null = null,
): Promise<string> {
  const configured = import.meta.env?.VITE_AVATAR_MODEL_URL as string | undefined;
  if (configured && configured.trim() !== '') return configured;
  const base = `${import.meta.env?.BASE_URL ?? '/'}avatars/`;
  // A case's own model comes first; if the file is not there, the usual order applies.
  for (const name of preferred ? [preferred, ...AVATAR_CANDIDATES] : AVATAR_CANDIDATES) {
    try {
      const response = await fetchHead(base + name);
      const type = response.headers.get('content-type') ?? '';
      if (response.ok && !type.includes('text/html')) return base + name;
    } catch {
      /* try the next one */
    }
  }
  return `${base}mpfb.glb`;
}

export class LocalAvatarProvider implements AvatarProvider {
  readonly id = 'local';
  readonly capabilities: AvatarCapabilities = {
    audioInputs: ['clip', 'pcm-stream', 'mediastream'],
    ownsPlayback: true,
    lipSync: 'audio',
    emotions: SUPPORTED_EMOTIONS,
    // Exact for clips. For a live stream the provider cannot know how much was heard: interrupt() returns null.
    playbackProgress: true,
    visual: true,
    cameraTargets: LOCAL_CAMERA_TARGETS,
    clinicalGestures: LOCAL_GESTURES,
  };

  private head: TalkingHead | null = null;
  private headAudio: HeadAudio | null = null;
  /** Camera views and examination gestures (see clinicalLens.ts). */
  private lens: ClinicalLens | null = null;
  /** Feeds a live stream to the lip-sync analysis. Closed while a clip plays (clips use a probe). */
  private streamTap: GainNode | null = null;
  /** Seconds by which the lip-sync analysis runs ahead of the audible sound for clips. */
  private lipSyncLead = DEFAULT_LIP_SYNC_LEAD_MS / 1000;
  private canvas: HTMLCanvasElement | null = null;
  private listeners = new Set<(event: AvatarEvent) => void>();
  private queue: Promise<unknown> = Promise.resolve();
  /** Bumped by interrupt(); clips queued under an older generation are dropped. */
  private generation = 0;
  /** Bumped by init() and dispose(); lets a pending init notice it was superseded. */
  private lifecycle = 0;
  private current: CurrentClip | null = null;
  private pendingClips = 0;
  private stream: AttachedStream | null = null;
  private streamVoiceActive = false;
  private mouthHoldUntil = 0;
  /** Loudness of the audio that is scheduled to play, for the jaw and for closing the mouth in pauses. */
  private readonly mouth = new MouthEnvelope();
  private mouthLevel = 0;
  private mouthKnown = false;
  private jawDriven = false;
  private emotion: EmotionLabel = 'neutral';
  private activity: AvatarActivity = 'idle';
  private modelUrl: string | null = null;

  private frames = 0;
  private visemeValues = new Map<string, number>();
  private visemePeak = 0;

  async init(options: AvatarInitOptions): Promise<void> {
    if (this.head) throw new Error('Local avatar is already initialised.');
    const lifecycle = ++this.lifecycle;
    const settings = options.settings ?? {};
    const superseded = () => lifecycle !== this.lifecycle;

    if (!webglAvailable()) {
      throw new Error('WebGL 2 is not available in this browser, so the 3D avatar cannot render.');
    }

    const modelUrl = typeof settings.modelUrl === 'string' && settings.modelUrl !== '' ? settings.modelUrl : await resolveAvatarModelUrl(undefined, typeof settings.preferredModel === 'string' ? settings.preferredModel : null);
    const maxPixelRatio = typeof settings.maxPixelRatio === 'number' ? settings.maxPixelRatio : 2;
    const devicePixelRatio = window.devicePixelRatio || 1;
    const view = settings.cameraView;

    let head: TalkingHead;
    let HeadAudioClass: typeof HeadAudio;
    // The provider owns the AudioContext (TalkingHead never closes one), so every failure path
    // below can release it.
    let audioCtx: AudioContext | null = null;
    try {
      // Dynamic imports keep three.js (~1 MB) out of the initial bundle and turn a load failure
      // into an init rejection the app can fall back from.
      const [talkingHeadModule, headAudioModule] = await Promise.all([
        import('@met4citizen/talkinghead'),
        import('@met4citizen/headaudio/dist/headaudio.min.mjs'),
      ]);
      if (superseded()) throw new Error('disposed before the avatar finished loading');
      HeadAudioClass = headAudioModule.HeadAudio;
      audioCtx = new AudioContext();
      head = new talkingHeadModule.TalkingHead(options.container, {
        audioCtx,
        // Lips are driven by HeadAudio only, so no text lip-sync module is loaded. (TalkingHead
        // loads those with a fully dynamic import() that bundlers cannot resolve.)
        lipsyncModules: [],
        lipsyncLang: 'en',
        cameraView: view === 'head' || view === 'mid' || view === 'full' ? view : 'upper',
        cameraDistance: typeof settings.cameraDistance === 'number' ? settings.cameraDistance : -0.4,
        cameraRotateEnable: false,
        cameraPanEnable: false,
        cameraZoomEnable: false,
        modelFPS: typeof settings.fps === 'number' ? settings.fps : 30,
        // TalkingHead multiplies this by devicePixelRatio; the product is capped at maxPixelRatio.
        modelPixelRatio: Math.min(devicePixelRatio, maxPixelRatio) / devicePixelRatio,
        avatarMood: 'neutral',
        avatarIdleEyeContact: 0.3,
        avatarSpeakingEyeContact: 0.6,
      });
    } catch (error) {
      if (audioCtx) void audioCtx.close().catch(() => undefined);
      throw new Error(`The 3D avatar could not start: ${errorMessage(error)}`);
    }

    const abort = (message: string): Error => {
      this.release(head, null);
      return new Error(message);
    };

    try {
      await head.showAvatar({
        url: modelUrl,
        body: settings.body === 'M' ? 'M' : 'F',
        avatarMood: 'neutral',
        lipsyncLang: 'en',
        baseline: modelTuning(modelUrl).baseline,
      });
    } catch (error) {
      throw abort(
        `Avatar model could not be loaded from "${modelUrl}" (${errorMessage(error)}). ` +
          'Run "node scripts/fetch-assets.mjs" or set VITE_AVATAR_MODEL_URL.',
      );
    }
    if (superseded()) throw abort('Avatar was disposed before it finished loading.');
    this.cameraAtEyeLevel(head);
    await this.studioLighting(head);
    let lens: ClinicalLens | null = null;
    try {
      lens = new ClinicalLens(head, await import('three'), () => this.current !== null || this.streamVoiceActive);
    } catch {
      // Camera views and gestures are an extra; the consultation works without them.
    }

    let headAudio: HeadAudio;
    try {
      await head.audioCtx.audioWorklet.addModule(headAudioWorkletUrl);
      // A little quicker than the defaults (120 / 100 ms), but still blended: with 70 / 50 the
      // mouth snapped from shape to shape.
      headAudio = new HeadAudioClass(head.audioCtx, { visemeMinMs: 100, visemeRampMs: 90 });
      await headAudio.loadModel(headAudioModelUrl);
      // Tap after the speech gain: HeadAudio has no output, so this adds no audible path.
      const tap = head.audioCtx.createGain();
      head.audioSpeechGainNode.connect(tap);
      tap.connect(headAudio);
      this.streamTap = tap;
      const lead = typeof settings.lipSyncLeadMs === 'number' ? settings.lipSyncLeadMs : envLipSyncLeadMs();
      this.lipSyncLead = Math.min(250, Math.max(0, lead)) / 1000;
    } catch (error) {
      throw abort(`Avatar lip-sync could not start: ${errorMessage(error)}`);
    }
    if (superseded()) {
      this.release(head, headAudio);
      throw new Error('Avatar was disposed before it finished loading.');
    }

    this.head = head;
    this.headAudio = headAudio;
    this.lens = lens;
    this.modelUrl = modelUrl;
    this.canvas = options.container.querySelector('canvas');
    this.canvas?.addEventListener('webglcontextlost', this.onContextLost);

    this.registerMoods(head);
    registerGestures(head.gestureTemplates);
    this.wireLipSync(head, headAudio);

    // init() runs inside a user gesture, so the context may start. A context that stays suspended
    // (autoplay policy) is resumed again before each clip.
    await this.resumeAudio(head.audioCtx);
    if (superseded()) throw new Error('Avatar was disposed before it finished loading.');

    this.applyEmotion(this.emotion);
    this.setActivity(this.activity);
    this.emit({ type: 'ready' });
  }

  speak(clip: AudioClip): Promise<PlaybackResult> {
    const generation = this.generation;
    this.pendingClips += 1;
    const dropped: PlaybackResult = { completed: false, heardMs: 0 };

    const run = async (): Promise<PlaybackResult> => {
      const head = this.head;
      if (!head || generation !== this.generation) return dropped;
      const ctx = head.audioCtx;
      if (clip.pcm) return this.playPcm(head, clip.pcm, clip.segmentIndex, generation, dropped);

      let buffer: AudioBuffer;
      try {
        if (!clip.data) throw new Error('empty clip');
        // decodeAudioData detaches its input, so decode a copy and leave the caller's buffer intact.
        buffer = await ctx.decodeAudioData(clip.data.slice(0));
      } catch {
        this.emit({ type: 'error', message: 'Could not decode patient audio.', fatal: false });
        return dropped;
      }
      await this.resumeAudio(ctx);
      if (this.head !== head || generation !== this.generation) return dropped;

      return new Promise<PlaybackResult>((resolve) => {
        const durationMs = buffer.duration * 1000;
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        // The single audible path: analyser -> speech gain -> destination.
        source.connect(head.audioAnalyzerNode);

        // Lip-sync: the viseme detector needs a moment to recognise a sound. A silent copy of the
        // clip (the probe) is therefore analysed slightly ahead of the audible one, so the mouth
        // shape is ready when the sound is heard instead of trailing it.
        const headAudio = this.headAudio;
        const lead = headAudio ? this.lipSyncLead : 0;
        let probe: AudioBufferSourceNode | null = null;
        if (headAudio) {
          this.streamTap?.gain.setValueAtTime(0, ctx.currentTime);
          probe = ctx.createBufferSource();
          probe.buffer = buffer;
          probe.connect(headAudio);
        }

        const startedAtCtx = ctx.currentTime + lead;
        this.mouth.clear();
        this.mouth.add(startedAtCtx, buffer.getChannelData(0), buffer.sampleRate);
        const heardMs = () => Math.max(0, Math.min(durationMs, (ctx.currentTime - startedAtCtx) * 1000));
        let settled = false;
        const finish = (completed: boolean) => {
          if (settled) return;
          settled = true;
          const result: PlaybackResult = { completed, heardMs: completed ? durationMs : heardMs(), durationMs };
          if (!completed) this.mouth.clear();
          source.onended = null;
          try {
            source.stop();
          } catch {
            /* already stopped */
          }
          source.disconnect();
          if (probe) {
            try {
              probe.stop();
            } catch {
              /* already stopped */
            }
            probe.disconnect();
          }
          if (this.current === entry) this.current = null;
          this.syncSpeakingState();
          this.emit({ type: 'speaking_ended', segmentIndex: clip.segmentIndex, result });
          resolve(result);
        };
        const entry: CurrentClip = { startedAtCtx, durationMs, heardMs, stop: () => finish(false) };
        source.onended = () => finish(true);

        this.current = entry;
        this.mouthHoldUntil = 0;
        probe?.start();
        source.start(startedAtCtx);
        this.syncSpeakingState();
        head.lookAtCamera(500);
        this.emit({ type: 'speaking_started', segmentIndex: clip.segmentIndex });
      });
    };

    const settle = (result: PlaybackResult) => {
      this.pendingClips -= 1;
      return result;
    };
    const next = this.queue.then(run, run).then(settle, (error: unknown) => {
      this.pendingClips -= 1;
      this.emit({ type: 'error', message: `Patient audio playback failed: ${errorMessage(error)}`, fatal: false });
      return dropped;
    });
    this.queue = next;
    return next;
  }

  /**
   * Play speech that is still arriving. Each piece is scheduled back to back on the audio clock, so
   * the first sound is heard as soon as the first piece is here, and the join between pieces is
   * exact. As with whole clips, a silent copy is analysed slightly ahead for the lip-sync.
   */
  private async playPcm(head: TalkingHead, pcm: PcmStream, segmentIndex: number, generation: number, dropped: PlaybackResult): Promise<PlaybackResult> {
    const ctx = head.audioCtx;
    const reader = pcm.stream.getReader();
    const abandon = () => void reader.cancel().catch(() => undefined);
    await this.resumeAudio(ctx);
    if (this.head !== head || generation !== this.generation) {
      abandon();
      return dropped;
    }
    const headAudio = this.headAudio;
    const lead = headAudio ? this.lipSyncLead : 0;
    if (headAudio) this.streamTap?.gain.setValueAtTime(0, ctx.currentTime);

    return new Promise<PlaybackResult>((resolve) => {
      const sources = new Set<AudioBufferSourceNode>();
      let firstStart: number | null = null;
      let cursor = 0;
      let scheduledMs = 0;
      let playing = 0;
      let streamEnded = false;
      let streamFailed = false;
      let settled = false;
      let announce: ReturnType<typeof setTimeout> | undefined;

      const heardMs = () => (firstStart === null ? 0 : Math.max(0, Math.min(scheduledMs, (ctx.currentTime - firstStart) * 1000)));
      const finish = (completed: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(announce);
        const result: PlaybackResult = { completed, heardMs: completed ? scheduledMs : heardMs(), durationMs: scheduledMs };
        if (!completed) this.mouth.clear();
        for (const source of sources) {
          source.onended = null;
          try {
            source.stop();
          } catch {
            /* not started or already stopped */
          }
          source.disconnect();
        }
        sources.clear();
        abandon();
        if (this.current === entry) this.current = null;
        this.syncSpeakingState();
        this.emit({ type: 'speaking_ended', segmentIndex, result });
        resolve(result);
      };
      const entry: CurrentClip = { startedAtCtx: ctx.currentTime, durationMs: 0, heardMs, stop: () => finish(false) };
      this.current = entry;
      this.mouthHoldUntil = 0;
      this.syncSpeakingState();

      const schedule = (bytes: Uint8Array) => {
        const samples = bytes.length >> 1;
        if (samples === 0) return;
        const buffer = ctx.createBuffer(1, samples, pcm.sampleRate);
        const channel = buffer.getChannelData(0);
        const view = new DataView(bytes.buffer, bytes.byteOffset, samples * 2);
        for (let index = 0; index < samples; index += 1) channel[index] = view.getInt16(index * 2, true) / 32768;

        const now = ctx.currentTime;
        if (firstStart === null) {
          // A few milliseconds of slack so the first piece is never scheduled in the past.
          cursor = now + lead + PCM_START_SLACK_S;
          firstStart = cursor;
          entry.startedAtCtx = cursor;
          head.lookAtCamera(500);
          announce = setTimeout(() => this.emit({ type: 'speaking_started', segmentIndex }), (cursor - now) * 1000);
        } else if (cursor < now + lead) {
          // The network fell behind the playback: carry on from now rather than overlap pieces.
          cursor = now + lead + PCM_START_SLACK_S;
        }
        this.mouth.add(cursor, channel, pcm.sampleRate);
        const audible = ctx.createBufferSource();
        audible.buffer = buffer;
        audible.connect(head.audioAnalyzerNode);
        sources.add(audible);
        playing += 1;
        audible.onended = () => {
          sources.delete(audible);
          audible.disconnect();
          playing -= 1;
          if (streamEnded && playing === 0) finish(!streamFailed);
        };
        audible.start(cursor);
        if (headAudio) {
          const probe = ctx.createBufferSource();
          probe.buffer = buffer;
          probe.connect(headAudio);
          sources.add(probe);
          probe.onended = () => {
            sources.delete(probe);
            probe.disconnect();
          };
          probe.start(cursor - lead);
        }
        cursor += buffer.duration;
        scheduledMs += buffer.duration * 1000;
        entry.durationMs = scheduledMs;
      };

      // Pieces from the network can be tiny or end in the middle of a sample: gather them into
      // pieces of a sensible length and keep an odd trailing byte for the next round.
      const minBytes = Math.round(pcm.sampleRate * PCM_PIECE_S) * 2;
      let pending: Uint8Array[] = [];
      let pendingBytes = 0;
      const flush = (force: boolean) => {
        if (pendingBytes < 2 || (!force && pendingBytes < minBytes)) return;
        const merged = new Uint8Array(pendingBytes);
        let at = 0;
        for (const part of pending) {
          merged.set(part, at);
          at += part.length;
        }
        const even = merged.length & ~1;
        pending = even < merged.length ? [merged.subarray(even)] : [];
        pendingBytes = merged.length - even;
        schedule(merged.subarray(0, even));
      };

      void (async () => {
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (settled) return;
            if (done) break;
            if (value && value.length > 0) {
              pending.push(value);
              pendingBytes += value.length;
              flush(false);
            }
          }
          flush(true);
        } catch {
          // The connection broke mid-sentence. What is already scheduled still plays out.
          streamFailed = true;
        }
        streamEnded = true;
        if (!settled && playing === 0) finish(!streamFailed && firstStart !== null);
      })();
    });
  }

  async attachStream(stream: MediaStream): Promise<() => void> {
    const head = this.head;
    if (!head) throw new Error('Local avatar is not initialised.');
    this.stream?.detach();
    const ctx = head.audioCtx;

    // Chrome does not feed a remote WebRTC MediaStream into Web Audio unless a media element also
    // consumes it. The element MUST stay muted: the audible path is the Web Audio graph below.
    const keepAlive = new Audio();
    keepAlive.muted = true;
    keepAlive.srcObject = stream;

    let source: MediaStreamAudioSourceNode;
    try {
      source = ctx.createMediaStreamSource(stream);
    } catch (error) {
      keepAlive.srcObject = null;
      throw new Error(`Patient audio stream could not be attached: ${errorMessage(error)}`);
    }
    // A live stream is analysed through the tap (there is no clip to probe ahead of).
    this.streamTap?.gain.setValueAtTime(1, ctx.currentTime);
    const gate = ctx.createGain();
    source.connect(gate);
    gate.connect(head.audioAnalyzerNode);
    await this.resumeAudio(ctx);

    let detached = false;
    const detach = () => {
      if (detached) return;
      detached = true;
      source.disconnect();
      gate.disconnect();
      keepAlive.srcObject = null;
      if (this.stream === entry) {
        this.stream = null;
        this.streamVoiceActive = false;
        this.closeMouth();
        this.syncSpeakingState();
      }
    };
    const entry: AttachedStream = { detach, gate };
    this.stream = entry;
    return detach;
  }

  interrupt(): PlaybackResult | null {
    this.generation += 1;
    const current = this.current;
    const result: PlaybackResult | null = current
      ? { completed: false, heardMs: current.heardMs(), durationMs: current.durationMs }
      : null;
    current?.stop();

    const head = this.head;
    if (this.stream && head) {
      // Silence the live stream now; reopen shortly after, by which time the voice transport is
      // expected to have cleared the remote output buffer.
      const now = head.audioCtx.currentTime;
      const gain = this.stream.gate.gain;
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(0, now);
      gain.setValueAtTime(1, now + STREAM_GATE_MS / 1000);
      this.streamVoiceActive = false;
    }
    this.closeMouth();
    this.syncSpeakingState();
    return result;
  }

  setActivity(activity: AvatarActivity): void {
    this.activity = activity;
    const head = this.head;
    if (!head) return;
    // TalkingHead reads these options every time it schedules eye movement, so changing them is
    // enough; no animation needs to be rebuilt.
    switch (activity) {
      case 'listening':
        head.opt.avatarIdleEyeContact = 0.9;
        head.lookAtCamera(600);
        head.makeEyeContact(4000);
        break;
      case 'thinking':
        head.opt.avatarIdleEyeContact = 0.05;
        head.lookAhead(1800);
        break;
      case 'speaking':
        head.opt.avatarIdleEyeContact = 0.6;
        break;
      case 'idle':
        head.opt.avatarIdleEyeContact = 0.3;
        break;
    }
  }

  /** Body gesture such as a hand to the temple. Cosmetic: returns false instead of throwing. */
  playBodyGesture(gesture: BodyGesture): boolean {
    const head = this.head;
    const spec = BODY_GESTURES[gesture];
    if (!head || !spec) return false;
    try {
      head.playGesture(gesture, spec.seconds, false, spec.transitionMs);
      return true;
    } catch {
      return false;
    }
  }

  setEmotion(emotion: EmotionLabel): boolean {
    if (!SUPPORTED_EMOTIONS.includes(emotion)) return false;
    const changed = emotion !== this.emotion;
    this.emotion = emotion;
    if (!this.head) return true;
    const applied = this.applyEmotion(emotion);
    if (applied && changed) this.playReaction(emotion);
    return applied;
  }

  setCameraTarget(target: CameraTarget, options: CameraOptions = {}): boolean {
    try {
      return this.lens?.setCameraTarget(target, options.durationMs) ?? false;
    } catch {
      return false;
    }
  }

  playClinicalGesture(gesture: ClinicalGesture, options: GestureOptions = {}): boolean {
    return this.lens?.playGesture(gesture, options.durationMs) ?? false;
  }

  stopClinicalGesture(): void {
    this.lens?.stopGesture();
  }

  /** The view the camera is showing or moving to. Not part of the AvatarProvider contract. */
  getCameraTarget(): CameraTarget {
    return this.lens?.cameraTarget ?? 'patient';
  }

  reset(): void {
    this.interrupt();
    this.lens?.reset();
    this.setEmotion('neutral');
    this.setActivity('idle');
  }

  dispose(): void {
    this.lifecycle += 1;
    this.interrupt();
    this.stream?.detach();
    this.stream = null;
    this.canvas?.removeEventListener('webglcontextlost', this.onContextLost);
    this.canvas = null;
    const head = this.head;
    const headAudio = this.headAudio;
    this.lens?.dispose();
    this.lens = null;
    this.head = null;
    this.headAudio = null;
    this.modelUrl = null;
    if (head) this.release(head, headAudio);
    this.listeners.clear();
  }

  on(listener: (event: AvatarEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Read-only numbers for the lab page and automated checks. Not part of the AvatarProvider contract. */
  getDebugStats(): LocalAvatarDebugStats {
    const head = this.head;
    let visemeValue = 0;
    let activeViseme: string | null = null;
    for (const [name, value] of this.visemeValues) {
      if (value > visemeValue) {
        visemeValue = value;
        activeViseme = name;
      }
    }
    return {
      frames: this.frames,
      rendererFrames: head?.renderer?.info.render.frame ?? null,
      visemeValue,
      visemeApplied: this.readAppliedViseme(),
      visemePeak: this.visemePeak,
      activeViseme,
      // Not getMood(): that returns the configured start mood, not the active one.
      mood: head ? head.moodName : null,
      emotion: this.emotion,
      activity: this.activity,
      audioContextState: head ? head.audioCtx.state : 'none',
      sampleRate: head ? head.audioCtx.sampleRate : null,
      isSpeaking: this.current !== null || this.streamVoiceActive,
      queuedClips: Math.max(0, this.pendingClips - (this.current ? 1 : 0)),
      streamAttached: this.stream !== null,
      modelUrl: this.modelUrl,
    };
  }

  resetDebugPeak(): void {
    this.visemePeak = 0;
  }

  // ---- internals -------------------------------------------------------------------------------

  private readonly onContextLost = (): void => {
    this.emit({ type: 'error', message: 'The 3D avatar lost its WebGL context.', fatal: true });
  };

  /**
   * Portrait lighting instead of TalkingHead's default (a strong blue-grey light from behind on the
   * right, which made skin look pale and cold): a warm key light front-right that casts soft
   * shadows (nose, brows, hair on the face; TalkingHead disables shadows), a dimmer fill from the
   * left, a cool rim light from behind-above, and gentler room reflections. Cosmetic only.
   */
  private async studioLighting(head: TalkingHead): Promise<void> {
    try {
      head.setLighting({
        lightAmbientColor: 0xfff6f0,
        lightAmbientIntensity: 0.46,
        // Spherical coordinates around the avatar: phi from straight up, theta from the camera side.
        lightDirectColor: 0xfff3e8,
        lightDirectIntensity: 1.7,
        lightDirectPhi: 1.05,
        lightDirectTheta: 0.65,
        lightSpotColor: 0xd6e4ff,
        lightSpotIntensity: 15,
        lightSpotPhi: 0.9,
        lightSpotTheta: 3.6,
        lightSpotDispersion: 0.8,
      });
      const three = await import('three');
      const fill = new three.DirectionalLight(0xe9efff, 0.8);
      fill.position.setFromSphericalCoords(2, 1.35, -0.9);
      head.scene?.add(fill);
      if (head.scene) head.scene.environmentIntensity = 0.46;
      // Slightly under the neutral exposure: with the brighter setup skin lost its shading and looked flat.
      if (head.renderer) head.renderer.toneMappingExposure = 0.97;
      this.faceShadows(head, three);
      this.hairLook(head, three);
    } catch {
      // Lighting is cosmetic; keep TalkingHead's defaults if anything is unexpected.
    }
  }

  /**
   * Hair cards look like a cut-out sheet. Alpha to coverage gives smooth, fine strand edges with the
   * renderer's multisampling instead of a hard cut-out. A strand highlight (anisotropy, sheen) was
   * tried and removed: on flat cards it produced white patches when the head turned.
   */
  private hairLook(head: TalkingHead, three: typeof import('three')): void {
    const root = head.armature as InstanceType<typeof three.Object3D> | undefined;
    root?.traverse((object) => {
      const mesh = object as InstanceType<typeof three.Mesh>;
      if (!mesh.isMesh || Array.isArray(mesh.material)) return;
      const old = mesh.material as InstanceType<typeof three.MeshStandardMaterial>;
      if (!/hair|long0|ponytail|braid|bob0|short0/i.test(`${mesh.name} ${old.name}`)) return;
      mesh.material = new three.MeshPhysicalMaterial({
        name: old.name,
        map: old.map,
        color: old.color,
        side: three.DoubleSide,
        // Smooth strand edges via multisampling. A lower threshold showed the texture's light
        // edge pixels as white fringes when the head turned.
        alphaTest: 0.35,
        alphaToCoverage: true,
        // Almost no reflection: hair cards are flat, so any highlight lights up a whole card as a
        // white patch when it faces the light (seen when she turns her head).
        roughness: 0.75,
        metalness: 0,
        specularIntensity: 0.05,
        envMapIntensity: 0.3,
      });
      old.dispose();
    });
  }

  /** Soft self-shadowing from the key light, aimed and fitted around the head. */
  private faceShadows(head: TalkingHead, three: typeof import('three')): void {
    const key = head.lightDirect as InstanceType<typeof three.DirectionalLight> | undefined;
    const root = head.armature as InstanceType<typeof three.Object3D> | undefined;
    if (!head.renderer || !head.scene || !key || !root) return;
    head.renderer.shadowMap.enabled = true;
    head.renderer.shadowMap.type = three.PCFSoftShadowMap;
    const eyeY = head.avatarHeight - 0.2;
    // Aim at the face instead of the origin (the feet), keeping the light's direction.
    const direction = key.position.clone().normalize();
    key.target.position.set(0, eyeY, 0);
    key.position.copy(direction.multiplyScalar(3)).add(key.target.position);
    head.scene.add(key.target);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.02;
    key.shadow.radius = 4;
    const camera = key.shadow.camera;
    camera.left = -0.45;
    camera.right = 0.45;
    camera.top = 0.45;
    camera.bottom = -0.6;
    camera.near = 0.5;
    camera.far = 6;
    camera.updateProjectionMatrix();
    root.traverse((object) => {
      const mesh = object as InstanceType<typeof three.Mesh>;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        // Hair is layered cards: shadows of one layer on the next showed as hard facets on the crown.
        const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
        mesh.receiveShadow = !/hair|long0|ponytail|braid|bob0|short0/i.test(`${mesh.name} ${material?.name ?? ''}`);
      }
    });
  }

  /**
   * Put the camera exactly at the avatar's eye level, looking straight ahead, so the face is
   * centred and eye contact needs no downward gaze. TalkingHead's own framing puts the camera at
   * 2/3 of an estimated height plus an offset, which sits below the eyes for some models; the
   * avatar then looks down at the camera and its upper lids follow, so it looks half asleep.
   *
   * TalkingHead (setView): cameraY_world = (1 - cameraY) * tan(fov/2) * z + k * avatarHeight, with
   * z = viewDistance + cameraDistance; solved here for cameraY. avatarHeight = eye height + 0.2.
   */
  private cameraAtEyeLevel(head: TalkingHead): void {
    try {
      const view = head.viewName;
      const factor = view === 'head' ? 4 / 5 : view === 'mid' ? 1 / 3 : view === 'full' ? 0 : 2 / 3;
      const viewDistance = view === 'head' ? 2 : view === 'mid' ? 8 : view === 'full' ? 12 : 4.5;
      const z = viewDistance + (head.opt.cameraDistance ?? 0);
      const halfFov = Math.tan(((head.camera?.fov ?? 10) * Math.PI) / 360);
      const eyeY = head.avatarHeight - 0.2;
      if (!(z > 0) || !(halfFov > 0)) return;
      // Stored in the options, not passed once: TalkingHead calls setView again on its own (e.g.
      // on resize) and would otherwise fall back to its default framing.
      head.opt.cameraY = 1 - (eyeY - factor * head.avatarHeight) / (halfFov * z);
      head.setView(view);
    } catch {
      // Framing is cosmetic; keep TalkingHead's default if anything is unexpected.
    }
  }

  /**
   * Custom moods are the built-in `neutral` mood with a different resting face. Strong enough to read
   * at a glance on a laptop screen, still a patient in a consultation, not a cartoon. `scared` keeps
   * the faster breathing of the built-in `fear` mood but not its wide head turns.
   */
  private registerMoods(head: TalkingHead): void {
    const neutral = head.animMoods.neutral;
    const fear = head.animMoods.fear;
    if (!neutral) return;
    const eyelids = modelTuning(this.modelUrl).eyelidScale ?? 1;
    const derive = (baseline: Record<string, number>, anims = neutral.anims): TalkingHeadMood => ({
      baseline: scaleEyelids({ ...neutral.baseline, ...baseline }, eyelids),
      speech: { ...neutral.speech },
      anims,
    });
    if (eyelids !== 1) neutral.baseline = scaleEyelids(neutral.baseline, eyelids);

    // Guarded: lowered brows, narrowed eyes, pressed lips, gaze down and away.
    head.animMoods.guarded = derive({
      eyesLookDown: 0.3,
      browDownLeft: 0.6,
      browDownRight: 0.6,
      eyeSquintLeft: 0.45,
      eyeSquintRight: 0.45,
      mouthPressLeft: 0.6,
      mouthPressRight: 0.6,
      mouthFrownLeft: 0.35,
      mouthFrownRight: 0.35,
      mouthRollLower: 0.2,
    });
    // Worried: raised inner brows, downturned mouth.
    head.animMoods.worried = derive({
      eyesLookDown: 0.2,
      browInnerUp: 0.85,
      browDownLeft: 0.15,
      browDownRight: 0.15,
      eyeSquintLeft: 0.25,
      eyeSquintRight: 0.25,
      mouthFrownLeft: 0.6,
      mouthFrownRight: 0.6,
      mouthPressLeft: 0.3,
      mouthPressRight: 0.3,
    });
    // Relieved: a real (if small) smile that reaches the eyes.
    head.animMoods.relieved = derive({
      mouthSmile: 0.45,
      browInnerUp: 0.2,
      cheekSquintLeft: 0.35,
      cheekSquintRight: 0.35,
      eyeSquintLeft: 0.15,
      eyeSquintRight: 0.15,
    });
    if (fear) {
      const neutralHead = neutral.anims.find((anim) => anim.name === 'head');
      const anims = fear.anims.map((anim) => (anim.name === 'head' && neutralHead ? neutralHead : anim));
      // The built-in fear squints, which cancels the wide eyes on this model; scared needs them open.
      head.animMoods.scared = derive({ ...fear.baseline, ...SCARED_FACE }, anims);
    } else {
      head.animMoods.scared = derive(SCARED_FACE);
    }
  }

  /** Brief expression on a mood change. Cosmetic: a failure must never affect the consultation. */
  private playReaction(emotion: EmotionLabel): void {
    const reaction = MOOD_REACTION[emotion];
    if (!reaction || !this.head) return;
    try {
      if (modelTuning(this.modelUrl).gentleReactions) {
        // Models whose lids close easily: show the reaction with the head and gaze instead.
        if (emotion === 'worried') return;
        if (emotion === 'guarded') {
          const rect = this.head.nodeAvatar.getBoundingClientRect();
          this.head.lookAt(rect.left + rect.width * 0.1, rect.top + rect.height * 0.4, 1200);
          return;
        }
      }
      this.head.playGesture(reaction.gesture, reaction.seconds);
    } catch {
      // Older TalkingHead builds or a model without the needed blend shapes: the mood face still shows.
    }
  }

  private applyEmotion(emotion: EmotionLabel): boolean {
    const head = this.head;
    if (!head) return false;
    try {
      head.setMood(EMOTION_TO_MOOD[emotion]);
      return true;
    } catch {
      return false;
    }
  }

  private wireLipSync(head: TalkingHead, headAudio: HeadAudio): void {
    headAudio.onvalue = (key, value) => {
      const target = head.mtAvatar[key];
      if (!target) return;
      const held = performance.now() < this.mouthHoldUntil;
      // While the audio is known ahead of time, a pause in it closes the mouth at once, whatever
      // shape the detector is still easing out of.
      // The level stays up between syllables, so this only acts in real pauses and does not make
      // the shapes pulse with the loudness.
      const gate = this.mouthKnown ? Math.min(1, this.mouthLevel / 0.12) : 1;
      const next = held || key === 'viseme_sil' ? (held ? 0 : value) : Math.min(1, value * VISEME_GAIN) * gate;
      this.visemeValues.set(key, next);
      target.newvalue = next;
      target.needsUpdate = true;
    };
    // For a live stream there is no clip boundary; HeadAudio's voice activity marks speech.
    headAudio.onstarted = () => {
      if (!this.stream || performance.now() < this.mouthHoldUntil) return;
      this.streamVoiceActive = true;
      this.syncSpeakingState();
      head.lookAtCamera(500);
    };
    headAudio.onended = () => {
      if (!this.streamVoiceActive) return;
      this.streamVoiceActive = false;
      this.syncSpeakingState();
    };
    // Called by TalkingHead once per animation frame, just before morph targets are applied.
    head.opt.update = (dtMs: number) => {
      this.frames += 1;
      this.lens?.update(dtMs);
      const held = performance.now() < this.mouthHoldUntil;
      const at = head.audioCtx.currentTime + MOUTH_ANTICIPATION_S;
      this.mouthKnown = !held && this.mouth.activeAt(at);
      this.mouthLevel = this.mouthKnown ? this.mouth.level(at) : 0;
      const jaw = head.mtAvatar.jawOpen;
      if (jaw && this.mouthKnown) {
        jaw.realtime = this.mouthLevel * JAW_OPEN_MAX;
        jaw.needsUpdate = true;
        this.jawDriven = true;
      } else if (jaw && this.jawDriven) {
        // Hand the jaw back to TalkingHead (moods, the open-mouth examination).
        jaw.realtime = null;
        jaw.needsUpdate = true;
        this.jawDriven = false;
      }
      if (held) headAudio.visemeActive = -1;
      headAudio.update(dtMs);
      const applied = this.readAppliedViseme();
      if (applied > this.visemePeak) this.visemePeak = applied;
    };
  }

  private readAppliedViseme(): number {
    const head = this.head;
    const headAudio = this.headAudio;
    if (!head || !headAudio) return 0;
    let max = 0;
    for (const name of headAudio.visemeNames) {
      if (name === 'viseme_sil') continue;
      const applied = head.mtAvatar[name]?.applied ?? 0;
      if (applied > max) max = applied;
    }
    return max;
  }

  /** Shut the mouth now and keep it shut briefly, whatever HeadAudio still has in its buffers. */
  private closeMouth(): void {
    const head = this.head;
    const headAudio = this.headAudio;
    if (!head || !headAudio) return;
    this.mouthHoldUntil = performance.now() + MOUTH_HOLD_MS;
    this.mouth.clear();
    headAudio.visemeActive = -1;
    headAudio.visemeAlphas.fill(0);
    for (const name of headAudio.visemeNames) {
      const target = head.mtAvatar[name];
      if (target) {
        target.newvalue = 0;
        target.value = 0;
        target.applied = 0;
        target.needsUpdate = true;
      }
    }
    this.visemeValues.clear();
    // Writes zero straight into the meshes' morph influences, so it holds even before the next frame.
    head.resetLips();
  }

  /** Tell TalkingHead whether speech is in progress; it switches head and eye behaviour on this. */
  private syncSpeakingState(): void {
    const head = this.head;
    if (!head) return;
    const speaking = this.current !== null || this.streamVoiceActive;
    head.isSpeaking = speaking;
    head.stateName = speaking ? 'speaking' : 'idle';
  }

  private async resumeAudio(ctx: AudioContext): Promise<void> {
    if (ctx.state === 'running' || ctx.state === 'closed') return;
    // resume() can stay pending forever without a user gesture; never let it block playback logic.
    await Promise.race([ctx.resume().catch(() => undefined), new Promise<void>((resolve) => setTimeout(resolve, 1500))]);
  }

  private release(head: TalkingHead, headAudio: HeadAudio | null): void {
    const ctx = head.audioCtx;
    head.opt.update = null;
    if (headAudio) {
      headAudio.onvalue = null;
      headAudio.onstarted = null;
      headAudio.onended = null;
      try {
        if (this.streamTap) {
          head.audioSpeechGainNode.disconnect(this.streamTap);
          this.streamTap.disconnect();
        }
      } catch {
        /* not connected */
      }
      this.streamTap = null;
      try {
        headAudio.port.close();
      } catch {
        /* already closed */
      }
    }
    try {
      // Stops the render loop, disposes three.js objects, loses the WebGL context, removes the canvas.
      head.dispose();
    } catch {
      /* best effort */
    }
    // TalkingHead.dispose() leaves the AudioContext open.
    if (ctx.state !== 'closed') void ctx.close().catch(() => undefined);
  }

  private emit(event: AvatarEvent): void {
    for (const listener of this.listeners) listener(event);
  }
}
