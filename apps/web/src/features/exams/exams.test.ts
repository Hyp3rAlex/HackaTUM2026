import type { ExamListItem } from '@vip/shared';
import { describe, expect, it } from 'vitest';
import { examCounts, examStatus, examStatusLabel, examTotals, filterExams, formatClock, secondsLeft } from './exams';

const exam = (over: Partial<ExamListItem>): ExamListItem => ({
  candidate: 'A-1',
  durationSec: 600,
  endsAt: '2026-01-01T10:10:00.000Z',
  startedAt: '2026-01-01T10:00:00.000Z',
  submittedAt: null,
  timedOut: false,
  sessionId: 's1',
  caseTitle: 'Case',
  persona: 'The worrier',
  ended: false,
  turns: 3,
  coverage: { found: 0, total: 10 },
  trustGated: { found: 0, total: 4 },
  openQuestions: 1,
  closedQuestions: 2,
  empathy: 0,
  jargon: 0,
  interruptions: 0,
  finalEmotion: 'neutral',
  flags: 0,
  ...over,
});

const running = exam({ candidate: 'Mira Hoffmann', sessionId: 'a' });
const submitted = exam({ candidate: 'A-1042', sessionId: 'b', ended: true, coverage: { found: 5, total: 10 } });
const timedOut = exam({ candidate: 'a-2000', sessionId: 'c', ended: true, timedOut: true, coverage: { found: 2, total: 10 } });
const all = [running, submitted, timedOut];

describe('exam list helpers', () => {
  it('derives the status', () => {
    expect(all.map(examStatus)).toEqual(['in_progress', 'submitted', 'time_up']);
  });

  it('words the status with the time left for a running exam', () => {
    const now = Date.parse('2026-01-01T10:08:55.000Z');
    expect(examStatusLabel(running, now)).toBe('In progress · 1:05 left');
    expect(examStatusLabel(submitted, now)).toBe('Submitted');
    expect(examStatusLabel(timedOut, now)).toBe('Time up');
    expect(secondsLeft(running, Date.parse('2026-01-01T11:00:00.000Z'))).toBe(0);
    expect(secondsLeft({ endsAt: 'nonsense' }, now)).toBe(0);
    expect(formatClock(600)).toBe('10:00');
  });

  it('filters by candidate text and status together', () => {
    expect(filterExams(all, { query: ' a-', status: 'all' }).map((item) => item.sessionId)).toEqual(['b', 'c']);
    expect(filterExams(all, { query: 'a-', status: 'time_up' }).map((item) => item.sessionId)).toEqual(['c']);
    expect(filterExams(all, { query: '', status: 'in_progress' })).toEqual([running]);
    expect(filterExams(all, { query: 'nobody', status: 'all' })).toEqual([]);
  });

  it('counts per status', () => {
    expect(examCounts(all)).toEqual({ all: 3, in_progress: 1, submitted: 1, time_up: 1 });
  });

  it('averages coverage over finished exams only', () => {
    const totals = examTotals(all);
    expect(totals).toMatchObject({ total: 3, finished: 2, inProgress: 1 });
    expect(totals.averageCoverage).toBeCloseTo(0.35);
    expect(examTotals([running]).averageCoverage).toBeNull();
    expect(examTotals([exam({ ended: true, coverage: { found: 0, total: 0 } })]).averageCoverage).toBeNull();
  });
});
