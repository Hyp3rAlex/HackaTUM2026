import type { CaseSummaryView } from '@vip/shared';
import { useCatalog } from '../../app/useCatalog';
import { setupHref } from '../../app/useHashRoute';
import { EmptyState, Icon, SectionHeader, Skeleton, StatusBadge } from '../../ui';
import { CaseMonogram } from './CaseMonogram';

export function CaseLibraryScreen() {
  const { catalog, retry } = useCatalog();
  return (
    <div className="page page--wide case-lib" data-testid="case-library">
      <SectionHeader
        eyebrow="Clinical cases"
        title="Choose a patient to interview"
        description="Every case is a synthetic patient with a fixed history. The personality changes how readily they share it — the same patient can need a very different approach."
      />

      {catalog.status === 'loading' ? (
        <div className="card" data-testid="case-library-loading">
          <Skeleton lines={4} label="Loading cases…" />
        </div>
      ) : null}

      {catalog.status === 'error' ? (
        <section className="notice notice--error notice--block" role="alert" data-testid="case-library-error">
          <div>
            <h2>The simulation server cannot be reached</h2>
            <p>{catalog.message}</p>
          </div>
          <button type="button" className="btn btn--pill" onClick={retry}>
            Try again
          </button>
        </section>
      ) : null}

      {catalog.status === 'ready' && catalog.cases.length === 0 ? (
        <EmptyState icon="cases" title="No cases are available">
          The server did not list any cases. Ask your instructor, or try again later.
        </EmptyState>
      ) : null}

      {catalog.status === 'ready' && catalog.cases.length > 0 ? (
        <>
          <p className="case-count" data-testid="case-count">
            {groupCases(catalog.cases).length} {groupCases(catalog.cases).length === 1 ? 'case' : 'cases'} · {catalog.cases.length}{' '}
            {catalog.cases.length === 1 ? 'patient' : 'patients'}
          </p>
          <ul className="case-list">
            {groupCases(catalog.cases).map((group) => (
              <li key={group[0]?.caseId}>{group.length > 1 ? <CaseGroup items={group} /> : group[0] ? <CaseEntry item={group[0]} /> : null}</li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

const DIFFICULTY = {
  easy: { label: 'Easy', tone: 'success', rank: 0 },
  medium: { label: 'Medium', tone: 'brand', rank: 1 },
  hard: { label: 'Hard', tone: 'danger', rank: 2 },
} as const;

/** Patients who share one medical case form a group; the groups with several people come first. */
function groupCases(cases: readonly CaseSummaryView[]): CaseSummaryView[][] {
  const groups = new Map<string, CaseSummaryView[]>();
  for (const item of cases) {
    const key = item.historyId ?? item.caseId;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  const rank = (item: CaseSummaryView) => {
    const difficulty = item.personas[0]?.difficulty;
    return difficulty ? DIFFICULTY[difficulty].rank : 3;
  };
  // Single patients follow from easy to hard, as on the practice screen.
  return [...groups.values()]
    .map((group) => [...group].sort((a, b) => rank(a) - rank(b)))
    .sort((a, b) => b.length - a.length || rank(a[0] as CaseSummaryView) - rank(b[0] as CaseSummaryView));
}

/** One medical case played by several people: one card, one line per person. */
function CaseGroup({ items }: { items: CaseSummaryView[] }) {
  const first = items[0];
  if (!first) return null;
  const history = first.historyId ?? first.caseId;
  return (
    <article className="case-group" data-testid={`library-group-${history}`}>
      <header className="case-group-header">
        <div>
          <h2 className="case-entry-name">Same medical case, {items.length} personalities</h2>
          <p className="case-entry-setting">{first.setting}</p>
        </div>
        {items.some((item) => item.reviewStatus === 'draft') ? (
          <StatusBadge tone="warning" icon="info">
            Synthetic · pending medical review
          </StatusBadge>
        ) : null}
      </header>
      <ul className="case-group-people">
        {items.map((item) => {
          const persona = item.personas[0];
          const difficulty = persona?.difficulty ? DIFFICULTY[persona.difficulty] : null;
          return (
            <li key={item.caseId} className="case-person" data-testid={`library-case-${item.caseId}`}>
              <CaseMonogram caseId={history} name={item.patient.name} size="medium" />
              <div className="case-person-body">
                <h3 className="case-person-name">
                  {item.patient.name}, {item.patient.age}
                </h3>
                <p className="case-person-trait">{item.personas.map((entry) => entry.label).join(' · ')}</p>
              </div>
              {difficulty ? <StatusBadge tone={difficulty.tone}>{difficulty.label}</StatusBadge> : null}
              <div className="case-person-actions">
                <a className="btn btn--primary btn--pill btn--small" href={setupHref('practice', item.caseId)} aria-label={`Practise: ${item.patient.name}`}>
                  Practise
                  <Icon name="arrowRight" size={16} />
                </a>
                <a className="btn btn--pill btn--small" href={setupHref('exam', item.caseId)} aria-label={`Take as exam: ${item.patient.name}`}>
                  Take as exam
                </a>
              </div>
            </li>
          );
        })}
      </ul>
    </article>
  );
}

function CaseEntry({ item }: { item: CaseSummaryView }) {
  const { name, age } = item.patient;
  const count = item.personas.length;
  return (
    <article className="case-entry" data-testid={`library-case-${item.caseId}`}>
      <CaseMonogram caseId={item.caseId} name={name} size="large" />
      <div className="case-entry-body">
        <h2 className="case-entry-name">
          {name}, {age}
        </h2>
        <p className="case-entry-setting">{item.setting}</p>
        {item.reviewStatus === 'draft' ? (
          <StatusBadge tone="warning" icon="info">
            Synthetic · pending medical review
          </StatusBadge>
        ) : null}
        <div className="case-entry-personas">
          <span className="case-entry-label">
            <Icon name="users" size={16} />
            {count} {count === 1 ? 'personality' : 'personalities'}
          </span>
          <ul className="tag-list">
            {item.personas.map((persona) => (
              <li key={persona.id} className="tag">
                {persona.label}
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="case-entry-actions">
        <a className="btn btn--primary btn--pill" href={setupHref('practice', item.caseId)} aria-label={`Practise: ${name}`}>
          Practise
          <Icon name="arrowRight" size={16} />
        </a>
        <a className="btn btn--pill" href={setupHref('exam', item.caseId)} aria-label={`Take as exam: ${name}`}>
          Take as exam
        </a>
      </div>
    </article>
  );
}
