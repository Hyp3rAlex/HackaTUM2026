import { z } from 'zod';
import { Difficulty, DisclosureMode, EmotionLabel, EmotionState, FactCategory, StudentAct } from './case';
import { ClinicalVisualEvent, ExaminationIntent, SegmentVisual } from './visual';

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
    /** The patient's voice can be played while it is still being synthesised (`?format=pcm`). */
    streamingVoice: z.boolean().default(false),
  }),
  /** Length of an exam consultation, so the preparation screen can state it before the start. */
  exam: z.object({ durationSec: z.number().int() }).optional(),
});
export type HealthView = z.infer<typeof HealthView>;

export const CaseSummaryView = z.object({
  caseId: z.string(),
  title: z.string(),
  setting: z.string(),
  patient: z.object({ name: z.string(), age: z.number(), sex: z.string() }),
  personas: z.array(z.object({ id: z.string(), label: z.string(), description: z.string(), difficulty: Difficulty.optional() })),
  /** Same id: different people with the same medical history. */
  historyId: z.string().optional(),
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
  /** What the avatar shows with this reply (allowlisted ids only). Only validated segments carry any. */
  visuals: z.array(ClinicalVisualEvent).default([]),
});
export type TurnView = z.infer<typeof TurnView>;

/** Exam details the student may see: who, and until when. */
export const ExamInfo = z.object({
  candidate: z.string(),
  durationSec: z.number().int(),
  endsAt: z.string(),
});
export type ExamInfo = z.infer<typeof ExamInfo>;

export const SessionView = z.object({
  sessionId: z.string(),
  mode: Mode,
  /** Present only for exam sessions. */
  exam: ExamInfo.nullable().optional(),
  case: CaseSummaryView,
  persona: z.object({ id: z.string(), label: z.string() }),
  emotion: EmotionLabel,
  ended: z.boolean(),
  /** All turns so far, oldest first. Element 0 is the patient's opening line. */
  turns: z.array(TurnView),
  limits: z.object({ maxTurns: z.number().int(), maxUtteranceChars: z.number().int() }),
  /** How many "thinking" sounds the persona has (audio at /sessions/:id/fillers/:index). */
  fillers: z.number().int().min(0).default(0),
});
export type SessionView = z.infer<typeof SessionView>;

// ---- requests --------------------------------------------------------------------------------

export const Purpose = z.enum(['practice', 'exam']);
export type Purpose = z.infer<typeof Purpose>;

export const CreateSessionRequest = z
  .object({
    caseId: z.string(),
    personaId: z.string(),
    /** `exam`: timed, no mood display, no reset, and the student gets a receipt instead of the summary. */
    purpose: Purpose.default('practice'),
    /** Name or candidate number, shown to the instructor. Required for exams. No account behind it. */
    candidate: z.string().trim().min(1).max(60).optional(),
    /** Anonymous browser id. When present, the finished run is kept in the server-side history. */
    learnerId: z.string().regex(/^[A-Za-z0-9-]{8,64}$/).optional(),
  })
  .refine((body) => body.purpose !== 'exam' || body.candidate !== undefined, {
    message: 'A name or candidate number is required for an exam.',
    path: ['candidate'],
  });
export type CreateSessionRequest = z.infer<typeof CreateSessionRequest>;
export type CreateSessionBody = z.input<typeof CreateSessionRequest>;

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
  /** What the avatar shows with this segment. Never present on a segment that failed validation. */
  visual: SegmentVisual.optional(),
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
    /** The student asked the patient to show or do something. */
    examination: ExaminationIntent.optional(),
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

export const InstructorExamInfo = ExamInfo.extend({
  startedAt: z.string(),
  submittedAt: z.string().nullable(),
  /** True when the time limit ended the exam rather than the student. */
  timedOut: z.boolean(),
});
export type InstructorExamInfo = z.infer<typeof InstructorExamInfo>;

export const InstructorView = z.object({
  sessionId: z.string(),
  mode: Mode,
  exam: InstructorExamInfo.nullable().optional(),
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
  /** Up to four concrete tips, most important first, computed from the turn log (no model). */
  tips: z.array(z.object({ title: z.string(), detail: z.string(), tone: z.enum(['improve', 'good']) })).default([]),
});
export type SummaryView = z.infer<typeof SummaryView>;

// ---- exams -----------------------------------------------------------------------------------

/** What an exam candidate receives when the exam ends. Results go to the instructor only. */
export const ExamReceipt = z.object({
  kind: z.literal('exam_submitted'),
  sessionId: z.string(),
  candidate: z.string(),
  submittedAt: z.string(),
  timedOut: z.boolean(),
  turns: z.number().int(),
});
export type ExamReceipt = z.infer<typeof ExamReceipt>;

/** `POST /sessions/:id/end`: the summary for practice, a receipt for exams. */
export const EndSessionResponse = z.union([ExamReceipt, SummaryView]);
export type EndSessionResponse = z.infer<typeof EndSessionResponse>;

/** One row of the instructor's exam results list. */
export const ExamListItem = InstructorExamInfo.extend({
  sessionId: z.string(),
  caseTitle: z.string(),
  persona: z.string(),
  ended: z.boolean(),
  turns: z.number().int(),
  coverage: z.object({ found: z.number().int(), total: z.number().int() }),
  /** Trust-gated facts the candidate reached, out of how many the case has. */
  trustGated: z.object({ found: z.number().int(), total: z.number().int() }),
  openQuestions: z.number().int(),
  closedQuestions: z.number().int(),
  empathy: z.number().int(),
  jargon: z.number().int(),
  interruptions: z.number().int(),
  finalEmotion: EmotionLabel,
  flags: z.number().int(),
});
export type ExamListItem = z.infer<typeof ExamListItem>;

export const ExamList = z.object({ exams: z.array(ExamListItem) });
export type ExamList = z.infer<typeof ExamList>;

// ---- notes and run history -------------------------------------------------------------------

/** A sticky note the student wrote during a consultation. Their own words, nothing clinical. */
export const StickyNote = z.object({
  id: z.string().min(1).max(64),
  title: z.string().max(200).optional(),
  text: z.string().max(4000),
  color: z.enum(['yellow', 'pink', 'blue', 'green', 'orange']),
  w: z.number().min(0).max(4000).optional(),
  h: z.number().min(0).max(4000).optional(),
  /** Top-left corner as a percentage of the board. */
  x: z.number().min(0).max(100),
  y: z.number().min(0).max(100),
});
export type StickyNote = z.infer<typeof StickyNote>;

export const MAX_STICKY_NOTES = 50;

/** A symptom the student documented on the body map. Their own entry: never checked against the case, never scored. */
export const DocumentedSymptom = z.object({
  id: z.string().min(1).max(64),
  /** Where and what, e.g. "Left side of the head: throbbing pain". */
  label: z.string().min(1).max(200),
  /** The details the student filled in, as one line. */
  detail: z.string().max(2000),
});
export type DocumentedSymptom = z.infer<typeof DocumentedSymptom>;

export const MAX_DOCUMENTED_SYMPTOMS = 50;

/** Optional body of `POST /sessions/:id/end`. */
export const EndSessionRequest = z.object({
  notes: z.array(StickyNote).max(MAX_STICKY_NOTES).default([]),
  symptoms: z.array(DocumentedSymptom).max(MAX_DOCUMENTED_SYMPTOMS).default([]),
});
export type EndSessionRequest = z.infer<typeof EndSessionRequest>;

/** One line of what was said, as far as the student heard it. */
export const TranscriptLine = z.object({
  role: z.enum(['student', 'patient']),
  text: z.string(),
  interrupted: z.boolean().default(false),
});
export type TranscriptLine = z.infer<typeof TranscriptLine>;

/** Anonymous id a browser makes up for itself. It groups runs; it is not an account or a secret. */
export const LearnerId = z.string().regex(/^[A-Za-z0-9-]{8,64}$/);

const runBase = {
  /** The session id. */
  id: z.string(),
  endedAt: z.string(),
  caseId: z.string(),
  personaId: z.string(),
  patientName: z.string(),
  notes: z.array(StickyNote).default([]),
  symptoms: z.array(DocumentedSymptom).default([]),
};

/** A finished practice consultation, as the student may see it again. */
export const PracticeRun = z.object({
  kind: z.literal('practice'),
  ...runBase,
  summary: SummaryView,
  transcript: z.array(TranscriptLine).default([]),
});
export type PracticeRun = z.infer<typeof PracticeRun>;

/** A finished exam, as the candidate may see it: the receipt only. Results stay with the instructor. */
export const ExamRun = z.object({
  kind: z.literal('exam'),
  ...runBase,
  persona: z.string(),
  receipt: ExamReceipt,
});
export type ExamRun = z.infer<typeof ExamRun>;

export const RunRecord = z.discriminatedUnion('kind', [PracticeRun, ExamRun]);
export type RunRecord = z.infer<typeof RunRecord>;

/** `GET /history`: this learner's runs, newest first. */
export const RunList = z.object({ runs: z.array(RunRecord) });
export type RunList = z.infer<typeof RunList>;

/** One row of the instructor's history of all runs. */
export const InstructorRunItem = z.object({
  id: z.string(),
  kind: z.enum(['practice', 'exam']),
  endedAt: z.string(),
  /** Shortened learner id, enough to tell learners apart. */
  learner: z.string(),
  caseId: z.string().default(''),
  /** The medical case; several patients can share one. Empty when the case file is no longer there. */
  historyId: z.string().default(''),
  personaId: z.string().default(''),
  /** Exams only. */
  candidate: z.string().nullable(),
  patientName: z.string(),
  persona: z.string(),
  turns: z.number().int(),
  coverage: z.object({ found: z.number().int(), total: z.number().int() }),
  notes: z.number().int(),
  timedOut: z.boolean(),
});
export type InstructorRunItem = z.infer<typeof InstructorRunItem>;

/** One stored run in full, for the instructor's side-by-side comparison. */
export const InstructorRunDetail = z.object({ item: InstructorRunItem, run: RunRecord });
export type InstructorRunDetail = z.infer<typeof InstructorRunDetail>;

export const InstructorRunList = z.object({ runs: z.array(InstructorRunItem) });
export type InstructorRunList = z.infer<typeof InstructorRunList>;
