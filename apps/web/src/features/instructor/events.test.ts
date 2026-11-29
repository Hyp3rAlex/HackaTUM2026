import type { EmotionReason, InstructorFactView, TurnRecord } from '@vip/shared';
import { describe, expect, it } from 'vitest';
import { deriveEvents, eventMarkers, eventText, eventsBySeq } from './events';

const LABELS = {
  presenting_complaint: 'Presenting complaint',
  associated_symptoms: 'Associated symptoms',
  past_history: 'Past medical history',
  medication: 'Medication',
  allergy: 'Allergies',
  social_history: 'Social history',
  family_history: 'Family history',
  ideas_concerns_expectations: 'Ideas, concerns and expectations',
};

const facts: InstructorFactView[] = [
  { factId: 'fh_father_mi', category: 'family_history', statement: 'Father died of MI', mode: 'needs_trust', minTrust: 0.6, status: 'locked', disclosedAtSeq: null },
  { factId: 'pc_onset', category: 'presenting_complaint', statement: 'Started Tuesday', mode: 'on_question', minTrust: null, status: 'hidden', disclosedAtSeq: null },
];

const reason = (act: EmotionReason['act'], trust: number): EmotionReason => ({ act, evidence: 'x', delta: { trust, anxiety: 0, openness: 0 } });

function turn(seq: number, before: number, after: number, over: { reasons?: EmotionReason[]; communicated?: string[]; locked?: string[] } = {}): TurnRecord {
  return {
    schemaVersion: 1,
    sessionId: 's',
    turnId: `t${seq}`,
    seq,
    epoch: 0,
    at: '2026-01-01T10:00:00.000Z',
    student: { text: 'q', clientEventId: `e${seq}`, input: 'typed', interruptedPatient: false },
    interpretation: { topics: [], acts: [], isQuestion: true, injection: false, jargonTerms: [] },
    emotion: {
      before: { trust: before, anxiety: 0.3, openness: 0.3 },
      after: { trust: after, anxiety: 0.3, openness: 0.3 },
      label: 'neutral',
      reasons: over.reasons ?? [],
    },
    disclosure: { requestedFactIds: [], eligibleFactIds: [], lockedFactIds: over.locked ?? [], communicatedFactIds: over.communicated ?? [], communicatedVagueFactIds: [] },
    patient: { text: 'a', segments: [], source: 'template' },
    status: 'complete',
    latency: { engineMs: 1 },
    validation: { flags: [] },
  };
}

describe('event annotation', () => {
  it('reports nothing for uneventful turns', () => {
    expect(deriveEvents([turn(1, 0.4, 0.4), turn(2, 0.4, 0.45, { reasons: [reason('open_question', 0.05)] })], facts, LABELS)).toEqual([]);
  });

  it('marks a dismissive remark with its own trust change, not the net change of the turn', () => {
    const events = deriveEvents([turn(4, 0.4, 0.2, { reasons: [reason('dismissive', -0.15), reason('jargon', -0.05)] })], facts, LABELS);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ id: '4-dismissive', kind: 'dismissive', tone: 'negative' });
    expect(eventText(events[0]!)).toBe('Turn 4 — dismissive remark: trust −0.15');
  });

  it('marks an empathic response', () => {
    const events = deriveEvents([turn(6, 0.2, 0.3, { reasons: [reason('empathy', 0.1)] })], facts, LABELS);
    expect(events.map(eventText)).toEqual(['Turn 6 — empathic response: trust +0.10']);
    expect(events[0]?.tone).toBe('positive');
  });

  it('marks a large trust change that has no empathic or dismissive cause', () => {
    const events = deriveEvents(
      [turn(2, 0.5, 0.38, { reasons: [reason('interruption', -0.07), reason('leading_question', -0.05)] }), turn(3, 0.38, 0.47, { reasons: [reason('summarising', 0.09)] })],
      facts,
      LABELS,
    );
    expect(events.map(eventText)).toEqual(['Turn 2 — large trust change: trust −0.12 (interruption and leading question)']);
  });

  it('marks a trust-gated fact that was shared, and one that stayed locked', () => {
    const events = deriveEvents(
      [turn(3, 0.4, 0.4, { locked: ['fh_father_mi'] }), turn(7, 0.55, 0.62, { communicated: ['fh_father_mi', 'pc_onset'], reasons: [reason('open_question', 0.07)] })],
      facts,
      LABELS,
    );
    expect(events.map(eventText)).toEqual([
      'Turn 3 — asked about family history too early: trust 0.40, needs 0.60',
      'Turn 7 — shared family history after trust reached 0.60',
    ]);
    expect(events.map((event) => event.tone)).toEqual(['neutral', 'positive']);
  });

  it('shows a third decimal when trust rounds to the threshold it has not reached', () => {
    const events = deriveEvents([turn(3, 0.596, 0.596, { locked: ['fh_father_mi'] })], facts, LABELS);
    expect(events.map(eventText)).toEqual(['Turn 3 — asked about family history too early: trust 0.596, needs 0.60']);
  });

  it('ignores ordinary disclosures and unknown fact ids, and sorts by turn', () => {
    const events = deriveEvents(
      [turn(9, 0.3, 0.33, { reasons: [reason('empathy', 0.03)] }), turn(2, 0.4, 0.4, { communicated: ['pc_onset', 'ghost'], locked: ['ghost'] })],
      facts,
      LABELS,
    );
    expect(events.map((event) => event.seq)).toEqual([9]);
  });

  it('merges the events of one turn into a single chart marker; the strongest tone wins', () => {
    const events = deriveEvents(
      [turn(5, 0.4, 0.35, { reasons: [reason('empathy', 0.1), reason('dismissive', -0.15)], locked: ['fh_father_mi'] }), turn(6, 0.35, 0.45, { reasons: [reason('empathy', 0.1)] })],
      facts,
      LABELS,
    );
    const markers = eventMarkers(events);
    expect(markers).toHaveLength(2);
    expect(markers[0]).toMatchObject({ seq: 5, tone: 'negative' });
    expect(markers[0]?.label).toBe('Turn 5 — dismissive remark: trust −0.15; empathic response: trust +0.10; asked about family history too early: trust 0.35, needs 0.60');
    expect(markers[1]).toMatchObject({ seq: 6, tone: 'positive' });
    expect(eventsBySeq(events).get(5)).toHaveLength(3);
  });
});
