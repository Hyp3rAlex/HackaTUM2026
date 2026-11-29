import type { InstructorFactView } from '@vip/shared';
import { describe, expect, it } from 'vitest';
import { NO_FILTER, factCoverage, filterFacts, groupFacts, isFiltering, statusCounts, withheldReason } from './facts';

const fact = (over: Partial<InstructorFactView> & Pick<InstructorFactView, 'factId'>): InstructorFactView => ({
  category: 'presenting_complaint',
  statement: 'Central chest tightness',
  mode: 'on_question',
  minTrust: null,
  status: 'hidden',
  disclosedAtSeq: null,
  ...over,
});

const facts: InstructorFactView[] = [
  fact({ factId: 'pc_tightness', status: 'disclosed', disclosedAtSeq: 3 }),
  fact({ factId: 'pc_onset', statement: 'Started last Tuesday' }),
  fact({ factId: 'sh_smoking', category: 'social_history', statement: 'Smokes 20 cigarettes a day', status: 'hinted' }),
  fact({ factId: 'fh_father_mi', category: 'family_history', statement: 'Father died of MI', mode: 'needs_trust', minTrust: 0.6, status: 'locked' }),
  fact({ factId: 'lab_cholesterol', category: 'past_history', statement: 'LDL elevated', mode: null, status: 'not_disclosable' }),
];

describe('fact filtering', () => {
  it('returns everything without a filter', () => {
    expect(filterFacts(facts, NO_FILTER)).toHaveLength(5);
    expect(isFiltering(NO_FILTER)).toBe(false);
    expect(isFiltering({ query: '  ', status: 'all' })).toBe(false);
    expect(isFiltering({ query: 'x', status: 'all' })).toBe(true);
  });

  it('matches the statement or the id, ignoring case', () => {
    expect(filterFacts(facts, { query: 'TUESDAY', status: 'all' }).map((item) => item.factId)).toEqual(['pc_onset']);
    expect(filterFacts(facts, { query: 'fh_', status: 'all' }).map((item) => item.factId)).toEqual(['fh_father_mi']);
  });

  it('combines search and status', () => {
    expect(filterFacts(facts, { query: 'pc_', status: 'disclosed' }).map((item) => item.factId)).toEqual(['pc_tightness']);
    expect(filterFacts(facts, { query: 'pc_', status: 'locked' })).toEqual([]);
  });

  it('counts per status and summarises coverage', () => {
    expect(statusCounts(facts)).toEqual({ all: 5, hidden: 1, locked: 1, hinted: 1, disclosed: 1, not_disclosable: 1 });
    expect(factCoverage(facts)).toEqual({ disclosed: 1, disclosable: 4, hinted: 1, locked: 1, hidden: 1, notDisclosable: 1 });
  });

  it('groups in category order and keeps whole-category progress under a filter', () => {
    const order = ['presenting_complaint', 'past_history', 'social_history', 'family_history'] as const;
    expect(groupFacts(facts, facts, order).map((group) => group.category)).toEqual([...order]);
    const filtered = groupFacts(facts, filterFacts(facts, { query: '', status: 'hidden' }), order);
    expect(filtered).toHaveLength(1);
    expect(filtered[0]).toMatchObject({ category: 'presenting_complaint', disclosed: 1, disclosable: 2 });
    expect(filtered[0]?.facts.map((item) => item.factId)).toEqual(['pc_onset']);
    expect(groupFacts(facts, facts, order)[1]).toMatchObject({ disclosed: 0, disclosable: 0 });
  });

  it('explains why a fact is withheld', () => {
    const reason = (id: string) => withheldReason(facts.find((item) => item.factId === id)!, 0.35);
    expect(reason('fh_father_mi')).toBe('Needs trust ≥ 0.60 — currently 0.35');
    expect(reason('pc_onset')).toBe('Not asked yet');
    expect(reason('sh_smoking')).toBe('Only a vague first answer was heard');
    expect(reason('lab_cholesterol')).toBe('Not known to the patient or dated after the consultation');
    expect(reason('pc_tightness')).toBeNull();
  });
});
