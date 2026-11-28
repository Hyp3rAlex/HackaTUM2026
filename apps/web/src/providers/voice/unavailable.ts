import type { VoiceCapabilities, VoiceEvent, VoiceProvider, VoiceState } from '../types';

/** Used when no speech input is possible. Typed input keeps the consultation usable. */
export class UnavailableVoiceProvider implements VoiceProvider {
  readonly id = 'unavailable';
  readonly capabilities: VoiceCapabilities = { microphone: false, output: 'clips', turnDetection: false };
  readonly state: VoiceState = 'unavailable';

  constructor(private readonly reason = 'Speech input is not available in this browser.') {}

  async start(): Promise<void> {
    throw new Error(this.reason);
  }
  async stop(): Promise<void> {}
  setMuted(_muted: boolean): void {}
  on(_listener: (event: VoiceEvent) => void): () => void {
    return () => undefined;
  }
}
