import { type Examination, ExaminationIntent, type Persona, type SegmentVisual } from '@vip/shared';
import { type LoadedCase, layFor } from './caseRepository';
import type { PlannedSegment } from './disclosure';
import { isLocked } from './disclosure';
import { normalize } from './text';

/**
 * Doctor-requested examination: "show me where it hurts", "can I see your hands?".
 *
 * Recognition only says what the student asked for. Whether the patient shows anything is decided
 * here from the case and from what has been disclosed:
 *
 *  - Only examinations written into the case can be shown. Anything else gets an honest, in-character
 *    "I can't show you that", never an invented finding.
 *  - A gesture that expresses a fact (a hand on the left side of the head says "it hurts on the
 *    left") is planned only when that fact has been heard already, or is told in the very same
 *    segment. A locked fact gets its deflection and no gesture; a fact that still has its vague
 *    first answer pending gets that vague answer and no gesture.
 *  - The gesture is exactly as specific as the case: the case names the gesture, the engine never
 *    picks a side or a spot itself.
 */

const PATTERNS: readonly (readonly [ExaminationIntent, RegExp])[] = [
  // "That's enough, thank you" ends an examination; checked first so "you can put your hands down" is not "show hands".
  ['stop_examination', /\b(that s enough|that is enough|that's enough|that will do|that'll do|you can (relax|stop|put (it|them|your hands?|your arms?) down|close your mouth|look (back )?at me|turn back)|hands? down|put (it|them|your hands?|your arms?) down|close your mouth|thank you that s|thanks that s|ok(ay)? (you can )?relax)\b/],
  ['show_pain_location', /\b((show|point)( me| to| at| out)*( exactly| on yourself)? (where|the (painful|sore|bad) (area|spot|part|place|side))|point (to|at) (it|the pain|where)|where exactly (is it|does it hurt) (can you )?(show|point)|(put|place) (your|a) (hand|finger) (on|where)|show me the (spot|place|area|side))\b/],
  ['show_hands', /\b((see|show me|look at|hold (up|out)|lift|raise)( both)?( of)? your (hands?|palms?)|hold (both |your )?(hands?|palms?) (up|out)|hold both hands|both hands up|hands (up|out) (please|for me))\b/],
  ['open_mouth', /\b(open (your mouth|wide)|(look|see) (in|into|inside) your mouth|(see|show me|stick out) your (tongue|throat)|say a+h+)\b/],
  ['look_at_eyes', /\b((closer )?look at your eyes|(see|look into|look in|examine|check) your eyes|(show|let) me (see )?your eyes|closer look at (your|the) (eyes|pupils))\b/],
  ['turn_head', /\b((turn|move|rotate) your head|look (to (the|your) )?(left|right|over your shoulder|to (the|one) side))\b/],
];

/** What, if anything, the student asked the patient to show or do. Deterministic; no model. */
export function recogniseExamination(text: string): ExaminationIntent | undefined {
  const normalized = normalize(text);
  for (const [intent, pattern] of PATTERNS) {
    if (pattern.test(normalized)) return intent;
  }
  return undefined;
}

const INTENTS = new Set<string>(ExaminationIntent.options);

/** A model's label is accepted only when it is one of the known intents. */
export function allowlistedExamination(candidate: unknown): ExaminationIntent | undefined {
  return typeof candidate === 'string' && INTENTS.has(candidate) ? (candidate as ExaminationIntent) : undefined;
}

/** Said when the case has nothing to show for a request. No finding, no "no". */
const CANNOT_SHOW: Readonly<Record<Exclude<ExaminationIntent, 'stop_examination' | 'show_pain_location'>, readonly string[]>> = {
  show_hands: ["I'm not sure I can show you that properly on the camera.", "I don't think you'd see much on this camera, sorry."],
  open_mouth: ["I don't think you'd see much on this camera, sorry.", "I'm not sure I can show you that properly on the camera."],
  look_at_eyes: ["I'm not sure the camera is good enough for that, sorry.", "I don't think you'd see much on this camera, sorry."],
  turn_head: ["I'd rather keep still, if that's okay.", "I'm not sure I can show you that properly on the camera."],
};

export interface ExaminationState {
  trust: number;
  openness: number;
  communicated: ReadonlySet<string>;
  hinted: ReadonlySet<string>;
  seq: number;
}

export interface ExaminationPlan {
  segments: PlannedSegment[];
  requestedFactIds: string[];
  lockedFactIds: string[];
}

const plain = (kind: PlannedSegment['kind'], text: string): PlannedSegment => ({ kind, text, factIds: [], vagueFactIds: [], lockedFactIds: [] });

function visualOf(examination: Examination): SegmentVisual | undefined {
  if (!examination.gesture && !examination.camera) return undefined;
  return { gesture: examination.gesture, camera: examination.camera, durationMs: examination.holdMs, returnToPreviousView: true };
}

/**
 * The reply to an examination request, or undefined when the request should be answered like any
 * other question (e.g. "show me where it hurts" in a case that has no location to show: the
 * ordinary disclosure plan then answers within the case, or hedges).
 */
export function planExamination(
  intent: ExaminationIntent,
  loaded: LoadedCase,
  persona: Persona,
  state: ExaminationState,
  skipVagueAtOpenness: number,
): ExaminationPlan | undefined {
  const none = { requestedFactIds: [], lockedFactIds: [] };
  if (intent === 'stop_examination') {
    const text = persona.acknowledgements[state.seq % persona.acknowledgements.length] as string;
    return { segments: [{ ...plain('acknowledgement', text), visual: { gesture: 'rest', camera: 'patient', returnToPreviousView: false } }], ...none };
  }

  const examination = loaded.data.interview.examinations.find((candidate) => candidate.intent === intent);
  if (!examination) {
    if (intent === 'show_pain_location') return undefined;
    const lines = CANNOT_SHOW[intent];
    return { segments: [plain('in_character', lines[state.seq % lines.length] as string)], ...none };
  }

  const showing = layFor(examination.lay, persona.id) ?? '';
  const visual = visualOf(examination);
  if (!examination.factId) return { segments: [{ ...plain('in_character', showing), visual }], ...none };

  const id = examination.factId;
  const rule = loaded.ruleByFactId.get(id);
  if (!rule) return undefined;
  const requested = { requestedFactIds: [id], lockedFactIds: [] as string[] };
  if (isLocked(rule, state.trust)) {
    return { segments: [{ kind: 'deflection', text: layFor(rule.deflection, persona.id) ?? '', factIds: [], vagueFactIds: [], lockedFactIds: [id] }], requestedFactIds: [id], lockedFactIds: [id] };
  }
  if (state.communicated.has(id)) {
    // Already told: showing it adds nothing new, so the segment carries no fact.
    return { segments: [{ ...plain('in_character', showing), visual }], ...requested };
  }
  const vague = layFor(rule.vague, persona.id);
  if (vague !== undefined && !state.hinted.has(id) && state.openness < skipVagueAtOpenness) {
    return { segments: [{ kind: 'vague', text: vague, factIds: [], vagueFactIds: [id], lockedFactIds: [] }], ...requested };
  }
  // Told and shown in one go: the gesture rides on the segment that discloses the fact.
  const negative = loaded.factById.get(id)?.polarity === 'negative';
  const text = layFor(rule.lay, persona.id) ?? '';
  return { segments: [{ kind: negative ? 'negative' : 'fact', text, factIds: [id], vagueFactIds: [], lockedFactIds: [], visual }], ...requested };
}

/**
 * The small head movement that goes with a plain yes or no. Decided from the validated wording of
 * one segment and the facts it carries: a head shake only for an authored negative that starts
 * with "no", a nod only for a positive fact that starts with "yes". Anything else (hedges,
 * unknowns, deflections) gets no gesture, so the head never says more than the words.
 */
export function yesNoGesture(text: string, polarities: readonly ('positive' | 'negative')[]): 'nod' | 'head-shake' | null {
  const start = text.trim().toLowerCase();
  if (polarities.length === 0) return null;
  if (/^no\b/.test(start) && !/^no (idea|clue)\b/.test(start) && polarities.every((polarity) => polarity === 'negative')) return 'head-shake';
  if (/^(yes|yeah|yep)\b/.test(start) && polarities.includes('positive')) return 'nod';
  return null;
}
