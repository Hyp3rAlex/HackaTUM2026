import type { RunRecord, SummaryView } from '@vip/shared';
import { describe, expect, it } from 'vitest';
import { HISTORY_KEY, HistoryStore, MAX_RECORDS, type PracticeRecord, addRecord, computeStats, mergeRuns, parseHistory, recommendNext } from './history';

function summary(overrides: Partial<SummaryView> = {}): SummaryView {
  return {
    sessionId: 's',
    caseTitle: 'Case',
    persona: 'The worrier',
    turns: 5,
    found: [],
    partiallyElicited: [],
    missedTopics: [],
    withheldTopics: [],
    coverage: { found: 5, total: 10 },
    communication: { acts: { open_question: 2, empathy: 1 }, jargonTerms: [], interruptions: 0 },
    emotion: { start: { trust: 0.5, anxiety: 0.5, openness: 0.5 }, end: { trust: 0.6, anxiety: 0.4, openness: 0.6 }, endLabel: 'neutral', timeline: [] },
    tips: [],
    ...overrides,
  };
}

function record(id: string, endedAt: string, overrides: Partial<SummaryView> = {}): PracticeRecord {
  return { version: 1, id, endedAt, caseId: 'c1', personaId: 'p1', patientName: 'Klaus Becker', summary: summary({ sessionId: id, ...overrides }), notes: [], symptoms: [], transcript: [] };
}

describe('practice history', () => {
  it('ignores missing, corrupt and wrongly shaped storage', () => {
    expect(parseHistory(null)).toEqual([]);
    expect(parseHistory('{not json')).toEqual([]);
    expect(parseHistory('{"a":1}')).toEqual([]);
    const good = record('a', '2026-11-28T10:00:00.000Z');
    expect(parseHistory(JSON.stringify([good, { version: 2 }, 'x']))).toEqual([good]);
  });

  it('keeps the newest first, replaces a repeated id and caps the size', () => {
    let records: PracticeRecord[] = [];
    records = addRecord(records, record('a', '2026-11-28T10:00:00.000Z'));
    records = addRecord(records, record('b', '2026-11-28T11:00:00.000Z'));
    records = addRecord(records, record('a', '2026-11-28T12:00:00.000Z'));
    expect(records.map((item) => item.id)).toEqual(['a', 'b']);
    for (let i = 0; i < MAX_RECORDS + 5; i += 1) records = addRecord(records, record(`n${i}`, `2026-11-29T00:${String(i).padStart(2, '0')}:00.000Z`));
    expect(records).toHaveLength(MAX_RECORDS);
    expect(records[0]?.id).toBe(`n${MAX_RECORDS + 4}`);
  });

  it('computes statistics only from stored sessions', () => {
    expect(computeStats([])).toMatchObject({ sessions: 0, averageCoverage: null, coverageTrend: null, acts: [], missedTopics: [] });
    const stats = computeStats([
      record('new', '2026-11-28T12:00:00.000Z', { coverage: { found: 8, total: 10 }, missedTopics: [{ category: 'allergy', topic: 'Allergies' }], withheldTopics: ['Family history'] }),
      record('old', '2026-11-28T10:00:00.000Z', {
        coverage: { found: 4, total: 10 },
        missedTopics: [{ category: 'allergy', topic: 'Allergies' }],
        partiallyElicited: [{ topic: 'Smoking', patientQuote: 'Now and then.' }],
        communication: { acts: { open_question: 1, jargon: 2 }, jargonTerms: ['angina'], interruptions: 2 },
      }),
    ]);
    expect(stats.sessions).toBe(2);
    expect(stats.averageCoverage).toBeCloseTo(0.6);
    expect(stats.coverageTrend).toBeCloseTo(0.4);
    expect(stats.acts[0]).toEqual({ act: 'open_question', count: 3 });
    expect(stats.missedTopics).toEqual([{ topic: 'Allergies', count: 2 }, { topic: 'Smoking', count: 1 }]);
    expect(stats.withheldTopics).toEqual([{ topic: 'Family history', count: 1 }]);
    expect(stats.interruptions).toBe(2);
    expect(stats.jargonTerms).toBe(1);
  });

  it('has no trend with a single session and no divide-by-zero on an empty case', () => {
    const stats = computeStats([record('a', '2026-11-28T10:00:00.000Z', { coverage: { found: 0, total: 0 } })]);
    expect(stats.averageCoverage).toBe(0);
    expect(stats.coverageTrend).toBeNull();
  });

  it('recommends a next step from the latest summary, most important reason first', () => {
    expect(recommendNext([])).toBeNull();
    const at = '2026-11-28T10:00:00.000Z';
    expect(recommendNext([record('a', at, { withheldTopics: ['Family history'], missedTopics: [{ category: 'allergy', topic: 'Allergies' }] })])?.title).toMatch(/trust/i);
    expect(recommendNext([record('a', at, { partiallyElicited: [{ topic: 'Smoking', patientQuote: 'Now and then.' }] })])?.detail).toContain('Smoking');
    const missed = recommendNext([record('a', at, { missedTopics: [{ category: 'allergy', topic: 'Allergies' }, { category: 'medication', topic: 'Medication' }] })]);
    expect(missed?.detail).toContain('Allergies');
    expect(missed?.detail).toContain('1 other topic');
    expect(recommendNext([record('a', at, { tips: [{ title: 'Ask open questions', detail: 'Start broad.', tone: 'improve' }] })])?.title).toBe('Ask open questions');
    expect(recommendNext([record('a', at)])?.title).toMatch(/other personality/i);
    expect(recommendNext([record('a', at)])?.basis).toContain('Klaus Becker');
  });
});

describe('server-backed history store', () => {
  function memoryStorage() {
    const data = new Map<string, string>();
    return {
      data,
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
      removeItem: (key: string) => void data.delete(key),
    };
  }
  const practiceRun = (id: string, endedAt: string): RunRecord => ({
    kind: 'practice',
    id,
    endedAt,
    caseId: 'c1',
    personaId: 'p1',
    patientName: 'Klaus Becker',
    notes: [{ id: 'n1', text: 'smokes', color: 'yellow', x: 1, y: 1 }],
    symptoms: [],
    summary: summary({ sessionId: id }),
    transcript: [{ role: 'student', text: 'Do you smoke?', interrupted: false }],
  });
  const examRun = (id: string): RunRecord => ({
    kind: 'exam',
    id,
    endedAt: '2026-11-28T09:00:00.000Z',
    caseId: 'c1',
    personaId: 'p1',
    patientName: 'Klaus Becker',
    persona: 'The worrier',
    notes: [],
    symptoms: [],
    receipt: { kind: 'exam_submitted', sessionId: id, candidate: 'A-1', submittedAt: '2026-11-28T09:00:00.000Z', timedOut: false, turns: 3 },
  });

  it('loads practice and exam runs from the server and caches them without the transcript', async () => {
    const storage = memoryStorage();
    const store = new HistoryStore(() => storage);
    expect(store.getSource()).toBe('local');
    await store.connect({ list: async () => ({ runs: [practiceRun('a', '2026-11-28T10:00:00.000Z'), examRun('e')] }), clear: async () => undefined });

    expect(store.getSource()).toBe('server');
    expect(store.getPractice().map((record) => record.id)).toEqual(['a']);
    expect(store.getPractice()[0]?.transcript).toHaveLength(1);
    expect(store.getPractice()[0]?.notes[0]?.text).toBe('smokes');
    expect(store.getExams().map((run) => run.id)).toEqual(['e']);

    const cached = storage.data.get(HISTORY_KEY) ?? '';
    expect(cached).toContain('"smokes"');
    expect(cached).not.toContain('Do you smoke?');
    // A second store on the same browser starts from the cache before the server answers.
    expect(new HistoryStore(() => storage).getPractice().map((record) => record.id)).toEqual(['a']);
  });

  it('keeps working from the local copy when the server cannot be reached', async () => {
    const storage = memoryStorage();
    const first = new HistoryStore(() => storage);
    first.add(record('local-1', '2026-11-28T08:00:00.000Z'));
    const offline = new HistoryStore(() => storage);
    await offline.connect({ list: async () => Promise.reject(new Error('down')), clear: async () => undefined });
    expect(offline.getSource()).toBe('offline');
    expect(offline.getPractice().map((item) => item.id)).toEqual(['local-1']);
  });

  it('prefers the server copy of a run and keeps local-only runs', () => {
    const merged = mergeRuns([record('a', '2026-11-28T10:00:00.000Z'), record('only-local', '2026-11-28T07:00:00.000Z')], [practiceRun('a', '2026-11-28T10:00:00.000Z'), examRun('e')]);
    expect(merged.practice.map((item) => item.id)).toEqual(['a', 'only-local']);
    expect(merged.practice[0]?.notes).toHaveLength(1);
    expect(merged.exams).toHaveLength(1);
  });

  it('clears practice runs locally and on the server, and notifies listeners', async () => {
    const storage = memoryStorage();
    let cleared = 0;
    const store = new HistoryStore(() => storage);
    await store.connect({ list: async () => ({ runs: [practiceRun('a', '2026-11-28T10:00:00.000Z'), examRun('e')] }), clear: async () => void (cleared += 1) });
    let notified = 0;
    store.subscribe(() => (notified += 1));
    await store.clear();
    expect(cleared).toBe(1);
    expect(store.getPractice()).toEqual([]);
    expect(store.getExams()).toHaveLength(1);
    expect(storage.data.has(HISTORY_KEY)).toBe(false);
    expect(notified).toBeGreaterThan(0);
  });
});
