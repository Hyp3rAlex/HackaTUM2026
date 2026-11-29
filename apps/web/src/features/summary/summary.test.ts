import { describe, expect, it } from 'vitest';
import { categoryCoverage, rankActs } from './summary';

describe('summary helpers', () => {
  it('groups found facts and counts missed topics per category, in the given order', () => {
    const groups = categoryCoverage(
      {
        found: [
          { category: 'social_history', topic: 'Smoking', patientQuote: 'Twenty a day', viaTrust: false },
          { category: 'presenting_complaint', topic: 'Onset', patientQuote: 'Since Tuesday', viaTrust: false },
        ],
        missedTopics: [
          { category: 'social_history', topic: 'Alcohol' },
          { category: 'family_history', topic: 'Family history' },
        ],
      },
      ['presenting_complaint', 'allergy', 'social_history', 'family_history'],
    );
    expect(groups.map((group) => group.category)).toEqual(['presenting_complaint', 'social_history', 'family_history']);
    expect(groups[1]).toMatchObject({ missed: 1 });
    expect(groups[1]?.found).toHaveLength(1);
    expect(groups[2]).toMatchObject({ found: [], missed: 1 });
  });

  it('ranks behaviours by count and drops the ones that never happened', () => {
    expect(rankActs({ greeting: 1, empathy: 0, closed_question: 4, open_question: 1 })).toEqual([
      { act: 'closed_question', count: 4 },
      { act: 'greeting', count: 1 },
      { act: 'open_question', count: 1 },
    ]);
    expect(rankActs({})).toEqual([]);
  });
});
