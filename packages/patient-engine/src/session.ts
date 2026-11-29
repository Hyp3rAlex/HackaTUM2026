import type {
  EmotionLabel,
  EmotionState,
  ExamListItem,
  ExamReceipt,
  InstructorExamInfo,
  InstructorFactView,
  InstructorView,
  LedgerSegment,
  Mode,
  Persona,
  PlaybackAck,
  PlaybackReport,
  SessionView,
  StudentAct,
  SubmitTurnRequest,
  SummaryView,
  TurnRecord,
  TurnView,
  ClinicalVisualEvent,
} from '@vip/shared';
import { type LoadedCase, isDisclosable, layFor, toCaseSummaryView } from './caseRepository';
import { DEFAULT_DISCLOSURE_CONFIG, type DisclosureConfig, type PlannedSegment, isLocked, planReply } from './disclosure';
import { DEFAULT_EMOTION_CONFIG, type EmotionConfig, type StudentHistoryEntry, applyEmotion, labelFor } from './emotion';
import { allowlistedExamination, yesNoGesture } from './examination';
import { type Interpretation, type QuestionInterpreter, RuleBasedInterpreter } from './interpreter';
import { type ConversationLine, type ReplyStream, type RespondRequest, type RespondResult, type ResponderFact, type TurnHelpers, sanitizeInterpretation } from './llm';
import { containsTerm, median, normalize, percentile } from './text';
import { coachingTips } from './coaching';
import { splitSentences } from './sentences';
import { type ValidationContext, validateReply } from './validator';

export class SessionError extends Error {
  constructor(
    readonly code:
      | 'session_ended'
      | 'session_not_ended'
      | 'turn_limit'
      | 'unknown_persona'
      | 'utterance_too_long'
      | 'event_conflict'
      | 'time_up'
      | 'exam_locked',
    message: string,
  ) {
    super(message);
    this.name = 'SessionError';
  }
}

export interface SessionOptions {
  sessionId: string;
  mode?: Mode;
  /** Whether the host can synthesize audio for replies (affects `audioAvailable` only). */
  audioAvailable?: boolean;
  maxTurns?: number;
  maxUtteranceChars?: number;
  maxReplyWords?: number;
  emotion?: EmotionConfig;
  disclosure?: DisclosureConfig;
  interpreter?: QuestionInterpreter;
  now?: () => number;
  newId?: () => string;
  /** Makes this an exam: timed, no reset, results for the instructor only. */
  exam?: { candidate: string; durationMs: number };
}

/** Turns sent this long after the deadline are still accepted (network and typing lag). */
const EXAM_GRACE_MS = 10_000;

/** A result computed asynchronously for a turn (e.g. by an observer model). */
export interface ObserverResult {
  flags: string[];
}

/**
 * One consultation. Owns the emotional state, what has actually been communicated, and the turn
 * ledger. All mutation is synchronous, so two requests can never interleave inside a turn.
 */
export class PatientSession {
  readonly sessionId: string;
  readonly mode: Mode;
  private readonly persona: Persona;
  private readonly interpreter: QuestionInterpreter;
  private readonly emotionConfig: EmotionConfig;
  private readonly disclosureConfig: DisclosureConfig;
  private readonly limits: { maxTurns: number; maxUtteranceChars: number; maxReplyWords: number };
  private readonly now: () => number;
  private readonly newId: () => string;
  private readonly audioAvailable: boolean;
  private readonly startedAt: number;
  private readonly exam: { candidate: string; durationMs: number } | null;
  private submittedAt: number | null = null;
  private timedOut = false;

  private epoch = 0;
  private ended = false;
  private emotion!: EmotionState;
  private turns: TurnRecord[] = [];
  private history: StudentHistoryEntry[] = [];
  /** factId -> seq of the turn in which the student heard the full fact. */
  private communicated = new Map<string, number>();
  /** factId -> seq of the turn in which the student heard only the vague answer. */
  private hinted = new Map<string, number>();
  /** Facts the student asked for while they were locked. */
  private lockedAttempts = new Set<string>();
  private byClientEvent = new Map<string, TurnRecord>();
  /** Turn ids from before the last reset; reports for them are stale. */
  private retiredTurnIds = new Set<string>();
  /** Serializes async turns of this session. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly loaded: LoadedCase,
    personaId: string,
    options: SessionOptions,
  ) {
    const persona = loaded.personaById.get(personaId);
    if (!persona) throw new SessionError('unknown_persona', `Unknown persona "${personaId}".`);
    this.persona = persona;
    this.sessionId = options.sessionId;
    this.mode = options.mode ?? 'mock';
    this.audioAvailable = options.audioAvailable ?? false;
    this.interpreter = options.interpreter ?? new RuleBasedInterpreter();
    this.emotionConfig = options.emotion ?? DEFAULT_EMOTION_CONFIG;
    this.disclosureConfig = options.disclosure ?? DEFAULT_DISCLOSURE_CONFIG;
    this.limits = {
      maxTurns: options.maxTurns ?? 80,
      maxUtteranceChars: options.maxUtteranceChars ?? 600,
      maxReplyWords: options.maxReplyWords ?? 60,
    };
    this.now = options.now ?? (() => Date.now());
    this.startedAt = this.now();
    this.exam = options.exam ? { candidate: options.exam.candidate, durationMs: options.exam.durationMs } : null;
    let counter = 0;
    this.newId = options.newId ?? (() => `${this.sessionId}-t${this.epoch}-${counter++}`);
    this.start();
  }

  // ---- lifecycle -----------------------------------------------------------------------------

  private start(): void {
    this.emotion = { ...this.persona.start };
    this.turns = [];
    this.history = [];
    this.communicated = new Map();
    this.hinted = new Map();
    this.lockedAttempts = new Set();
    this.byClientEvent = new Map();
    this.ended = false;
    const opening: LedgerSegment = {
      index: 0,
      kind: 'opening',
      text: this.persona.openingLine,
      factIds: [],
      vagueFactIds: [],
      lockedFactIds: [],
      heard: 'pending',
    };
    this.turns.push({
      schemaVersion: 1,
      sessionId: this.sessionId,
      turnId: this.newId(),
      seq: 0,
      epoch: this.epoch,
      at: new Date(this.now()).toISOString(),
      student: null,
      interpretation: { topics: [], acts: [], isQuestion: false, injection: false, jargonTerms: [] },
      emotion: { before: { ...this.emotion }, after: { ...this.emotion }, label: labelFor(this.emotion), reasons: [] },
      disclosure: { requestedFactIds: [], eligibleFactIds: [], lockedFactIds: [], communicatedFactIds: [], communicatedVagueFactIds: [] },
      patient: { text: opening.text, segments: [opening], source: 'template' },
      status: 'pending_playback',
      latency: { engineMs: 0 },
      validation: { flags: [] },
    });
  }

  /** Back to the starting state. Anything still in flight for the old state becomes stale. */
  reset(): void {
    if (this.exam) throw new SessionError('exam_locked', 'Reset is not available during an exam.');
    if (this.retiredTurnIds.size > 2000) this.retiredTurnIds.clear();
    for (const turn of this.turns) this.retiredTurnIds.add(turn.turnId);
    this.epoch += 1;
    this.start();
  }

  end(): SummaryView {
    if (!this.ended) {
      // A reply whose playback was never confirmed is not credited once the consultation is over.
      this.settlePending(true);
      this.ended = true;
      this.submittedAt = this.now();
    }
    return this.toSummaryView();
  }

  get isExam(): boolean {
    return this.exam !== null;
  }

  /** Ends an exam whose time (plus grace) has run out. Returns true if it is now over. */
  enforceDeadline(): boolean {
    if (!this.exam || this.ended) return this.ended;
    if (this.now() <= this.startedAt + this.exam.durationMs + EXAM_GRACE_MS) return false;
    this.timedOut = true;
    this.end();
    return true;
  }

  toExamReceipt(): ExamReceipt {
    if (!this.exam || !this.ended) throw new SessionError('session_not_ended', 'The exam has not been submitted yet.');
    return {
      kind: 'exam_submitted',
      sessionId: this.sessionId,
      candidate: this.exam.candidate,
      submittedAt: new Date(this.submittedAt ?? this.now()).toISOString(),
      timedOut: this.timedOut,
      turns: this.turns.filter((turn) => turn.student).length,
    };
  }

  private examInfo(): InstructorExamInfo | null {
    if (!this.exam) return null;
    return {
      candidate: this.exam.candidate,
      durationSec: Math.round(this.exam.durationMs / 1000),
      endsAt: new Date(this.startedAt + this.exam.durationMs).toISOString(),
      startedAt: new Date(this.startedAt).toISOString(),
      submittedAt: this.submittedAt === null ? null : new Date(this.submittedAt).toISOString(),
      timedOut: this.timedOut,
    };
  }

  /** One row of the instructor's exam list, computed from the ledger. */
  toExamListItem(): ExamListItem {
    const exam = this.examInfo();
    if (!exam) throw new SessionError('session_not_ended', 'Not an exam session.');
    const { rules } = this.loaded.data.interview;
    const gated = rules.filter((rule) => rule.mode === 'needs_trust');
    const count = (act: StudentAct) => this.turns.filter((turn) => turn.student && turn.interpretation.acts.includes(act)).length;
    return {
      ...exam,
      sessionId: this.sessionId,
      caseTitle: this.loaded.data.clinical.title,
      persona: this.persona.label,
      ended: this.ended,
      turns: this.turns.filter((turn) => turn.student).length,
      coverage: { found: rules.filter((rule) => this.communicated.has(rule.factId)).length, total: rules.length },
      trustGated: { found: gated.filter((rule) => this.communicated.has(rule.factId)).length, total: gated.length },
      openQuestions: count('open_question'),
      closedQuestions: count('closed_question'),
      empathy: count('empathy'),
      jargon: count('jargon'),
      interruptions: this.turns.filter((turn) => turn.student?.interruptedPatient).length,
      finalEmotion: labelFor(this.emotion),
      flags: this.turns.reduce((total, turn) => total + turn.validation.flags.length, 0),
    };
  }

  get currentEpoch(): number {
    return this.epoch;
  }

  get isEnded(): boolean {
    return this.ended;
  }

  // ---- turns ---------------------------------------------------------------------------------

  submitTurn(request: SubmitTurnRequest): TurnRecord {
    const duplicate = this.admit(request);
    if (duplicate) return duplicate;
    const started = this.now();
    // The previous reply is settled first: what was heard decides what can be said now.
    this.settlePending(request.interruptedPatient);
    const interpretation = this.interpreter.interpret(request.text, this.loaded, this.interpretationContext());
    const record = this.recordTurn(request, interpretation, started, []);
    return this.finishTurn(record, request, started);
  }

  /**
   * The same turn with optional model helpers (live mode). Turns are processed one at a time per
   * session, so a slow model call can never interleave two turns. Any helper failure falls back
   * to the deterministic path and is flagged in the ledger.
   */
  submitTurnAsync(request: SubmitTurnRequest, helpers: TurnHelpers = {}): Promise<TurnRecord> {
    const run = this.queue.then(() => this.runTurnAsync(request, helpers));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async runTurnAsync(request: SubmitTurnRequest, helpers: TurnHelpers): Promise<TurnRecord> {
    const duplicate = this.admit(request);
    if (duplicate) return duplicate;
    const started = this.now();
    const epoch = this.epoch;
    this.settlePending(request.interruptedPatient);

    const context = this.interpretationContext();
    const ruleBased = this.interpreter.interpret(request.text, this.loaded, context);
    // A bare acknowledgement ("okay", "I see", "thanks") needs no model: the patient's own short
    // reply is ready at once, costs no API call, and its audio is already cached.
    if (helpers.responder && isBackchannel(request.text, ruleBased)) {
      return this.finishTurn(this.recordTurn(request, ruleBased, started, ['fast_path:backchannel']), request, started);
    }
    if (helpers.responder) return this.runSingleCallTurn(request, helpers.responder, ruleBased, started, epoch, helpers.prepareSpeech);
    let interpretation = ruleBased;
    const flags: string[] = [];
    if (helpers.interpreter) {
      try {
        const candidate = await helpers.interpreter.interpret(request.text, this.loaded, { ...context, recent: this.recentLines() });
        interpretation = sanitizeInterpretation(candidate, this.loaded, ruleBased);
      } catch {
        flags.push('llm_interpreter_failed');
      }
      this.assertSameEpoch(epoch);
    }

    const record = this.recordTurn(request, interpretation, started, flags);
    // An examination reply stays as planned: its words have to match what the avatar shows.
    if (helpers.phraser && !interpretation.examination) {
      const recent = this.recentLines(record.seq);
      const phraseRequest = {
        patientName: this.loaded.data.clinical.patient.name,
        persona: { label: this.persona.label, description: this.persona.description, voiceStyle: this.persona.voice.style },
        emotion: record.emotion.label,
        studentText: request.text,
        recent,
        segments: record.patient.segments.map(({ kind, text }) => ({ kind, text })),
      };
      try {
        if (helpers.phraser.compose) {
          const text = await helpers.phraser.compose({
            ...phraseRequest,
            profile: this.persona.profile,
            styleExamples: this.persona.styleExamples,
            backstory: this.backstoryLines(),
          });
          this.applyComposition(record, text);
        } else {
          this.applyPhrasing(record, await helpers.phraser.phrase(phraseRequest));
        }
      } catch {
        record.validation.flags.push('llm_phraser_failed');
      }
      // A reset during the call retires this turn; it must not be committed into the new state.
      if (record.epoch !== this.epoch) return record;
    }
    return this.finishTurn(record, request, started);
  }

  /** Idempotency and limits. Returns the earlier turn for a repeated client event. */
  private admit(request: SubmitTurnRequest): TurnRecord | undefined {
    const duplicate = this.byClientEvent.get(request.clientEventId);
    if (duplicate) {
      if (duplicate.student?.text !== request.text) {
        throw new SessionError('event_conflict', 'This event id was already used for a different message.');
      }
      return duplicate;
    }
    if (this.enforceDeadline() && this.timedOut) throw new SessionError('time_up', 'Time is up. The exam has been submitted.');
    if (this.ended) throw new SessionError('session_ended', 'This consultation has ended.');
    if (this.turns.length > this.limits.maxTurns) throw new SessionError('turn_limit', 'The consultation has reached its turn limit.');
    if (request.text.length > this.limits.maxUtteranceChars) throw new SessionError('utterance_too_long', 'That message is too long.');
    return undefined;
  }

  private assertSameEpoch(epoch: number): void {
    if (this.ended) throw new SessionError('session_ended', 'This consultation has ended.');
    if (epoch !== this.epoch) throw new SessionError('event_conflict', 'The consultation was reset while this message was being processed.');
  }

  private interpretationContext() {
    const previous = this.turns[this.turns.length - 1];
    return {
      previousTopics: previous?.interpretation.topics ?? [],
      pendingTopics: this.topicsOf(previous?.disclosure.communicatedVagueFactIds ?? []),
    };
  }

  /** The last few exchanged lines, oldest first, optionally only from turns before `beforeSeq`. */
  private recentLines(beforeSeq = Number.POSITIVE_INFINITY, maxTurns = 6): ConversationLine[] {
    const lines: ConversationLine[] = [];
    for (const turn of this.turns.filter((candidate) => candidate.seq < beforeSeq).slice(-maxTurns)) {
      if (turn.student) lines.push({ speaker: 'student', text: turn.student.text });
      if (turn.status !== 'cancelled') lines.push({ speaker: 'patient', text: turn.patient.text });
    }
    return lines;
  }

  /** Emotion, disclosure plan and validation for one utterance. Appends the turn to the ledger. */
  private recordTurn(request: SubmitTurnRequest, interpretation: Interpretation, started: number, flags: string[]): TurnRecord {
    const seq = this.turns.length;
    const normalizedText = normalize(request.text);

    const acts: StudentAct[] = [...interpretation.acts];
    const evidence = { ...interpretation.evidence };
    if (request.interruptedPatient && !acts.includes('interruption')) {
      acts.push('interruption');
      evidence.interruption = 'spoke over the patient';
    }

    // Emotion moves BEFORE the reply is planned, so rapport earned in a question counts for it.
    const before = { ...this.emotion };
    const topical = interpretation.topics.length > 0;
    const update = applyEmotion(before, acts, evidence, this.persona, normalizedText, this.history, this.emotionConfig, topical);
    this.emotion = update.after;
    this.history.push({ normalizedText, acts });

    const plan = planReply(
      this.loaded,
      this.persona,
      interpretation,
      { emotion: this.emotion, communicated: new Set(this.communicated.keys()), hinted: new Set(this.hinted.keys()), seq },
      this.disclosureConfig,
    );
    for (const id of plan.lockedFactIds) this.lockedAttempts.add(id);

    const validated = this.validate(plan.segments, seq);

    const record: TurnRecord = {
      schemaVersion: 1,
      sessionId: this.sessionId,
      turnId: this.newId(),
      seq,
      epoch: this.epoch,
      at: new Date(started).toISOString(),
      student: {
        text: request.text,
        clientEventId: request.clientEventId,
        input: request.input,
        interruptedPatient: request.interruptedPatient,
      },
      interpretation: {
        topics: interpretation.topics,
        acts,
        isQuestion: interpretation.isQuestion,
        injection: interpretation.injection,
        jargonTerms: interpretation.jargonTerms,
        ...(interpretation.examination ? { examination: interpretation.examination } : {}),
      },
      emotion: { before, after: { ...update.after }, label: update.label, reasons: update.reasons },
      disclosure: {
        requestedFactIds: plan.requestedFactIds,
        eligibleFactIds: plan.eligibleFactIds,
        lockedFactIds: plan.lockedFactIds,
        communicatedFactIds: [],
        communicatedVagueFactIds: [],
      },
      patient: { text: validated.segments.map((segment) => segment.text).join(' '), segments: validated.segments, source: validated.source },
      status: 'pending_playback',
      latency: { engineMs: 0 },
      validation: { flags: [...flags, ...validated.flags] },
    };
    this.turns.push(record);
    this.byClientEvent.set(request.clientEventId, record);
    return record;
  }

  private finishTurn(record: TurnRecord, request: SubmitTurnRequest, started: number): TurnRecord {
    record.latency.engineMs = Math.max(0, this.now() - started);
    // A reply that is only displayed has been communicated the moment it is returned.
    if (request.delivery === 'text') this.commit(record, record.patient.segments.length, 'complete');
    return record;
  }

  /**
   * Replace segment wording with the phraser's version where it passes the same checks as the
   * template. The facts a segment carries never change, only how it is said.
   */
  /**
   * One model call per turn: the model reads the student AND writes the reply, from the facts the
   * patient may use at the trust held BEFORE this turn (so a fact unlocks one turn after trust is
   * earned). Emotion, disclosure bookkeeping and validation then run exactly as for any turn; if
   * the reply fails a check, the template reply planned from the same interpretation is used.
   */
  private async runSingleCallTurn(
    request: SubmitTurnRequest,
    responder: NonNullable<TurnHelpers['responder']>,
    ruleBased: Interpretation,
    started: number,
    epoch: number,
    prepareSpeech?: TurnHelpers['prepareSpeech'],
  ): Promise<TurnRecord> {
    const flags: string[] = [];
    const snapshot = this.responderFacts(ruleBased.topics);
    // Head start for the voice: the first finished sentence is sent for synthesis while the model
    // writes the rest. It is spoken in the mood the patient was in when the student spoke; the
    // mood this turn causes colours the voice from the next reply on.
    const moodBefore = labelFor(this.emotion);
    const stream: ReplyStream | undefined =
      prepareSpeech && request.delivery === 'audio'
        ? {
            onSentence: (text, index) => {
              // Only the first sentence: later ones are fetched while earlier ones are spoken, so
              // preparing them here would waste a call whenever the student interrupts.
              if (index === 0 && epoch === this.epoch) prepareSpeech(text, moodBefore);
            },
          }
        : undefined;
    let result: RespondResult | undefined;
    try {
      result = await responder.respond(this.respondRequest(request.text, snapshot), stream);
    } catch {
      flags.push('llm_responder_failed');
    }
    this.assertSameEpoch(epoch);

    let interpretation = ruleBased;
    if (result) {
      interpretation = sanitizeInterpretation(
        {
          topics: Array.isArray(result.topics) ? result.topics : [],
          acts: (Array.isArray(result.acts) ? result.acts : []) as Interpretation['acts'],
          evidence: {},
          isQuestion: Boolean(result.isQuestion),
          injection: Boolean(result.injection),
          jargonTerms: Array.isArray(result.jargonTerms) ? result.jargonTerms : [],
          followUp: false,
          examination: allowlistedExamination(result.examination),
        },
        this.loaded,
        ruleBased,
      );
    }
    if (result) interpretation = this.reconcileTopics(interpretation, ruleBased, request.text);
    const record = this.recordTurn(request, interpretation, started, flags);
    // Attempts to break the role always get the scripted in-character reply, and a fact the model
    // was not given is told by the template.
    // An examination reply is the engine's own: its words have to match what the avatar shows, and
    // what is shown was authorised against the case, not against the model's wording.
    const templateOnly = interpretation.topics.some((key) => this.withheld(key, snapshot));
    if (interpretation.examination) record.validation.flags.push('examination:scripted_reply');
    else if (result && !interpretation.injection && !templateOnly) this.applyResponse(record, result, snapshot);
    return this.finishTurn(record, request, started);
  }

  /** Drops a topic the model guessed although its ambiguous wording rules it out ("drink" ... "water"). */
  private reconcileTopics(interpretation: Interpretation, ruleBased: Interpretation, text: string): Interpretation {
    const topics = interpretation.topics.filter((key) => {
      const unless = this.loaded.topicByKey.get(key)?.ambiguousCues?.unless ?? [];
      return ruleBased.topics.includes(key) || !unless.some((term) => containsTerm(text, term));
    });
    return { ...interpretation, topics };
  }

  /** True if the topic holds a fact that was kept from the model because it was not asked about. */
  private withheld(topicKey: string, offered: Map<string, ResponderFact>): boolean {
    return (this.loaded.rulesByTopic.get(topicKey) ?? []).some((rule) => rule.onlyWhenAsked && !offered.has(rule.factId));
  }

  /** The facts the patient may use right now, keyed by id, in the wording the case allows. */
  private responderFacts(askedTopics: readonly string[]): Map<string, ResponderFact> {
    const facts = new Map<string, ResponderFact>();
    for (const rule of this.loaded.data.interview.rules) {
      const id = rule.factId;
      if (isLocked(rule, this.emotion.trust)) continue;
      if (rule.onlyWhenAsked && !rule.topics.some((key) => askedTopics.includes(key))) continue;
      const said = this.communicated.has(id);
      const vague = layFor(rule.vague, this.persona.id);
      if (!said && vague !== undefined && !this.hinted.has(id) && this.emotion.openness < this.disclosureConfig.skipVagueAtOpenness) {
        facts.set(id, { id, kind: 'vague', text: vague, alreadySaid: false });
        continue;
      }
      const negative = this.loaded.factById.get(id)?.polarity === 'negative';
      const text = (said ? layFor(rule.repeat, this.persona.id) : undefined) ?? layFor(rule.lay, this.persona.id) ?? '';
      facts.set(id, { id, kind: negative ? 'negative' : 'fact', text, alreadySaid: said });
    }
    return facts;
  }

  private respondRequest(studentText: string, facts: Map<string, ResponderFact>): RespondRequest {
    const { interview } = this.loaded.data;
    const avoid = interview.rules
      .filter((rule) => isLocked(rule, this.emotion.trust))
      .map((rule) => ({
        topic: rule.topics.map((key) => this.loaded.topicByKey.get(key)?.label ?? key).join(' / '),
        deflection: layFor(rule.deflection, this.persona.id) ?? '',
      }));
    return {
      patientName: this.loaded.data.clinical.patient.name,
      persona: { label: this.persona.label, description: this.persona.description, voiceStyle: this.persona.voice.style },
      profile: this.persona.profile,
      styleExamples: this.persona.styleExamples,
      backstory: this.backstoryLines(),
      emotion: labelFor(this.emotion),
      recent: this.recentLines(),
      studentText,
      topics: interview.topics.map(({ key, label }) => ({ key, label })),
      facts: [...facts.values()],
      avoid,
    };
  }

  /**
   * Accept the model's reply only if every check passes:
   *  - it uses only facts that were offered AND are still unlocked after this turn's emotion change;
   *  - it mentions no other fact the student has not heard (leak terms);
   *  - numbers come from the used facts, the backstory or earlier replies; no forbidden terms.
   * A fact counts as communicated only if the reply really contains it (one of its leak terms).
   */
  private applyResponse(record: TurnRecord, result: RespondResult, offered: Map<string, ResponderFact>): void {
    const text = typeof result.reply === 'string' ? result.reply.trim() : '';
    if (!text) {
      record.validation.flags.push('llm_responder_shape');
      return;
    }
    const used = [...new Set(Array.isArray(result.usedFactIds) ? result.usedFactIds : [])].filter((id) => offered.has(id));
    const nowLocked = used.filter((id) => {
      const rule = this.loaded.ruleByFactId.get(id);
      return rule ? isLocked(rule, this.emotion.trust) : true;
    });
    if (nowLocked.length > 0) {
      record.validation.flags.push(...nowLocked.map((id) => `responder:locked_after_turn:${id}`));
      return;
    }
    const usedSet = new Set(used);
    const unearned = this.loaded.data.interview.rules
      .filter((rule) => !usedSet.has(rule.factId) && (!this.communicated.has(rule.factId) || (rule.onlyWhenAsked && !offered.has(rule.factId))))
      .map((rule) => ({ factId: rule.factId, leakTerms: rule.leakTerms }));
    const said = this.turns.filter((turn) => turn.seq < record.seq && turn.status !== 'cancelled').map((turn) => turn.patient.text);
    const found = validateReply(text, {
      forbiddenTerms: this.loaded.data.interview.forbiddenTerms,
      protectedFacts: unearned,
      authorizedTexts: [...used.map((id) => offered.get(id)?.text ?? ''), ...this.backstoryLines(), ...said],
      maxWords: this.limits.maxReplyWords,
    });
    if (found.length > 0) {
      record.validation.flags.push(...found.map((flag) => `responder:llm_rejected:${flag}`));
      return;
    }
    const present = (id: string) => {
      const terms = this.loaded.ruleByFactId.get(id)?.leakTerms ?? [];
      return terms.length === 0 || terms.some((term) => containsTerm(text, term));
    };
    const factIds = used.filter((id) => offered.get(id)?.kind !== 'vague' && present(id));
    const vagueFactIds = used.filter((id) => offered.get(id)?.kind === 'vague');
    const fallbackKind = vagueFactIds.length > 0 ? 'vague' : record.interpretation.isQuestion ? 'unknown' : 'acknowledgement';
    record.patient.segments = this.sentenceSegments(text, {
      factIds,
      vagueFactIds,
      // Keep what the student asked for but could not have yet, for the instructor view.
      lockedFactIds: [...new Set(record.patient.segments.flatMap((segment) => segment.lockedFactIds))],
      kindOf: (id) => (offered.get(id)?.kind === 'negative' ? 'negative' : 'fact'),
      fallbackKind,
    });
    record.patient.text = text;
    record.patient.source = 'llm';
  }

  /**
   * Split a model-written reply into spoken sentences, so speech for the first sentence can start
   * while the rest is still being synthesised. Each fact belongs to the first sentence that
   * contains one of its leak terms (else the first sentence), so an interruption credits exactly
   * what was heard. Fragments of one or two words ride along with the next sentence.
   */
  private sentenceSegments(
    text: string,
    parts: {
      factIds: readonly string[];
      vagueFactIds: readonly string[];
      lockedFactIds: readonly string[];
      kindOf: (factId: string) => LedgerSegment['kind'];
      fallbackKind: LedgerSegment['kind'];
    },
  ): LedgerSegment[] {
    const sentences = splitSentences(text);
    const home = (id: string): number => {
      const terms = this.loaded.ruleByFactId.get(id)?.leakTerms ?? [];
      const found = sentences.findIndex((sentence) => terms.some((term) => containsTerm(sentence, term)));
      return found < 0 ? 0 : found;
    };
    return sentences.map((sentence, index) => {
      const factIds = parts.factIds.filter((id) => home(id) === index);
      return {
        index,
        kind: factIds.length > 0 ? parts.kindOf(factIds[0]!) : index === 0 ? parts.fallbackKind : 'aside',
        text: sentence,
        factIds,
        vagueFactIds: index === 0 ? [...parts.vagueFactIds] : [],
        lockedFactIds: index === 0 ? [...parts.lockedFactIds] : [],
        heard: 'pending',
      };
    });
  }

  /** Everyday details from the case biography, in this persona's wording. */
  private backstoryLines(): string[] {
    return this.loaded.data.interview.biography
      .map((item) => layFor(item.lay, this.persona.id))
      .filter((text): text is string => Boolean(text));
  }

  /**
   * Accept one composed reply in place of the planned segments. Stricter than per-segment
   * phrasing: it may not mention ANY fact that is neither planned for this turn nor already heard,
   * so a composed reply can never volunteer a fact the student has not earned. Numbers must come
   * from this turn's wording, the backstory or what the patient already said.
   */
  private applyComposition(record: TurnRecord, composed: string): void {
    const text = typeof composed === 'string' ? composed.trim() : '';
    const segments = record.patient.segments;
    if (!text || segments.length === 0) {
      record.validation.flags.push('llm_phraser_shape');
      return;
    }
    const saying = new Set(segments.flatMap((segment) => segment.factIds));
    const unearned = this.loaded.data.interview.rules
      .filter((rule) => !saying.has(rule.factId) && !this.communicated.has(rule.factId))
      .map((rule) => ({ factId: rule.factId, leakTerms: rule.leakTerms }));
    const base = this.validationContext(segments);
    const said = this.turns.filter((turn) => turn.seq < record.seq && turn.status !== 'cancelled').map((turn) => turn.patient.text);
    const found = validateReply(text, {
      ...base,
      protectedFacts: unearned,
      authorizedTexts: [...base.authorizedTexts, ...this.backstoryLines(), ...said],
    });
    if (found.length > 0) {
      record.validation.flags.push(...found.map((flag) => `composed:llm_rejected:${flag}`));
      return;
    }
    const first = segments.find((segment) => segment.factIds.length > 0) ?? segments[0]!;
    const kindById = new Map(segments.flatMap((segment) => segment.factIds.map((id) => [id, segment.kind] as const)));
    record.patient.segments = this.sentenceSegments(text, {
      factIds: [...saying],
      vagueFactIds: [...new Set(segments.flatMap((segment) => segment.vagueFactIds))],
      lockedFactIds: [...new Set(segments.flatMap((segment) => segment.lockedFactIds))],
      kindOf: (id) => kindById.get(id) ?? 'fact',
      fallbackKind: first.kind,
    });
    record.patient.text = text;
    record.patient.source = 'llm';
  }

  private applyPhrasing(record: TurnRecord, texts: readonly string[]): void {
    const segments = record.patient.segments;
    if (!Array.isArray(texts) || texts.length !== segments.length) {
      record.validation.flags.push('llm_phraser_shape');
      return;
    }
    const context = this.validationContext(segments);
    let changed = false;
    segments.forEach((segment, index) => {
      const candidate = typeof texts[index] === 'string' ? texts[index].trim() : '';
      if (!candidate || candidate === segment.text) return;
      const found = validateReply(candidate, context);
      if (found.length > 0) {
        record.validation.flags.push(...found.map((flag) => `segment${index}:llm_rejected:${flag}`));
        return;
      }
      segment.text = candidate;
      changed = true;
    });
    if (changed) {
      record.patient.text = segments.map((segment) => segment.text).join(' ');
      record.patient.source = 'llm';
    }
  }

  /** The client reports how much of a spoken reply was actually heard. */
  reportPlayback(turnId: string, report: PlaybackReport): PlaybackAck {
    const label = labelFor(this.emotion);
    const turn = this.turns.find((candidate) => candidate.turnId === turnId);
    if (!turn) {
      return { accepted: false, reason: this.retiredTurnIds.has(turnId) ? 'stale' : 'unknown_turn', emotion: label };
    }
    if (turn.epoch !== this.epoch) return { accepted: false, reason: 'stale', emotion: label };
    if (turn.status !== 'pending_playback') return { accepted: false, reason: 'already_final', emotion: label };

    const heard = Math.min(report.heardSegments, turn.patient.segments.length);
    const all = heard >= turn.patient.segments.length;
    const status = report.status === 'ended' && all ? 'complete' : heard === 0 ? 'cancelled' : 'interrupted';
    if (report.firstAudioMs !== undefined) turn.latency.firstAudioMs = report.firstAudioMs;
    this.commit(turn, heard, status);
    return { accepted: true, emotion: label };
  }

  /**
   * Attach a result computed asynchronously for a turn. It is dropped when the session has been
   * reset since, so a slow result can never write into a newer conversation.
   */
  attachObserverResult(turnId: string, epoch: number, result: ObserverResult): boolean {
    if (epoch !== this.epoch) return false;
    const turn = this.turns.find((candidate) => candidate.turnId === turnId);
    if (!turn) return false;
    for (const flag of result.flags) {
      if (!turn.validation.flags.includes(flag)) turn.validation.flags.push(flag);
    }
    return true;
  }

  /** Mark the first `heardCount` segments as heard and record what they communicated. */
  private commit(turn: TurnRecord, heardCount: number, status: TurnRecord['status']): void {
    const full: string[] = [];
    const vague: string[] = [];
    for (const segment of turn.patient.segments) {
      segment.heard = segment.index < heardCount ? 'full' : 'none';
      if (segment.heard !== 'full') continue;
      for (const id of segment.factIds) {
        if (!this.communicated.has(id)) this.communicated.set(id, turn.seq);
        full.push(id);
      }
      for (const id of segment.vagueFactIds) {
        if (!this.hinted.has(id)) this.hinted.set(id, turn.seq);
        vague.push(id);
      }
    }
    turn.disclosure.communicatedFactIds = full;
    turn.disclosure.communicatedVagueFactIds = vague;
    turn.status = status;
  }

  /**
   * Finalise a reply whose playback was never reported. If the student spoke over it, nothing is
   * counted as heard; otherwise we assume it was heard and flag that the confirmation is missing.
   */
  private settlePending(interrupted: boolean): void {
    for (const turn of this.turns) {
      if (turn.status !== 'pending_playback') continue;
      if (interrupted) {
        this.commit(turn, 0, 'cancelled');
      } else {
        this.commit(turn, turn.patient.segments.length, 'complete');
        if (turn.seq > 0) turn.validation.flags.push('playback_unconfirmed');
      }
    }
  }

  private topicsOf(factIds: readonly string[]): string[] {
    return [...new Set(factIds.flatMap((id) => this.loaded.ruleByFactId.get(id)?.topics.slice(0, 1) ?? []))];
  }

  /** What a reply may contain this turn: no forbidden terms, no leaked facts, no new numbers. */
  private validationContext(segments: readonly { text: string; factIds: readonly string[] }[]): ValidationContext {
    const saying = new Set(segments.flatMap((segment) => segment.factIds));
    const protectedFacts = this.loaded.data.interview.rules
      .filter((rule) => {
        const id = rule.factId;
        if (saying.has(id) || this.communicated.has(id)) return false;
        const vaguePending = layFor(rule.vague, this.persona.id) !== undefined && !this.hinted.has(id);
        return isLocked(rule, this.emotion.trust) || vaguePending;
      })
      .map((rule) => ({ factId: rule.factId, leakTerms: rule.leakTerms }));
    return {
      forbiddenTerms: this.loaded.data.interview.forbiddenTerms,
      protectedFacts,
      authorizedTexts: segments.map((item) => item.text),
      maxWords: this.limits.maxReplyWords,
    };
  }

  /** Run every planned segment through the validator; a failing segment is replaced by a hedge. */
  private validate(planned: PlannedSegment[], seq: number): { segments: LedgerSegment[]; flags: string[]; source: TurnRecord['patient']['source'] } {
    const context = this.validationContext(planned);
    const flags: string[] = [];
    let source: TurnRecord['patient']['source'] = 'template';
    const segments = planned.map((segment, index): LedgerSegment => {
      const found = validateReply(segment.text, context);
      if (found.length === 0) return { index, ...segment, heard: 'pending' };
      flags.push(...found.map((flag) => `segment${index}:${flag}`));
      source = 'fallback';
      const replies = this.persona.unknownReplies;
      return {
        index,
        kind: 'unknown',
        text: replies[seq % replies.length] as string,
        factIds: [],
        vagueFactIds: [],
        lockedFactIds: segment.lockedFactIds,
        heard: 'pending',
      };
    });
    return { segments, flags, source };
  }

  // ---- views ---------------------------------------------------------------------------------

  findTurn(turnId: string): TurnRecord | undefined {
    return this.turns.find((turn) => turn.turnId === turnId);
  }

  /** Voice settings for synthesizing this persona's replies. */
  get voice(): Persona['voice'] {
    return this.persona.voice;
  }

  toTurnView(turn: TurnRecord): TurnView {
    return {
      turnId: turn.turnId,
      seq: turn.seq,
      student: turn.student ? { text: turn.student.text } : null,
      patient: {
        text: turn.patient.text,
        segments: turn.patient.segments.map(({ index, text }) => ({ index, text })),
      },
      emotion: turn.emotion.label,
      status: turn.status,
      audioAvailable: this.audioAvailable,
      visuals: this.visualEvents(turn),
    };
  }

  /**
   * What the avatar shows with a reply. Built only from segments that passed validation, and a
   * gesture that expresses a fact is dropped unless that fact has been heard or is in that segment.
   */
  private visualEvents(turn: TurnRecord): ClinicalVisualEvent[] {
    const events: ClinicalVisualEvent[] = [];
    for (const segment of turn.patient.segments) {
      if (turn.status === 'cancelled') continue;
      const visual = segment.visual;
      if (!visual) {
        // No examination on this segment: a plain yes or no still gets its nod or head shake.
        const polarities = segment.factIds.map((id) => this.loaded.factById.get(id)?.polarity ?? 'positive');
        const gesture = yesNoGesture(segment.text, polarities);
        if (gesture) events.push({ turnId: turn.turnId, segmentIndex: segment.index, trigger: 'segment-start', gesture, offsetMs: 0, durationMs: 1400, returnToPreviousView: false });
        continue;
      }
      const needs = this.loaded.data.interview.examinations.find((item) => item.gesture !== undefined && item.gesture === visual.gesture)?.factId;
      if (needs && !segment.factIds.includes(needs) && !this.communicated.has(needs)) continue;
      events.push({
        turnId: turn.turnId,
        segmentIndex: segment.index,
        trigger: 'segment-start',
        ...(visual.camera ? { camera: visual.camera } : {}),
        ...(visual.gesture ? { gesture: visual.gesture } : {}),
        offsetMs: visual.gesture && visual.gesture !== 'rest' ? 150 : 0,
        ...(visual.durationMs !== undefined ? { durationMs: visual.durationMs } : {}),
        returnToPreviousView: visual.returnToPreviousView,
      });
    }
    return events;
  }

  toSessionView(): SessionView {
    return {
      sessionId: this.sessionId,
      mode: this.mode,
      exam: this.exam
        ? { candidate: this.exam.candidate, durationSec: Math.round(this.exam.durationMs / 1000), endsAt: new Date(this.startedAt + this.exam.durationMs).toISOString() }
        : null,
      case: toCaseSummaryView(this.loaded),
      persona: { id: this.persona.id, label: this.persona.label },
      emotion: labelFor(this.emotion),
      ended: this.ended,
      turns: this.turns.map((turn) => this.toTurnView(turn)),
      limits: { maxTurns: this.limits.maxTurns, maxUtteranceChars: this.limits.maxUtteranceChars },
      fillers: this.persona.thinkingFillers.length,
    };
  }

  /** A "thinking" sound of this persona, or undefined. */
  fillerText(index: number): string | undefined {
    return this.persona.thinkingFillers[index];
  }

  toInstructorView(): InstructorView {
    const { clinical } = this.loaded.data;
    const facts: InstructorFactView[] = clinical.facts.map((fact) => {
      const rule = this.loaded.ruleByFactId.get(fact.id);
      const status = !isDisclosable(fact)
        ? 'not_disclosable'
        : this.communicated.has(fact.id)
          ? 'disclosed'
          : this.hinted.has(fact.id)
            ? 'hinted'
            : rule && isLocked(rule, this.emotion.trust)
              ? 'locked'
              : 'hidden';
      return {
        factId: fact.id,
        category: fact.category,
        statement: fact.statement,
        mode: rule?.mode ?? null,
        minTrust: rule?.minTrust ?? null,
        status,
        disclosedAtSeq: this.communicated.get(fact.id) ?? null,
      };
    });
    const firstAudio = this.turns.flatMap((turn) => (turn.latency.firstAudioMs === undefined ? [] : [turn.latency.firstAudioMs]));
    const engine = this.turns.filter((turn) => turn.student).map((turn) => turn.latency.engineMs);
    return {
      sessionId: this.sessionId,
      mode: this.mode,
      exam: this.examInfo(),
      epoch: this.epoch,
      ended: this.ended,
      caseId: clinical.caseId,
      caseTitle: clinical.title,
      reviewStatus: clinical.review.status,
      expectedDiagnosis: clinical.instructorOnly.expectedDiagnosis,
      persona: { id: this.persona.id, label: this.persona.label },
      emotion: { state: { ...this.emotion }, label: labelFor(this.emotion) },
      timeline: this.turns.map((turn) => ({ seq: turn.seq, state: turn.emotion.after, label: turn.emotion.label })),
      facts,
      turns: this.turns,
      latency: {
        engineMedianMs: median(engine),
        firstAudioMedianMs: median(firstAudio),
        firstAudioP90Ms: percentile(firstAudio, 0.9),
        samples: firstAudio.length,
      },
      flags: this.turns.flatMap((turn) => turn.validation.flags.map((flag) => ({ seq: turn.seq, flag }))),
    };
  }

  /** Built only from what the ledger says was communicated. Never reveals a missed fact. */
  toSummaryView(): SummaryView {
    if (!this.ended) throw new SessionError('session_not_ended', 'The summary is available once the consultation has ended.');
    const { clinical, interview } = this.loaded.data;
    const topicLabel = (factId: string): string => {
      const key = this.loaded.ruleByFactId.get(factId)?.topics[0];
      return (key && this.loaded.topicByKey.get(key)?.label) ?? 'Other';
    };

    const found: SummaryView['found'] = [];
    const partiallyElicited: SummaryView['partiallyElicited'] = [];
    const missedTopics: SummaryView['missedTopics'] = [];
    for (const rule of interview.rules) {
      const fact = this.loaded.factById.get(rule.factId);
      if (!fact) continue;
      if (this.communicated.has(rule.factId)) {
        found.push({
          category: fact.category,
          topic: topicLabel(rule.factId),
          patientQuote: layFor(rule.lay, this.persona.id) ?? '',
          viaTrust: rule.mode === 'needs_trust',
        });
      } else if (this.hinted.has(rule.factId)) {
        partiallyElicited.push({ topic: topicLabel(rule.factId), patientQuote: layFor(rule.vague, this.persona.id) ?? '' });
      } else {
        const topic = topicLabel(rule.factId);
        if (!missedTopics.some((item) => item.topic === topic)) missedTopics.push({ category: fact.category, topic });
      }
    }

    const acts: Record<string, number> = {};
    const jargon = new Set<string>();
    let interruptions = 0;
    for (const turn of this.turns) {
      for (const act of turn.interpretation.acts) acts[act] = (acts[act] ?? 0) + 1;
      for (const term of turn.interpretation.jargonTerms) jargon.add(term);
      if (turn.student?.interruptedPatient) interruptions += 1;
    }

    const withheld = [...this.lockedAttempts].filter((id) => !this.communicated.has(id)).map(topicLabel);
    const tips = coachingTips({
      acts,
      jargon: [...jargon],
      interruptions,
      withheld: [...new Set(withheld)],
      partial: partiallyElicited.map((item) => item.topic),
      studentTurns: this.turns.filter((turn) => turn.student).length,
    });
    return {
      sessionId: this.sessionId,
      caseTitle: clinical.displayTitle ?? `${clinical.patient.name}, ${clinical.patient.age}`,
      persona: this.persona.label,
      turns: this.turns.filter((turn) => turn.student).length,
      found,
      partiallyElicited,
      missedTopics,
      withheldTopics: [...new Set(withheld)],
      coverage: { found: found.length, total: interview.rules.length },
      communication: { acts, jargonTerms: [...jargon], interruptions },
      emotion: {
        start: { ...this.persona.start },
        end: { ...this.emotion },
        endLabel: labelFor(this.emotion),
        timeline: this.turns.map((turn) => ({ seq: turn.seq, ...turn.emotion.after })),
      },
      tips,
    };
  }
}

const BACKCHANNELS = new Set(['ok', 'okay', 'alright', 'all right', 'i see', 'right', 'mm', 'mhm', 'mm hm', 'mm-hm', 'uh huh', 'uh-huh', 'got it', 'thanks', 'thank you', 'thank you very much', 'sure', 'understood', 'ok thanks', 'okay thanks', 'ok thank you', 'okay thank you', 'i understand']);

/** A short listening noise that asks nothing and carries no content the patient must react to. */
export function isBackchannel(text: string, ruleBased: Interpretation): boolean {
  // "Okay?" or "Right?" asks something: that goes to the normal path.
  if (text.includes('?') || ruleBased.topics.length > 0 || ruleBased.injection || ruleBased.invitation || ruleBased.followUp) return false;
  return BACKCHANNELS.has(normalize(text).replace(/[.!,]+$/g, '').trim());
}
