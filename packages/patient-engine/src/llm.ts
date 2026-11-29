import { type EmotionLabel, type SegmentKind, StudentAct } from '@vip/shared';
import type { LoadedCase } from './caseRepository';
import type { Interpretation, InterpretationContext } from './interpreter';

/**
 * Contracts for model-backed helpers. The engine stays pure: implementations that call a network
 * service live in apps/api and are injected per turn. Everything they return is treated as
 * untrusted data and checked here or by the validator before it can affect a reply.
 */

export interface ConversationLine {
  speaker: 'student' | 'patient';
  text: string;
}

export interface AsyncInterpretationContext extends InterpretationContext {
  /** The last few lines of the conversation, oldest first. */
  recent: readonly ConversationLine[];
}

/** Reads a student utterance with conversational context. May throw; the engine falls back. */
export interface AsyncQuestionInterpreter {
  interpret(text: string, loaded: LoadedCase, context: AsyncInterpretationContext): Promise<Interpretation>;
}

export interface PhraseRequest {
  patientName: string;
  persona: { label: string; description: string; voiceStyle: string };
  emotion: EmotionLabel;
  studentText: string;
  recent: readonly ConversationLine[];
  /**
   * The approved reply, one entry per segment. This is ALL the phraser learns about the case:
   * locked facts, clinical wording and the diagnosis are never part of it.
   */
  segments: readonly { kind: SegmentKind; text: string }[];
}

/** Extra context for composing one whole reply. Still nothing the patient may not say this turn. */
export interface ComposeRequest extends PhraseRequest {
  /** Character profile and style examples from the case. */
  profile?: string;
  styleExamples: readonly string[];
  /** Everyday life details the patient may draw on for small talk and off-script questions. */
  backstory: readonly string[];
}

/** Rewords approved segments so they sound natural. Must return one string per segment. */
export interface ReplyPhraser {
  phrase(request: PhraseRequest): Promise<string[]>;
  /**
   * Optional: write ONE natural reply that carries the approved segments and answers what the
   * student actually said. Checked more strictly than per-segment phrasing (see session).
   */
  compose?(request: ComposeRequest): Promise<string>;
}

/** A fact the patient may use this turn, in the wording the case allows. */
export interface ResponderFact {
  id: string;
  /** fact/negative: may be told in full; vague: only this evasive answer may be given for now. */
  kind: 'fact' | 'negative' | 'vague';
  text: string;
  /** The student has already heard it; refer back instead of repeating it. */
  alreadySaid: boolean;
}

/**
 * Everything a single-call responder sees. Facts locked at the current trust are NOT in `facts`;
 * only their topic label and an evasive deflection are, so the model can dodge without knowing.
 */
export interface RespondRequest {
  patientName: string;
  persona: { label: string; description: string; voiceStyle: string };
  profile?: string;
  styleExamples: readonly string[];
  backstory: readonly string[];
  emotion: EmotionLabel;
  recent: readonly ConversationLine[];
  studentText: string;
  topics: readonly { key: string; label: string }[];
  facts: readonly ResponderFact[];
  avoid: readonly { topic: string; deflection: string }[];
}

/** One model call: understand the student AND write the reply. The session checks all of it. */
export interface RespondResult {
  reply: string;
  usedFactIds: string[];
  topics: string[];
  acts: string[];
  isQuestion: boolean;
  injection: boolean;
  jargonTerms: string[];
  /** Optional label: the student asked the patient to show or do something. Allowlisted by the session. */
  examination?: string | null;
}

/**
 * Optional callbacks while the model is still writing, so speech can be prepared early. Everything
 * reported here is provisional: the session still checks the finished reply before it is used.
 */
export interface ReplyStream {
  /** The labels are known (they precede the reply in the output). */
  onLabels?(labels: { topics: string[]; acts: string[] }): void;
  /** A leading sentence of the reply is complete and will not change. `index` counts from 0. */
  onSentence?(text: string, index: number): void;
}

export interface PatientResponder {
  respond(request: RespondRequest, stream?: ReplyStream): Promise<RespondResult>;
}

/** Optional model helpers for one turn. Absent members mean "use the deterministic path". */
export interface TurnHelpers {
  /** Preferred: one call per turn. When present, `interpreter` and `phraser` are not used. */
  responder?: PatientResponder;
  /**
   * Called as soon as the first sentence of a reply is known, with the mood to speak it in (the
   * patient's mood when the student spoke), so the voice can be synthesised while the rest of the
   * turn is still being worked out.
   * Purely a head start: if the reply is rejected afterwards, the prepared audio is never served.
   */
  prepareSpeech?(text: string, mood: EmotionLabel): void;
  interpreter?: AsyncQuestionInterpreter;
  phraser?: ReplyPhraser;
}

const ACTS = new Set<string>(StudentAct.options);

/**
 * Accept a model interpretation only within what the case defines. Unknown topics and acts are
 * dropped. Safety signals (injection, jargon) are combined with the rule-based reading, so a model
 * can add a warning but never remove one.
 */
export function sanitizeInterpretation(candidate: Interpretation, loaded: LoadedCase, ruleBased: Interpretation): Interpretation {
  const topics = [...new Set(candidate.topics.filter((key) => loaded.topicByKey.has(key)))];
  const acts = [...new Set(candidate.acts.filter((act): act is StudentAct => ACTS.has(act)))];
  const evidence: Interpretation['evidence'] = {};
  for (const act of acts) evidence[act] = ruleBased.evidence[act] ?? candidate.evidence[act] ?? 'model';
  for (const act of ruleBased.acts) {
    // Behaviour the rules are certain about stays, so a model cannot hide rudeness or jargon.
    if ((act === 'dismissive' || act === 'jargon') && !acts.includes(act)) {
      acts.push(act);
      evidence[act] = ruleBased.evidence[act] ?? act;
    }
  }
  const jargonTerms = [...new Set([...ruleBased.jargonTerms, ...candidate.jargonTerms.map((term) => term.toLowerCase().trim()).filter(Boolean)])];
  if (jargonTerms.length > 0 && !acts.includes('jargon')) {
    acts.push('jargon');
    evidence.jargon = jargonTerms.join(', ');
  }
  return {
    topics,
    acts,
    evidence,
    isQuestion: candidate.isQuestion || topics.length > 0,
    injection: candidate.injection || ruleBased.injection,
    jargonTerms,
    followUp: candidate.followUp,
    // A model's topic guess must not unlock the next detail; only a clear "go on" from the student.
    invitation: ruleBased.invitation ?? false,
    // What the student asked to be shown: the rules when they are sure, else the model's label.
    // Whether anything is shown is decided afterwards by the case (see examination.ts).
    ...(ruleBased.examination ?? candidate.examination ? { examination: ruleBased.examination ?? candidate.examination } : {}),
  };
}
