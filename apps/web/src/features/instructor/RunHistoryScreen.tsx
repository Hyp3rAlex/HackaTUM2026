import type { InstructorRunItem } from '@vip/shared';
import { useEffect, useMemo, useState } from 'react';
import { ApiClientError, api, describeError } from '../../api/client';
import { instructorHref } from '../../app/useHashRoute';
import { EmptyState, Icon, ProgressBar, SectionHeader, Skeleton, StatusBadge } from '../../ui';

const POLL_MS = 5000;
type Kind = 'all' | 'practice' | 'exam';

/** Rows matching the kind filter and the search text (learner, candidate, patient, personality). */
export function filterRuns(runs: readonly InstructorRunItem[], kind: Kind, query: string): InstructorRunItem[] {
  const needle = query.trim().toLowerCase();
  return runs.filter((run) => {
    if (kind !== 'all' && run.kind !== kind) return false;
    if (!needle) return true;
    return [run.learner, run.candidate ?? '', run.patientName, run.persona].some((field) => field.toLowerCase().includes(needle));
  });
}

function when(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

/** Every finished practice and exam run stored on the server, across learners. */
export function RunHistoryScreen() {
  const [runs, setRuns] = useState<InstructorRunItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<Kind>('all');
  const [query, setQuery] = useState('');

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const abort = new AbortController();
    const tick = async () => {
      try {
        const result = await api.listInstructorRuns(abort.signal);
        if (stopped) return;
        setRuns(result.runs);
        setError(null);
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

  const shown = useMemo(() => filterRuns(runs ?? [], kind, query), [runs, kind, query]);
  const counts = { all: runs?.length ?? 0, practice: runs?.filter((run) => run.kind === 'practice').length ?? 0, exam: runs?.filter((run) => run.kind === 'exam').length ?? 0 };

  return (
    <div className="page page--wide" data-testid="run-history">
      <SectionHeader
        eyebrow="Instructor workspace · demo, not access controlled"
        title="Run history"
        description="Every finished practice and exam consultation kept on this server, newest first. Learners are anonymous browser ids."
      />

      {error ? (
        <p className="notice notice--error" role="alert">
          {error}
          {runs ? ' Showing the last data received.' : ''}
        </p>
      ) : null}

      <div className="runs-toolbar">
        <label className="ins-search">
          <Icon name="search" size={16} />
          <span className="visually-hidden">Search runs</span>
          <input type="search" value={query} placeholder="Search learner, candidate or patient" data-testid="run-search" onChange={(event) => setQuery(event.target.value)} />
        </label>
        <div className="runs-filter" role="group" aria-label="Kind of run">
          {(['all', 'practice', 'exam'] as const).map((value) => (
            <button key={value} type="button" className={`runs-chip${kind === value ? ' runs-chip--on' : ''}`} aria-pressed={kind === value} data-testid={`run-filter-${value}`} onClick={() => setKind(value)}>
              {value === 'all' ? 'All' : value === 'practice' ? 'Practice' : 'Exams'}
              <span className="runs-chip-count">{counts[value]}</span>
            </button>
          ))}
        </div>
      </div>

      {runs === null ? (
        error ? null : (
          <div className="card">
            <Skeleton lines={4} label="Loading run history…" />
          </div>
        )
      ) : runs.length === 0 ? (
        <div data-testid="run-history-empty">
          <EmptyState icon="history" title="No runs stored yet">
            A run appears here when a student finishes a practice consultation or submits an exam.
          </EmptyState>
        </div>
      ) : shown.length === 0 ? (
        <p className="muted">No run matches this search.</p>
      ) : (
        <div className="card stu-flush table-scroll">
          <table className="table runs-table">
            <thead>
              <tr>
                <th scope="col">Finished</th>
                <th scope="col">Kind</th>
                <th scope="col">Learner</th>
                <th scope="col">Patient</th>
                <th scope="col" className="num">Questions</th>
                <th scope="col">History coverage</th>
                <th scope="col" className="num">Notes</th>
                <th scope="col">
                  <span className="visually-hidden">Details</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((run) => (
                <tr key={run.id} data-testid="run-row" data-kind={run.kind}>
                  <td>{when(run.endedAt)}</td>
                  <td>
                    <StatusBadge tone={run.kind === 'exam' ? 'brand' : 'neutral'} icon={run.kind === 'exam' ? 'exam' : 'practice'}>
                      {run.kind === 'exam' ? (run.timedOut ? 'Exam · time up' : 'Exam') : 'Practice'}
                    </StatusBadge>
                  </td>
                  <th scope="row">
                    {run.candidate ?? <code>{run.learner}</code>}
                    {run.candidate ? <span className="runs-sub"> <code>{run.learner}</code></span> : null}
                  </th>
                  <td>
                    {run.patientName}
                    <span className="runs-sub"> {run.persona}</span>
                  </td>
                  <td className="num">{run.turns}</td>
                  <td>
                    <span className="runs-coverage">
                      <ProgressBar value={run.coverage.found} max={run.coverage.total} label={`History coverage: ${run.coverage.found} of ${run.coverage.total}`} />
                      <span>
                        {run.coverage.found} / {run.coverage.total}
                      </span>
                    </span>
                  </td>
                  <td className="num">{run.notes}</td>
                  <td>
                    {run.kind === 'exam' ? (
                      <a className="link" href={instructorHref(run.id)}>
                        Open analysis
                      </a>
                    ) : (
                      <span className="muted runs-sub">Summary only</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
