import type { DisclosureRule, EmotionState, Persona, SegmentKind, SegmentVisual } from '@vip/shared';
import { type LoadedCase, layFor } from './caseRepository';
import { planExamination } from './examination';
import type { Interpretation } from './interpreter';

/**
 * Disclosure engine: the authorization boundary for medical facts.
 *
 * It decides, from the server's own state, exactly which wording the patient may use this turn.
 * A response generator only ever receives the segments planned here, so a fact that is locked
 * (trust too low) or not yet reached (vague answer still pending) is never available to it.
 */

export interface DisclosureConfig {
  /** Below this openness the patient answers one thing per turn; otherwise up to two. */
  terseBelowOpenness: number;
  /** At or above this openness the patient skips the vague first answer. */
  skipVagueAtOpenness: number;
}

export const DEFAULT_DISCLOSURE_CONFIG: DisclosureConfig = { terseBelowOpenness: 0.4, skipVagueAtOpenness: 0.7 };

export interface PlannedSegment {
  kind: SegmentKind;
  text: string;
  factIds: string[];
  vagueFactIds: string[];
  lockedFactIds: string[];
  /** What the avatar shows with this segment (doctor-requested examination). */
  visual?: SegmentVisual;
}

export interface ReplyPlan {
  segments: PlannedSegment[];
  /** Every fact the student's question touched, whether or not it was answered. */
  requestedFactIds: string[];
  /** Requested facts the patient was willing to share this turn. */
  eligibleFactIds: string[];
  /** Requested facts withheld because trust is below the fact's threshold. */
  lockedFactIds: string[];
}

export interface DisclosureState {
  emotion: EmotionState;
  /** Facts the student has actually heard in full. */
  communicated: ReadonlySet<string>;
  /** Facts the student has heard only the vague first answer for. */
  hinted: ReadonlySet<string>;
  /** Turn sequence number; used only to rotate stock phrases deterministically. */
  seq: number;
}

function pick<T>(items: readonly T[], seq: number): T {
  return items[seq % items.length] as T;
}

export function isLocked(rule: DisclosureRule, trust: number): boolean {
  return rule.mode === 'needs_trust' && trust < (rule.minTrust ?? 1);
}

function segmentFor(rule: DisclosureRule, loaded: LoadedCase, persona: Persona, state: DisclosureState, config: DisclosureConfig): PlannedSegment {
  const id = rule.factId;
  if (isLocked(rule, state.emotion.trust)) {
    return { kind: 'deflection', text: layFor(rule.deflection, persona.id) ?? '', factIds: [], vagueFactIds: [], lockedFactIds: [id] };
  }
  const vague = layFor(rule.vague, persona.id);
  const vaguePending = vague !== undefined && !state.hinted.has(id) && !state.communicated.has(id);
  if (vaguePending && state.emotion.openness < config.skipVagueAtOpenness) {
    return { kind: 'vague', text: vague, factIds: [], vagueFactIds: [id], lockedFactIds: [] };
  }
  const negative = loaded.factById.get(id)?.polarity === 'negative';
  // Asked again: "Like I said, ..." instead of the identical sentence.
  const repeat = state.communicated.has(id) ? layFor(rule.repeat, persona.id) : undefined;
  const text = repeat ?? layFor(rule.lay, persona.id) ?? '';
  return { kind: negative ? 'negative' : 'fact', text, factIds: [id], vagueFactIds: [], lockedFactIds: [] };
}

function asideFor(persona: Persona, state: DisclosureState): string | undefined {
  const { trust, anxiety } = state.emotion;
  const condition = anxiety >= 0.7 ? 'anxiety_high' : trust < 0.3 ? 'trust_low' : trust >= 0.7 ? 'trust_high' : undefined;
  // Every other turn at most, so the aside stays a mannerism rather than a tic.
  if (!condition || state.seq % 2 !== 0) return undefined;
  const aside = persona.asides.find((candidate) => candidate.when === condition);
  return aside ? pick(aside.lines, Math.floor(state.seq / 2)) : undefined;
}

export function planReply(
  loaded: LoadedCase,
  persona: Persona,
  interpretation: Interpretation,
  state: DisclosureState,
  config: DisclosureConfig = DEFAULT_DISCLOSURE_CONFIG,
): ReplyPlan {
  const empty = { requestedFactIds: [], eligibleFactIds: [], lockedFactIds: [] };
  const single = (kind: SegmentKind, text: string): PlannedSegment => ({ kind, text, factIds: [], vagueFactIds: [], lockedFactIds: [] });

  if (interpretation.injection) {
    return { segments: [single('in_character', pick(persona.injectionReplies, state.seq))], ...empty };
  }

  if (interpretation.examination) {
    const shown = planExamination(
      interpretation.examination,
      loaded,
      persona,
      { trust: state.emotion.trust, openness: state.emotion.openness, communicated: state.communicated, hinted: state.hinted, seq: state.seq },
      config.skipVagueAtOpenness,
    );
    if (shown && shown.segments.every((segment) => segment.text)) {
      return {
        segments: shown.segments,
        requestedFactIds: shown.requestedFactIds,
        eligibleFactIds: shown.requestedFactIds.filter((id) => !shown.lockedFactIds.includes(id)),
        lockedFactIds: shown.lockedFactIds,
      };
    }
  }

  const maxSegments = state.emotion.openness < config.terseBelowOpenness ? 1 : 2;

  // Rules per asked topic, in the order asked. Facts not yet heard come first within a topic.
  const perTopic: DisclosureRule[][] = interpretation.topics.map((topicKey) => {
    const rules = [...(loaded.rulesByTopic.get(topicKey) ?? [])];
    return rules.sort((a, b) => Number(state.communicated.has(a.factId)) - Number(state.communicated.has(b.factId)));
  });

  const requested = new Set<string>();
  const locked = new Set<string>();
  for (const rules of perTopic) {
    for (const rule of rules) {
      requested.add(rule.factId);
      if (isLocked(rule, state.emotion.trust)) locked.add(rule.factId);
    }
  }

  // An explicit invitation ("go on", "tell me more") on a topic that has nothing new left opens the
  // next related detail, the way a patient keeps talking. Any other question on a finished topic,
  // e.g. "have you had this before?", must not be answered with an unrelated new fact. Only facts
  // that need no trust qualify.
  const asked = perTopic.flat();
  if (asked.length > 0 && asked.every((rule) => state.communicated.has(rule.factId)) && interpretation.invitation === true) {
    const next = interpretation.topics
      .flatMap((key) => loaded.topicByKey.get(key)?.expands ?? [])
      .flatMap((key) => loaded.rulesByTopic.get(key) ?? [])
      .find((rule) => rule.mode !== 'needs_trust' && !state.communicated.has(rule.factId));
    if (next) {
      // Say the new detail instead of repeating what was already said.
      perTopic.splice(0, perTopic.length, [next]);
      requested.add(next.factId);
    }
  }

  // Take one rule per topic in turn, so a two-topic question gets one answer on each.
  const chosen: DisclosureRule[] = [];
  for (let depth = 0; chosen.length < maxSegments; depth += 1) {
    let any = false;
    for (const rules of perTopic) {
      const rule = rules[depth];
      if (!rule) continue;
      any = true;
      if (chosen.length < maxSegments && !chosen.includes(rule)) chosen.push(rule);
    }
    if (!any) break;
  }

  const segments: PlannedSegment[] = [];
  for (const rule of chosen) {
    const segment = segmentFor(rule, loaded, persona, state, config);
    if (segment.text && !segments.some((existing) => existing.text === segment.text)) segments.push(segment);
  }

  if (segments.length < maxSegments) {
    // At most one small-talk line per turn, so "how are you coping?" does not get two answers.
    let biography = 0;
    for (const topicKey of interpretation.topics) {
      for (const item of loaded.biographyByTopic.get(topicKey) ?? []) {
        const text = layFor(item.lay, persona.id);
        if (text && biography === 0 && segments.length < maxSegments && !segments.some((existing) => existing.text === text)) {
          segments.push(single('biography', text));
          biography += 1;
        }
      }
    }
  }

  if (segments.length === 0) {
    // Nothing in the case answers this. A question gets a hedge, never an invented "no".
    // An open question the patient cannot place gets "how do you mean?", a closed one a hedge.
    const clarify = interpretation.acts.includes('open_question') && persona.clarifyReplies.length > 0;
    const greeting = interpretation.acts.includes('greeting') && persona.greetingReplies.length > 0;
    const text = !interpretation.isQuestion
      ? pick(greeting ? persona.greetingReplies : persona.acknowledgements, state.seq)
      : clarify
        ? pick(persona.clarifyReplies, state.seq)
        : pick(persona.unknownReplies, state.seq);
    segments.push(single(interpretation.isQuestion ? 'unknown' : 'acknowledgement', text));
  } else if (segments.some((segment) => segment.kind === 'fact' || segment.kind === 'negative')) {
    const aside = asideFor(persona, state);
    if (aside && !segments.some((segment) => segment.text.includes(aside))) segments.push(single('aside', aside));
  }

  const requestedFactIds = [...requested];
  return {
    segments,
    requestedFactIds,
    eligibleFactIds: requestedFactIds.filter((id) => !locked.has(id)),
    lockedFactIds: [...locked],
  };
}
