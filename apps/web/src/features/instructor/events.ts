import type { FactCategory, InstructorFactView, TurnRecord } from '@vip/shared';
import { fixed2, signed } from './format';

/** A net trust change of at least this much in one turn counts as significant. */
export const LARGE_TRUST_CHANGE = 0.1;

export type EventTone = 'positive' | 'negative' | 'neutral';
export type EventKind = 'dismissive' | 'empathy' | 'trust_shift' | 'trust_disclosure' | 'withheld';

export interface TurnEvent {
  /** Stable across polls: `<seq>-<kind>`. */
  id: string;
  seq: number;
  kind: EventKind;
  tone: EventTone;
  /** Without the turn number, e.g. `dismissive remark: trust −0.15`. */
  label: string;
}

export const eventText = (event: TurnEvent): string => `Turn ${event.seq} — ${event.label}`;

const sumTrust = (turn: TurnRecord, act: string): number | null => {
  const matching = turn.emotion.reasons.filter((reason) => reason.act === act);
  return matching.length === 0 ? null : matching.reduce((sum, reason) => sum + reason.delta.trust, 0);
};

const list = (items: readonly string[]): string =>
  items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1] ?? ''}`;

/**
 * Significant moments of a consultation, derived from the turn ledger alone:
 *  - a dismissive remark or an empathic response that moved the emotion model,
 *  - any other turn whose net trust change is at least `LARGE_TRUST_CHANGE`,
 *  - a trust-gated fact that was communicated,
 *  - a trust-gated fact that was asked for and stayed locked.
 * Oldest first; at most one event of each kind per turn.
 */
export function deriveEvents(
  turns: readonly TurnRecord[],
  facts: readonly InstructorFactView[],
  categoryLabels: Record<FactCategory, string>,
): TurnEvent[] {
  const byId = new Map(facts.map((fact) => [fact.factId, fact]));
  const categories = (ids: readonly string[]): string[] => {
    const seen = new Set<string>();
    for (const id of ids) {
      const fact = byId.get(id);
      if (fact) seen.add(categoryLabels[fact.category].toLowerCase());
    }
    return [...seen];
  };
  const events: TurnEvent[] = [];
  const push = (seq: number, kind: EventKind, tone: EventTone, label: string) => events.push({ id: `${seq}-${kind}`, seq, kind, tone, label });

  for (const turn of [...turns].sort((a, b) => a.seq - b.seq)) {
    const dismissive = sumTrust(turn, 'dismissive');
    if (dismissive !== null) push(turn.seq, 'dismissive', 'negative', `dismissive remark: trust ${signed(dismissive)}`);

    const empathy = sumTrust(turn, 'empathy');
    if (empathy !== null) push(turn.seq, 'empathy', 'positive', `empathic response: trust ${signed(empathy)}`);

    const net = turn.emotion.after.trust - turn.emotion.before.trust;
    if (dismissive === null && empathy === null && Math.abs(net) >= LARGE_TRUST_CHANGE - 1e-9) {
      const acts = [...new Set(turn.emotion.reasons.map((reason) => reason.act.replace(/_/g, ' ')))];
      push(turn.seq, 'trust_shift', net > 0 ? 'positive' : 'negative', `large trust change: trust ${signed(net)}${acts.length > 0 ? ` (${list(acts)})` : ''}`);
    }

    const gated = turn.disclosure.communicatedFactIds.map((id) => byId.get(id)).filter((fact): fact is InstructorFactView => fact?.mode === 'needs_trust');
    if (gated.length > 0) {
      const threshold = Math.max(...gated.map((fact) => fact.minTrust ?? turn.emotion.after.trust));
      push(turn.seq, 'trust_disclosure', 'positive', `shared ${list(categories(gated.map((fact) => fact.factId)))} after trust reached ${fixed2(threshold)}`);
    }

    const locked = turn.disclosure.lockedFactIds.map((id) => byId.get(id)).filter((fact): fact is InstructorFactView => fact !== undefined);
    if (locked.length > 0) {
      const needs = locked.map((fact) => fact.minTrust).filter((value): value is number => value != null);
      const need = needs.length > 0 ? `, needs ${fixed2(Math.min(...needs))}` : '';
      // 0.696 against a threshold of 0.70 would read "0.70, needs 0.70": show the third decimal then.
      const trust = turn.emotion.after.trust;
      const shownTrust = needs.some((value) => fixed2(value) === fixed2(trust)) ? trust.toFixed(3) : fixed2(trust);
      push(turn.seq, 'withheld', 'neutral', `asked about ${list(categories(locked.map((fact) => fact.factId)))} too early: trust ${shownTrust}${need}`);
    }
  }
  return events;
}

export interface TurnMarker {
  seq: number;
  tone: EventTone;
  label: string;
}

const TONE_RANK: Record<EventTone, number> = { negative: 2, positive: 1, neutral: 0 };

/** One chart marker per turn: the events of a turn are joined, the strongest tone wins. */
export function eventMarkers(events: readonly TurnEvent[]): TurnMarker[] {
  const bySeq = new Map<number, TurnMarker>();
  for (const event of events) {
    const existing = bySeq.get(event.seq);
    if (!existing) {
      bySeq.set(event.seq, { seq: event.seq, tone: event.tone, label: eventText(event) });
    } else {
      existing.label = `${existing.label}; ${event.label}`;
      if (TONE_RANK[event.tone] > TONE_RANK[existing.tone]) existing.tone = event.tone;
    }
  }
  return [...bySeq.values()];
}

export function eventsBySeq(events: readonly TurnEvent[]): Map<number, TurnEvent[]> {
  const map = new Map<number, TurnEvent[]>();
  for (const event of events) map.set(event.seq, [...(map.get(event.seq) ?? []), event]);
  return map;
}
