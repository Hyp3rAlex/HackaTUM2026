import { describe, expect, it } from 'vitest';
import { modelTuning, scaleEyelids } from './tuning';

describe('avatar model tuning', () => {
  it('scales only eyelid-closing values', () => {
    const scaled = scaleEyelids({ eyeSquintLeft: 0.4, eyesLookDown: 0.2, cheekSquintRight: 0.3, browInnerUp: 0.8, mouthSmile: 0.5 }, 0.5);
    expect(scaled).toEqual({ eyeSquintLeft: 0.2, eyesLookDown: 0.1, cheekSquintRight: 0.15, browInnerUp: 0.8, mouthSmile: 0.5 });
    expect(scaleEyelids({ eyeSquintLeft: 0.4 }, 1)).toEqual({ eyeSquintLeft: 0.4 });
  });

  it('finds tuning by file name and leaves other models untouched', () => {
    expect(modelTuning('/avatars/elena.glb?v=2').eyelidScale).toBeLessThan(1);
    expect(modelTuning('/avatars/elena.glb').baseline).toMatchObject({ headRotateX: -0.15, eyeBlinkLeft: 0.12, mouthClose: 0.15 });
    expect(modelTuning('/avatars/elena-v2.glb')).toEqual(modelTuning('/avatars/elena.glb'));
    expect(modelTuning('/avatars/mpfb.glb')).toEqual({});
    expect(modelTuning(null)).toEqual({});
  });
});
