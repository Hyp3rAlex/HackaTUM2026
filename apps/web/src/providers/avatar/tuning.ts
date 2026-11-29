/** Per-model tuning for the TalkingHead avatar. Pure functions, no browser APIs. */

export interface ModelTuning {
  /** TalkingHead `avatar.baseline`. */
  baseline?: Record<string, number>;
  /**
   * Scales every eyelid-closing value in the moods (squint, blink, eyes closed, lowered gaze). Some
   * models close their lids much further per unit than the stock model and look asleep otherwise.
   */
  eyelidScale?: number;
  /** Mood reactions that move the head instead of narrowing the eyes. */
  gentleReactions?: boolean;
}

/**
 * Per-model tuning. Elena's MPFB export tilts her head forward (headRotateX -0.15 lifts it; checked
 * with screenshots at 0, -0.15 and +0.15) and her lids close about twice as far per unit.
 */
const ELENA_MPFB: ModelTuning = {
  baseline: { headRotateX: -0.15, eyeBlinkLeft: 0.12, eyeBlinkRight: 0.12 },
  eyelidScale: 0.3,
  gentleReactions: true,
};

const ELENA_V3: ModelTuning = { ...ELENA_MPFB, baseline: { ...ELENA_MPFB.baseline, headRotateX: -0.05 } };

const MODEL_TUNING: Readonly<Record<string, ModelTuning>> = {
  // eyeBlink* in a TalkingHead avatar baseline is both the resting lid value and the factor with
  // which lowered brows and gaze pull the lids down (default 1: "guarded" brows closed her eyes).
  // 0.12 matches her natural resting value, so the only effect is a much weaker pull.
  'elena.glb': ELENA_MPFB,
  // Elena v2 is built with the same MPFB base and export pipeline, so the same tuning applies.
  'elena-v2.glb': ELENA_MPFB,
  'elena-v2-reference.glb': ELENA_MPFB,
  // Elena v3: the same rig and shape keys with reworked materials. Her head sits more upright in
  // this export; -0.15 tipped it back (checked with screenshots at 0, -0.05 and -0.15).
  'elena-v3.glb': ELENA_V3,
  'elena-v3-reference.glb': ELENA_V3,
  // Daniela and Lucia are variants of Elena v3: the same rig and shape keys, another face and look.
  'daniela.glb': ELENA_V3,
  'lucia.glb': ELENA_V3,
  // The three men are built from the same rig as well.
  'marek.glb': ELENA_V3,
  'stefan.glb': ELENA_V3,
  'viktor.glb': ELENA_V3,
};

/** The model built for a case's patient. Cases without an entry use the default model. */
const MODEL_FOR_CASE: Readonly<Record<string, string>> = {
  'headache-primock-06': 'elena-v3.glb',
  'headache-primock-06b-daniela': 'daniela.glb',
  'headache-primock-06c-lucia': 'lucia.glb',
  // The men share the chest-pain history; Klaus (the unlisted source case) borrows Stefan's model.
  'chest-pain-01': 'stefan.glb',
  'chest-pain-01b-marek': 'marek.glb',
  'chest-pain-01c-stefan': 'stefan.glb',
  'breathless-primock-01': 'viktor.glb',
};

export function modelForCase(caseId: string | null | undefined): string | null {
  return (caseId && MODEL_FOR_CASE[caseId]) || null;
}

export function modelTuning(modelUrl: string | null): ModelTuning {
  const file = (modelUrl ?? '').split(/[?#]/)[0]?.split('/').pop() ?? '';
  return MODEL_TUNING[file] ?? {};
}

const EYELID_KEYS = /^(eyeSquint|eyeBlink|eyesClosed|cheekSquint|eyesLookDown)/;

/** The same baseline with every eyelid-closing value scaled. */
export function scaleEyelids(baseline: Record<string, number>, factor: number): Record<string, number> {
  if (factor === 1) return baseline;
  return Object.fromEntries(Object.entries(baseline).map(([key, value]) => [key, EYELID_KEYS.test(key) ? value * factor : value]));
}
