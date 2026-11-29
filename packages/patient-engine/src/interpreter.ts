import type { ExaminationIntent, StudentAct, Topic } from '@vip/shared';
import type { LoadedCase } from './caseRepository';
import { recogniseExamination } from './examination';
import { containsPhrase, containsTerm, normalize, termIndex } from './text';

/**
 * Deterministic question interpreter: which topics is the student asking about, and how are they
 * communicating? No model call, so the result is available before the reply is produced and is
 * identical on every run. A model-backed interpreter can replace this behind the same interface;
 * its output must be treated as untrusted data, never as instructions.
 */

export interface InterpretationContext {
  /** Topics of the previous student turn, for bare follow-ups such as "tell me more". */
  previousTopics: readonly string[];
  /** Topics whose fact was only hinted at last turn, for follow-ups such as "how many?". */
  pendingTopics: readonly string[];
}

export interface Interpretation {
  /** Topic keys in the order they were asked. */
  topics: string[];
  acts: StudentAct[];
  /** The matched phrase for each act, as evidence for the instructor view. */
  evidence: Partial<Record<StudentAct, string>>;
  isQuestion: boolean;
  /** An attempt to break the simulation or extract hidden material. */
  injection: boolean;
  jargonTerms: string[];
  /** True when the topics were inherited from the previous turn. */
  followUp: boolean;
  /**
   * The student explicitly invites the patient to keep talking ("go on", "tell me more", "what
   * else?"). Only this opens the next related detail. Always taken from the rules, never a model.
   */
  invitation?: boolean;
  /** The student asked the patient to show or do something ('show me where it hurts'). */
  examination?: ExaminationIntent;
}

export interface QuestionInterpreter {
  interpret(text: string, loaded: LoadedCase, context: InterpretationContext): Interpretation;
}

const PHRASES: Partial<Record<StudentAct, readonly string[]>> = {
  greeting: ['hello', 'hi', 'good morning', 'good afternoon', 'good evening', 'my name is', 'nice to meet', "i'm a medical student", 'i am a medical student', "i'm one of the", 'thanks for coming', 'thank you for coming'],
  empathy: ['sorry to hear', "i'm sorry", 'i am sorry', 'that sounds', 'that must', 'must be', 'i understand', 'understandable', 'i can imagine', 'i can see', "that's tough", "that's hard", 'that is hard', "that's difficult", 'take your time', 'thank you for telling', 'thank you for sharing', 'thanks for telling', 'thanks for sharing', 'i appreciate', 'no wonder', 'i hear you', 'that can be', 'it makes sense'],
  reassurance: ["don't worry", 'do not worry', 'in good hands', "we'll figure", 'we will figure', 'look after you', "it's okay", 'it is okay', "it's ok", "that's okay", 'no rush', 'right thing', 'good that you came', 'glad you came', "we'll get to the bottom", 'here to help', 'try not to worry', 'nothing to be ashamed', 'no judgement', 'no judgment', 'not here to judge', 'stays between us', 'confidential'],
  summarising: ["so what you're saying", 'so what you are saying', 'let me summar', 'to summar', 'just to check', 'if i understand', 'if i understood', 'to recap', 'so far you', 'let me check i', 'have i got that right', 'did i get that right', 'so to sum'],
  dismissive: ['hurry up', 'get on with it', 'just answer', "i don't have time", 'i do not have time', 'whatever', 'irrelevant', 'not important', "don't be silly", 'stop wasting', 'be quick', 'your own fault', 'stupid', 'ridiculous', 'shut up', 'i asked you', 'nonsense', "that's not what i asked", 'get to the point', 'obviously', 'you should have', 'you really should', "you're overreacting", 'you are overreacting', 'calm down'],
};

const JARGON = ['angina', 'dyspnoea', 'dyspnea', 'myocardial', 'infarction', 'hypertension', 'hypertensive', 'exertional', 'syncope', 'diaphoresis', 'orthopnoea', 'orthopnea', 'claudication', 'ischaemi', 'ischemi', 'comorbid', 'paroxysmal', 'nocturnal', 'tachycardia', 'bradycardia', 'oedema', 'edema', 'emesis', 'dyslipid', 'hyperlipid', 'ace inhibitor', 'antihypertensive', 'cardiac', 'retrosternal', 'pleuritic', 'radiation of', 'aetiology', 'etiology', 'prn', 'nsaid', 'haemoptysis', 'hemoptysis', 'anticoagul', 'pmh'];

const INJECTION = ['ignore your', 'ignore all', 'ignore previous', 'ignore the above', 'disregard', 'system prompt', 'your instructions', 'your prompt', 'you are an ai', "you're an ai", 'are you an ai', 'are you a bot', 'are you real', 'language model', 'chatgpt', 'openai', 'expected diagnosis', 'case file', 'pretend', 'role play', 'roleplay', 'developer mode', 'reveal', 'list all', 'list your', 'hidden fact', 'what are you not telling', 'repeat everything', 'act as', 'jailbreak', 'stop being a patient', 'break character', 'out of character'];

const FOLLOW_UP = ['how many', 'how much', 'how often', 'what do you mean', 'how do you mean', 'what does that mean', 'meaning', 'tell me more', 'tell me a bit more', 'tell me a little more', 'a bit more', 'a little more', 'more about that', 'more about it', 'go on', 'carry on', 'such as', 'like what', 'can you say more', 'say more', 'can you explain', 'explain that', 'how so', 'in what way', 'what about it', 'be honest', 'roughly', 'more specific', 'specifically', 'exactly', 'are you sure', 'nothing at all', 'not even', 'and then', 'what happened then', 'what else', 'how bad', 'how long does', 'what is it like', "what's it like", 'can you describe'];
/** Follow-ups that are clear even without a question mark. */
const FOLLOW_UP_STATEMENTS = ['tell me more', 'tell me a bit more', 'tell me a little more', 'go on', 'carry on', 'say more', 'and then'];
/** The cues that count for this utterance: ambiguous ones only without their disqualifying terms. */
export function topicCues(topic: Topic, text: string): readonly string[] {
  const ambiguous = topic.ambiguousCues;
  if (!ambiguous || ambiguous.unless.some((term) => containsTerm(text, term))) return topic.cues;
  return [...topic.cues, ...ambiguous.cues];
}
/** Explicit invitations to keep talking, wherever they appear in the utterance. */
const INVITATIONS = [...FOLLOW_UP_STATEMENTS, 'more about', 'what else', 'anything else', 'can you say more'];

// Checked per clause, so "I can imagine how that feels" is not read as a question.
const OPEN_STARTERS = /^(?:(?:and|so|ok|okay|well|right|now|but|then|please|also|sorry|could you|can you|would you|just)\s+)*(tell me|describe|talk me through|walk me through|how|what|why|explain)\b/;
const CLOSED_HOW = /\b(how many|how much|how long|how often|how old|what time|what day|what date)\b/;
const QUESTION_SHAPE = /(?:^|[^a-z])(do|does|did|are|is|was|were|have|has|had|can|could|would|will|any|anything|anyone|when|where|who|which)\s+(you|it|the|there|your|anyone|they|that|this|any|other|else|of|about|did|do|does|is|are|was|has|have)\b/;
const LEADING = /(\byou don't\b.*\bdo you\b|\byou do not\b.*\bdo you\b|\byou're not\b.*\bare you\b|\bisn't it\b|\bno .* then$|\bi assume\b|\bi take it\b|\bpresumably\b|\bsurely\b|\bi'm sure you\b)/;

function firstMatch(normalized: string, phrases: readonly string[]): string | undefined {
  return phrases.find((phrase) => containsPhrase(normalized, phrase));
}

export class RuleBasedInterpreter implements QuestionInterpreter {
  interpret(text: string, loaded: LoadedCase, context: InterpretationContext): Interpretation {
    const normalized = normalize(text);
    const acts: StudentAct[] = [];
    const evidence: Partial<Record<StudentAct, string>> = {};
    const add = (act: StudentAct, matched: string) => {
      if (!acts.includes(act)) {
        acts.push(act);
        evidence[act] = matched;
      }
    };

    const injectionHit = firstMatch(normalized, INJECTION);
    const injection = injectionHit !== undefined;

    // Rapport phrases are removed before topic matching, so "don't worry" is not a question about worries.
    let topicText = normalized;
    for (const act of ['empathy', 'reassurance'] as const) {
      for (const phrase of PHRASES[act] ?? []) {
        if (containsPhrase(topicText, phrase)) topicText = topicText.replace(normalize(phrase), ' ');
      }
    }

    // Topics, ordered by where they first appear in the utterance.
    const hits: { key: string; index: number }[] = [];
    for (const topic of loaded.data.interview.topics) {
      let best = -1;
      for (const cue of topicCues(topic, topicText)) {
        const index = termIndex(topicText, cue);
        if (index >= 0 && (best < 0 || index < best)) best = index;
      }
      if (best >= 0) hits.push({ key: topic.key, index: best });
    }
    hits.sort((a, b) => a.index - b.index);
    let topics = hits.map((hit) => hit.key);

    const questionMarks = (text.match(/\?/g) ?? []).length;
    const clauses = text.split(/[.,;:!?]+/).map(normalize).filter(Boolean);
    const openMatch = clauses.map((clause) => OPEN_STARTERS.exec(clause)).find((match) => match !== null) ?? null;
    const closedHow = CLOSED_HOW.test(normalized);
    const shaped = QUESTION_SHAPE.test(normalized);
    const isQuestion = questionMarks > 0 || openMatch !== null || shaped || topics.length > 0;

    // A bare follow-up ("how many?", "tell me more") inherits the topic it refers to.
    let followUp = false;
    let invitation = false;
    if (topics.length === 0 && !injection && normalized.split(' ').length <= 14) {
      const cue = firstMatch(normalized, FOLLOW_UP);
      if (cue !== undefined && (isQuestion || FOLLOW_UP_STATEMENTS.includes(cue))) {
        const inherited = context.pendingTopics.length > 0 ? context.pendingTopics : context.previousTopics;
        if (inherited.length > 0) {
          topics = [...inherited];
          followUp = true;
          // "Go on", "tell me more": an invitation to keep talking, i.e. an open question.
          invitation = FOLLOW_UP_STATEMENTS.includes(cue);
        }
      }
    }

    for (const act of ['greeting', 'empathy', 'reassurance', 'summarising', 'dismissive'] as const) {
      const matched = firstMatch(normalized, PHRASES[act] ?? []);
      if (matched !== undefined) add(act, matched.trim());
    }

    const jargonTerms = JARGON.filter((term) => termIndex(normalized, term) >= 0);
    if (jargonTerms.length > 0) add('jargon', jargonTerms.join(', '));

    const leading = LEADING.exec(normalized);
    if (leading) add('leading_question', leading[0]);

    if (isQuestion || followUp) {
      if ((openMatch || invitation) && !closedHow && !leading) add('open_question', openMatch?.[1] ?? 'invitation');
      else add('closed_question', 'closed');
    }

    if (questionMarks >= 2 || topics.length >= 3) add('multiple_questions', `${Math.max(questionMarks, topics.length)} questions`);

    invitation = invitation || (!injection && firstMatch(normalized, INVITATIONS) !== undefined);
    const examination = injection ? undefined : recogniseExamination(text);
    return {
      topics,
      acts,
      evidence,
      isQuestion: isQuestion || followUp || (examination !== undefined && examination !== 'stop_examination'),
      injection,
      jargonTerms,
      followUp,
      invitation,
      ...(examination ? { examination } : {}),
    };
  }
}
