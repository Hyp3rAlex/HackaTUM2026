import { z } from 'zod';
import { DisclosureMode, EmotionLabel, EmotionState, FactCategory, StudentAct } from './case';

/**
 * HTTP contract between apps/web and apps/api, plus the turn ledger.
 * Student-facing views never contain fact ids, clinical wording, numbers for trust/anxiety or
 * anything from `instructorOnly`. Those appear only in the Instructor* types.
 */

// ---- shared pieces ---------------------------------------------------------------------------

export const SegmentKind = z.enum([
  'opening',
  'fact',
  'vague',
  'negative',
  'deflection',
  'unknown',
  'biography',
  'acknowledgement',
  'in_character',
  'aside',
]);
export type SegmentKind = z.infer<typeof SegmentKind>;

export const Heard = z.enum(['pending', 'full', 'none']);
export type Heard = z.infer<typeof Heard>;

export const TurnStatus = z.enum(['pending_playback', 'complete', 'interrupted', 'cancelled']);
export type TurnStatus = z.infer<typeof TurnStatus>;

export const Mode = z.enum(['mock', 'live']);
export type Mode = z.infer<typeof Mode>;

// ---- student-facing views --------------------------------------------------------------------

export const HealthView = z.object({
  ok: z.literal(true),
  version: z.string(),
  /** `mock` = deterministic engine, no paid API. `live` = OpenAI configured. */
  mode: Mode,
  capabilities: z.object({
    /** Local speech synthesis for mock mode is installed and loadable. */
    localTts: z.boolean(),
    /** Live Realtime voice is configured (requires OPENAI_API_KEY). */
    realtimeVoice: z.boolean(),
  }),
});
export type HealthView = z.infer<typeof HealthView>;

export const CaseSummaryView = z.object({
  caseId: z.string(),
  title: z.string(),
  setting: z.string(),
  patient: z.object({ name: z.string(), age: z.number(), sex: z.string() }),
  personas: z.array(z.object({ id: z.string(), label: z.string(), description: z.string() })),
  reviewStatus: z.enum(['draft', 'reviewed']),
});
export type CaseSummaryView = z.infer<typeof CaseSummaryView>;

export const PatientSegmentView = z.object({ index: z.number().int(), text: z.string() });
export type PatientSegmentView = z.infer<typeof PatientSegmentView>;

export const TurnView = z.object({
  turnId: z.string(),
  seq: z.number().int(),
  /** Null for the opening line, which no student utterance precedes. */
  student: z.object({ text: z.string() }).nullable(),
  patient: z.object({ text: z.string(), segments: z.array(PatientSegmentView) }),
  /** Visible emotion only; the numbers stay on the instructor side. */
  emotion: EmotionLabel,
  status: TurnStatus,
  /** True when local speech audio can be fetched per segment for this turn. */
  audioAvailable: z.boolean(),
});
export type TurnView = z.infer<typeof TurnView>;

export const SessionView = z.object({
  sessionId: z.string(),
  mode: Mode,
  case: CaseSummaryView,
  persona: z.object({ id: z.string(), label: z.string() }),
  emotion: EmotionLabel,
  ended: z.boolean(),
  /** All turns so far, oldest first. Element 0 is the patient's opening line. */
  turns: z.array(TurnView),
  limits: z.object({ maxTurns: z.number().int(), maxUtteranceChars: z.number().int() }),
});
export type SessionView = z.infer<typeof SessionView>;

// ---- requests --------------------------------------------------------------------------------

export const CreateSessionRequest = z.object({ caseId: z.string(), personaId: z.string() });
export type CreateSessionRequest = z.infer<typeof CreateSessionRequest>;

export const SubmitTurnRequest = z.object({
  /** Client-generated id. Re-sending the same id returns the original turn (idempotent). */
  clientEventId: z.string().min(8).max(80),
  text: z.string().trim().min(1).max(600),
  input: z.enum(['typed', 'voice']).default('typed'),
  /** True when the student started speaking over the patient. */
  interruptedPatient: z.boolean().default(false),
  /** `text` = reply is only displayed, so it counts as communicated at once. */
  delivery: z.enum(['text', 'audio']).default('text'),
});
export type SubmitTurnRequest = z.infer<typeof SubmitTurnRequest>;

export const PlaybackReport = z.object({
  status: z.enum(['ended', 'interrupted']),
  /** How many segments were heard to the end. Segments past this were not communicated. */
  heardSegments: z.number().int().min(0),
  /** Client-measured ms from submitting the utterance to the first audible patient sound. */
  firstAudioMs: z.number().min(0).optional(),
});
export type PlaybackReport = z.infer<typeof PlaybackReport>;

export const PlaybackAck = z.object({
  accepted: z.boolean(),
  /** Set when the report was ignored: unknown turn, older session epoch, or already final. */
  reason: z.enum(['stale', 'already_final', 'unknown_turn']).optional(),
  emotion: EmotionLabel,
});
export type PlaybackAck = z.infer<typeof PlaybackAck>;

export const ApiError = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});
export type ApiError = z.infer<typeof ApiError>;

// ---- ledger (server-side record; exposed only through the instructor view) --------------------

export const EmotionReason = z.object({
  act: StudentAct,
  evidence: z.string(),
  delta: EmotionState.extend({
    trust: z.number(),
    anxiety: z.number(),
    openness: z.number(),
  }),
  note: z.string().optional(),
});
export type EmotionReason = z.infer<typeof EmotionReason>;

export const LedgerSegment = z.object({
  index: z.number().int(),
  kind: SegmentKind,
  text: z.string(),
  /** Facts this segment communicates in full. */
  factIds: z.array(z.string()),
  /** Facts this segment only hints at (vague first answer). */
  vagueFactIds: z.array(z.string()),
  /** Facts the student asked for but that were withheld (trust too low). */
  lockedFactIds: z.array(z.string()),
  heard: Heard,
});
export type LedgerSegment = z.infer<typeof LedgerSegment>;

export const TurnRecord = z.object({
  schemaVersion: z.literal(1),
  sessionId: z.string(),
  turnId: z.string(),
  seq: z.number().int(),
  /** Session epoch the turn belongs to. Reset bumps it; results from older epochs are dropped. */
  epoch: z.number().int(),
  at: z.string(),
  student: z
    .object({
      text: z.string(),
      clientEventId: z.string(),
      input: z.enum(['typed', 'voice']),
      interruptedPatient: z.boolean(),
    })
    .nullable(),
  interpretation: z.object({
    topics: z.array(z.string()),
    acts: z.array(StudentAct),
    isQuestion: z.boolean(),
    injection: z.boolean(),
    jargonTerms: z.array(z.string()),
  }),
  emotion: z.object({
    before: EmotionState,
    after: EmotionState,
    label: EmotionLabel,
    reasons: z.array(EmotionReason),
  }),
  disclosure: z.object({
    requestedFactIds: z.array(z.string()),
    eligibleFactIds: z.array(z.string()),
    lockedFactIds: z.array(z.string()),
    /** Filled when playback is confirmed; empty while pending or if nothing was heard. */
    communicatedFactIds: z.array(z.string()),
    communicatedVagueFactIds: z.array(z.string()),
  }),
  patient: z.object({
    text: z.string(),
    segments: z.array(LedgerSegment),
    source: z.enum(['template', 'llm', 'fallback']),
  }),
  status: TurnStatus,
  latency: z.object({
    /** Server time to produce the reply. */
    engineMs: z.number(),
    /** Client-reported time to first audible sound, when audio was played. */
    firstAudioMs: z.number().optional(),
  }),
  validation: z.object({ flags: z.array(z.string()) }),
});
export type TurnRecord = z.infer<typeof TurnRecord>;

// ---- instructor view -------------------------------------------------------------------------

export const FactStatus = z.enum(['hidden', 'locked', 'hinted', 'disclosed', 'not_disclosable']);
export type FactStatus = z.infer<typeof FactStatus>;

export const InstructorFactView = z.object({
  factId: z.string(),
  category: FactCategory,
  statement: z.string(),
  mode: DisclosureMode.nullable(),
  minTrust: z.number().nullable(),
  status: FactStatus,
  disclosedAtSeq: z.number().int().nullable(),
});
export type InstructorFactView = z.infer<typeof InstructorFactView>;

export const InstructorView = z.object({
  sessionId: z.string(),
  mode: Mode,
  epoch: z.number().int(),
  ended: z.boolean(),
  caseId: z.string(),
  caseTitle: z.string(),
  reviewStatus: z.enum(['draft', 'reviewed']),
  expectedDiagnosis: z.string(),
  persona: z.object({ id: z.string(), label: z.string() }),
  emotion: z.object({ state: EmotionState, label: EmotionLabel }),
  timeline: z.array(
    z.object({ seq: z.number().int(), state: EmotionState, label: EmotionLabel }),
  ),
  facts: z.array(InstructorFactView),
  turns: z.array(TurnRecord),
  latency: z.object({
    engineMedianMs: z.number().nullable(),
    firstAudioMedianMs: z.number().nullable(),
    firstAudioP90Ms: z.number().nullable(),
    samples: z.number().int(),
  }),
  flags: z.array(z.object({ seq: z.number().int(), flag: z.string() })),
});
export type InstructorView = z.infer<typeof InstructorView>;

// ---- summary ---------------------------------------------------------------------------------

export const SummaryView = z.object({
  sessionId: z.string(),
  caseTitle: z.string(),
  persona: z.string(),
  turns: z.number().int(),
  /** Facts the patient actually communicated, in the patient's own words. */
  found: z.array(
    z.object({ category: FactCategory, topic: z.string(), patientQuote: z.string(), viaTrust: z.boolean() }),
  ),
  /** Only a vague first answer was heard and the student did not follow up. */
  partiallyElicited: z.array(z.object({ topic: z.string(), patientQuote: z.string() })),
  /** Topic labels only, so the summary never reveals what the student failed to uncover. */
  missedTopics: z.array(z.object({ category: FactCategory, topic: z.string() })),
  /** Topics the student asked about before the patient trusted them enough. */
  withheldTopics: z.array(z.string()),
  coverage: z.object({ found: z.number().int(), total: z.number().int() }),
  communication: z.object({
    acts: z.record(z.string(), z.number()),
    jargonTerms: z.array(z.string()),
    interruptions: z.number().int(),
  }),
  emotion: z.object({
    start: EmotionState,
    end: EmotionState,
    endLabel: EmotionLabel,
    timeline: z.array(z.object({ seq: z.number().int(), trust: z.number(), anxiety: z.number(), openness: z.number() })),
  }),
});
export type SummaryView = z.infer<typeof SummaryView>;
