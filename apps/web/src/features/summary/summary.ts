import type { FactCategory, SummaryView } from '@vip/shared';
import { CATEGORY_ORDER } from '../../app/labels';

export interface CategoryCoverage {
  category: FactCategory;
  found: SummaryView['found'];
  /** Topics of this category the student did not reach (labels only; the answers are not in the summary). */
  missed: number;
}

/** Categories in history-taking order that have at least one found fact or one missed topic. */
export function categoryCoverage(summary: Pick<SummaryView, 'found' | 'missedTopics'>, order: readonly FactCategory[] = CATEGORY_ORDER): CategoryCoverage[] {
  return order
    .map((category) => ({
      category,
      found: summary.found.filter((item) => item.category === category),
      missed: summary.missedTopics.filter((item) => item.category === category).length,
    }))
    .filter((group) => group.found.length > 0 || group.missed > 0);
}

/** Behaviours that occurred, most frequent first; ties keep the order the server sent. */
export function rankActs(acts: Record<string, number>): { act: string; count: number }[] {
  return Object.entries(acts)
    .filter(([, count]) => count > 0)
    .map(([act, count]) => ({ act, count }))
    .sort((a, b) => b.count - a.count);
}
