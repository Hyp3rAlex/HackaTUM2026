import { describe, expect, it } from 'vitest';
import { coveragePoints, describeTrend, formatDateTime, formatDuration, formatPercent, splitFirstSentence } from './format';
import type { PracticeRecord } from './history';

function record(id: string, endedAt: string, found: number, total: number): PracticeRecord {
  return {
    version: 1,
    id,
    endedAt,
    caseId: 'c1',
    personaId: 'p1',
    patientName: 'Test Patient',
    notes: [],
    symptoms: [],
    transcript: [],
    summary: {
      sessionId: id,
      caseTitle: 'Case',
      persona: 'Calm',
      turns: 4,
      found: [],
      partiallyElicited: [],
      missedTopics: [],
      withheldTopics: [],
      coverage: { found, total },
      communication: { acts: {}, jargonTerms: [], interruptions: 0 },
      emotion: { start: { trust: 0.5, anxiety: 0.5, openness: 0.5 }, end: { trust: 0.5, anxiety: 0.5, openness: 0.5 }, endLabel: 'neutral', timeline: [] },
      tips: [],
    },
  };
}

describe('progress formatting', () => {
  it('rounds ratios to whole percentages', () => {
    expect(formatPercent(0)).toBe('0%');
    expect(formatPercent(2 / 3)).toBe('67%');
    expect(formatPercent(1)).toBe('100%');
  });

  it('words exam durations without inventing precision', () => {
    expect(formatDuration(600)).toBe('10 minutes');
    expect(formatDuration(60)).toBe('1 minute');
    expect(formatDuration(450)).toBe('7 min 30 s');
    expect(formatDuration(45)).toBe('45 seconds');
  });

  it('describes a trend in points, with a direction that does not rely on colour', () => {
    expect(describeTrend(0.124)).toEqual({ direction: 'up', text: '12 points higher than your earlier average' });
    expect(describeTrend(-0.01)).toEqual({ direction: 'down', text: '1 point lower than your earlier average' });
    expect(describeTrend(0.004).direction).toBe('level');
  });

  it('leaves an unreadable timestamp as it is', () => {
    expect(formatDateTime('not a date')).toBe('not a date');
    expect(formatDateTime('2026-11-14T09:30:00.000Z')).toContain('Nov 2026');
  });

  it('lays out coverage points oldest first inside the frame', () => {
    const frame = { width: 200, height: 100, left: 20, right: 20, top: 10, bottom: 10 };
    const points = coveragePoints([record('new', '2026-11-20T10:00:00.000Z', 8, 8), record('old', '2026-11-10T10:00:00.000Z', 0, 8)], frame);
    expect(points.map((point) => point.id)).toEqual(['old', 'new']);
    expect(points[0]).toMatchObject({ x: 20, y: 90, label: '0%' });
    expect(points[1]).toMatchObject({ x: 180, y: 10, label: '100%' });
    expect(coveragePoints([record('only', '2026-11-10T10:00:00.000Z', 4, 8)], frame)[0]).toMatchObject({ x: 100, y: 50 });
  });
});

describe('splitFirstSentence', () => {
  it('separates the first sentence from the rest', () => {
    expect(splitFirstSentence('Expressive and anxious. Practise reassurance. And listening.')).toEqual(['Expressive and anxious.', 'Practise reassurance. And listening.']);
    expect(splitFirstSentence('One sentence only.')).toEqual(['One sentence only.', '']);
    expect(splitFirstSentence('')).toEqual(['', '']);
  });
});
