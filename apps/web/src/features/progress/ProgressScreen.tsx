import { useState } from 'react';
import { humanise } from '../../app/labels';
import { setupHref } from '../../app/useHashRoute';
import { Accordion, Dialog, EmptyState, Icon, ProgressBar, ProgressRing, SectionHeader } from '../../ui';
import { CoverageChart } from './CoverageChart';
import { NextStep } from './NextStep';
import { SessionList } from './SessionList';
import { describeTrend, formatPercent } from './format';
import { ExamRunList } from './ExamRunList';
import { type PracticeRecord, type ProgressStats, computeStats, practiceHistory, useExamRuns, useHistorySource, usePracticeHistory } from './history';

const TOPIC_LIMIT = 14;

/** Past consultations by calendar day, newest day first, in the order they were given. */
export function groupByDay(records: readonly PracticeRecord[]): { key: string; label: string; records: PracticeRecord[] }[] {
  const days = new Map<string, PracticeRecord[]>();
  for (const record of records) {
    const date = new Date(record.endedAt);
    const key = Number.isNaN(date.getTime()) ? 'unknown' : `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    days.set(key, [...(days.get(key) ?? []), record]);
  }
  return [...days.entries()]
    .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
    .map(([key, list]) => {
      const date = new Date(list[0]?.endedAt ?? '');
      const label = key === 'unknown' ? 'Date unknown' : date.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
      return { key, label, records: list };
    });
}

export function ProgressScreen() {
  const history = usePracticeHistory();
  const exams = useExamRuns();
  const source = useHistorySource();
  const [confirming, setConfirming] = useState(false);
  const stats = computeStats(history);
  const close = () => setConfirming(false);

  return (
    <div className="page page--wide prog" data-testid="progress">
      <SectionHeader
        eyebrow="My progress"
        title="How your practice is going"
        description="Indicators from your own practice consultations. They show what you covered and how you communicated — they are not grades and do not certify competence."
        actions={
          history.length > 0 ? (
            <button type="button" className="btn btn--pill" data-testid="clear-history" onClick={() => setConfirming(true)}>
              <Icon name="trash" size={16} />
              Clear practice history
            </button>
          ) : null
        }
      />
      <p className="prog-privacy">
        <Icon name="lock" size={16} />
        <span data-testid="history-storage" data-source={source}>
          Your practice and exam runs are kept on the Sentia server under an anonymous id for this browser, so they are still here after a
          reload. No account, no name. For exams only the receipt is kept for you; results stay with the instructor.
          {source === 'offline' ? ' The server cannot be reached right now — showing the copy saved in this browser.' : ''}
        </span>
      </p>

      {history.length === 0 && exams.length === 0 ? (
        <div data-testid="progress-empty">
          <EmptyState
            icon="progress"
            title="Nothing to show yet"
            action={
              <a className="btn btn--primary btn--pill" href={setupHref('practice')}>
                Start practising
                <Icon name="arrowRight" size={16} />
              </a>
            }
          >
            Finish a practice consultation and its summary appears here, together with your coverage and communication over time.
          </EmptyState>
        </div>
      ) : (
        <>
          <div className="prog-top">
            <Overview stats={stats} />
            <NextStep records={history} />
          </div>

          <div className="prog-mid">
            <section className="card" aria-labelledby="prog-coverage-title">
              <h2 id="prog-coverage-title" className="stu-heading">
                History coverage over time
              </h2>
              {history.length >= 2 ? (
                <CoverageChart records={history} />
              ) : (
                <p className="muted">The chart appears after your second practice consultation.</p>
              )}
            </section>
            <Behaviours stats={stats} />
          </div>

          <div className="prog-topics">
            <TopicList
              id="prog-missed-title"
              title="Frequently missed topics"
              hint="Not raised, or left at a vague first answer."
              topics={stats.missedTopics}
              empty="No missed topics in your stored consultations."
            />
            <TopicList
              id="prog-withheld-title"
              title="Withheld for lack of trust"
              hint="You asked, but the patient did not yet trust you enough to answer."
              topics={stats.withheldTopics}
              empty="No patient has held anything back from you so far."
            />
          </div>

          <section aria-labelledby="prog-sessions-title">
            <h2 id="prog-sessions-title" className="stu-heading">
              Past consultations
            </h2>
            {history.length > 0 ? (
              <div className="prog-days">
                {groupByDay(history).map((day, index) => (
                  <Accordion
                    key={day.key}
                    title={day.label}
                    meta={`${day.records.length} ${day.records.length === 1 ? 'consultation' : 'consultations'}`}
                    defaultOpen={index === 0}
                    data-testid="history-day"
                  >
                    <SessionList records={day.records} repeat />
                  </Accordion>
                ))}
              </div>
            ) : (
              <div className="card stu-flush">
                <p className="muted history-none">No practice consultations stored.</p>
              </div>
            )}
          </section>

          {exams.length > 0 ? (
            <section aria-labelledby="prog-exams-title">
              <h2 id="prog-exams-title" className="stu-heading">
                Past exams
              </h2>
              <div className="card stu-flush">
                <ExamRunList runs={exams} />
              </div>
            </section>
          ) : null}
        </>
      )}

      <Dialog
        open={confirming}
        title="Clear your practice history?"
        onClose={close}
        actions={
          <>
            <button type="button" className="btn btn--pill" onClick={close}>
              Keep it
            </button>
            <button
              type="button"
              className="btn btn--dark btn--pill"
              data-testid="confirm-clear-history"
              onClick={() => {
                void practiceHistory.clear();
                close();
              }}
            >
              Clear history
            </button>
          </>
        }
      >
        This removes {history.length === 1 ? 'the stored summary' : `all ${history.length} stored summaries`} from the server and from this browser. Exam records are kept. It cannot be undone.
      </Dialog>
    </div>
  );
}

function Overview({ stats }: { stats: ProgressStats }) {
  const average = stats.averageCoverage ?? 0;
  const trend = stats.coverageTrend === null ? null : describeTrend(stats.coverageTrend);
  return (
    <section className="card prog-overview" aria-labelledby="prog-overview-title">
      <ProgressRing value={Math.round(average * 100)} max={100} label="Average history coverage, percent">
        <span className="prog-ring-value">{formatPercent(average)}</span>
        <span className="prog-ring-label">average</span>
      </ProgressRing>
      <div className="prog-overview-text">
        <h2 id="prog-overview-title" className="stu-heading">
          Average history coverage
        </h2>
        <p className="prog-overview-lead">
          Across <strong>{stats.sessions}</strong> completed practice {stats.sessions === 1 ? 'consultation' : 'consultations'}, you found {formatPercent(average)} of the key facts on average.
        </p>
        {trend ? (
          <p className="prog-trend" data-direction={trend.direction}>
            <Icon name={trend.direction === 'level' ? 'activity' : 'progress'} size={16} />
            Latest consultation: {trend.text.charAt(0).toLowerCase() + trend.text.slice(1)}.
          </p>
        ) : null}
      </div>
    </section>
  );
}

function Behaviours({ stats }: { stats: ProgressStats }) {
  const max = stats.acts[0]?.count ?? 0;
  return (
    <section className="card" aria-labelledby="prog-acts-title">
      <h2 id="prog-acts-title" className="stu-heading">
        Communication behaviours
      </h2>
      {stats.acts.length === 0 ? (
        <p className="muted">No behaviours were recorded in your stored consultations.</p>
      ) : (
        <>
          <p className="stu-footnote">How often each was recognised, across all stored consultations.</p>
          <ul className="prog-acts">
            {stats.acts.map(({ act, count }) => (
              <li key={act} className="prog-act">
                <span className="prog-act-name">{humanise(act)}</span>
                <span className="prog-act-count">{count}</span>
                <ProgressBar value={count} max={max} label={`${humanise(act)}: ${count}`} />
              </li>
            ))}
          </ul>
        </>
      )}
      <dl className="prog-counts">
        <div>
          <dt>Interruptions</dt>
          <dd>{stats.interruptions}</dd>
        </div>
        <div>
          <dt>Jargon terms flagged</dt>
          <dd>{stats.jargonTerms}</dd>
        </div>
      </dl>
    </section>
  );
}

function TopicList({ id, title, hint, topics, empty }: { id: string; title: string; hint: string; topics: { topic: string; count: number }[]; empty: string }) {
  const shown = topics.slice(0, TOPIC_LIMIT);
  return (
    <section className="card prog-topic-block" aria-labelledby={id}>
      <h2 id={id} className="stu-heading">
        {title}
      </h2>
      <p className="stu-footnote">{hint}</p>
      {shown.length === 0 ? (
        <p className="prog-topic-empty">
          <Icon name="check" size={16} />
          {empty}
        </p>
      ) : (
        <ul className="prog-topic-chips">
          {shown.map(({ topic, count }) => (
            <li key={topic}>
              {topic}
              {count > 1 ? (
                <span className="prog-topic-count" aria-label={`${count} times`}>
                  {count}×
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {topics.length > shown.length ? <p className="stu-footnote">Showing the {shown.length} most frequent of {topics.length}.</p> : null}
    </section>
  );
}
