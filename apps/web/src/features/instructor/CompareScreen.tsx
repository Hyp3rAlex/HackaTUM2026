import type { InstructorRunItem, PracticeRun } from '@vip/shared';
import { useEffect, useMemo, useState } from 'react';
import { ApiClientError, api, describeError } from '../../api/client';
import { EMOTION_LABELS, humanise } from '../../app/labels';
import { EmptyState, Icon, ProgressBar, SectionHeader, Skeleton, StatusBadge } from '../../ui';
import { EmotionChart } from '../charts/EmotionChart';
import { actRows, comparable, defaultPair, partnersOf, turnOfQuote } from './compare';

const fixed2 = (value: number) => value.toFixed(2);
function when(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}
const option = (run: InstructorRunItem) => `${run.persona} · ${when(run.endedAt)} · ${run.coverage.found}/${run.coverage.total}`;

/**
 * Same medical history, different patient: two stored practice consultations of one case with
 * different personalities, side by side. Everything shown is from the recorded runs.
 */
export function CompareScreen() {
  const [runs, setRuns] = useState<InstructorRunItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ids, setIds] = useState<[string, string] | null>(null);
  const [details, setDetails] = useState<Record<string, PracticeRun>>({});

  useEffect(() => {
    const abort = new AbortController();
    api
      .listInstructorRuns(abort.signal)
      .then((result) => {
        setRuns(result.runs);
        const pair = defaultPair(result.runs);
        if (pair) setIds([pair[0].id, pair[1].id]);
      })
      .catch((caught: unknown) => {
        if (!(caught instanceof ApiClientError && caught.kind === 'aborted')) setError(describeError(caught));
      });
    return () => abort.abort();
  }, []);

  useEffect(() => {
    if (!ids) return;
    const abort = new AbortController();
    for (const id of ids) {
      if (details[id]) continue;
      api
        .getInstructorRun(id, abort.signal)
        .then(({ run }) => {
          if (run.kind === 'practice') setDetails((current) => ({ ...current, [id]: run }));
        })
        .catch((caught: unknown) => {
          if (!(caught instanceof ApiClientError && caught.kind === 'aborted')) setError(describeError(caught));
        });
    }
    return () => abort.abort();
    // `details` is only read to skip runs already loaded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids]);

  const candidates = useMemo(() => comparable(runs ?? []), [runs]);
  const first = candidates.find((run) => run.id === ids?.[0]);
  const second = candidates.find((run) => run.id === ids?.[1]);
  const a = ids ? details[ids[0]] : undefined;
  const b = ids ? details[ids[1]] : undefined;

  const chooseFirst = (id: string) => {
    const run = candidates.find((item) => item.id === id);
    const partner = run ? (partnersOf(run, candidates).find((item) => item.id === ids?.[1]) ?? partnersOf(run, candidates)[0]) : undefined;
    if (run && partner) setIds([run.id, partner.id]);
  };

  return (
    <div className="page page--wide" data-testid="compare">
      <SectionHeader
        eyebrow="Instructor workspace · demo, not access controlled"
        title="Same history, different patient"
        description="Two practice consultations of the same case with different personalities, side by side. The medical facts are identical; what changes is how the patient talks and when she opens up."
      />
      {error ? (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      ) : null}

      {runs === null ? (
        error ? null : (
          <div className="card">
            <Skeleton lines={4} label="Loading stored consultations…" />
          </div>
        )
      ) : !ids || !first || !second ? (
        <div data-testid="compare-empty">
          <EmptyState icon="users" title="Not enough consultations to compare yet">
            Finish a practice consultation with each personality of the same case. They appear here as soon as both are stored.
          </EmptyState>
        </div>
      ) : (
        <>
          <div className="cmp-pick">
            <label className="cmp-select">
              <span>Consultation A</span>
              <select value={first.id} data-testid="compare-pick-a" onChange={(event) => chooseFirst(event.target.value)}>
                {candidates
                  .filter((run) => partnersOf(run, candidates).length > 0)
                  .map((run) => (
                    <option key={run.id} value={run.id}>
                      {option(run)}
                    </option>
                  ))}
              </select>
            </label>
            <label className="cmp-select">
              <span>Consultation B</span>
              <select value={second.id} data-testid="compare-pick-b" onChange={(event) => setIds([first.id, event.target.value])}>
                {partnersOf(first, candidates).map((run) => (
                  <option key={run.id} value={run.id}>
                    {option(run)}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <p className="notice notice--info">
            <Icon name="info" size={16} /> Trust, anxiety and openness are variables of the simulation, not clinical measurements. Both columns use the same scales.
          </p>

          {!a || !b ? (
            <div className="card">
              <Skeleton lines={5} label="Loading both consultations…" />
            </div>
          ) : (
            <Comparison items={[first, second]} runs={[a, b]} />
          )}
        </>
      )}
    </div>
  );
}

/** One grid, two columns: each row holds the same kind of content for both, so edges line up. */
function Comparison({ items, runs }: { items: [InstructorRunItem, InstructorRunItem]; runs: [PracticeRun, PracticeRun] }) {
  const rows = actRows(runs[0], runs[1]);
  const most = Math.max(1, ...rows.flatMap((row) => [row.a, row.b]));
  const both = [0, 1] as const;
  return (
    <div className="cmp-grid" data-testid="compare-grid">
      {both.map((index) => {
        const { summary } = runs[index];
        return (
          <section key={`head-${index}`} className="card cmp-cell" data-testid={`compare-head-${index}`} aria-label={`Consultation ${index === 0 ? 'A' : 'B'}`}>
            <p className="eyebrow">Consultation {index === 0 ? 'A' : 'B'}</p>
            <h2 className="cmp-persona">{items[index].persona}</h2>
            <p className="muted">
              {items[index].patientName} · {when(items[index].endedAt)} · {summary.turns} {summary.turns === 1 ? 'turn' : 'turns'}
            </p>
            <dl className="cmp-states">
              {(['trust', 'anxiety', 'openness'] as const).map((key) => (
                <div key={key}>
                  <dt>{humanise(key)}</dt>
                  <dd>
                    {fixed2(summary.emotion.start[key])} <Icon name="arrowRight" size={12} /> {fixed2(summary.emotion.end[key])}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="cmp-end">
              Ended <StatusBadge tone="neutral">{EMOTION_LABELS[summary.emotion.endLabel]}</StatusBadge>
            </p>
          </section>
        );
      })}

      {both.map((index) => (
        <section key={`chart-${index}`} className="card cmp-cell" aria-label={`Emotional development, consultation ${index === 0 ? 'A' : 'B'}`}>
          <h3>Emotional development</h3>
          <EmotionChart points={runs[index].summary.emotion.timeline} title={`Trust, anxiety and openness per turn: ${items[index].persona}`} />
        </section>
      ))}

      {both.map((index) => {
        const { summary } = runs[index];
        const gated = summary.found.filter((item) => item.viaTrust);
        return (
          <section key={`cov-${index}`} className="card cmp-cell" data-testid={`compare-coverage-${index}`}>
            <h3>What the student learned</h3>
            <p className="cmp-figure">
              <strong>{summary.coverage.found}</strong> of {summary.coverage.total} clinical facts
            </p>
            <ProgressBar value={summary.coverage.found} max={summary.coverage.total} label={`History coverage: ${summary.coverage.found} of ${summary.coverage.total}`} />
            <h4>Shared only once she trusted the student</h4>
            {gated.length === 0 ? (
              <p className="muted">Nothing trust-dependent was shared.</p>
            ) : (
              <ul className="plain-list">
                {gated.map((item) => {
                  const turn = turnOfQuote(runs[index], item.patientQuote);
                  return (
                    <li key={item.topic}>
                      <strong>{item.topic}</strong>
                      {turn ? <span className="muted"> · turn {turn}</span> : null}
                      <q className="quote">{item.patientQuote}</q>
                    </li>
                  );
                })}
              </ul>
            )}
            <h4>Asked for, but held back</h4>
            {summary.withheldTopics.length === 0 ? <p className="muted">Nothing was held back.</p> : <p>{summary.withheldTopics.join(' · ')}</p>}
          </section>
        );
      })}

      <section className="card cmp-cell cmp-cell--wide" data-testid="compare-acts">
        <h3>How the student communicated</h3>
        {rows.length === 0 ? (
          <p className="muted">No communication behaviours were recorded.</p>
        ) : (
          <table className="table table--compact cmp-acts">
            <thead>
              <tr>
                <th scope="col">Behaviour</th>
                <th scope="col">A · {items[0].persona}</th>
                <th scope="col">B · {items[1].persona}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.act}>
                  <th scope="row">{humanise(row.act)}</th>
                  {[row.a, row.b].map((count, index) => (
                    <td key={index}>
                      <span className="cmp-bar">
                        <span className="cmp-bar-fill" style={{ width: `${(count / most) * 100}%` }} />
                      </span>
                      <span className="cmp-count">{count}</span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {both.map((index) => (
        <section key={`talk-${index}`} className="card cmp-cell" data-testid={`compare-excerpt-${index}`}>
          <h3>How the conversation began</h3>
          <ol className="fb-transcript">
            {runs[index].transcript.slice(0, 9).map((line, position) => (
              <li key={position} className={`fb-line fb-line--${line.role}`}>
                <span className="fb-line-who">{line.role === 'student' ? 'Student' : 'Patient'}</span>
                <span className="fb-line-text">{line.text || <em>not heard</em>}</span>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}
