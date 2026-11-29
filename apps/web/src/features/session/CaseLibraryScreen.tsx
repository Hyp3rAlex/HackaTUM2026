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
          <p className="case-count">
            {catalog.cases.length} {catalog.cases.length === 1 ? 'case' : 'cases'} available
          </p>
          <ul className="case-list">
            {catalog.cases.map((item) => (
              <li key={item.caseId}>
                <CaseEntry item={item} />
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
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
