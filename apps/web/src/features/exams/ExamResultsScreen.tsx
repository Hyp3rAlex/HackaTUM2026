import type { ExamListItem } from '@vip/shared';
import { useEffect, useState } from 'react';
import { ApiClientError, api, describeError } from '../../api/client';
import { EMOTION_LABELS } from '../../app/labels';
import { instructorHref } from '../../app/useHashRoute';

const POLL_MS = 3000;

function status(item: ExamListItem, now: number): string {
  if (item.ended) return item.timedOut ? 'Time up' : 'Submitted';
  const left = Math.max(0, Math.round((Date.parse(item.endsAt) - now) / 1000));
  return `In progress · ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} left`;
}

const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** Instructor list of exam consultations, refreshed every few seconds. */
export function ExamResultsScreen() {
  const [exams, setExams] = useState<ExamListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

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

  return (
    <main className="page page--wide" data-testid="exam-results">
      <header className="page-header">
        <div>
          <p className="eyebrow">Instructor (demo — not access controlled)</p>
          <h1>Exam results</h1>
          <p className="muted">Exam consultations on this server, newest first. Kept in memory: a server restart clears them.</p>
        </div>
        <a className="btn btn--soft btn--pill" href="#/">
          Back to the start
        </a>
      </header>

      {error ? (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      ) : null}

      <section className="card">
        {exams === null ? (
          <p className="muted">Loading…</p>
        ) : exams.length === 0 ? (
          <p className="muted" data-testid="exam-results-empty">
            No exams yet. Students choose “Exam” on the start screen.
          </p>
        ) : (
          <div className="table-scroll">
            <table className="table table--exams">
              <thead>
                <tr>
                  <th scope="col">Candidate</th>
                  <th scope="col">Personality</th>
                  <th scope="col">Started</th>
                  <th scope="col">Status</th>
                  <th scope="col" className="num">Questions</th>
                  <th scope="col" className="num">Facts found</th>
                  <th scope="col" className="num">Needed trust</th>
                  <th scope="col" className="num">Open / closed</th>
                  <th scope="col" className="num">Empathy</th>
                  <th scope="col" className="num">Jargon</th>
                  <th scope="col">Patient at end</th>
                  <th scope="col">
                    <span className="visually-hidden">Details</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {exams.map((item) => (
                  <tr key={item.sessionId} data-testid="exam-row">
                    <th scope="row">{item.candidate}</th>
                    <td>{item.persona}</td>
                    <td>{clock(item.startedAt)}</td>
                    <td>{status(item, now)}</td>
                    <td className="num">{item.turns}</td>
                    <td className="num">
                      {item.coverage.found} / {item.coverage.total}
                    </td>
                    <td className="num">
                      {item.trustGated.found} / {item.trustGated.total}
                    </td>
                    <td className="num">
                      {item.openQuestions} / {item.closedQuestions}
                    </td>
                    <td className="num">{item.empathy}</td>
                    <td className="num">{item.jargon}</td>
                    <td>{EMOTION_LABELS[item.finalEmotion]}</td>
                    <td>
                      <a className="link" href={instructorHref(item.sessionId)}>
                        Details
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
