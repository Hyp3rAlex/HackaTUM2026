import { CameraTarget, ClinicalGesture } from '@vip/shared';
import type { AvatarProvider } from '../../providers/types';

/**
 * Development aid for automated checks (`?lens-test` on the dev server; never in a production
 * build): gives an avatar that cannot render, such as the audio-only one the browser tests use, a
 * camera and gestures that only record what they were asked to show, on `window.__vipLens`.
 * Everything else, including all audio, stays with the real provider.
 */
export function withRecordingLens(avatar: AvatarProvider): AvatarProvider {
  const calls: string[] = [];
  (window as unknown as { __vipLens?: string[] }).__vipLens = calls;
  const lens: Pick<AvatarProvider, 'capabilities' | 'setCameraTarget' | 'playClinicalGesture' | 'stopClinicalGesture'> = {
    capabilities: { ...avatar.capabilities, visual: true, cameraTargets: CameraTarget.options, clinicalGestures: ClinicalGesture.options },
    setCameraTarget: (target) => {
      calls.push(`camera:${target}`);
      return true;
    },
    playClinicalGesture: (gesture) => {
      calls.push(`gesture:${gesture}`);
      return true;
    },
    stopClinicalGesture: () => {
      calls.push('gesture:stop');
    },
  };
  return new Proxy(avatar, {
    get(target, key) {
      if (key in lens) return lens[key as keyof typeof lens];
      const value = Reflect.get(target, key, target) as unknown;
      return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
    },
  });
}
