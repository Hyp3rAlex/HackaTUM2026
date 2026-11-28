import type { EmotionReason, FactStatus, InstructorView, TurnRecord } from '@vip/shared';
import { CATEGORY_LABELS, EMOTION_LABELS, humanise } from '../../app/labels';
import { EmotionChart } from '../charts/EmotionChart';
import { ModeBadge } from '../session/ModeBadge';
import { useInstructorPolling } from './useInstructorPolling';

const STATUS_LABELS: Record<FactStatus, string> = {
  hidden: 'Hidden',
  locked: 'Locked',
  hinted: 'Hinted',
  disclosed: 'Disclosed',
  not_disclosable: 'Not disclosable',
};

const fixed2 = (value: number): string => value.toFixed(2);
const signed = (value: number): string => `${value > 0 ? '+' : value < 0 ? '−' : '±'}${Math.abs(value).toFixed(2)}`;
const ms = (value: number | null | undefined): string => (value == null ? '—' : `${Math.round(value)} ms`);

export function InstructorScreen({ sessionId }: { sessionId: string }) {
  const { data, error, live, updatedAt } = useInstructorPolling(sessionId);

  return (
    <main className="page page--wide" data-testid="instructor-view">
      <header className="page-header">
        <div>
          <p className="eyebrow">Instructor view (demo — not access controlled)</p>
          <h1>{data ? data.caseTitle : 'Instructor view'}</h1>
          <p className="muted">
            Session <code>{sessionId}</code>
            {data ? ` · ${data.persona.label} · epoch ${data.epoch}` : ''}
            {data?.exam ? ` · exam: ${data.exam.candidate}${data.exam.timedOut ? ' (time up)' : ''}` : ''}
            {data?.ended ? ' · ended' : ''}
          </p>
        </div>
        <div className="room-status">
          {data ? <ModeBadge mode={data.mode} /> : null}
          <span className={`status-dot status-dot--${error || !live ? 'offline' : 'online'}`} data-testid="instructor-poll-status" role="status">
            {!live ? 'Paused (tab hidden)' : error ? 'Not updating' : updatedAt ? 'Live, updates every 1.5 s' : 'Loading…'}
          </span>
        </div>
      </header>

      {error ? (
        <p className="notice notice--error" role="alert" data-testid="instructor-error">
          {error}
          {data ? ' Showing the last data received.' : ''}
        </p>
      ) : null}

      {!data ? (
        error ? null : (
          <section className="card" aria-busy="true">
            <p className="muted">Loading session…</p>
          </section>
        )
      ) : (
        <InstructorBody data={data} />
      )}
    </main>
  );
}

function InstructorBody({ data }: { data: InstructorView }) {
  const points = data.timeline.map((point) => ({ seq: point.seq, ...point.state }));
  return (
    <>
      {data.reviewStatus === 'draft' ? (
        <p className="notice notice--info">Synthetic case — pending medical review</p>
      ) : null}

      <div className="instructor-grid">
        <section className="card" aria-labelledby="state-heading">
          <h2 id="state-heading">Patient state</h2>
          <p>
            Emotion shown to the student:{' '}
            <span className={`pill pill--emotion pill--emotion-${data.emotion.label}`} data-testid="instructor-emotion" data-emotion={data.emotion.label}>
              {EMOTION_LABELS[data.emotion.label]}
            </span>
          </p>
          <Meter id="trust" label="Trust" value={data.emotion.state.trust} />
          <Meter id="anxiety" label="Anxiety" value={data.emotion.state.anxiety} />
          <Meter id="openness" label="Openness" value={data.emotion.state.openness} />
          <h3>Expected diagnosis</h3>
          <p data-testid="instructor-diagnosis">{data.expectedDiagnosis}</p>
        </section>

        <section className="card" aria-labelledby="timeline-heading">
          <h2 id="timeline-heading">Emotion timeline</h2>
          <EmotionChart points={points} title="Trust, anxiety and openness per turn" />
        </section>

        <section className="card" aria-labelledby="latency-heading">
          <h2 id="latency-heading">Latency</h2>
          <dl className="stats" data-testid="instructor-latency">
            <div>
              <dt>Engine, median</dt>
              <dd>{ms(data.latency.engineMedianMs)}</dd>
            </div>
            <div>
              <dt>First audio, median</dt>
              <dd>{ms(data.latency.firstAudioMedianMs)}</dd>
            </div>
            <div>
              <dt>First audio, p90</dt>
              <dd>{ms(data.latency.firstAudioP90Ms)}</dd>
            </div>
            <div>
              <dt>Samples</dt>
              <dd>{data.latency.samples}</dd>
            </div>
          </dl>
          <h3>Consistency flags</h3>
          {data.flags.length === 0 ? (
            <p className="muted" data-testid="instructor-flags">
              No flags raised.
            </p>
          ) : (
            <ul className="plain-list" data-testid="instructor-flags">
              {data.flags.map((item, index) => (
                <li key={`${item.seq}-${item.flag}-${index}`}>
                  <span className="tag tag--flag">Turn {item.seq}</span> {item.flag}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="card" aria-labelledby="facts-heading">
        <h2 id="facts-heading">Facts</h2>
        <div className="table-scroll" tabIndex={0} role="region" aria-labelledby="facts-heading">
          <table className="table" data-testid="fact-table">
            <thead>
              <tr>
                <th scope="col">Statement</th>
                <th scope="col">Category</th>
                <th scope="col">Mode</th>
                <th scope="col" className="num">
                  Min. trust
                </th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {data.facts.map((fact) => (
                <tr key={fact.factId} data-testid={`fact-row-${fact.factId}`} data-status={fact.status}>
                  <th scope="row">
                    {fact.statement}
                    <span className="fact-id">{fact.factId}</span>
                  </th>
                  <td>{CATEGORY_LABELS[fact.category]}</td>
                  <td>{fact.mode ? humanise(fact.mode) : '—'}</td>
                  <td className="num">{fact.minTrust == null ? '—' : fixed2(fact.minTrust)}</td>
                  <td>
                    <span className={`fact-status fact-status--${fact.status}`}>
                      {STATUS_LABELS[fact.status]}
                      {fact.disclosedAtSeq != null ? ` · turn ${fact.disclosedAtSeq}` : ''}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card" aria-labelledby="log-heading">
        <h2 id="log-heading">Turn event log</h2>
        {data.turns.length === 0 ? <p className="muted">No turns yet.</p> : null}
        <ol className="turn-log" data-testid="turn-log">
          {[...data.turns].reverse().map((turn) => (
            <TurnLogItem key={turn.turnId} turn={turn} />
          ))}
        </ol>
      </section>
    </>
  );
}

function Meter({ id, label, value }: { id: string; label: string; value: number }) {
  const percent = Math.round(Math.min(1, Math.max(0, value)) * 100);
  return (
    <div className="meter-row" data-testid={`instructor-${id}`} data-value={fixed2(value)}>
      <span className="meter-label" id={`meter-${id}`}>
        {label}
      </span>
      <div className="meter" role="meter" aria-labelledby={`meter-${id}`} aria-valuemin={0} aria-valuemax={1} aria-valuenow={Number(fixed2(value))}>
        <div className={`meter-fill meter-fill--${id}`} style={{ width: `${percent}%` }} />
      </div>
      <span className="meter-value">{fixed2(value)}</span>
    </div>
  );
}

function IdList({ label, ids }: { label: string; ids: readonly string[] }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        {ids.length === 0 ? (
          <span className="muted">none</span>
        ) : (
          ids.map((id, index) => (
            <code key={`${id}-${index}`} className="chip">
              {id}
            </code>
          ))
        )}
      </dd>
    </div>
  );
}

function ReasonRow({ reason }: { reason: EmotionReason }) {
  return (
    <li>
      <strong>{humanise(reason.act)}</strong>
      <span className="muted"> “{reason.evidence}”</span>
      <span className="deltas">
        trust {signed(reason.delta.trust)} · anxiety {signed(reason.delta.anxiety)} · openness {signed(reason.delta.openness)}
      </span>
      {reason.note ? <span className="muted"> — {reason.note}</span> : null}
    </li>
  );
}

function TurnLogItem({ turn }: { turn: TurnRecord }) {
  const { interpretation, disclosure, emotion } = turn;
  return (
    <li className="turn" data-testid={`turn-log-item-${turn.seq}`} data-status={turn.status}>
      <header className="turn-header">
        <span className="turn-seq">Turn {turn.seq}</span>
        <span className={`turn-status turn-status--${turn.status}`}>{humanise(turn.status)}</span>
        <span className="muted">
          {EMOTION_LABELS[emotion.label]} · engine {ms(turn.latency.engineMs)}
          {turn.latency.firstAudioMs != null ? ` · first audio ${ms(turn.latency.firstAudioMs)}` : ''} · source {turn.patient.source}
        </span>
      </header>
      <div className="turn-texts">
        <p>
          <span className="turn-who">Student</span>
          {turn.student ? (
            <>
              {turn.student.text}
              <span className="muted">
                {' '}
                ({turn.student.input}
                {turn.student.interruptedPatient ? ', interrupted the patient' : ''})
              </span>
            </>
          ) : (
            <span className="muted">— (opening line)</span>
          )}
        </p>
        <p>
          <span className="turn-who">Patient</span>
          {turn.patient.text}
        </p>
      </div>
      <dl className="turn-facts">
        <IdList label="Acts" ids={interpretation.acts} />
        <IdList label="Topics" ids={interpretation.topics} />
        <IdList label="Requested" ids={disclosure.requestedFactIds} />
        <IdList label="Eligible" ids={disclosure.eligibleFactIds} />
        <IdList label="Locked" ids={disclosure.lockedFactIds} />
        <IdList label="Communicated" ids={disclosure.communicatedFactIds} />
        {disclosure.communicatedVagueFactIds.length > 0 ? <IdList label="Hinted" ids={disclosure.communicatedVagueFactIds} /> : null}
        {interpretation.jargonTerms.length > 0 ? <IdList label="Jargon" ids={interpretation.jargonTerms} /> : null}
        {turn.validation.flags.length > 0 ? <IdList label="Flags" ids={turn.validation.flags} /> : null}
      </dl>
      {interpretation.injection ? <p className="tag tag--flag">Attempt to break the simulation detected</p> : null}
      {emotion.reasons.length > 0 ? (
        <ul className="reason-list">
          {emotion.reasons.map((reason, index) => (
            <ReasonRow key={`${reason.act}-${index}`} reason={reason} />
          ))}
        </ul>
      ) : (
        <p className="muted">No emotion change.</p>
      )}
    </li>
  );
}
