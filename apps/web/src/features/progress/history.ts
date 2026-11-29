import { DocumentedSymptom, ExamRun, type RunRecord, StickyNote, SummaryView, TranscriptLine } from '@vip/shared';
import { useSyncExternalStore } from 'react';
import { z } from 'zod';

/**
 * Run history. The server keeps finished practice and exam runs per anonymous learner id, so they
 * survive reloads, a cleared tab and a server restart. This module mirrors them for the screens and
 * keeps a small copy in localStorage so the workspace still shows something when the server is
 * unreachable.
 *
 * Practice runs: the summary the student was shown, their notes and documented symptoms, and the transcript.
 * Exam runs: the receipt only. Results never reach the student's browser.
 * The local copy leaves the transcript out; it is read from the server.
 */

export const PracticeRecord = z.object({
  version: z.literal(1),
  /** Session id; also the id of the record. */
  id: z.string(),
  endedAt: z.string(),
  caseId: z.string(),
  personaId: z.string(),
  patientName: z.string(),
  summary: SummaryView,
  notes: z.array(StickyNote).default([]),
  symptoms: z.array(DocumentedSymptom).default([]),
  transcript: z.array(TranscriptLine).default([]),
});
export type PracticeRecord = z.infer<typeof PracticeRecord>;

export const HISTORY_KEY = 'sentia.practice-history.v1';
export const EXAMS_KEY = 'sentia.exam-history.v1';
export const MAX_RECORDS = 30;

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Newest first. Anything unreadable or of an older shape is dropped rather than trusted. */
export function parseHistory(raw: string | null): PracticeRecord[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((item) => {
      const result = PracticeRecord.safeParse(item);
      return result.success ? [result.data] : [];
    });
  } catch {
    return [];
  }
}

export function addRecord(records: readonly PracticeRecord[], record: PracticeRecord): PracticeRecord[] {
  return [record, ...records.filter((item) => item.id !== record.id)]
    .sort((a, b) => b.endedAt.localeCompare(a.endedAt))
    .slice(0, MAX_RECORDS);
}

// ---- aggregates (pure; every number comes from stored summaries) --------------------------------

export const coverageRatio = (record: PracticeRecord): number => {
  const { found, total } = record.summary.coverage;
  return total > 0 ? found / total : 0;
};

export interface ProgressStats {
  sessions: number;
  /** Mean share of key facts found, 0..1. Null without sessions. */
  averageCoverage: number | null;
  /** Coverage of the latest session minus the mean of the earlier ones. Null with fewer than two. */
  coverageTrend: number | null;
  /** Communication behaviours summed over all sessions, most frequent first. */
  acts: { act: string; count: number }[];
  /** Topics missed or left half-answered, most frequent first. */
  missedTopics: { topic: string; count: number }[];
  /** Topics the patient withheld because trust was too low, most frequent first. */
  withheldTopics: { topic: string; count: number }[];
  interruptions: number;
  jargonTerms: number;
}

function tally(values: readonly string[]): { key: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

export function computeStats(records: readonly PracticeRecord[]): ProgressStats {
  const ratios = records.map(coverageRatio);
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const acts = new Map<string, number>();
  for (const record of records) {
    for (const [act, count] of Object.entries(record.summary.communication.acts)) acts.set(act, (acts.get(act) ?? 0) + count);
  }
  const [latest, ...earlier] = ratios;
  return {
    sessions: records.length,
    averageCoverage: ratios.length > 0 ? mean(ratios) : null,
    coverageTrend: latest !== undefined && earlier.length > 0 ? latest - mean(earlier) : null,
    acts: [...acts].map(([act, count]) => ({ act, count })).filter((item) => item.count > 0).sort((a, b) => b.count - a.count),
    missedTopics: tally(records.flatMap((record) => [...record.summary.missedTopics.map((item) => item.topic), ...record.summary.partiallyElicited.map((item) => item.topic)])).map(({ key, count }) => ({ topic: key, count })),
    withheldTopics: tally(records.flatMap((record) => record.summary.withheldTopics)).map(({ key, count }) => ({ topic: key, count })),
    interruptions: records.reduce((sum, record) => sum + record.summary.communication.interruptions, 0),
    jargonTerms: records.reduce((sum, record) => sum + record.summary.communication.jargonTerms.length, 0),
  };
}

export interface Recommendation {
  title: string;
  detail: string;
  /** What the suggestion is based on, so the student can see it is not invented. */
  basis: string;
}

/**
 * One next step, derived only from stored summaries. Order of priority: trust that was not earned,
 * vague answers not followed up, topics never raised, then the engine's own top coaching tip.
 * Returns null when there is nothing to base a suggestion on.
 */
export function recommendNext(records: readonly PracticeRecord[]): Recommendation | null {
  const latest = records[0];
  if (!latest) return null;
  const { summary } = latest;
  const basis = `Based on your consultation with ${latest.patientName}`;
  const withheld = summary.withheldTopics[0];
  if (withheld) {
    return {
      title: 'Build trust before the sensitive questions',
      detail: `The patient held back on “${withheld}”. Acknowledge what they tell you and explain why you are asking, then return to it.`,
      basis,
    };
  }
  const partial = summary.partiallyElicited[0];
  if (partial) {
    return {
      title: 'Follow up on vague answers',
      detail: `You got a first, vague answer on “${partial.topic}” and moved on. Ask once more for specifics.`,
      basis,
    };
  }
  const missed = summary.missedTopics[0];
  if (missed) {
    const more = summary.missedTopics.length - 1;
    return {
      title: 'Cover the whole history',
      detail: `You did not get to “${missed.topic}”${more > 0 ? ` and ${more} other ${more === 1 ? 'topic' : 'topics'}` : ''}. Try a structured run through the history next time.`,
      basis,
    };
  }
  const tip = summary.tips.find((item) => item.tone === 'improve');
  if (tip) return { title: tip.title, detail: tip.detail, basis };
  return {
    title: 'Try the other personality',
    detail: 'You covered this case fully. The same patient with a different personality needs a different approach.',
    basis,
  };
}

// ---- browser store ------------------------------------------------------------------------------

function storage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null; // blocked by privacy settings
  }
}

export type HistorySource = 'local' | 'server' | 'offline';

/** The two server calls the store needs; injected so the store can be tested without a network. */
export interface HistoryRemote {
  list(): Promise<{ runs: RunRecord[] }>;
  clear(): Promise<void>;
}

export function toPracticeRecord(run: Extract<RunRecord, { kind: 'practice' }>): PracticeRecord {
  const { kind: _kind, ...rest } = run;
  return { version: 1, ...rest };
}

function parseExams(raw: string | null): ExamRun[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.flatMap((item) => { const result = ExamRun.safeParse(item); return result.success ? [result.data] : []; }) : [];
  } catch {
    return [];
  }
}

/**
 * Merge what the server has with what this browser still holds. The server wins for runs it knows;
 * local-only practice runs (made while the server was unreachable) are kept.
 */
export function mergeRuns(local: readonly PracticeRecord[], server: readonly RunRecord[]): { practice: PracticeRecord[]; exams: ExamRun[] } {
  const fromServer = server.flatMap((run) => (run.kind === 'practice' ? [toPracticeRecord(run)] : []));
  const known = new Set(fromServer.map((record) => record.id));
  const practice = [...fromServer, ...local.filter((record) => !known.has(record.id))]
    .sort((a, b) => b.endedAt.localeCompare(a.endedAt))
    .slice(0, MAX_RECORDS);
  const exams = server.flatMap((run) => (run.kind === 'exam' ? [run] : [])).sort((a, b) => b.endedAt.localeCompare(a.endedAt));
  return { practice, exams };
}

interface Snapshot {
  practice: PracticeRecord[];
  exams: ExamRun[];
  source: HistorySource;
}

/** History for the screens: synced with the server, cached locally, and usable without either. */
export class HistoryStore {
  private snapshot: Snapshot;
  private listeners = new Set<() => void>();
  private remote: HistoryRemote | null = null;
  private syncing: Promise<void> | null = null;

  constructor(private readonly store: () => StorageLike | null = storage) {
    this.snapshot = {
      practice: parseHistory(this.read(HISTORY_KEY)),
      exams: parseExams(this.read(EXAMS_KEY)),
      source: 'local',
    };
  }

  /** Give the store its server and load the history from it. */
  connect(remote: HistoryRemote): Promise<void> {
    this.remote = remote;
    return this.sync();
  }

  /** Fetch from the server. Concurrent calls share one request; failure keeps the local copy. */
  sync(): Promise<void> {
    if (!this.remote) return Promise.resolve();
    this.syncing ??= this.remote
      .list()
      .then(({ runs }) => {
        this.set({ ...mergeRuns(this.snapshot.practice, runs), source: 'server' });
      })
      .catch(() => {
        this.set({ ...this.snapshot, source: 'offline' });
      })
      .finally(() => {
        this.syncing = null;
      });
    return this.syncing;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getPractice = (): PracticeRecord[] => this.snapshot.practice;
  getExams = (): ExamRun[] => this.snapshot.exams;
  getSource = (): HistorySource => this.snapshot.source;
  /** Kept for callers that only know the practice list. */
  getSnapshot = (): PracticeRecord[] => this.snapshot.practice;

  /** Show a run at once; the server already has it and the next sync confirms it. */
  add(record: PracticeRecord): void {
    this.set({ ...this.snapshot, practice: addRecord(this.snapshot.practice, record) });
  }

  addExam(run: ExamRun): void {
    this.set({ ...this.snapshot, exams: [run, ...this.snapshot.exams.filter((item) => item.id !== run.id)] });
  }

  /** Removes the practice history here and on the server. Exam records stay with the instructor. */
  async clear(): Promise<void> {
    this.set({ ...this.snapshot, practice: [] });
    try {
      await this.remote?.clear();
    } catch {
      this.set({ ...this.snapshot, source: 'offline' });
    }
  }

  private set(next: Snapshot): void {
    this.snapshot = next;
    // The local copy is a fallback, so it stays small: no transcripts.
    this.write(HISTORY_KEY, next.practice.length > 0 ? JSON.stringify(next.practice.map((record) => ({ ...record, transcript: [] }))) : null);
    this.write(EXAMS_KEY, next.exams.length > 0 ? JSON.stringify(next.exams) : null);
    for (const listener of this.listeners) listener();
  }

  private read(key: string): string | null {
    try {
      return this.store()?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }

  private write(key: string, value: string | null): void {
    try {
      if (value === null) this.store()?.removeItem(key);
      else this.store()?.setItem(key, value);
    } catch {
      /* quota or blocked: the history stays in memory for this visit */
    }
  }
}

export const practiceHistory = new HistoryStore();

export function usePracticeHistory(): PracticeRecord[] {
  return useSyncExternalStore(practiceHistory.subscribe, practiceHistory.getPractice);
}

export function useExamRuns(): ExamRun[] {
  return useSyncExternalStore(practiceHistory.subscribe, practiceHistory.getExams);
}

export function useHistorySource(): HistorySource {
  return useSyncExternalStore(practiceHistory.subscribe, practiceHistory.getSource);
}
