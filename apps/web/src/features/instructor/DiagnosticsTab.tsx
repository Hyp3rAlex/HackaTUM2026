import type { InstructorView, TurnRecord } from '@vip/shared';
import { useState } from 'react';
import { Accordion, Icon, StatusBadge } from '../../ui';
import { ms } from './format';

type Source = TurnRecord['patient']['source'];

const SOURCES: readonly { id: Source; label: string; hint: string }[] = [
  { id: 'template', label: 'Template', hint: 'Deterministic wording from the case file' },
  { id: 'llm', label: 'Language model', hint: 'Reply worded by the language model, facts from the engine' },
  { id: 'fallback', label: 'Fallback', hint: 'The validator rejected a model reply and used the template' },
];

export function sourceCounts(turns: readonly TurnRecord[]): Record<Source, number> {
  const counts: Record<Source, number> = { template: 0, llm: 0, fallback: 0 };
  for (const turn of turns) counts[turn.patient.source] += 1;
  return counts;
}

export function DiagnosticsTab({ data }: { data: InstructorView }) {
  const counts = sourceCounts(data.turns);
  const turns = [...data.turns].sort((a, b) => a.seq - b.seq);
  const slowest = Math.max(1, ...turns.map((turn) => turn.latency.engineMs));

  return (
    <div className="ins-diag">
      <section className="card ins-diag-latency" aria-labelledby="ins-latency-heading">
        <h2 id="ins-latency-heading">Response latency</h2>
        <dl className="ins-stats" data-testid="instructor-latency">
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
            <dt>Audio samples</dt>
            <dd>{data.latency.samples}</dd>
          </div>
        </dl>
        {data.latency.samples === 0 ? <p className="muted">No audio was played in this consultation, so there is no first-audio measurement.</p> : null}

        <h3 className="ins-subhead">Per turn</h3>
        {turns.length === 0 ? (
          <p className="muted">No turns yet.</p>
        ) : (
          <div className="table-scroll ins-latency-scroll" tabIndex={0} role="region" aria-label="Latency per turn">
            <table className="table ins-latency-table">
              <thead>
                <tr>
                  <th scope="col">Turn</th>
                  <th scope="col">Engine</th>
                  <th scope="col" className="num">
                    Engine
                  </th>
                  <th scope="col" className="num">
                    First audio
                  </th>
                  <th scope="col">Reply source</th>
                </tr>
              </thead>
              <tbody>
                {turns.map((turn) => (
                  <tr key={turn.turnId}>
                    <th scope="row">{turn.seq}</th>
                    <td className="ins-latency-bar" aria-hidden="true">
                      <span style={{ width: `${Math.max(2, Math.round((turn.latency.engineMs / slowest) * 100))}%` }} />
                    </td>
                    <td className="num">{ms(turn.latency.engineMs)}</td>
                    <td className="num">{ms(turn.latency.firstAudioMs)}</td>
                    <td>{turn.patient.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="ins-diag-side">
        <section className="card" aria-labelledby="ins-provider-heading">
          <h2 id="ins-provider-heading">Providers</h2>
          <dl className="ins-provider">
            <div>
              <dt>Mode</dt>
              <dd>
                <StatusBadge tone={data.mode === 'live' ? 'brand' : 'neutral'} icon={data.mode === 'live' ? 'sparkle' : 'layers'}>
                  {data.mode === 'live' ? 'Live' : 'Scripted'}
                </StatusBadge>
                <span>
                  {data.mode === 'live'
                    ? 'A language model assists with interpreting questions and wording replies. The engine decides every fact.'
                    : 'Deterministic engine. No language model and no paid service is involved.'}
                </span>
              </dd>
            </div>
            <div>
              <dt>Voice</dt>
              <dd>
                <span>Local speech synthesis. OpenAI Realtime voice is not implemented.</span>
              </dd>
            </div>
            <div>
              <dt>Session epoch</dt>
              <dd>
                <span>
                  <strong>{data.epoch}</strong> — {data.epoch === 0 ? 'never reset' : `reset ${data.epoch} ${data.epoch === 1 ? 'time' : 'times'}`}
                </span>
              </dd>
            </div>
          </dl>

          <h3 className="ins-subhead">Reply source</h3>
          <ul className="ins-sources" data-testid="instructor-sources">
            {SOURCES.map((source) => (
              <li key={source.id} data-source={source.id} data-count={counts[source.id]}>
                <strong>{counts[source.id]}</strong>
                <span>
                  {source.label}
                  <span className="ins-row-sub">{source.hint}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className={counts.fallback > 0 ? 'ins-fallback ins-fallback--on' : 'ins-fallback'}>
            <Icon name={counts.fallback > 0 ? 'alert' : 'check'} size={14} />
            {counts.fallback > 0
              ? `Language-model fallback used in ${counts.fallback} ${counts.fallback === 1 ? 'turn' : 'turns'}.`
              : 'No language-model fallback was needed.'}
          </p>
        </section>

        <section className="card" aria-labelledby="ins-flags-heading">
          <h2 id="ins-flags-heading">Consistency flags</h2>
          {data.flags.length === 0 ? (
            <p className="muted" data-testid="instructor-flags">
              No flags raised.
            </p>
          ) : (
            <ul className="ins-flags" data-testid="instructor-flags">
              {data.flags.map((item, index) => (
                <li key={`${item.seq}-${item.flag}-${index}`}>
                  <StatusBadge tone="danger" icon="flag">
                    Turn {item.seq}
                  </StatusBadge>
                  <span>{item.flag}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <RawLedger turns={data.turns} />
    </div>
  );
}

/** Pretty-printed ledger. Serialised only while open, so the 1.5 s poll stays cheap when it is closed. */
function RawLedger({ turns }: { turns: readonly TurnRecord[] }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<'idle' | 'done' | 'failed'>('idle');
  const json = open ? JSON.stringify(turns, null, 2) : '';

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(turns, null, 2));
      setCopied('done');
    } catch {
      setCopied('failed');
    }
  };

  return (
    <div className="ins-ledger">
      <Accordion
        title="Raw turn ledger"
        meta={`${turns.length} ${turns.length === 1 ? 'record' : 'records'} · JSON`}
        open={open}
        onToggle={(event) => setOpen(event.currentTarget.open)}
        data-testid="instructor-ledger"
      >
        <div className="ins-ledger-bar">
          <button type="button" className="btn btn--small" onClick={() => void copy()} data-testid="instructor-ledger-copy">
            <Icon name="layers" size={14} />
            Copy JSON
          </button>
          <span className="muted" role="status">
            {copied === 'done' ? 'Copied to the clipboard.' : copied === 'failed' ? 'Copying is not available in this browser.' : ''}
          </span>
        </div>
        <pre className="ins-json" tabIndex={0} aria-label="Turn ledger as JSON">
          {json}
        </pre>
      </Accordion>
    </div>
  );
}
