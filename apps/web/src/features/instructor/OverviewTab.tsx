import type { InstructorView } from '@vip/shared';
import { CATEGORY_LABELS, EMOTION_LABELS } from '../../app/labels';
import { Icon, type IconName, ProgressBar, StatusBadge, type Tone } from '../../ui';
import { EmotionChart } from '../charts/EmotionChart';
import { type EventTone, type TurnEvent, eventMarkers } from './events';
import { type Coverage, factIndex } from './facts';
import { fixed2 } from './format';

const EMOTION_TONE: Record<InstructorView['emotion']['label'], Tone> = {
  neutral: 'neutral',
  guarded: 'warning',
  worried: 'warning',
  scared: 'danger',
  relieved: 'success',
};

const EVENT_ICON: Record<EventTone, IconName> = { positive: 'heart', negative: 'alert', neutral: 'lock' };
const EVENT_WORD: Record<EventTone, string> = { positive: 'Gain', negative: 'Loss', neutral: 'Withheld' };

/** How many of the most recent disclosures the overview lists. */
const RECENT_DISCLOSURES = 6;

export function OverviewTab({ data, events, coverage }: { data: InstructorView; events: readonly TurnEvent[]; coverage: Coverage }) {
  const points = data.timeline.map((point) => ({ seq: point.seq, ...point.state }));
  const facts = factIndex(data.facts);
  // A fact counts as new in the turn it was first heard; a full answer replaces an earlier hint.
  const first = new Map<string, { seq: number; id: string; vague: boolean }>();
  for (const turn of [...data.turns].sort((a, b) => a.seq - b.seq)) {
    for (const id of turn.disclosure.communicatedVagueFactIds) if (!first.has(id)) first.set(id, { seq: turn.seq, id, vague: true });
    for (const id of turn.disclosure.communicatedFactIds) if (first.get(id)?.vague !== false) first.set(id, { seq: turn.seq, id, vague: false });
  }
  const recent = [...first.values()].sort((a, b) => b.seq - a.seq).slice(0, RECENT_DISCLOSURES);

  return (
    <div className="ins-overview">
      <section className="card ins-centre" aria-labelledby="ins-timeline-heading">
        <div className="ins-card-head">
          <h2 id="ins-timeline-heading">Emotional development</h2>
          <p className="muted">Simulation variables per turn. Marked turns are explained below.</p>
        </div>
        <EmotionChart points={points} title="Trust, anxiety and openness per turn" markers={eventMarkers(events)} variant="wide" />

        <h3 className="ins-subhead">Key moments</h3>
        {events.length === 0 ? (
          <p className="muted">Nothing significant yet: no empathic or dismissive remark, no large trust change, no trust-gated question.</p>
        ) : (
          <ol className="ins-events" data-testid="instructor-events">
            {events.map((event) => (
              <li key={event.id} className={`ins-event ins-event--${event.tone}`} data-kind={event.kind}>
                <span className="ins-event-icon">
                  <Icon name={EVENT_ICON[event.tone]} size={14} />
                </span>
                <span className="ins-event-turn">Turn {event.seq}</span>
                <span className="ins-event-text">
                  <span className="visually-hidden">{EVENT_WORD[event.tone]}: </span>
                  {event.label}
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>

      <aside className="card ins-side" aria-label="Current state of the consultation">
        <section aria-labelledby="ins-state-heading">
          <h2 id="ins-state-heading">Patient right now</h2>
          <p className="ins-emotion">
            <span className="muted">Shown to the student as</span>
            <StatusBadge tone={EMOTION_TONE[data.emotion.label]} data-testid="instructor-emotion" data-emotion={data.emotion.label}>
              {EMOTION_LABELS[data.emotion.label]}
            </StatusBadge>
          </p>
          <Meter id="trust" label="Trust" value={data.emotion.state.trust} />
          <Meter id="anxiety" label="Anxiety" value={data.emotion.state.anxiety} />
          <Meter id="openness" label="Openness" value={data.emotion.state.openness} />
        </section>

        <section aria-labelledby="ins-coverage-heading" className="ins-side-section">
          <h2 id="ins-coverage-heading">History coverage</h2>
          <p className="ins-figure" data-testid="instructor-coverage" data-disclosed={coverage.disclosed} data-disclosable={coverage.disclosable}>
            <strong>{coverage.disclosed}</strong>
            <span>of {coverage.disclosable} disclosable facts shared</span>
          </p>
          <ProgressBar value={coverage.disclosed} max={coverage.disclosable} label="Disclosed facts" tone="success" />
          <ul className="ins-counts">
            <li>
              <Icon name="eye" size={14} /> <strong>{coverage.hinted}</strong> hinted
            </li>
            <li>
              <Icon name="lock" size={14} /> <strong>{coverage.locked}</strong> locked
            </li>
            <li>
              <Icon name="eyeOff" size={14} /> <strong>{coverage.hidden}</strong> not asked
            </li>
          </ul>
        </section>

        <section aria-labelledby="ins-diagnosis-heading" className="ins-side-section">
          <h2 id="ins-diagnosis-heading">Expected diagnosis</h2>
          <p data-testid="instructor-diagnosis">{data.expectedDiagnosis}</p>
        </section>
      </aside>

      <section className="ins-recent" aria-labelledby="ins-recent-heading">
        <h2 id="ins-recent-heading">Newly disclosed information</h2>
        {recent.length === 0 ? (
          <p className="muted">The patient has not shared a clinical fact yet.</p>
        ) : (
          <ul className="ins-rows" data-testid="instructor-recent">
            {recent.map((item) => {
              const fact = facts.get(item.id);
              return (
                <li key={`${item.seq}-${item.id}-${item.vague ? 'v' : 'f'}`} className="ins-row">
                  <span className="ins-row-turn">Turn {item.seq}</span>
                  <span className="ins-row-main">
                    {fact ? fact.statement : item.id}
                    <span className="ins-row-sub">
                      {fact ? `${CATEGORY_LABELS[fact.category]} · ` : ''}
                      <code>{item.id}</code>
                    </span>
                  </span>
                  <StatusBadge tone={item.vague ? 'warning' : 'success'} icon={item.vague ? 'eye' : 'check'}>
                    {item.vague ? 'Hinted' : 'Disclosed'}
                  </StatusBadge>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

function Meter({ id, label, value }: { id: string; label: string; value: number }) {
  const percent = Math.round(Math.min(1, Math.max(0, value)) * 100);
  return (
    <div className="meter-row" data-testid={`instructor-${id}`} data-value={fixed2(value)}>
      <span className="meter-label" id={`ins-meter-${id}`}>
        {label}
      </span>
      <div className="meter" role="meter" aria-labelledby={`ins-meter-${id}`} aria-valuemin={0} aria-valuemax={1} aria-valuenow={Number(fixed2(value))}>
        <div className={`meter-fill meter-fill--${id}`} style={{ width: `${percent}%` }} />
      </div>
      <span className="meter-value">{fixed2(value)}</span>
    </div>
  );
}
