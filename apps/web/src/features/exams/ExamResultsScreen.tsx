import type { ExamListItem } from '@vip/shared';
import { useEffect, useState } from 'react';
import { ApiClientError, api, describeError } from '../../api/client';
import { EMOTION_LABELS } from '../../app/labels';
import { instructorHref } from '../../app/useHashRoute';
import { EmptyState, Icon, type IconName, ProgressBar, SectionHeader, Skeleton, StatusBadge, type Tone } from '../../ui';
import { EXAM_FILTERS, EXAM_FILTER_LABELS, type ExamStatus, type ExamStatusFilter, examCounts, examStatus, examStatusLabel, examTotals, filterExams } from './exams';

const POLL_MS = 3000;

const STATUS_STYLE: Record<ExamStatus, { tone: Tone; icon: IconName }> = {
  in_progress: { tone: 'brand', icon: 'activity' },
  submitted: { tone: 'success', icon: 'check' },
  time_up: { tone: 'warning', icon: 'clock' },
};

const startedAt = (iso: string): string => {
  const date = new Date(iso);
  return `${date.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}, ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
};

/** Instructor list of exam consultations, refreshed every few seconds. */
export function ExamResultsScreen() {
  const [exams, setExams] = useState<ExamListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<ExamStatusFilter>('all');

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const abort = new AbortController();
    const tick = async () => {
      try {
        const result = await api.listExams(abort.signal);
        if (stopped) return;
        setExams(result.exams);
        setError(null);
        setNow(Date.now());
      } catch (caught) {
        if (stopped || (caught instanceof ApiClientError && caught.kind === 'aborted')) return;
        setError(describeError(caught));
      } finally {
        if (!stopped) timer = setTimeout(() => void tick(), POLL_MS);
      }
    };
    void tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
      abort.abort();
    };
  }, []);

  const totals = examTotals(exams ?? []);
  const counts = examCounts(exams ?? []);
  const shown = filterExams(exams ?? [], { query, status });

  return (
    <div className="page page--wide exam" data-testid="exam-results">
      <SectionHeader
        eyebrow="Instructor workspace · demo, not access controlled"
        title="Exam results"
        description="Exam consultations on this server, newest first. The figures are practice indicators from the simulation, not grades."
      />

      {error ? (
        <p className="notice notice--error" role="alert">
          {error}
          {exams ? ' Showing the last data received.' : ''}
        </p>
      ) : null}

      {exams === null ? (
        error ? null : (
          <section className="card" aria-busy="true">
            <Skeleton lines={4} label="Loading exams…" />
          </section>
        )
      ) : exams.length === 0 ? (
        <div data-testid="exam-results-empty">
          <EmptyState icon="exam" title="No exams yet">
            Students start one under “Exam mode” in the student workspace. Finished exams appear here and are kept on the server.
          </EmptyState>
        </div>
      ) : (
        <>
          <dl className="exam-strip" data-testid="exam-totals">
            <div>
              <dt>Exams</dt>
              <dd>{totals.total}</dd>
            </div>
            <div>
              <dt>Submitted</dt>
              <dd>
                {totals.finished}
                {counts.time_up > 0 ? <span className="exam-strip-hint">{counts.time_up} of them when the time ran out</span> : null}
              </dd>
            </div>
            <div>
              <dt>In progress</dt>
              <dd>{totals.inProgress}</dd>
            </div>
            <div>
              <dt>Average history coverage</dt>
              <dd>
                {totals.averageCoverage === null ? '—' : `${Math.round(totals.averageCoverage * 100)}%`}
                <span className="exam-strip-hint">{totals.averageCoverage === null ? 'no finished exam yet' : `of key facts, over ${totals.finished} finished`}</span>
              </dd>
            </div>
          </dl>

          <div className="ins-toolbar">
            <label className="ins-search">
              <span className="visually-hidden">Search by candidate</span>
              <Icon name="search" size={16} />
              <input type="search" value={query} placeholder="Search candidate" data-testid="exam-search" onChange={(event) => setQuery(event.target.value)} />
            </label>
            <div className="ins-filter" role="group" aria-label="Filter by status">
              {EXAM_FILTERS.map((value) => (
                <button
                  key={value}
                  type="button"
                  className={`ins-filter-option${status === value ? ' ins-filter-option--on' : ''}`}
                  aria-pressed={status === value}
                  data-testid={`exam-filter-${value}`}
                  onClick={() => setStatus(value)}
                >
                  {EXAM_FILTER_LABELS[value]}
                  <span className="ins-filter-count">{counts[value]}</span>
                </button>
              ))}
            </div>
          </div>

          {shown.length === 0 ? (
            <EmptyState
              icon="search"
              title="No exam matches"
              action={
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setQuery('');
                    setStatus('all');
                  }}
                >
                  Clear search and filter
                </button>
              }
            >
              Try another candidate name or status.
            </EmptyState>
          ) : (
            <ul className="exam-list">
              {shown.map((item) => (
                <ExamRow key={item.sessionId} item={item} now={now} />
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

function ExamRow({ item, now }: { item: ExamListItem; now: number }) {
  const state = examStatus(item);
  const style = STATUS_STYLE[state];
  return (
    <li className="exam-row" data-testid="exam-row" data-status={state}>
      <div className="exam-row-who">
        <h2 className="exam-row-candidate">{item.candidate}</h2>
        <StatusBadge tone={style.tone} icon={style.icon}>
          {examStatusLabel(item, now)}
        </StatusBadge>
        <p className="exam-row-meta">
          Started {startedAt(item.startedAt)} · {item.persona}
        </p>
      </div>

      <div className="exam-row-coverage">
        <p className="exam-row-label">History coverage</p>
        <p className="exam-row-figure">
          <strong>{item.coverage.found}</strong> / {item.coverage.total}
        </p>
        <ProgressBar value={item.coverage.found} max={item.coverage.total} label={`History coverage of ${item.candidate}`} />
      </div>

      <dl className="exam-row-stats">
        <Stat label="Questions" value={item.turns} />
        <Stat label="Trust-gated" value={`${item.trustGated.found} / ${item.trustGated.total}`} />
        <Stat label="Open / closed" value={`${item.openQuestions} / ${item.closedQuestions}`} />
        <Stat label="Empathy" value={item.empathy} />
        <Stat label="Jargon" value={item.jargon} />
        <Stat label="Interruptions" value={item.interruptions} />
        <Stat label="Patient at end" value={EMOTION_LABELS[item.finalEmotion]} />
        {item.flags > 0 ? (
          <div className="exam-stat exam-stat--flag">
            <dt>Flags</dt>
            <dd>
              <Icon name="flag" size={14} /> {item.flags}
            </dd>
          </div>
        ) : null}
      </dl>

      <a className="btn btn--small exam-row-link" href={instructorHref(item.sessionId)}>
        Open analysis
        <span className="visually-hidden"> for {item.candidate}</span>
        <Icon name="arrowRight" size={14} />
      </a>
    </li>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="exam-stat">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
