import { SummaryView } from '@vip/shared';
import { useSyncExternalStore } from 'react';
import { z } from 'zod';

/**
 * Practice history, kept in this browser only (localStorage). No account, no server copy.
 *
 * Stored: the summary the student has already been shown, plus which case and personality it was.
 * Never stored: exam sessions, candidate identifiers, the raw transcript.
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
});
export type PracticeRecord = z.infer<typeof PracticeRecord>;

export const HISTORY_KEY = 'sentia.practice-history.v1';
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

/** History that still works for the current visit when storage is unavailable. */
class HistoryStore {
  private records: PracticeRecord[];
  private listeners = new Set<() => void>();
  private readonly onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== HISTORY_KEY) return;
    this.records = parseHistory(storage()?.getItem(HISTORY_KEY) ?? null);
    this.emit();
  };

  constructor() {
    this.records = parseHistory(storage()?.getItem(HISTORY_KEY) ?? null);
  }

  subscribe = (listener: () => void): (() => void) => {
    if (this.listeners.size === 0 && typeof window !== 'undefined') window.addEventListener('storage', this.onStorage);
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0 && typeof window !== 'undefined') window.removeEventListener('storage', this.onStorage);
    };
  };

  getSnapshot = (): PracticeRecord[] => this.records;

  add(record: PracticeRecord): void {
    this.records = addRecord(this.records, record);
    this.persist();
  }

  clear(): void {
    this.records = [];
    try {
      storage()?.removeItem(HISTORY_KEY);
    } catch {
      /* nothing to remove */
    }
    this.emit();
  }

  private persist(): void {
    try {
      storage()?.setItem(HISTORY_KEY, JSON.stringify(this.records));
    } catch {
      /* quota or blocked: the history stays in memory for this visit */
    }
    this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }
}

export const practiceHistory = new HistoryStore();

export function usePracticeHistory(): PracticeRecord[] {
  return useSyncExternalStore(practiceHistory.subscribe, practiceHistory.getSnapshot);
}
