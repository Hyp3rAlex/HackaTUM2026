import type { EmotionLabel, EmotionReason, EmotionState, Persona, StudentAct } from '@vip/shared';
import { clamp01, round3 } from './text';

/**
 * Deterministic emotion model. These are simulation heuristics chosen to make the patient react
 * plausibly and predictably. They are NOT validated psychological measurements.
 */

type Delta = { trust: number; anxiety: number; openness: number };

export interface EmotionConfig {
  weights: Record<StudentAct, Delta>;
  /** Each recent use of the same positive act multiplies its benefit by this factor. */
  repeatDecay: number;
  /** How many previous student turns count as "recent" for the decay. */
  repeatWindow: number;
  /** A word-for-word repeat within this many turns earns no benefit at all. */
  duplicateWindow: number;
  /** Limits on the trust change of a single turn. */
  maxTrustGain: number;
  maxTrustLoss: number;
  /** Rapport offered in a turn that asks nothing about the patient earns this fraction. */
  hollowTurnFactor: number;
}

export const DEFAULT_EMOTION_CONFIG: EmotionConfig = {
  weights: {
    greeting: { trust: 0.05, anxiety: -0.03, openness: 0.02 },
    empathy: { trust: 0.1, anxiety: -0.05, openness: 0.05 },
    reassurance: { trust: 0.05, anxiety: -0.1, openness: 0 },
    open_question: { trust: 0.03, anxiety: 0, openness: 0.05 },
    closed_question: { trust: 0, anxiety: 0, openness: 0 },
    summarising: { trust: 0.05, anxiety: 0, openness: 0.03 },
    jargon: { trust: -0.05, anxiety: 0.05, openness: 0 },
    interruption: { trust: -0.05, anxiety: 0.03, openness: -0.05 },
    multiple_questions: { trust: -0.03, anxiety: 0.03, openness: 0 },
    leading_question: { trust: -0.02, anxiety: 0, openness: -0.02 },
    dismissive: { trust: -0.15, anxiety: 0.1, openness: -0.1 },
  },
  repeatDecay: 0.6,
  repeatWindow: 4,
  duplicateWindow: 6,
  maxTrustGain: 0.12,
  maxTrustLoss: 0.2,
  hollowTurnFactor: 0.5,
};

/** What the engine remembers about earlier student turns, newest last. */
export interface StudentHistoryEntry {
  normalizedText: string;
  acts: readonly StudentAct[];
}

export interface EmotionUpdate {
  after: EmotionState;
  label: EmotionLabel;
  reasons: EmotionReason[];
}

/** Visible emotion derived from the numbers. First matching rule wins. */
export function labelFor(state: EmotionState): EmotionLabel {
  if (state.anxiety >= 0.7) return 'scared';
  if (state.trust < 0.35) return 'guarded';
  if (state.anxiety >= 0.45) return 'worried';
  if (state.trust >= 0.65 && state.anxiety < 0.4) return 'relieved';
  return 'neutral';
}

export function applyEmotion(
  before: EmotionState,
  acts: readonly StudentAct[],
  evidence: Partial<Record<StudentAct, string>>,
  persona: Persona,
  normalizedText: string,
  history: readonly StudentHistoryEntry[],
  config: EmotionConfig = DEFAULT_EMOTION_CONFIG,
  /** False when the utterance asks nothing about the patient (rapport phrases only). */
  topical = true,
): EmotionUpdate {
  const recent = history.slice(-config.repeatWindow);
  const isDuplicate = history.slice(-config.duplicateWindow).some((entry) => entry.normalizedText === normalizedText);
  const greetedBefore = history.some((entry) => entry.acts.includes('greeting'));

  const reasons: EmotionReason[] = [];
  const total: Delta = { trust: 0, anxiety: 0, openness: 0 };
  const candidates: { act: StudentAct; delta: Delta; notes: string[] }[] = [];

  for (const act of acts) {
    const base = config.weights[act];
    const multiplier = persona.multipliers[act] ?? {};
    const delta: Delta = {
      trust: base.trust * (multiplier.trust ?? 1),
      anxiety: base.anxiety * (multiplier.anxiety ?? 1),
      openness: base.openness * (multiplier.openness ?? 1),
    };
    const notes: string[] = [];

    // Rapport cannot be farmed: only the benefit shrinks, never the penalty.
    let benefit = 1;
    if (act === 'greeting' && greetedBefore) {
      benefit = 0;
      notes.push('already greeted');
    } else if (isDuplicate) {
      benefit = 0;
      notes.push('repeated utterance');
    } else {
      const uses = recent.filter((entry) => entry.acts.includes(act)).length;
      if (uses > 0) {
        benefit = config.repeatDecay ** uses;
        notes.push(`used ${uses}x recently`);
      }
    }
    const hasBenefit = delta.trust > 0 || delta.openness > 0 || delta.anxiety < 0;
    if (!topical && benefit > 0 && hasBenefit) {
      benefit *= config.hollowTurnFactor;
      notes.push('asked nothing');
    }
    if (benefit !== 1) {
      if (delta.trust > 0) delta.trust *= benefit;
      if (delta.openness > 0) delta.openness *= benefit;
      if (delta.anxiety < 0) delta.anxiety *= benefit;
    }
    candidates.push({ act, delta, notes });
  }

  // Stacking several rapport phrases in one breath earns no more than the best of them.
  const best = candidates.reduce<number>((max, candidate) => Math.max(max, candidate.delta.trust), 0);
  let bestUsed = false;
  for (const { act, delta, notes } of candidates) {
    if (delta.trust > 0) {
      if (delta.trust === best && !bestUsed) {
        bestUsed = true;
      } else {
        delta.trust = 0;
        if (delta.openness > 0) delta.openness = 0;
        if (delta.anxiety < 0) delta.anxiety = 0;
        notes.push('not the strongest rapport act this turn');
      }
    }
    if (delta.trust === 0 && delta.anxiety === 0 && delta.openness === 0) continue;
    total.trust += delta.trust;
    total.anxiety += delta.anxiety;
    total.openness += delta.openness;
    reasons.push({
      act,
      evidence: evidence[act] ?? '',
      delta: { trust: round3(delta.trust), anxiety: round3(delta.anxiety), openness: round3(delta.openness) },
      ...(notes.length > 0 ? { note: notes.join('; ') } : {}),
    });
  }

  const cappedTrust = Math.min(config.maxTrustGain, Math.max(-config.maxTrustLoss, total.trust));
  const after: EmotionState = {
    trust: round3(clamp01(before.trust + cappedTrust)),
    anxiety: round3(clamp01(before.anxiety + total.anxiety)),
    openness: round3(clamp01(before.openness + total.openness)),
  };
  return { after, label: labelFor(after), reasons };
}
