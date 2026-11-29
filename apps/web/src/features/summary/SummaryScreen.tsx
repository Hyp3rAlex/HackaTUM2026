import type { DocumentedSymptom, StickyNote, SummaryView, TranscriptLine } from '@vip/shared';
import { CATEGORY_LABELS, CATEGORY_ORDER, EMOTION_LABELS } from '../../app/labels';
import { Accordion, Icon, SectionHeader, StatusBadge, type Tone } from '../../ui';
import { EmotionChart } from '../charts/EmotionChart';
import { NotesBoard } from '../notes/NotesBoard';
import { ExportMenu } from './ExportMenu';
import { recommendNext, usePracticeHistory } from '../progress/history';

export interface SummaryLink {
  label: string;
  href: string;
}

interface Props {
  summary: SummaryView;
  /** When the consultation ended (ISO), for a stored summary. */
  recordedAt?: string;
  /** Same case and personality again. */
  again?: SummaryLink;
  /** Same case with another personality. */
  alternatives?: SummaryLink[];
  /** The sticky notes the student wrote during this consultation. */
  notes?: StickyNote[];
  /** What the student documented on the body map. */
  symptoms?: DocumentedSymptom[];
  /** What was said, as far as it was heard. */
  transcript?: TranscriptLine[];
  patientName?: string;
}

const EMOTION_TONE: Record<SummaryView['emotion']['endLabel'], Tone> = {
  neutral: 'neutral',
  guarded: 'warning',
  worried: 'warning',
  scared: 'danger',
  relieved: 'success',
};

function formatDate(iso: string | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return `${date.toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' })}, ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}

/** Learning feedback after a practice consultation. Shows only what `SummaryView` contains. */
export function SummaryScreen({ summary, recordedAt, again, alternatives = [], notes = [], symptoms = [], transcript = [], patientName = 'Patient' }: Props) {
  const { coverage, communication } = summary;
  const history = usePracticeHistory();
  const next = recommendNext(history);
  const date = formatDate(recordedAt);
  const firstName = patientName.split(' ')[0] ?? patientName;

  // One card per part of the history: what was found, what is still open, and what was only
  // half-answered or held back. Open topics are labels only; the answers stay hidden.
  const categoryOf = (topic: string) => summary.missedTopics.find((item) => item.topic === topic)?.category ?? summary.found.find((item) => item.topic === topic)?.category ?? null;
  const cards = CATEGORY_ORDER.map((category) => {
    const found = summary.found.filter((item) => item.category === category);
    const partial = summary.partiallyElicited.filter((item) => categoryOf(item.topic) === category);
    const withheld = summary.withheldTopics.filter((topic) => categoryOf(topic) === category);
    const flagged = new Set([...partial.map((item) => item.topic), ...withheld]);
    const open = [...new Set(summary.missedTopics.filter((item) => item.category === category).map((item) => item.topic))].filter((topic) => !flagged.has(topic));
    return { category, found, partial, withheld, open, total: found.length + partial.length + withheld.length + open.length };
  }).filter((card) => card.total > 0);
  // Half-answered or held-back topics the summary cannot place in a part of the history.
  const loosePartial = summary.partiallyElicited.filter((item) => categoryOf(item.topic) === null);
  const looseWithheld = summary.withheldTopics.filter((topic) => categoryOf(topic) === null);
  const stillOpen = cards.reduce((count, card) => count + card.open.length + card.partial.length + card.withheld.length, 0) + loosePartial.length + looseWithheld.length;
  const acts = communication.acts;
  const counters = [
    { label: 'open questions', value: acts.open_question ?? 0 },
    { label: 'empathy', value: acts.empathy ?? 0 },
    { label: communication.interruptions === 1 ? 'interruption' : 'interruptions', value: communication.interruptions },
    { label: communication.jargonTerms.length === 1 ? 'jargon term' : 'jargon terms', value: communication.jargonTerms.length },
  ];

  return (
    <div className="page page--wide fb" data-testid="summary">
      <SectionHeader
        eyebrow="Learning feedback"
        title={summary.caseTitle}
        description={[summary.persona, `${summary.turns} ${summary.turns === 1 ? 'turn' : 'turns'}`, date].filter(Boolean).join(' · ')}
        actions={
          <>
            <ExportMenu summary={summary} recordedAt={recordedAt} notes={notes} symptoms={symptoms} transcript={transcript} patientName={patientName} />
            <a className="btn btn--primary" data-testid="start-new" href={again?.href ?? '#/practice'}>
              {again?.label ?? 'Start a new consultation'}
              <Icon name="arrowRight" size={16} />
            </a>
          </>
        }
      />

      <div className="fb-tiles">
        <div className="fb-tile" data-testid="summary-coverage" data-found={coverage.found} data-total={coverage.total}>
          <p className="fb-tile-figure">
            {coverage.found} <span>of {coverage.total}</span>
          </p>
          <p className="fb-tile-label">key facts found</p>
        </div>
        <div className="fb-tile">
          <p className="fb-tile-figure">{stillOpen}</p>
          <p className="fb-tile-label">{stillOpen === 1 ? 'topic still open' : 'topics still open'}</p>
        </div>
        <div className="fb-tile">
          <p className="fb-tile-figure fb-tile-figure--word">
            <StatusBadge tone={EMOTION_TONE[summary.emotion.endLabel]} icon="heart">
              {EMOTION_LABELS[summary.emotion.endLabel]}
            </StatusBadge>
          </p>
          <p className="fb-tile-label">how {firstName} felt at the end</p>
        </div>
        <div className="fb-tile" data-testid="summary-communication">
          <ul className="fb-counters">
            {counters.map((counter) => (
              <li key={counter.label}>
                <strong>{counter.value}</strong> {counter.label}
              </li>
            ))}
          </ul>
          {communication.jargonTerms.length > 0 ? (
            <ul className="tag-list fb-jargon" data-testid="summary-jargon" aria-label="Medical terms you used">
              {communication.jargonTerms.map((term) => (
                <li key={term} className="tag">
                  {term}
                </li>
              ))}
            </ul>
          ) : (
            <p className="fb-tile-label">how you communicated</p>
          )}
        </div>
      </div>

      <div className="fb-cols">
        <div className="fb-main">
          <section aria-labelledby="fb-history-heading">
            <div className="fb-section-head">
              <h2 id="fb-history-heading">Your history taking</h2>
              <p className="muted">
                {stillOpen === 0
                  ? `What ${firstName} told you. Nothing was left open.`
                  : `What ${firstName} told you, and what is still open. The answers stay hidden so that you can still discover them.`}
              </p>
            </div>
            {loosePartial.length + looseWithheld.length > 0 ? (
              <div className="fb-loose">
                {loosePartial.map((item) => (
                  <Flag key={`p-${item.topic}`} kind="partial" topic={item.topic} quote={item.patientQuote} />
                ))}
                {looseWithheld.map((topic) => (
                  <Flag key={`w-${topic}`} kind="withheld" topic={topic} />
                ))}
              </div>
            ) : null}
            <div className="fb-hist-grid" data-testid="summary-history">
              {cards.map((card) => (
                <section key={card.category} className="fb-hist" aria-label={CATEGORY_LABELS[card.category]} data-testid={`found-${card.category}`}>
                  <h3>
                    {CATEGORY_LABELS[card.category]}
                    <span className={`fb-hist-count${card.found.length === card.total ? ' fb-hist-count--done' : ''}`}>
                      {card.found.length} of {card.total}
                    </span>
                  </h3>
                  <div className="fb-hist-bar" aria-hidden="true">
                    <span style={{ width: `${Math.round((card.found.length / card.total) * 100)}%` }} />
                  </div>
                  {card.found.length > 0 ? (
                    <ul className="fb-quotes">
                      {card.found.map((item, index) => (
                        <li key={`${item.topic}-${index}`}>
                          <span className="fb-quote-topic">
                            {item.topic}
                            {item.viaTrust ? (
                              <StatusBadge tone="brand" icon="heart">
                                Shared once trusted
                              </StatusBadge>
                            ) : null}
                          </span>
                          <q className="fb-quote">{item.patientQuote}</q>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {card.partial.map((item) => (
                    <Flag key={`p-${item.topic}`} kind="partial" topic={item.topic} quote={item.patientQuote} />
                  ))}
                  {card.withheld.map((topic) => (
                    <Flag key={`w-${topic}`} kind="withheld" topic={topic} />
                  ))}
                  {card.open.length > 0 ? (
                    <>
                      <p className="fb-hist-open">Still open</p>
                      <ul className="fb-chips" data-testid="summary-missed">
                        {card.open.map((topic) => (
                          <li key={topic}>{topic}</li>
                        ))}
                      </ul>
                    </>
                  ) : card.found.length === card.total ? (
                    <p className="fb-hist-done">
                      <Icon name="check" size={14} /> Everything covered
                    </p>
                  ) : null}
                </section>
              ))}
            </div>
          </section>

          {/* Notes board idea and component by Max Ernst: compare what you wrote with what was said. */}
          <Accordion title="Your notes" meta={`${notes.length} ${notes.length === 1 ? 'note' : 'notes'}`} defaultOpen={notes.length > 0} data-testid="summary-notes">
            <p className="muted">Compare what you wrote down with what the patient actually told you.</p>
            <NotesBoard notes={notes} readOnly />
          </Accordion>

          <Accordion title="Symptoms you documented" meta={`${symptoms.length} ${symptoms.length === 1 ? 'symptom' : 'symptoms'}`} defaultOpen={symptoms.length > 0} data-testid="summary-symptoms">
            {symptoms.length === 0 ? (
              <p className="muted">You did not document any symptoms on the body map.</p>
            ) : (
              <>
                <p className="muted">Your own entries from the body map. They are not checked and earn no score: compare them with what {firstName} told you.</p>
                <ul className="fb-symptoms">
                  {symptoms.map((symptom) => (
                    <li key={symptom.id} data-testid="summary-symptom">
                      <span className="fb-quote-topic">{symptom.label}</span>
                      {symptom.detail ? <p className="fb-symptom-detail">{symptom.detail}</p> : null}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Accordion>

          {transcript.length > 0 ? (
            <Accordion title="Transcript" meta={`${transcript.length} lines`} data-testid="summary-transcript">
              <ol className="fb-transcript">
                {transcript.map((line, index) => (
                  <li key={index} className={`fb-line fb-line--${line.role}`}>
                    <span className="fb-line-who">{line.role === 'student' ? 'You' : patientName}</span>
                    <span className="fb-line-text">
                      {line.text || <em>not heard</em>}
                      {line.interrupted ? <span className="fb-line-note"> — interrupted</span> : null}
                    </span>
                  </li>
                ))}
              </ol>
            </Accordion>
          ) : null}

          <nav className="fb-actions" aria-label="What next">
            {alternatives.map((link) => (
              <a key={link.href} className="btn" href={link.href}>
                {link.label}
              </a>
            ))}
            <a className="btn" href="#/progress">
              <Icon name="progress" size={16} />
              My progress
            </a>
          </nav>
          <p className="fb-disclaimer">
            <Icon name="info" size={14} />
            These are practice indicators from a simulation, not a grade or an assessment of your competence.
          </p>
        </div>

        <aside className="fb-rail" aria-label="What to do next">
          {next ? (
            <section className="fb-next" aria-labelledby="fb-next-heading" data-testid="summary-next">
              <p className="eyebrow">Recommended next practice objective</p>
              <h2 id="fb-next-heading">{next.title}</h2>
              <p>{next.detail}</p>
              <a className="btn btn--primary btn--small" href={again?.href ?? '#/practice'}>
                {again?.label ?? 'Start a new consultation'}
                <Icon name="arrowRight" size={14} />
              </a>
            </section>
          ) : null}

          {summary.tips.length > 0 ? (
            <section className="fb-railcard" aria-labelledby="fb-tips-heading" data-testid="summary-tips">
              <h2 id="fb-tips-heading">Coaching</h2>
              <ol className="fb-railtips">
                {summary.tips.map((tip) => (
                  <li key={tip.title} className={`fb-railtip fb-railtip--${tip.tone}`}>
                    <span className="fb-railtip-icon">
                      <Icon name={tip.tone === 'good' ? 'check' : 'target'} size={14} />
                    </span>
                    <div>
                      <p className="fb-railtip-title">
                        <span className="visually-hidden">{tip.tone === 'good' ? 'Went well: ' : 'To work on: '}</span>
                        {tip.title}
                      </p>
                      <p className="fb-railtip-detail">{tip.detail}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          ) : null}

          <section className="fb-railcard" aria-labelledby="fb-emotion-heading">
            <h2 id="fb-emotion-heading">Emotional development</h2>
            <EmotionChart points={summary.emotion.timeline} title="Patient trust, anxiety and openness over the turns of the consultation" />
            <p className="fb-rail-note">Variables of the simulation, not clinical measurements.</p>
          </section>
        </aside>
      </div>
    </div>
  );
}

/** A topic that was asked about but not fully answered. Never shows the answer itself. */
function Flag({ kind, topic, quote }: { kind: 'partial' | 'withheld'; topic: string; quote?: string }) {
  return (
    <p className={`fb-flag fb-flag--${kind}`} data-testid={kind === 'partial' ? 'summary-partial' : 'summary-withheld'}>
      <Icon name={kind === 'partial' ? 'eye' : 'lock'} size={14} />
      <span>
        <strong>{topic}</strong>
        {kind === 'partial' ? ' — a vague first answer, not followed up' : ' — asked before the patient trusted you enough'}
        {quote ? <q className="fb-flag-quote">{quote}</q> : null}
      </span>
    </p>
  );
}
