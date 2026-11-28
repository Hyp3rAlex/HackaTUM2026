import type { EmotionReason, InstructorFactView, InstructorView, TurnRecord } from '@vip/shared';
import { EMOTION_LABELS, humanise } from '../../app/labels';
import { Accordion, Icon, StatusBadge, type Tone } from '../../ui';
import { type TurnEvent, eventsBySeq } from './events';
import { factIndex } from './facts';
import { fixed2, ms, signed } from './format';

export type TurnOrder = 'newest' | 'oldest';

const STATUS_TONE: Record<TurnRecord['status'], Tone> = { complete: 'success', pending_playback: 'brand', interrupted: 'warning', cancelled: 'muted' };

const SOURCE_LABEL: Record<TurnRecord['patient']['source'], string> = {
  template: 'Reply from template',
  llm: 'Reply worded by language model',
  fallback: 'Validator replaced the reply',
};

interface Props {
  data: InstructorView;
  events: readonly TurnEvent[];
  order: TurnOrder;
  onOrder: (order: TurnOrder) => void;
}

export function ConversationTab({ data, events, order, onOrder }: Props) {
  const facts = factIndex(data.facts);
  const byTurn = eventsBySeq(events);
  const turns = [...data.turns].sort((a, b) => (order === 'newest' ? b.seq - a.seq : a.seq - b.seq));

  return (
    <div className="ins-conversation">
      <div className="ins-toolbar">
        <p className="muted">Each turn reads top to bottom: what the student said, how the patient model reacted, what was shared.</p>
        <div className="ins-filter" role="group" aria-label="Order of turns">
          {(['newest', 'oldest'] as const).map((value) => (
            <button
              key={value}
              type="button"
              className={`ins-filter-option${order === value ? ' ins-filter-option--on' : ''}`}
              aria-pressed={order === value}
              data-testid={`turn-order-${value}`}
              onClick={() => onOrder(value)}
            >
              {value === 'newest' ? 'Newest first' : 'Oldest first'}
            </button>
          ))}
        </div>
      </div>
      <h2 className="visually-hidden">Conversation timeline</h2>
      {turns.length === 0 ? <p className="muted">No turns yet.</p> : null}
      <ol className="ins-turns" data-testid="turn-log">
        {turns.map((turn) => (
          <TurnItem key={turn.turnId} turn={turn} facts={facts} events={byTurn.get(turn.seq)} />
        ))}
      </ol>
    </div>
  );
}

function TurnItem({ turn, facts, events }: { turn: TurnRecord; facts: Map<string, InstructorFactView>; events: readonly TurnEvent[] | undefined }) {
  const { interpretation, disclosure, emotion } = turn;
  return (
    <li className="ins-turn" data-testid={`turn-log-item-${turn.seq}`} data-status={turn.status}>
      <div className="ins-turn-rail" aria-hidden="true">
        <span className="ins-turn-dot">{turn.seq}</span>
      </div>
      <article className="ins-turn-body" aria-label={`Turn ${turn.seq}`}>
        <header className="ins-turn-head">
          <h3 className="ins-turn-title">{turn.student ? `Turn ${turn.seq}` : `Turn ${turn.seq} · opening line`}</h3>
          <StatusBadge tone={STATUS_TONE[turn.status]}>{humanise(turn.status)}</StatusBadge>
          <span className="ins-turn-after">Patient afterwards: {EMOTION_LABELS[emotion.label]}</span>
        </header>

        {events && events.length > 0 ? (
          <ul className="ins-turn-events">
            {events.map((event) => (
              <li key={event.id} className={`ins-turn-event ins-turn-event--${event.tone}`}>
                <Icon name={event.tone === 'positive' ? 'heart' : event.tone === 'negative' ? 'alert' : 'lock'} size={14} />
                {event.label}
              </li>
            ))}
          </ul>
        ) : null}

        {interpretation.injection ? (
          <p className="notice notice--warning ins-turn-notice">
            <span className="ins-notice-text">
              <Icon name="alert" size={16} />
              Attempt to break the simulation detected
            </span>
          </p>
        ) : null}

        <div className="ins-step">
          <p className="ins-step-label">Student said</p>
          {turn.student ? (
            <>
              <p className="ins-said">{turn.student.text}</p>
              <p className="ins-step-meta">
                {turn.student.input === 'voice' ? 'Spoken' : 'Typed'}
                {turn.student.interruptedPatient ? ' · interrupted the patient' : ''}
              </p>
              {interpretation.acts.length > 0 || interpretation.jargonTerms.length > 0 ? (
                <ul className="ins-chips" aria-label="Detected behaviours">
                  {interpretation.acts.map((act) => (
                    <li key={act} className="tag">
                      {humanise(act)}
                    </li>
                  ))}
                  {interpretation.jargonTerms.map((term) => (
                    <li key={`jargon-${term}`} className="tag ins-tag-jargon">
                      jargon: {term}
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          ) : (
            <p className="ins-step-meta">Nothing — the patient opens the consultation.</p>
          )}
        </div>

        <div className="ins-step">
          <p className="ins-step-label">Effect on the patient</p>
          {emotion.reasons.length === 0 ? (
            <p className="ins-step-meta">No emotion change</p>
          ) : (
            <>
              <ul className="ins-reasons">
                {emotion.reasons.map((reason, index) => (
                  <Reason key={`${reason.act}-${index}`} reason={reason} />
                ))}
              </ul>
              <p className="ins-step-meta">
                Trust {fixed2(emotion.before.trust)} → {fixed2(emotion.after.trust)} · anxiety {fixed2(emotion.before.anxiety)} → {fixed2(emotion.after.anxiety)} · openness{' '}
                {fixed2(emotion.before.openness)} → {fixed2(emotion.after.openness)}
              </p>
            </>
          )}
        </div>

        <div className="ins-step">
          <p className="ins-step-label">Patient replied</p>
          <p className="ins-replied">{turn.patient.text}</p>
          <p className="ins-step-meta">{SOURCE_LABEL[turn.patient.source]}</p>
        </div>

        {interpretation.topics.length > 0 ? (
          <div className="ins-step ins-step--inline">
            <p className="ins-step-label">Topics addressed</p>
            <ul className="ins-chips">
              {interpretation.topics.map((topic) => (
                <li key={topic} className="tag">
                  {humanise(topic)}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <FactOutcome label="Newly disclosed" tone="success" icon="check" ids={disclosure.communicatedFactIds} facts={facts} />
        <FactOutcome label="Only hinted at" tone="warning" icon="eye" ids={disclosure.communicatedVagueFactIds} facts={facts} />
        <FactOutcome label="Stayed locked" tone="danger" icon="lock" ids={disclosure.lockedFactIds} facts={facts} showThreshold />

        {turn.validation.flags.length > 0 ? (
          <div className="ins-step ins-step--inline">
            <p className="ins-step-label">Consistency flags</p>
            <ul className="ins-chips">
              {turn.validation.flags.map((flag, index) => (
                <li key={`${flag}-${index}`} className="tag tag--flag">
                  {flag}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <Accordion title="Technical detail" meta={`engine ${ms(turn.latency.engineMs)}`}>
          <dl className="ins-tech">
            <IdList label="Requested fact ids" ids={disclosure.requestedFactIds} />
            <IdList label="Eligible fact ids" ids={disclosure.eligibleFactIds} />
            <IdList label="Locked fact ids" ids={disclosure.lockedFactIds} />
            <IdList label="Communicated fact ids" ids={disclosure.communicatedFactIds} />
            <IdList label="Raw acts" ids={interpretation.acts} />
            <div>
              <dt>Latency</dt>
              <dd>
                engine {ms(turn.latency.engineMs)}
                {turn.latency.firstAudioMs != null ? ` · first audio ${ms(turn.latency.firstAudioMs)}` : ' · no audio played'}
              </dd>
            </div>
            <div>
              <dt>Recorded</dt>
              <dd>
                {new Date(turn.at).toLocaleTimeString()} · epoch {turn.epoch} · {turn.interpretation.isQuestion ? 'question' : 'statement'}
              </dd>
            </div>
          </dl>
          <div className="table-scroll" tabIndex={0} role="region" aria-label={`Reply segments of turn ${turn.seq}`}>
            <table className="table ins-segments">
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">Kind</th>
                  <th scope="col">Heard</th>
                  <th scope="col">Text</th>
                </tr>
              </thead>
              <tbody>
                {turn.patient.segments.map((segment) => (
                  <tr key={segment.index}>
                    <td>{segment.index}</td>
                    <td>{humanise(segment.kind)}</td>
                    <td>{humanise(segment.heard)}</td>
                    <td>{segment.text}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Accordion>
      </article>
    </li>
  );
}

function Reason({ reason }: { reason: EmotionReason }) {
  return (
    <li className="ins-reason">
      <span className="ins-reason-what">
        <strong>{humanise(reason.act)}</strong> <q>{reason.evidence}</q>
        {reason.note ? <span className="ins-reason-note"> — {reason.note}</span> : null}
      </span>
      <span className="ins-deltas">
        <Delta label="trust" value={reason.delta.trust} />
        <Delta label="anxiety" value={reason.delta.anxiety} inverted />
        <Delta label="openness" value={reason.delta.openness} />
      </span>
    </li>
  );
}

/** Signed change. For anxiety a rise is the unfavourable direction. */
function Delta({ label, value, inverted = false }: { label: string; value: number; inverted?: boolean }) {
  const rounded = Math.round(value * 100) / 100;
  const direction = rounded === 0 ? 'flat' : rounded > 0 !== inverted ? 'good' : 'bad';
  return (
    <span className={`ins-delta ins-delta--${direction}`}>
      {label} {signed(value)}
    </span>
  );
}

function FactOutcome({
  label,
  tone,
  icon,
  ids,
  facts,
  showThreshold = false,
}: {
  label: string;
  tone: Tone;
  icon: 'check' | 'eye' | 'lock';
  ids: readonly string[];
  facts: Map<string, InstructorFactView>;
  showThreshold?: boolean;
}) {
  if (ids.length === 0) return null;
  return (
    <div className="ins-step ins-step--inline">
      <p className="ins-step-label">
        <StatusBadge tone={tone} icon={icon}>
          {label}
        </StatusBadge>
      </p>
      <ul className="ins-outcomes">
        {ids.map((id, index) => {
          const fact = facts.get(id);
          return (
            <li key={`${id}-${index}`}>
              {fact ? fact.statement : id}
              <span className="ins-row-sub">
                <code>{id}</code>
                {showThreshold && fact?.minTrust != null ? ` · needs trust ≥ ${fixed2(fact.minTrust)}` : ''}
              </span>
            </li>
          );
        })}
      </ul>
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
