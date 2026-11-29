import type { ExamListItem } from '@vip/shared';

export type ExamStatus = 'in_progress' | 'submitted' | 'time_up';
export type ExamStatusFilter = 'all' | ExamStatus;

export const EXAM_FILTERS: readonly ExamStatusFilter[] = ['all', 'in_progress', 'submitted', 'time_up'];
export const EXAM_FILTER_LABELS: Record<ExamStatusFilter, string> = { all: 'All', in_progress: 'In progress', submitted: 'Submitted', time_up: 'Time up' };

export function examStatus(item: Pick<ExamListItem, 'ended' | 'timedOut'>): ExamStatus {
  if (!item.ended) return 'in_progress';
  return item.timedOut ? 'time_up' : 'submitted';
}

/** Whole seconds left on the clock, never negative. */
export function secondsLeft(item: Pick<ExamListItem, 'endsAt'>, now: number): number {
  const left = Math.round((Date.parse(item.endsAt) - now) / 1000);
  return Number.isFinite(left) ? Math.max(0, left) : 0;
}

export const formatClock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/** The wording the status badge shows: `Submitted`, `Time up` or `In progress · m:ss left`. */
export function examStatusLabel(item: Pick<ExamListItem, 'ended' | 'timedOut' | 'endsAt'>, now: number): string {
  const status = examStatus(item);
  if (status === 'submitted') return 'Submitted';
  if (status === 'time_up') return 'Time up';
  return `In progress · ${formatClock(secondsLeft(item, now))} left`;
}

export function filterExams(exams: readonly ExamListItem[], filter: { query: string; status: ExamStatusFilter }): ExamListItem[] {
  const needle = filter.query.trim().toLowerCase();
  return exams.filter(
    (item) => (filter.status === 'all' || examStatus(item) === filter.status) && (needle === '' || item.candidate.toLowerCase().includes(needle)),
  );
}

export function examCounts(exams: readonly ExamListItem[]): Record<ExamStatusFilter, number> {
  const counts: Record<ExamStatusFilter, number> = { all: exams.length, in_progress: 0, submitted: 0, time_up: 0 };
  for (const item of exams) counts[examStatus(item)] += 1;
  return counts;
}

export interface ExamTotals {
  total: number;
  /** Ended by the candidate or by the clock. */
  finished: number;
  inProgress: number;
  /** Mean share of key facts found over finished exams, 0..1. Null when none has finished. */
  averageCoverage: number | null;
}

export function examTotals(exams: readonly ExamListItem[]): ExamTotals {
  const finished = exams.filter((item) => item.ended);
  const ratios = finished.filter((item) => item.coverage.total > 0).map((item) => item.coverage.found / item.coverage.total);
  return {
    total: exams.length,
    finished: finished.length,
    inProgress: exams.length - finished.length,
    averageCoverage: ratios.length > 0 ? ratios.reduce((sum, ratio) => sum + ratio, 0) / ratios.length : null,
  };
}
