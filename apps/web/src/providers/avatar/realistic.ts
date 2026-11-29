/**
 * RealisticAvatarProvider — CONTRACT ONLY. No vendor SDK is integrated and no paid service is called.
 *
 * Target: the hosted "Talking Avatar Realistic" API (photoreal, server-driven). Facts this contract
 * is built on:
 *
 *  - Audio is pushed SERVER-SIDE. Our backend opens the avatar session with the vendor SDK
 *    (`LiveAvatar.start(...)`) and feeds it PCM16 mono audio (8–48 kHz) with `avatar.pushAudio(pcm)`.
 *  - `await avatar.clear()` interrupts the avatar and returns how many milliseconds were heard.
 *  - The browser only mounts the vendor's WebRTC video view. That view ALSO plays the voice, so the
 *    browser must not play the patient audio anywhere else (it would be heard twice).
 *  - There is no emotion / expression control.
 *
 * Consequences for this app:
 *
 *  - `audioInputs` is `['server-pcm']`. `speak(clip)` and `attachStream(stream)` cannot work: the
 *    browser never holds the audio the avatar speaks.
 *  - It needs a server-side voice transport (our API produces or relays the patient PCM and forwards
 *    it to the vendor). It therefore CANNOT be fed from a browser-held WebRTC call such as the
 *    OpenAI Realtime peer connection, and cannot be combined with a voice provider whose
 *    `capabilities.output` is `'mediastream'`. Use it only with `output: 'server'`.
 *  - `lipSync` is `'vendor'` (done in the vendor's renderer); `emotions` is `[]`, so `setEmotion`
 *    returns false and the UI emotion indicator is the only emotion display.
 *  - `interrupt()` is asynchronous at the vendor; the synchronous contract method can only request
 *    it and return `null`. The heard duration arrives from the backend afterwards (see endpoint 3).
 *
 * TODO — backend endpoints the implementation needs (names are proposals; none exist yet):
 *
 *  1. POST   /api/avatar/realistic/session
 *       Start a vendor session server-side (`LiveAvatar.start`) bound to the consultation id.
 *       Returns `{ avatarSessionId, ...what the vendor's browser view needs to connect }`.
 *       Vendor credentials stay on the server.
 *  2. POST   /api/avatar/realistic/session/:id/webrtc
 *       Forward the browser's SDP offer for the vendor video view and return the SDP answer
 *       (plus ICE candidates if the vendor uses trickle ICE).
 *  3. POST   /api/avatar/realistic/session/:id/interrupt
 *       Server calls `await avatar.clear()` and stops pushing queued PCM.
 *       Returns `{ heardMs }` so the patient engine can truncate the transcript.
 *  4. DELETE /api/avatar/realistic/session/:id
 *       Close the vendor session and release server resources. Also called from `dispose()`.
 *
 *  Not an endpoint but required: the server-side voice transport must call `avatar.pushAudio(pcm)`
 *  for every patient audio chunk and must notify the browser (existing consultation event stream)
 *  when a segment starts/ends so this provider can emit `speaking_started` / `speaking_ended`.
 */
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

const NOT_CONFIGURED = 'Realistic avatar provider is not configured';

export class RealisticAvatarProvider implements AvatarProvider {
  readonly id = 'realistic';
  readonly capabilities: AvatarCapabilities = {
    audioInputs: ['server-pcm'],
    ownsPlayback: true,
    lipSync: 'vendor',
    emotions: [],
    // The vendor reports heard ms from `clear()`, but only asynchronously via the backend.
    playbackProgress: false,
    visual: true,
    cameraTargets: [],
    clinicalGestures: [],
  };

  private listeners = new Set<(event: AvatarEvent) => void>();

  async init(_options: AvatarInitOptions): Promise<void> {
    throw new Error(NOT_CONFIGURED);
  }

  async speak(_clip: AudioClip): Promise<PlaybackResult> {
    throw new Error(`${NOT_CONFIGURED}; it accepts server-pushed PCM only, not browser clips.`);
  }

  async attachStream(_stream: MediaStream): Promise<() => void> {
    throw new Error(`${NOT_CONFIGURED}; it accepts server-pushed PCM only, not a browser MediaStream.`);
  }

  interrupt(): PlaybackResult | null {
    return null;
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

  reset(): void {}

  dispose(): void {
    this.listeners.clear();
  }

  on(listener: (event: AvatarEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
