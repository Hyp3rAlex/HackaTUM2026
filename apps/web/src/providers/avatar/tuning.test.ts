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
    expect(modelTuning('/avatars/elena.glb').baseline).toMatchObject({ headRotateX: -0.15, eyeBlinkLeft: 0.12 });
    expect(modelTuning('/avatars/elena-v2.glb')).toEqual(modelTuning('/avatars/elena.glb'));
    expect(modelTuning('/avatars/mpfb.glb')).toEqual({});
    expect(modelTuning(null)).toEqual({});
  });
});

describe('choosing the avatar model', () => {
  const head = (present: Record<string, string>) => async (url: string) => {
    const name = url.split('/').pop() ?? '';
    // Like the dev server: an unknown path is answered with the app's HTML page and status 200.
    return new Response(null, { status: 200, headers: { 'content-type': present[name] ?? 'text/html' } });
  };

  it('prefers the team model when it has been dropped into the avatars folder', async () => {
    const { resolveAvatarModelUrl } = await import('./local');
    expect(await resolveAvatarModelUrl(head({ 'elena-v2.glb': 'model/gltf-binary', 'mpfb.glb': 'model/gltf-binary' }))).toBe('/avatars/elena-v2.glb');
    expect(await resolveAvatarModelUrl(head({ 'elena.glb': 'model/gltf-binary', 'elena-v2.glb': 'model/gltf-binary' }))).toBe('/avatars/elena.glb');
    expect(await resolveAvatarModelUrl(head({ 'mpfb.opt.glb': 'application/octet-stream', 'mpfb.glb': 'model/gltf-binary' }))).toBe('/avatars/mpfb.opt.glb');
  });

  it('falls back to the placeholder when nothing is there or the check fails', async () => {
    const { resolveAvatarModelUrl } = await import('./local');
    expect(await resolveAvatarModelUrl(head({}))).toBe('/avatars/mpfb.glb');
    expect(await resolveAvatarModelUrl(async () => Promise.reject(new Error('offline')))).toBe('/avatars/mpfb.glb');
  });
});

describe('a model per patient', () => {
  it('maps each headache patient to her own model and leaves other cases to the default', async () => {
    const { modelForCase } = await import('./tuning');
    expect(modelForCase('headache-primock-06')).toBe('elena-v3.glb');
    expect(modelForCase('headache-primock-06b-daniela')).toBe('daniela.glb');
    expect(modelForCase('headache-primock-06c-lucia')).toBe('lucia.glb');
    expect(modelForCase('chest-pain-01b-marek')).toBe('marek.glb');
    expect(modelForCase('chest-pain-01c-stefan')).toBe('stefan.glb');
    expect(modelForCase('chest-pain-01d-viktor')).toBe('viktor.glb');
    expect(modelForCase('some-other-case')).toBeNull();
    expect(modelForCase(null)).toBeNull();
    // The variants share Elena v3's rig, so they share its tuning.
    expect(modelTuning('/avatars/daniela.glb')).toEqual(modelTuning('/avatars/elena-v3.glb'));
  });

  it('prefers the case model when the file exists and falls back when it does not', async () => {
    const { resolveAvatarModelUrl } = await import('./local');
    const head = (present: string[]) => async (url: string) =>
      new Response(null, { status: present.some((name) => url.endsWith(`/${name}`)) ? 200 : 404, headers: { 'content-type': 'model/gltf-binary' } });
    expect(await resolveAvatarModelUrl(head(['lucia.glb', 'elena-v3.glb']), 'lucia.glb')).toBe('/avatars/lucia.glb');
    expect(await resolveAvatarModelUrl(head(['elena-v3.glb']), 'lucia.glb')).toBe('/avatars/elena-v3.glb');
  });
});
