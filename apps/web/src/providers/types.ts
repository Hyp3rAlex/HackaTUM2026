import type { BodyGesture } from './avatar/gestures';
import type { CameraTarget, ClinicalGesture, EmotionLabel } from '@vip/shared';

/**
 * Provider contracts. Three concerns are kept apart:
 *
 *   VoiceProvider   — audio transport: microphone in, and (for live voice) a patient audio stream out.
 *   Patient engine  — on the server; decides what the patient says. Not in this file.
 *   AvatarProvider  — rendering and audible playback of patient speech.
 *
 * Playback rule: the active AvatarProvider is the ONLY component that makes patient audio audible.
 * Voice providers and UI code must never attach patient audio to an element or AudioContext
 * destination themselves. This is what prevents doubled audio.
 */

// ---- audio hand-over between voice transport and avatar --------------------------------------

/**
 * How patient audio can reach an avatar:
 *  - `clip`        a complete utterance fetched by the browser (mock/local TTS). Text is known.
 *  - `pcm-stream`  one utterance as raw PCM that is still arriving; playback starts on the first
 *                  piece instead of after the whole sentence. Text is known.
 *  - `mediastream` a live browser MediaStream (OpenAI Realtime over WebRTC). No text timing.
 *  - `server-pcm`  PCM pushed from OUR SERVER to the avatar vendor; the browser never holds the
 *                  audio. Required by server-driven photoreal vendors. Needs a server-side voice
 *                  transport, so it cannot be combined with a browser-held WebRTC call.
 */
export type AudioInputKind = 'clip' | 'pcm-stream' | 'mediastream' | 'server-pcm';

/** Raw 16-bit little-endian mono PCM, delivered while it is still being produced. */
export interface PcmStream {
  sampleRate: number;
  stream: ReadableStream<Uint8Array>;
}

export interface AudioClip {
  /** Encoded audio (WAV). The avatar decodes it. Absent when `pcm` is given. */
  data?: ArrayBuffer;
  /** Alternative to `data`, only for providers whose `audioInputs` include `pcm-stream`. */
  pcm?: PcmStream;
  /** The words being spoken, for subtitles and text-timed lip-sync where supported. */
  text: string;
  segmentIndex: number;
}

export interface PlaybackResult {
  /** True if the clip played to its end. False if interrupted or failed. */
  completed: boolean;
  /** Milliseconds of this clip that were audible. */
  heardMs: number;
  /** Clip duration in ms, when known. */
  durationMs?: number;
}

// ---- avatar ----------------------------------------------------------------------------------

export type AvatarActivity = 'idle' | 'listening' | 'thinking' | 'speaking';

export interface AvatarCapabilities {
  audioInputs: readonly AudioInputKind[];
  /** Always true for real providers; documented so callers never add a second audio sink. */
  ownsPlayback: true;
  /** `audio` = visemes derived from the sound; `none` = no mouth movement (audio-only fallback). */
  lipSync: 'audio' | 'vendor' | 'none';
  /** Emotion labels the avatar can show on its face. Empty = no facial emotion control. */
  emotions: readonly EmotionLabel[];
  /** Whether `interrupt()` reports how much audio was heard. */
  playbackProgress: boolean;
  /** Whether the avatar renders anything at all. */
  visual: boolean;
  /** Camera views `setCameraTarget` can show. Empty = the camera cannot be moved. */
  cameraTargets: readonly CameraTarget[];
  /** Gestures `playClinicalGesture` can perform. Empty = none. */
  clinicalGestures: readonly ClinicalGesture[];
}

export interface CameraOptions {
  /** Length of the eased move in ms. 0 jumps. */
  durationMs?: number;
}

export interface GestureOptions {
  /** How long the gesture is held before the avatar returns to rest by itself. */
  durationMs?: number;
}

export type AvatarEvent =
  | { type: 'ready' }
  | { type: 'speaking_started'; segmentIndex: number }
  | { type: 'speaking_ended'; segmentIndex: number; result: PlaybackResult }
  | { type: 'error'; message: string; fatal: boolean };

export interface AvatarInitOptions {
  /** Element the avatar renders into. It fills the element. */
  container: HTMLElement;
  /** Opaque provider settings (model URL, vendor avatar id, ...). */
  settings?: Record<string, unknown>;
}

export interface AvatarProvider {
  readonly id: string;
  readonly capabilities: AvatarCapabilities;

  /**
   * Load assets and create audio resources. MUST be called from a user gesture (click), because
   * browsers block AudioContext start otherwise. Rejects if the avatar cannot render; the caller
   * then falls back to the audio-only provider.
   */
  init(options: AvatarInitOptions): Promise<void>;

  /**
   * Play one clip with lip-sync. Resolves when it finished or was interrupted. Clips are played
   * one at a time; calling `speak` while speaking queues behind the current clip.
   * Only for providers whose `audioInputs` include `clip`.
   */
  speak(clip: AudioClip): Promise<PlaybackResult>;

  /**
   * Attach a live patient audio stream and make it audible with lip-sync. Returns a detach function.
   * Only for providers whose `audioInputs` include `mediastream`.
   */
  attachStream(stream: MediaStream): Promise<() => void>;

  /** Stop speech and lip movement immediately and drop queued clips. */
  interrupt(): PlaybackResult | null;

  setActivity(activity: AvatarActivity): void;

  /** Returns false when the provider cannot express this emotion (caller shows the UI indicator). */
  setEmotion(emotion: EmotionLabel): boolean;

  /**
   * Move the camera to one of the allowlisted views. Never restarts audio or reloads the avatar.
   * `patient` is the default consultation view. Returns false when the view is not supported.
   */
  setCameraTarget(target: CameraTarget, options?: CameraOptions): boolean;

  /**
   * Perform one allowlisted gesture, blended in from and back out to the resting pose. A new
   * gesture replaces the current one. Returns false when the gesture is not supported.
   */
  playClinicalGesture(gesture: ClinicalGesture, options?: GestureOptions): boolean;

  /** Return to the resting pose. Safe to call at any time. */
  stopClinicalGesture(): void;

  /** Optional body gesture (e.g. 'hand_temple'). Returns false when the provider cannot show it. */
  playBodyGesture?(gesture: BodyGesture): boolean;

  /** Back to neutral, idle, nothing queued, default view, no gesture. Keeps loaded assets. */
  reset(): void;

  /** Release everything: WebGL context, AudioContext, DOM nodes, network sessions. */
  dispose(): void;

  on(listener: (event: AvatarEvent) => void): () => void;
}

export type AvatarKind = 'local' | 'audio-only' | 'realistic';

// ---- voice -----------------------------------------------------------------------------------

export type VoiceState = 'idle' | 'starting' | 'listening' | 'hearing' | 'muted' | 'error' | 'unavailable';

export interface VoiceCapabilities {
  /** False when the browser or configuration offers no speech input; typed input still works. */
  microphone: boolean;
  /** How the patient's voice is produced for this provider. */
  output: 'clips' | 'mediastream' | 'server';
  /** True when the provider detects end of speech itself (server VAD). */
  turnDetection: boolean;
}

export type VoiceEvent =
  | { type: 'state'; state: VoiceState }
  /** Interim recognition result, for live display only. */
  | { type: 'partial'; text: string }
  /** The student finished an utterance. This is what gets sent to the patient engine. */
  | { type: 'utterance'; text: string }
  /** The student started speaking (used for barge-in). */
  | { type: 'speech_started' }
  /** Live voice only: the patient audio stream to hand to the avatar. */
  | { type: 'output_stream'; stream: MediaStream }
  | { type: 'error'; message: string; recoverable: boolean };

export interface VoiceProvider {
  readonly id: string;
  readonly capabilities: VoiceCapabilities;
  readonly state: VoiceState;

  /** Ask for the microphone and begin listening. Must be called from a user gesture. */
  start(): Promise<void>;
  /** Stop listening and release the microphone. Safe to call repeatedly. */
  stop(): Promise<void>;
  setMuted(muted: boolean): void;

  on(listener: (event: VoiceEvent) => void): () => void;
}

export type VoiceKind = 'local' | 'realtime';
