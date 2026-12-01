import type { InstructorRunItem, PracticeRun } from '@vip/shared';
import { describe, expect, it } from 'vitest';
import { actRows, defaultPair, partnersOf, turnOfQuote } from './compare';

const item = (id: string, personaId: string, extra: Partial<InstructorRunItem> = {}): InstructorRunItem => ({
  id, kind: 'practice', endedAt: `2026-11-28T10:0${id.length}:00.000Z`, learner: 'abcd1234', caseId: 'case-1', historyId: '', personaId, candidate: null,
  patientName: 'Elena Ruiz', persona: personaId, turns: 3, coverage: { found: 1, total: 25 }, notes: 0, timedOut: false, ...extra,
});
const run = (acts: Record<string, number>, transcript: PracticeRun['transcript'] = []): PracticeRun =>
  ({ kind: 'practice', id: 'r', endedAt: '', caseId: 'case-1', personaId: 'p', patientName: 'Elena', notes: [], transcript, summary: { communication: { acts, jargonTerms: [], interruptions: 0 } } }) as unknown as PracticeRun;

describe('personality comparison', () => {
  it('pairs the newest run with the newest run of the same case and another personality', () => {
    const runs = [item('a', 'worrier'), item('b', 'worrier'), item('c', 'minimizer'), item('d', 'minimizer', { caseId: 'case-2' })];
    expect(defaultPair(runs)?.map((entry) => entry.id)).toEqual(['a', 'c']);
    expect(partnersOf(runs[2]!, runs).map((entry) => entry.id)).toEqual(['a', 'b']);
  });

  it('pairs different patients who share one medical case', () => {
    const runs = [item('a', 'rambler', { caseId: 'lucia', historyId: 'h' }), item('b', 'worrier', { caseId: 'elena', historyId: 'h' }), item('c', 'fixer', { caseId: 'ben', historyId: 'other' })];
    expect(defaultPair(runs)?.map((entry) => entry.id)).toEqual(['a', 'b']);
  });

  it('has no pair without two personalities of one case, and never pairs exams', () => {
    expect(defaultPair([item('a', 'worrier'), item('b', 'worrier')])).toBeNull();
    expect(defaultPair([item('a', 'worrier'), item('b', 'minimizer', { caseId: 'other' })])).toBeNull();
    expect(defaultPair([item('a', 'worrier'), item('b', 'minimizer', { kind: 'exam' })])).toBeNull();
    expect(defaultPair([])).toBeNull();
  });

  it('puts both consultations\' behaviours in one table', () => {
    expect(actRows(run({ empathy: 2, open_question: 1 }), run({ dismissive: 3, open_question: 1, greeting: 0 }))).toEqual([
      { act: 'dismissive', a: 0, b: 3 },
      { act: 'empathy', a: 2, b: 0 },
      { act: 'open_question', a: 1, b: 1 },
    ]);
  });

  it('finds the turn in which something was first said', () => {
    const transcript: PracticeRun['transcript'] = [
      { role: 'patient', text: 'Hello.', interrupted: false },
      { role: 'student', text: 'What brings you in?', interrupted: false },
      { role: 'patient', text: "It's just a headache, really.", interrupted: false },
      { role: 'student', text: 'What worries you?', interrupted: false },
      { role: 'patient', text: 'Honestly? I keep thinking it could be a brain tumour.', interrupted: false },
    ];
    expect(turnOfQuote(run({}, transcript), 'Honestly? I keep thinking it could be a brain tumour. Or a stroke.')).toBe(2);
    expect(turnOfQuote(run({}, transcript), 'Never said')).toBeNull();
  });
});
