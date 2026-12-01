import type { ReactNode } from 'react';
import { type Catalog, useCatalog } from '../../app/useCatalog';
import { setupHref } from '../../app/useHashRoute';
import { BRAND, Icon, type IconName, ProgressBar, SectionHeader, Skeleton } from '../../ui';
import { SessionList } from '../progress/SessionList';
import { describeTrend, formatDuration, formatPercent } from '../progress/format';
import { type PracticeRecord, computeStats, recommendNext, usePracticeHistory } from '../progress/history';
import { CaseMonogram } from '../session/CaseMonogram';

const RECENT = 3;

export function DashboardScreen() {
  const { catalog, retry } = useCatalog();
  const history = usePracticeHistory();
  const examSeconds = catalog.status === 'ready' ? catalog.health?.exam?.durationSec : undefined;
  const latest = history[0];
  const next = recommendNext(history);

  return (
    <div className="page page--wide dash" data-testid="dashboard">
      {/* One grid for the whole screen: every section below sits on the same three tracks. */}
      <div className="dash-grid">
        <section className="dash-hero" data-testid="dash-hero">
          <HeroArtwork />
          <SectionHeader
            title={BRAND.promise}
            description="Interview a simulated patient by voice or text. What they share depends on what you ask and how you ask it."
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

        <section className="dash-section dash-section--all" aria-labelledby="dash-modes-title">
          <div className="stu-heading-row" data-testid="dash-heading-modes">
            <h2 id="dash-modes-title" className="stu-heading">
              Learning modes
            </h2>
          </div>
          <div className="dash-row">
            <ModeCard
              testId="mode-card-practice"
              icon="practice"
              title="Practice"
              text="Learn at your own pace. The patient’s mood is visible, and you get feedback right after."
              href={setupHref('practice')}
              action="Start practice"
              primary
            />
            <ModeCard
              testId="mode-card-exam"
              icon="exam"
              title="Exam simulation"
              text={`${examSeconds ? `Timed: ${formatDuration(examSeconds)}.` : 'Timed.'} No mood display and no coaching. Results go to the instructor.`}
              href={setupHref('exam')}
              action="Start exam"
            />
            {next && latest ? (
              <ModeCard
                testId="mode-card-next"
                icon="target"
                kicker="Next learning objective"
                title={next.title}
                titleTestId="next-step"
                text={next.detail}
                note={`${next.basis}.`}
                href={setupHref('practice', latest.caseId, latest.personaId)}
                action="Practise this again"
              />
            ) : (
              <ModeCard
                testId="mode-card-next"
                icon="target"
                title="Next learning objective"
                text="Your next objective appears after your first consultation."
                href="#/cases"
                action="Choose a case"
              />
            )}
          </div>
        </section>

        <section className="dash-section dash-section--wide" aria-labelledby="dash-recent-title">
          <div className="stu-heading-row" data-testid="dash-heading-recent">
            <h2 id="dash-recent-title" className="stu-heading">
              Recent consultations
            </h2>
            {latest ? (
              <a className="stu-action" href="#/progress">
                View history
                <Icon name="arrowRight" size={16} />
              </a>
            ) : null}
          </div>
          <div className="dash-panel" data-testid="dash-recent-panel">
            {latest ? (
              <SessionList records={history.slice(0, RECENT)} />
            ) : (
              <PanelEmpty icon="history" title="No consultations yet" testId="dash-recent-empty">
                Finished practice consultations appear here.
              </PanelEmpty>
            )}
          </div>
        </section>

        <section className="dash-section" aria-labelledby="dash-progress-title">
          <div className="stu-heading-row" data-testid="dash-heading-progress">
            <h2 id="dash-progress-title" className="stu-heading">
              Your progress
            </h2>
          </div>
          <div className="dash-panel" data-testid="dash-progress-panel">
            {latest ? (
              <ProgressSnapshot records={history} />
            ) : (
              <PanelEmpty icon="progress" title="No progress yet" testId="dash-progress-empty">
                History coverage appears after your first consultation.
              </PanelEmpty>
            )}
          </div>
        </section>

        <section className="dash-section dash-section--all" aria-labelledby="dash-cases-title">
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
      </div>
    </div>
  );
}

/** The two presences of the brand symbol, enlarged. Decorative. */
/** The Sentia symbol as a story: the student's microphone, the patient as a board-game pawn, and the
 * stethoscope in the space they share. (Previous scene version: git tag overview-scene-v1.) */
function HeroArtwork() {
  // Placement is measured, not eyeballed. All three icons render 67 units tall (the stethoscope's
  // height; strokes stay 5 units) and are centred on y = 120. Widths follow from the shapes: the
  // stethoscope 50.5, the person 50.3, the microphone 44.7 (stretching it would distort it). On the
  // centre line the outer circle edges are x = 20 and 340; the stethoscope is centred on the lens at
  // x = 180, the microphone and the person are each centred between their outer edge and the
  // stethoscope, so their centres mirror at 180 ± 92.6.
  return (
    <svg className="dash-hero-art" viewBox="0 0 360 240" aria-hidden="true" focusable="false">
      <defs>
        <clipPath id="dash-hero-clip">
          <circle cx="120" cy="120" r="100" />
        </clipPath>
        <linearGradient id="dash-hero-glass" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#fff" stopOpacity="0.85" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0.25" />
          <stop offset="1" stopColor="#fff" stopOpacity="0.6" />
        </linearGradient>
      </defs>
      <circle className="dash-hero-art-tint" cx="120" cy="120" r="100" />
      <circle className="dash-hero-art-tint" cx="240" cy="120" r="100" />
      <circle className="dash-hero-art-blue" cx="240" cy="120" r="100" clipPath="url(#dash-hero-clip)" />

      {/* left: the student's microphone */}
      <g data-part="mic" transform="translate(87.375 120) scale(0.8269) translate(-60 -120.51)">
        <rect className="dash-hero-art-blue" x="48" y="80" width="24" height="46" rx="12" />
        <path className="dash-hero-art-line" style={{ strokeWidth: 5 / 0.8269 }} d="M36 110 C36 146 84 146 84 110 M60 138 V156 M46 158 H74" />
      </g>

      {/* overlap: the stethoscope */}
      <g data-part="steth" transform="translate(-1.75 2)">
        <path
          className="dash-hero-art-line dash-hero-art-line--white"
          d="M160 91 V107 A14 14 0 0 0 188 107 V91 M174 121 V137 C174 153 198 153 198 137 V132"
        />
        <circle className="dash-hero-art-dot-white" cx="160" cy="88" r="3.5" />
        <circle className="dash-hero-art-dot-white" cx="188" cy="88" r="3.5" />
        <circle className="dash-hero-art-ring-white" cx="198" cy="125" r="7" />
      </g>

      {/* right: the patient, as the classic default profile silhouette */}
      <g data-part="person" transform="translate(272.625 120) scale(0.8375) translate(-280 -116)">
        <circle className="dash-hero-art-blue" cx="280" cy="94" r="18" />
        <path className="dash-hero-art-blue" d="M250 156 C250 133 263 120 280 120 C297 120 310 133 310 156 Z" />
      </g>
    </svg>
  );
}

interface ModeCardProps {
  testId: string;
  icon: IconName;
  kicker?: string;
  title: string;
  titleTestId?: string;
  text: string;
  note?: string;
  href: string;
  action: string;
  primary?: boolean;
}

/** Head, title, text and action are four rows shared by the cards of one row (CSS subgrid). */
function ModeCard({ testId, icon, kicker, title, titleTestId, text, note, href, action, primary = false }: ModeCardProps) {
  return (
    <article className={`dash-card${primary ? ' dash-card--primary' : ''}`} data-testid={testId}>
      <div className="dash-card-head">
        <div className="dash-card-banner" aria-hidden="true">
          <span className="dash-card-icon">
            <Icon name={icon} size={24} />
          </span>
        </div>
        {kicker ? <span className="dash-card-kicker">{kicker}</span> : null}
      </div>
      <h3 className="dash-card-title" data-testid={titleTestId}>
        {title}
      </h3>
      <div className="dash-card-text">
        <p>{text}</p>
        {note ? <p className="dash-card-note">{note}</p> : null}
      </div>
      <a className={`btn btn--pill dash-card-action${primary ? ' btn--primary' : ''}`} href={href}>
        {action}
        <Icon name="arrowRight" size={16} />
      </a>
    </article>
  );
}

function PanelEmpty({ icon, title, testId, children }: { icon: IconName; title: string; testId: string; children: ReactNode }) {
  return (
    <div className="dash-panel-empty" data-testid={testId}>
      <Icon name={icon} size={20} />
      <p className="dash-panel-empty-title">{title}</p>
      <p className="dash-panel-empty-text">{children}</p>
    </div>
  );
}

/** Every figure comes from the stored summaries; rendered only when there is history. */
function ProgressSnapshot({ records }: { records: readonly PracticeRecord[] }) {
  const latest = records[0];
  if (!latest) return null;
  const stats = computeStats(records);
  const { found, total } = latest.summary.coverage;
  const trend = stats.coverageTrend === null ? null : describeTrend(stats.coverageTrend);
  return (
    <div className="dash-progress" data-testid="dashboard-stats">
      <div className="dash-progress-latest">
        <p className="dash-progress-label">Latest consultation</p>
        <p className="dash-progress-figure">
          <strong>{found}</strong> of {total} clinical facts discovered
        </p>
        <ProgressBar value={found} max={total} label="History coverage in your latest consultation" />
      </div>
      <dl className="dash-stats-figures">
        <Figure label={stats.sessions === 1 ? 'Consultation' : 'Consultations'} value={stats.sessions} />
        {stats.averageCoverage !== null ? <Figure label="Average coverage" value={formatPercent(stats.averageCoverage)} /> : null}
      </dl>
      {trend ? <p className="dash-stats-trend">Latest consultation: {trend.text.charAt(0).toLowerCase() + trend.text.slice(1)}.</p> : null}
      <p className="stu-footnote">Practice indicators, not grades.</p>
    </div>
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
      <div className="dash-panel dash-panel--pad">
        <Skeleton lines={2} label="Loading cases…" />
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
            <CaseMonogram name={item.patient.name} size="small" difficulty={item.personas[0]?.difficulty} />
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
