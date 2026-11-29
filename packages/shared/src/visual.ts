import { z } from 'zod';

/**
 * Clinical Lens contract: what the server may ask the avatar to SHOW next to an answer.
 *
 * Everything here is an id from a closed list. There are no coordinates, bone names or code: the
 * avatar provider owns how a view or a gesture looks. A visual is only ever attached by the server
 * to a segment that passed validation, and a head-side gesture only when the case's location fact
 * is disclosed (or is disclosed by that very segment).
 */

/** Camera views. `patient` is the default consultation framing ("return to patient"). */
export const CameraTarget = z.enum([
  'patient',
  'upper-body',
  'full-body',
  'face',
  'eyes',
  'mouth',
  'neck',
  'chest',
  'abdomen',
  'left-hand',
  'right-hand',
  'hands',
]);
export type CameraTarget = z.infer<typeof CameraTarget>;

/**
 * Gestures. Left and right are the PATIENT's left and right. `rest` ends any gesture.
 * These show where or what, never a pathological sign.
 */
export const ClinicalGesture = z.enum([
  'rest',
  'touch-head-left',
  'touch-head-right',
  'present-left-hand',
  'present-right-hand',
  'present-hands',
  'open-mouth',
  'turn-head-left',
  'turn-head-right',
  'nod',
  'head-shake',
]);
export type ClinicalGesture = z.infer<typeof ClinicalGesture>;

/** What a doctor may ask the patient to show or do. */
export const ExaminationIntent = z.enum([
  'show_pain_location',
  'show_hands',
  'open_mouth',
  'look_at_eyes',
  'turn_head',
  'stop_examination',
]);
export type ExaminationIntent = z.infer<typeof ExaminationIntent>;

/** The visual part of one reply segment, as the engine plans it. */
export const SegmentVisual = z.object({
  camera: CameraTarget.optional(),
  gesture: ClinicalGesture.optional(),
  /** How long the view and the gesture are held, from the moment they start. */
  durationMs: z.number().int().min(0).max(20_000).optional(),
  returnToPreviousView: z.boolean().default(false),
});
export type SegmentVisual = z.infer<typeof SegmentVisual>;

/** One visual instruction for the browser, tied to the real playback of one segment. */
export const ClinicalVisualEvent = z.object({
  turnId: z.string(),
  segmentIndex: z.number().int().min(0),
  trigger: z.enum(['segment-start', 'segment-end']),
  camera: CameraTarget.optional(),
  gesture: ClinicalGesture.optional(),
  /** Delay after the trigger. */
  offsetMs: z.number().int().min(0).max(5000).optional(),
  /** How long the view and the gesture are held. Absent: until the segment has been spoken. */
  durationMs: z.number().int().min(0).max(20_000).optional(),
  returnToPreviousView: z.boolean().default(false),
});
export type ClinicalVisualEvent = z.infer<typeof ClinicalVisualEvent>;
