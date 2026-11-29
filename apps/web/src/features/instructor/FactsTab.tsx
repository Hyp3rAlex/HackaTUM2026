import type { InstructorFactView } from '@vip/shared';
import { CATEGORY_LABELS, CATEGORY_ORDER, humanise } from '../../app/labels';
import { Accordion, EmptyState, Icon, ProgressBar, StatusBadge } from '../../ui';
import { type FactFilter, NO_FILTER, STATUS_FILTERS, type StatusFilter, filterFacts, groupFacts, isFiltering, statusCounts, withheldReason } from './facts';
import { STATUS_META, fixed2 } from './format';

const FILTER_LABEL = (status: StatusFilter): string => (status === 'all' ? 'All' : STATUS_META[status].label);

interface Props {
  facts: readonly InstructorFactView[];
  /** Current trust, for the "needs trust ≥ x — currently y" explanation. */
  trust: number;
  filter: FactFilter;
  onFilter: (filter: FactFilter) => void;
}

export function FactsTab({ facts, trust, filter, onFilter }: Props) {
  const counts = statusCounts(facts);
  const shown = filterFacts(facts, filter);
  const groups = groupFacts(facts, shown, CATEGORY_ORDER);

  return (
    <div className="ins-facts">
      <div className="ins-toolbar">
        <label className="ins-search">
          <span className="visually-hidden">Search facts by statement or id</span>
          <Icon name="search" size={16} />
          <input
            type="search"
            value={filter.query}
            placeholder="Search statement or fact id"
            data-testid="fact-search"
            onChange={(event) => onFilter({ ...filter, query: event.target.value })}
          />
        </label>
        <div className="ins-filter" role="group" aria-label="Filter by status">
          {STATUS_FILTERS.map((status) => (
            <button
              key={status}
              type="button"
              className={`ins-filter-option${filter.status === status ? ' ins-filter-option--on' : ''}`}
              aria-pressed={filter.status === status}
              data-testid={`fact-filter-${status}`}
              onClick={() => onFilter({ ...filter, status })}
            >
              {FILTER_LABEL(status)}
              <span className="ins-filter-count">{counts[status]}</span>
            </button>
          ))}
        </div>
      </div>

      <p className="muted" role="status">
        {isFiltering(filter) ? `Showing ${shown.length} of ${facts.length} facts.` : `${facts.length} facts in this case, grouped by part of the history.`}
      </p>

      <h2 className="visually-hidden">Clinical facts by category</h2>
      <div data-testid="fact-table" className="ins-fact-groups">
        {groups.length === 0 ? (
          <EmptyState
            icon="search"
            title="No fact matches"
            action={
              <button type="button" className="btn" onClick={() => onFilter(NO_FILTER)}>
                Clear search and filter
              </button>
            }
          >
            Try another word, or a different status.
          </EmptyState>
        ) : (
          groups.map((group) => (
            <Accordion
              key={group.category}
              defaultOpen
              title={CATEGORY_LABELS[group.category]}
              data-testid={`fact-group-${group.category}`}
              meta={
                <span className="ins-group-meta">
                  <span className="ins-group-count">
                    {group.disclosed} of {group.disclosable} disclosed
                  </span>
                  <span className="ins-group-bar">
                    <ProgressBar value={group.disclosed} max={group.disclosable} label={`${CATEGORY_LABELS[group.category]}: disclosed facts`} tone="success" />
                  </span>
                </span>
              }
            >
              <ul className="ins-fact-list">
                {group.facts.map((fact) => (
                  <FactRow key={fact.factId} fact={fact} trust={trust} />
                ))}
              </ul>
            </Accordion>
          ))
        )}
      </div>
    </div>
  );
}

function FactRow({ fact, trust }: { fact: InstructorFactView; trust: number }) {
  const meta = STATUS_META[fact.status];
  const reason = withheldReason(fact, trust);
  return (
    <li className="ins-fact" data-testid={`fact-row-${fact.factId}`} data-status={fact.status}>
      <div className="ins-fact-main">
        <p className="ins-fact-statement">{fact.statement}</p>
        <p className="ins-fact-sub">
          <code>{fact.factId}</code>
          <span>{fact.mode ? humanise(fact.mode) : 'No disclosure rule'}</span>
          {fact.minTrust != null ? <span>min. trust {fixed2(fact.minTrust)}</span> : null}
        </p>
      </div>
      <div className="ins-fact-state">
        <StatusBadge tone={meta.tone} icon={meta.icon}>
          {meta.label}
        </StatusBadge>
        {fact.disclosedAtSeq != null ? <span className="ins-fact-reason">Shared in turn {fact.disclosedAtSeq}</span> : null}
        {reason ? <span className="ins-fact-reason">{reason}</span> : null}
      </div>
    </li>
  );
}
