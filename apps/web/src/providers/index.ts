import { AudioOnlyAvatarProvider } from './avatar/audioOnly';
import { LocalAvatarProvider } from './avatar/local';
import { RealisticAvatarProvider } from './avatar/realistic';
import type { AvatarKind, AvatarProvider, VoiceKind, VoiceProvider } from './types';
import { LocalVoiceProvider } from './voice/local';
import { UnavailableVoiceProvider } from './voice/unavailable';

export * from './types';

/** Avatar chosen by `VITE_AVATAR_PROVIDER` (local | audio-only | realistic). Default: local. */
export function configuredAvatarKind(): AvatarKind {
  const value = import.meta.env.VITE_AVATAR_PROVIDER as string | undefined;
  return value === 'audio-only' || value === 'realistic' ? value : 'local';
}

export function createAvatarProvider(kind: AvatarKind = configuredAvatarKind()): AvatarProvider {
  switch (kind) {
    case 'local':
      return new LocalAvatarProvider();
    case 'realistic':
      return new RealisticAvatarProvider();
    case 'audio-only':
    default:
      return new AudioOnlyAvatarProvider();
  }
}

/** The provider to fall back to when the configured avatar fails to initialise. */
export function createFallbackAvatarProvider(): AvatarProvider {
  return new AudioOnlyAvatarProvider();
}

export function createVoiceProvider(kind: VoiceKind = 'local'): VoiceProvider {
  if (kind === 'realtime') return new UnavailableVoiceProvider('Live Realtime voice is not implemented yet');
  return LocalVoiceProvider.isSupported() ? new LocalVoiceProvider() : new UnavailableVoiceProvider();
}
