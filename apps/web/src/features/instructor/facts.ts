import type { FactCategory, FactStatus, InstructorFactView } from '@vip/shared';
import { fixed2 } from './format';

export type StatusFilter = 'all' | FactStatus;

export const STATUS_FILTERS: readonly StatusFilter[] = ['all', 'hidden', 'locked', 'hinted', 'disclosed', 'not_disclosable'];

export interface FactFilter {
  query: string;
  status: StatusFilter;
}

export const NO_FILTER: FactFilter = { query: '', status: 'all' };

export const isFiltering = (filter: FactFilter): boolean => filter.status !== 'all' || filter.query.trim() !== '';

/** Case-insensitive match on the statement or the fact id, combined with the status filter. */
export function filterFacts(facts: readonly InstructorFactView[], filter: FactFilter): InstructorFactView[] {
  const needle = filter.query.trim().toLowerCase();
  return facts.filter(
    (fact) =>
      (filter.status === 'all' || fact.status === filter.status) &&
      (needle === '' || fact.statement.toLowerCase().includes(needle) || fact.factId.toLowerCase().includes(needle)),
  );
}

/** How many facts each status-filter option would show (ignores the search text). */
export function statusCounts(facts: readonly InstructorFactView[]): Record<StatusFilter, number> {
  const counts: Record<StatusFilter, number> = { all: facts.length, hidden: 0, locked: 0, hinted: 0, disclosed: 0, not_disclosable: 0 };
  for (const fact of facts) counts[fact.status] += 1;
  return counts;
}

export interface Coverage {
  disclosed: number;
  /** Facts the patient could reveal in this consultation: everything except `not_disclosable`. */
  disclosable: number;
  hinted: number;
  locked: number;
  hidden: number;
  notDisclosable: number;
}

export function factCoverage(facts: readonly InstructorFactView[]): Coverage {
  const counts = statusCounts(facts);
  return {
    disclosed: counts.disclosed,
    disclosable: facts.length - counts.not_disclosable,
    hinted: counts.hinted,
    locked: counts.locked,
    hidden: counts.hidden,
    notDisclosable: counts.not_disclosable,
  };
}

export interface FactGroup {
  category: FactCategory;
  /** Facts of this category that pass the current filter. */
  facts: InstructorFactView[];
  /** Progress of the whole category, independent of the filter. */
  disclosed: number;
  disclosable: number;
}

/** Groups in the given category order. A category appears when at least one of its facts passes the filter. */
export function groupFacts(all: readonly InstructorFactView[], shown: readonly InstructorFactView[], order: readonly FactCategory[]): FactGroup[] {
  const groups: FactGroup[] = [];
  for (const category of order) {
    const facts = shown.filter((fact) => fact.category === category);
    if (facts.length === 0) continue;
    const whole = all.filter((fact) => fact.category === category);
    groups.push({
      category,
      facts,
      disclosed: whole.filter((fact) => fact.status === 'disclosed').length,
      disclosable: whole.filter((fact) => fact.status !== 'not_disclosable').length,
    });
  }
  return groups;
}

/** Plain-language reason a fact has not been (fully) shared. Null once it is disclosed. */
export function withheldReason(fact: InstructorFactView, trust: number): string | null {
  switch (fact.status) {
    case 'locked':
      return fact.minTrust == null ? `Needs more trust — currently ${fixed2(trust)}` : `Needs trust ≥ ${fixed2(fact.minTrust)} — currently ${fixed2(trust)}`;
    case 'hidden':
      return 'Not asked yet';
    case 'hinted':
      return 'Only a vague first answer was heard';
    case 'not_disclosable':
      return 'Not known to the patient or dated after the consultation';
    case 'disclosed':
      return null;
  }
}

export function factIndex(facts: readonly InstructorFactView[]): Map<string, InstructorFactView> {
  return new Map(facts.map((fact) => [fact.factId, fact]));
}
