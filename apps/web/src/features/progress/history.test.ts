import type { SummaryView } from '@vip/shared';
import { describe, expect, it } from 'vitest';
import { MAX_RECORDS, type PracticeRecord, addRecord, computeStats, parseHistory, recommendNext } from './history';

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
  return { version: 1, id, endedAt, caseId: 'c1', personaId: 'p1', patientName: 'Klaus Becker', summary: summary({ sessionId: id, ...overrides }) };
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
