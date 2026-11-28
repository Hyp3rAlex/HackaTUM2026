import type { ReactNode } from 'react';
import { type Catalog, useCatalog } from '../../app/useCatalog';
import { setupHref } from '../../app/useHashRoute';
import { BRAND, EmptyState, Icon, type IconName, SectionHeader, Skeleton } from '../../ui';
import { NextStep } from '../progress/NextStep';
import { SessionList } from '../progress/SessionList';
import { describeTrend, formatDuration, formatPercent } from '../progress/format';
import { type PracticeRecord, computeStats, usePracticeHistory } from '../progress/history';
import { CaseMonogram } from '../session/CaseMonogram';

const RECENT = 4;

export function DashboardScreen() {
  const { catalog, retry } = useCatalog();
  const history = usePracticeHistory();
  const examSeconds = catalog.status === 'ready' ? catalog.health?.exam?.durationSec : undefined;

  return (
    <div className="page page--wide dash" data-testid="dashboard">
      <section className="dash-hero">
        <HeroArtwork />
        <SectionHeader
          eyebrow={BRAND.tagline}
          title={BRAND.promise}
          description="Interview a simulated patient by voice or text. What they tell you depends on what you ask — and on how you ask it."
          actions={
            <>
              <a className="btn btn--primary btn--large btn--pill" href={setupHref('practice')} data-testid="dashboard-start">
                Start consultation
                <Icon name="arrowRight" size={18} />
              </a>
              <a className="stu-action" href="#/cases">
                Browse clinical cases
              </a>
            </>
          }
        />
      </section>

      <div className="dash-grid">
        <div className="dash-main">
          <section aria-labelledby="dash-modes-title">
            <h2 id="dash-modes-title" className="stu-heading">
              Two ways to work
            </h2>
            <div className="dash-modes">
              <ModeEntry
                icon="practice"
                title="Practice"
                lead="Learn at your own pace, with feedback right after."
                points={['The patient’s mood is visible while you talk.', 'A summary shows what you found, what you missed and how you communicated.', 'Kept in your history, and downloadable as PDF or CSV.']}
                href={setupHref('practice')}
                action="Prepare a practice consultation"
              />
              <ModeEntry
                icon="exam"
                title="Exam mode"
                lead={examSeconds ? `Timed: ${formatDuration(examSeconds)}, submitted automatically.` : 'Timed. The duration is shown when the exam starts.'}
                points={['No mood display, no reset, no coaching.', 'You get a receipt, not a summary.', 'Results go to the instructor.']}
                href={setupHref('exam')}
                action="Read the exam briefing"
                quiet
              />
            </div>
          </section>

          <section aria-labelledby="dash-recent-title">
            <div className="stu-heading-row">
              <h2 id="dash-recent-title" className="stu-heading">
                Recent consultations
              </h2>
              {history.length > 0 ? (
                <a className="stu-action" href="#/progress">
                  All {history.length}
                  <Icon name="arrowRight" size={16} />
                </a>
              ) : null}
            </div>
            {history.length > 0 ? (
              <div className="card stu-flush">
                <SessionList records={history.slice(0, RECENT)} />
              </div>
            ) : (
              <EmptyState icon="history" title="No consultations yet">
                Your practice consultations appear here once you finish one. They are kept on the Sentia server for this browser, so they survive a reload.
              </EmptyState>
            )}
          </section>
        </div>

        <aside className="dash-side" aria-label="Your learning">
          <NextStep records={history} />
          {history.length > 0 ? <LearningStats records={history} /> : null}
          <section aria-labelledby="dash-cases-title">
            <div className="stu-heading-row">
              <h2 id="dash-cases-title" className="stu-heading">
                Clinical cases
              </h2>
              <a className="stu-action" href="#/cases">
                Library
                <Icon name="arrowRight" size={16} />
              </a>
            </div>
            <CaseShortlist catalog={catalog} retry={retry} />
          </section>
        </aside>
      </div>
    </div>
  );
}

/** The two presences of the brand symbol, enlarged. Decorative. */
function HeroArtwork() {
  return (
    <svg className="dash-hero-art" viewBox="0 0 360 260" aria-hidden="true" focusable="false">
      <defs>
        <clipPath id="dash-hero-clip">
          <circle cx="140" cy="130" r="110" />
        </clipPath>
      </defs>
      <circle className="dash-hero-art-a" cx="140" cy="130" r="110" />
      <circle className="dash-hero-art-a" cx="240" cy="130" r="110" />
      <circle className="dash-hero-art-b" cx="240" cy="130" r="110" clipPath="url(#dash-hero-clip)" />
    </svg>
  );
}

function ModeEntry({ icon, title, lead, points, href, action, quiet = false }: { icon: IconName; title: string; lead: string; points: string[]; href: string; action: string; quiet?: boolean }) {
  return (
    <article className={`dash-mode${quiet ? ' dash-mode--quiet' : ''}`}>
      <span className="dash-mode-icon">
        <Icon name={icon} size={20} />
      </span>
      <h3 className="dash-mode-title">{title}</h3>
      <p className="dash-mode-lead">{lead}</p>
      <ul className="dash-mode-points">
        {points.map((point) => (
          <li key={point}>{point}</li>
        ))}
      </ul>
      <a className="stu-action stu-action--strong" href={href}>
        {action}
        <Icon name="arrowRight" size={16} />
      </a>
    </article>
  );
}

function LearningStats({ records }: { records: readonly PracticeRecord[] }) {
  const stats = computeStats(records);
  const trend = stats.coverageTrend === null ? null : describeTrend(stats.coverageTrend);
  return (
    <section className="dash-stats" aria-labelledby="dash-stats-title" data-testid="dashboard-stats">
      <h2 id="dash-stats-title" className="stu-heading">
        Your practice so far
      </h2>
      <dl className="dash-stats-figures">
        <Figure label={stats.sessions === 1 ? 'Consultation' : 'Consultations'} value={stats.sessions} />
        {stats.averageCoverage !== null ? <Figure label="Average history coverage" value={formatPercent(stats.averageCoverage)} /> : null}
      </dl>
      {trend ? (
        <p className="dash-stats-trend">
          <Icon name={trend.direction === 'level' ? 'activity' : 'progress'} size={16} />
          Latest consultation: {trend.text.charAt(0).toLowerCase() + trend.text.slice(1)}.
        </p>
      ) : null}
      <p className="stu-footnote">Practice indicators from your own sessions, not grades.</p>
    </section>
  );
}

function Figure({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="dash-figure">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function CaseShortlist({ catalog, retry }: { catalog: Catalog; retry: () => void }) {
  if (catalog.status === 'loading') {
    return (
      <div className="card">
        <Skeleton lines={3} label="Loading cases…" />
      </div>
    );
  }
  if (catalog.status === 'error') {
    return (
      <div className="notice notice--error notice--block" role="alert">
        <p>The cases could not be loaded. {catalog.message}</p>
        <button type="button" className="btn btn--pill" onClick={retry}>
          Try again
        </button>
      </div>
    );
  }
  if (catalog.cases.length === 0) return <p className="muted">No cases are available on the server.</p>;
  return (
    <ul className="dash-cases">
      {catalog.cases.map((item) => (
        <li key={item.caseId}>
          <a className="dash-case" href={setupHref('practice', item.caseId)}>
            <CaseMonogram caseId={item.caseId} name={item.patient.name} size="small" />
            <span className="dash-case-text">
              <span className="dash-case-name">
                {item.patient.name}, {item.patient.age}
              </span>
              <span className="dash-case-setting">{item.setting}</span>
            </span>
            <Icon name="chevronRight" size={18} className="dash-case-chevron" />
          </a>
        </li>
      ))}
    </ul>
  );
}
