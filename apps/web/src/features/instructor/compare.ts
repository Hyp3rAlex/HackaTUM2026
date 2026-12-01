import type { InstructorRunItem, PracticeRun } from '@vip/shared';

/** Practice runs only: an exam is stored for the candidate as a receipt, without the details compared here. */
export function comparable(runs: readonly InstructorRunItem[]): InstructorRunItem[] {
  return runs.filter((run) => run.kind === 'practice' && run.caseId !== '' && run.personaId !== '');
}

/** The medical case of a run: patients who share a history are one case, whatever file they are in. */
const historyOf = (run: InstructorRunItem): string => run.historyId || run.caseId;

const isPair = (a: InstructorRunItem, b: InstructorRunItem): boolean => historyOf(a) === historyOf(b) && a.personaId !== b.personaId;

/**
 * The pair shown by default: the newest run, and the newest run of the SAME medical case with a
 * DIFFERENT personality. Null when no such pair exists yet. `runs` is newest first.
 */
export function defaultPair(runs: readonly InstructorRunItem[]): [InstructorRunItem, InstructorRunItem] | null {
  const candidates = comparable(runs);
  for (const first of candidates) {
    const second = candidates.find((run) => isPair(first, run));
    if (second) return [first, second];
  }
  return null;
}

/** Runs that can sit next to `run`: same medical case, another personality. */
export function partnersOf(run: InstructorRunItem, runs: readonly InstructorRunItem[]): InstructorRunItem[] {
  return comparable(runs).filter((other) => isPair(run, other));
}

export interface ActRow {
  act: string;
  a: number;
  b: number;
}

/** Communication behaviours of both consultations in one table, most frequent first. */
export function actRows(a: PracticeRun, b: PracticeRun): ActRow[] {
  const keys = new Set([...Object.keys(a.summary.communication.acts), ...Object.keys(b.summary.communication.acts)]);
  return [...keys]
    .map((act) => ({ act, a: a.summary.communication.acts[act] ?? 0, b: b.summary.communication.acts[act] ?? 0 }))
    .filter((row) => row.a > 0 || row.b > 0)
    .sort((x, y) => y.a + y.b - (x.a + x.b) || x.act.localeCompare(y.act));
}

/** The turn in which a topic was first heard, 1-based, from the stored transcript; null if never. */
export function turnOfQuote(run: PracticeRun, quote: string): number | null {
  const needle = quote.trim().toLowerCase().slice(0, 24);
  if (!needle) return null;
  let turn = 0;
  for (const line of run.transcript) {
    if (line.role === 'student') turn += 1;
    else if (line.text.toLowerCase().includes(needle)) return turn;
  }
  return null;
}
