import { z } from 'zod';
import { CameraTarget, ClinicalGesture, ExaminationIntent } from './visual';

/**
 * Case contract. A case file has two independent halves:
 *
 *  - `clinical`  — the immutable medical truth. Knows nothing about personality, emotion or
 *                  disclosure. This is what a Synthea FHIR adapter produces.
 *  - `interview` — how that truth is played: topics, lay wording, disclosure rules, personas.
 *                  Written by the case author on top of a clinical case.
 */

export const FactCategory = z.enum([
  'presenting_complaint',
  'associated_symptoms',
  'past_history',
  'medication',
  'allergy',
  'social_history',
  'family_history',
  'ideas_concerns_expectations',
]);
export type FactCategory = z.infer<typeof FactCategory>;

export const StudentAct = z.enum([
  'greeting',
  'open_question',
  'closed_question',
  'empathy',
  'reassurance',
  'summarising',
  'jargon',
  'interruption',
  'multiple_questions',
  'leading_question',
  'dismissive',
]);
export type StudentAct = z.infer<typeof StudentAct>;

const unit = z.number().min(0).max(1);

export const EmotionState = z.object({ trust: unit, anxiety: unit, openness: unit });
export type EmotionState = z.infer<typeof EmotionState>;

export const EmotionLabel = z.enum(['neutral', 'guarded', 'worried', 'scared', 'relieved']);
export type EmotionLabel = z.infer<typeof EmotionLabel>;

// ---------------------------------------------------------------------------------------------
// Clinical half
// ---------------------------------------------------------------------------------------------

export const ClinicalFact = z.object({
  id: z.string().regex(/^[a-z][a-z0-9_]*$/),
  category: FactCategory,
  /** Clinical wording. Instructor-only: never sent to a response generator or the student UI. */
  statement: z.string().min(1),
  /** `negative` = an explicit pertinent negative. Only these may ever be answered with a "no". */
  polarity: z.enum(['positive', 'negative']).default('positive'),
  /** Facts dated after the simulated interview exist for teaching only and are never disclosable. */
  availability: z.enum(['before_interview', 'after_interview']).default('before_interview'),
  /** False for things in the record the patient is not aware of (e.g. an unreported lab value). */
  knownToPatient: z.boolean().default(true),
  recordedDate: z.string().optional(),
  codes: z
    .array(z.object({ system: z.string(), code: z.string(), display: z.string().optional() }))
    .default([]),
  source: z
    // `primock57`: taken from the PriMock57 mock consultations (CC BY 4.0); `reference` names the
    // transcript time or note line. `manual`: written by the case author.
    .object({ system: z.enum(['manual', 'synthea', 'primock57']), reference: z.string().optional() })
    .default({ system: 'manual' }),
});
export type ClinicalFact = z.infer<typeof ClinicalFact>;

export const ClinicalCase = z.object({
  schemaVersion: z.literal(1),
  caseId: z.string().regex(/^[a-z0-9-]+$/),
  /** Clinical title. Instructor-only: it usually names the problem. */
  title: z.string(),
  /** Neutral title shown to students. Defaults to the patient's name and age. */
  displayTitle: z.string().optional(),
  language: z.literal('en'),
  setting: z.string(),
  /** ISO date of the simulated consultation. Decides what the patient can already know. */
  interviewDate: z.string(),
  patient: z.object({
    name: z.string(),
    age: z.number().int().positive(),
    sex: z.enum(['male', 'female', 'other']),
    occupation: z.string(),
    household: z.string(),
  }),
  facts: z.array(ClinicalFact).min(1),
  /** Credit for the source material, shown to instructors (e.g. a CC BY dataset). */
  attribution: z.string().optional(),
  instructorOnly: z.object({
    expectedDiagnosis: z.string(),
    teachingPoints: z.array(z.string()).default([]),
  }),
  review: z.object({
    status: z.enum(['draft', 'reviewed']),
    reviewedBy: z.string().optional(),
    reviewedAt: z.string().optional(),
  }),
});
export type ClinicalCase = z.infer<typeof ClinicalCase>;

// ---------------------------------------------------------------------------------------------
// Interview half
// ---------------------------------------------------------------------------------------------

/** Wording keyed by persona id, with `default` as the fallback. */
export const Lay = z.record(z.string(), z.string());
export type Lay = z.infer<typeof Lay>;

export const Topic = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]*$/),
  /** Student-safe label, shown for missed topics in the summary. Must not reveal the fact. */
  label: z.string(),
  /** Lower-case words or phrases that mean the student is asking about this topic. */
  cues: z.array(z.string().min(2)).min(1),
  /**
   * Related topics an OPEN question may open up once everything on this topic has been said, so
   * "tell me more" brings out the next detail instead of a repeat. Never trust-gated facts.
   */
  expands: z.array(z.string()).default([]),
  /** Cues that mean this topic unless one of the `unless` terms is also there ("drink" ... "water"). */
  ambiguousCues: z.object({ cues: z.array(z.string().min(2)).min(1), unless: z.array(z.string().min(2)).min(1) }).optional(),
});
export type Topic = z.infer<typeof Topic>;

export const DisclosureMode = z.enum(['volunteer', 'on_question', 'needs_trust']);
export type DisclosureMode = z.infer<typeof DisclosureMode>;

export const DisclosureRule = z.object({
  factId: z.string(),
  topics: z.array(z.string()).min(1),
  mode: DisclosureMode,
  /** Required for `needs_trust`. */
  minTrust: unit.optional(),
  /** The full answer in the patient's own words. */
  lay: Lay,
  /** Optional evasive first answer; the full answer follows once this one has been heard. */
  vague: Lay.optional(),
  /** Optional shorter wording once the student has already heard the full answer. */
  repeat: Lay.optional(),
  /** Required for `needs_trust`. Must be evasive, never a false statement about the fact. */
  deflection: Lay.optional(),
  /** Offered to a reply-writing model only when the student asks about its topic (lifestyle facts). */
  onlyWhenAsked: z.boolean().default(false),
  /** Words that give the fact away. Used to prove a locked fact did not leak into a reply. */
  leakTerms: z.array(z.string()).default([]),
});
export type DisclosureRule = z.infer<typeof DisclosureRule>;

export const BiographyItem = z.object({
  id: z.string(),
  topics: z.array(z.string()).min(1),
  lay: Lay,
});
export type BiographyItem = z.infer<typeof BiographyItem>;

const delta = z.object({
  trust: z.number().optional(),
  anxiety: z.number().optional(),
  openness: z.number().optional(),
});

export const Difficulty = z.enum(['easy', 'medium', 'hard']);
export type Difficulty = z.infer<typeof Difficulty>;

export const Persona = z.object({
  id: z.string().regex(/^[a-z][a-z0-9_]*$/),
  label: z.string(),
  description: z.string(),
  /** How hard this person is to interview. Shown in practice only, never in exams. */
  difficulty: Difficulty.optional(),
  /** False keeps the personality out of the student's list (it still loads, e.g. for tests). */
  listed: z.boolean().default(true),
  start: EmotionState,
  /** Per-act multipliers applied on top of the global emotion weights. */
  multipliers: z.record(z.string(), delta).default({}),
  voice: z.object({
    /** Voice id for the local mock TTS (Kokoro). */
    local: z.string(),
    /** Voice name for the live Realtime provider. */
    realtime: z.string(),
    /** Speaking-style instruction for the live voice. */
    style: z.string(),
    speed: z.number().min(0.5).max(1.5).default(1),
  }),
  /**
   * Character profile for a model that composes whole replies (live mode): who the person is, how
   * they talk, what they feel. Never medical facts; those come only from the disclosure rules.
   */
  profile: z.string().optional(),
  /** Real lines in this person's voice, as style examples for a model. Never medical facts. */
  styleExamples: z.array(z.string()).default([]),
  openingLine: z.string(),
  /** Hedges for questions the case does not cover. Never a flat "no". */
  unknownReplies: z.array(z.string()).min(1),
  /** For open questions the patient cannot place ("How do you mean?"). Falls back to unknownReplies. */
  clarifyReplies: z.array(z.string()).default([]),
  /** In-character replies to attempts to break the simulation. */
  injectionReplies: z.array(z.string()).min(1),
  /**
   * Short sounds the patient makes while thinking ("Mm.", "Um..."). Played the moment the student
   * finishes, while the real reply is prepared. Never content: no facts, no answers.
   */
  thinkingFillers: z.array(z.string()).default([]),
  /** Replies to statements that ask nothing. */
  acknowledgements: z.array(z.string()).min(1),
  /** Replies to a greeting or introduction that asks nothing yet. Falls back to acknowledgements. */
  greetingReplies: z.array(z.string()).default([]),
  /** Short non-medical asides appended while the persona is in a given emotional state. */
  asides: z
    .array(
      z.object({
        when: z.enum(['anxiety_high', 'trust_low', 'trust_high']),
        lines: z.array(z.string()).min(1),
      }),
    )
    .default([]),
});
export type Persona = z.infer<typeof Persona>;

/**
 * Something the patient can show or do when the doctor asks ("show me where it hurts"). It belongs
 * to the case, not to a persona: every personality shows the same thing. `lay` is what the patient
 * says while doing it and must not state a finding of its own.
 */
export const Examination = z.object({
  intent: ExaminationIntent,
  /**
   * The fact the gesture expresses (e.g. where the pain is). The gesture is shown only when this
   * fact has been heard, or is told in the same answer. Required for head-side gestures.
   */
  factId: z.string().optional(),
  gesture: ClinicalGesture.optional(),
  camera: CameraTarget.optional(),
  /** How long the gesture and the view are held, in ms. */
  holdMs: z.number().int().min(500).max(20_000).default(4000),
  lay: Lay,
});
export type Examination = z.infer<typeof Examination>;

export const InterviewProfile = z.object({
  topics: z.array(Topic).min(1),
  rules: z.array(DisclosureRule).min(1),
  biography: z.array(BiographyItem).default([]),
  personas: z.array(Persona).min(1),
  /** What the patient can show on request. Anything not listed gets an honest "I can't show that". */
  examinations: z.array(Examination).default([]),
  /** Clinical terms the patient must never say (diagnosis labels, jargon). */
  forbiddenTerms: z.array(z.string()).default([]),
});
export type InterviewProfile = z.infer<typeof InterviewProfile>;

export const VipCase = z.object({
  clinical: ClinicalCase,
  interview: InterviewProfile,
  /** False keeps the case out of the student's case list (it still loads, e.g. for tests). */
  listed: z.boolean().default(true),
  /** Cases with the same id are different people with the same medical history. */
  historyId: z.string().optional(),
});
export type VipCase = z.infer<typeof VipCase>;

// ---------------------------------------------------------------------------------------------
// Synthea FHIR adapter contract (implemented separately; see docs/API-CONTRACTS.md)
// ---------------------------------------------------------------------------------------------

export interface SyntheaAdapterOptions {
  /** ISO date of the simulated interview. Resources dated later become `after_interview`. */
  interviewDate: string;
  /** Case id to assign; Synthea patient ids are not stable identifiers for us. */
  caseId: string;
  /** Which resource types the patient is assumed to be aware of. Default: all but Observation. */
  patientKnows?: (resourceType: string, code: string | undefined) => boolean;
}

export interface SyntheaAdapterResult {
  /** Always `review.status = 'draft'`; a human reviews before the case is used. */
  clinical: ClinicalCase;
  /** Resources that were skipped or could not be mapped, for the reviewer. */
  warnings: { resource: string; reason: string }[];
}

/** Input is a Synthea-generated FHIR R4 Bundle (parsed JSON). Output must pass `ClinicalCase`. */
export type SyntheaFhirAdapter = (bundle: unknown, options: SyntheaAdapterOptions) => SyntheaAdapterResult;
