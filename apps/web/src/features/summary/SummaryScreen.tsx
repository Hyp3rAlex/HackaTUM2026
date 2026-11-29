import type { StickyNote, SummaryView, TranscriptLine } from '@vip/shared';
import { CATEGORY_LABELS, CATEGORY_ORDER, EMOTION_LABELS, humanise } from '../../app/labels';
import { Accordion, Icon, ProgressRing, SectionHeader, StatusBadge, type Tone } from '../../ui';
import { EmotionChart } from '../charts/EmotionChart';
import { NotesBoard } from '../notes/NotesBoard';
import { ExportMenu } from './ExportMenu';
import { recommendNext, usePracticeHistory } from '../progress/history';
import { categoryCoverage, rankActs } from './summary';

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
export function SummaryScreen({ summary, recordedAt, again, alternatives = [], notes = [], transcript = [], patientName = 'Patient' }: Props) {
  const { coverage, communication } = summary;
  const history = usePracticeHistory();
  const next = recommendNext(history);
  const categories = categoryCoverage(summary);
  const acts = rankActs(communication.acts);
  const mostFrequent = acts[0]?.count ?? 0;
  const date = formatDate(recordedAt);
  // Topics nobody asked about, grouped by part of the history; each topic once.
  const missedByCategory = CATEGORY_ORDER.map((category) => ({ category, topics: [...new Set(summary.missedTopics.filter((item) => item.category === category).map((item) => item.topic))] })).filter((group) => group.topics.length > 0);
  const opportunities = summary.partiallyElicited.length + summary.missedTopics.length + summary.withheldTopics.length;

  return (
    <div className="page fb" data-testid="summary">
      <SectionHeader
        eyebrow="Learning feedback"
        title={summary.caseTitle}
        description="What you found out, how you communicated, and what to try next."
        actions={
          <a className="btn btn--primary" data-testid="start-new" href={again?.href ?? '#/practice'}>
            {again?.label ?? 'Start a new consultation'}
            <Icon name="arrowRight" size={16} />
          </a>
        }
      />

      <section className="card fb-hero" aria-labelledby="fb-outcome-heading">
        <div className="fb-hero-ring" data-testid="summary-coverage" data-found={coverage.found} data-total={coverage.total}>
          <ProgressRing value={coverage.found} max={coverage.total} size={148} label="Key facts found">
            <span className="fb-ring-figure">{coverage.found}</span>
            <span className="fb-ring-total">of {coverage.total}</span>
          </ProgressRing>
          <p className="fb-hero-caption">
            <strong>
              {coverage.found} of {coverage.total}
            </strong>{' '}
            key facts found
          </p>
        </div>
        <div className="fb-hero-text">
          <h2 id="fb-outcome-heading">Consultation outcome</h2>
          <p className="fb-hero-emotion">
            At the end the patient seemed
            <StatusBadge tone={EMOTION_TONE[summary.emotion.endLabel]} icon="heart">
              {EMOTION_LABELS[summary.emotion.endLabel]}
            </StatusBadge>
          </p>
          <dl className="fb-facts">
            <div>
              <dt>Patient personality</dt>
              <dd>{summary.persona}</dd>
            </div>
            <div>
              <dt>Length</dt>
              <dd>
                {summary.turns} {summary.turns === 1 ? 'turn' : 'turns'}
              </dd>
            </div>
            {date ? (
              <div>
                <dt>Recorded</dt>
                <dd>{date}</dd>
              </div>
            ) : null}
          </dl>
          <p className="fb-disclaimer">
            <Icon name="info" size={14} />
            These are practice indicators from a simulation, not a grade or an assessment of your competence.
          </p>
        </div>
      </section>

      <div className="fb-split">
        {summary.tips.length > 0 ? (
          <section aria-labelledby="fb-tips-heading" data-testid="summary-tips" className="fb-tips">
            <h2 id="fb-tips-heading">Coaching for this consultation</h2>
            <ol className="fb-tip-list">
              {summary.tips.map((tip) => (
                <li key={tip.title} className={`fb-tip fb-tip--${tip.tone}`}>
                  <span className="fb-tip-icon">
                    <Icon name={tip.tone === 'good' ? 'check' : 'target'} size={16} />
                  </span>
                  <div>
                    <p className="fb-tip-kind">{tip.tone === 'good' ? 'Went well' : 'To work on'}</p>
                    <p className="fb-tip-title">{tip.title}</p>
                    <p className="fb-tip-detail">{tip.detail}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        ) : null}

        {next ? (
          <aside className="fb-next" aria-labelledby="fb-next-heading" data-testid="summary-next">
            <p className="eyebrow">Recommended next practice objective</p>
            <h2 id="fb-next-heading">{next.title}</h2>
            <p>{next.detail}</p>
            <p className="fb-next-basis">{next.basis}</p>
          </aside>
        ) : null}
      </div>

      <section className="card" aria-labelledby="fb-found-heading">
        <div className="fb-card-head">
          <h2 id="fb-found-heading">History coverage by category</h2>
          <p className="muted">What the patient told you, in their own words.</p>
        </div>
        {summary.found.length === 0 ? <p className="muted">No key facts were elicited in this consultation.</p> : null}
        <div className="fb-categories">
          {categories.map((group) =>
            group.found.length > 0 ? (
              <div key={group.category} className="fb-category" data-testid={`found-${group.category}`}>
                <h3>
                  {CATEGORY_LABELS[group.category]}
                  <span className="fb-category-count">
                    {group.found.length} found{group.missed > 0 ? ` · ${group.missed} still open` : ''}
                  </span>
                </h3>
                <ul className="fb-quotes">
                  {group.found.map((item, index) => (
                    <li key={`${item.topic}-${index}`}>
                      <span className="fb-quote-topic">
                        {item.topic}
                        {item.viaTrust ? (
                          <StatusBadge tone="brand" icon="heart">
                            Shared once the patient trusted you
                          </StatusBadge>
                        ) : null}
                      </span>
                      <q className="fb-quote">{item.patientQuote}</q>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <div key={group.category} className="fb-category fb-category--empty">
                <h3>
                  {CATEGORY_LABELS[group.category]}
                  <span className="fb-category-count">
                    Nothing found yet · {group.missed} still open
                  </span>
                </h3>
              </div>
            ),
          )}
        </div>
      </section>

      <section aria-labelledby="fb-opps-heading" className="fb-opps">
        <div className="fb-card-head">
          <h2 id="fb-opps-heading">Learning opportunities</h2>
          <p className="muted">
            {opportunities === 0 ? 'Nothing was left open in this consultation.' : 'Topics to pick up next time. The answers stay hidden so that you can still discover them.'}
          </p>
        </div>
        <div className="fb-opps-grid">
          <div className="fb-opp">
            <h3>
              <Icon name="eye" size={16} /> Partially elicited
            </h3>
            {summary.partiallyElicited.length === 0 ? (
              <p className="muted">Nothing was left half-answered.</p>
            ) : (
              <>
                <p className="muted">The patient gave a vague first answer and you did not follow up.</p>
                <ul className="fb-quotes" data-testid="summary-partial">
                  {summary.partiallyElicited.map((item, index) => (
                    <li key={`${item.topic}-${index}`}>
                      <span className="fb-quote-topic">{item.topic}</span>
                      <q className="fb-quote">{item.patientQuote}</q>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>

          <div className="fb-opp">
            <h3>
              <Icon name="lock" size={16} /> Held back by the patient
            </h3>
            {summary.withheldTopics.length === 0 ? (
              <p className="muted">The patient did not hold anything back that you asked about.</p>
            ) : (
              <>
                <p className="muted">You asked before the patient trusted you enough to answer.</p>
                <ul className="fb-list" data-testid="summary-withheld">
                  {summary.withheldTopics.map((topic) => (
                    <li key={topic}>
                      <strong>{topic}</strong> — asked before the patient trusted you
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>

          <div className="fb-opp fb-opp--wide">
            <h3>
              <Icon name="search" size={16} /> Not yet explored
            </h3>
            {summary.missedTopics.length === 0 ? (
              <p className="muted">You covered every topic of this case.</p>
            ) : (
              <>
                <p className="muted">Questions you could have asked about:</p>
                <div className="fb-missed" data-testid="summary-missed">
                  {missedByCategory.map(({ category, topics }) => (
                    <section key={category} className="fb-missed-group" aria-label={CATEGORY_LABELS[category]}>
                      <h4>
                        {CATEGORY_LABELS[category]}
                        <span className="fb-missed-count">{topics.length}</span>
                      </h4>
                      <ul className="fb-chips">
                        {topics.map((topic) => (
                          <li key={topic}>{topic}</li>
                        ))}
                      </ul>
                    </section>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </section>

      <div className="fb-pair">
        <section className="card" aria-labelledby="fb-comm-heading">
          <h2 id="fb-comm-heading">Communication behaviours</h2>
          {acts.length === 0 ? (
            <p className="muted">No communication behaviours were recorded.</p>
          ) : (
            <ul className="fb-bars" data-testid="summary-acts">
              {acts.map(({ act, count }) => (
                <li key={act} data-act={act} data-count={count}>
                  <span className="fb-bar-label">{humanise(act)}</span>
                  <span className="fb-bar-track" aria-hidden="true">
                    <span className="fb-bar-fill" style={{ width: `${Math.round((count / mostFrequent) * 100)}%` }} />
                  </span>
                  <span className="fb-bar-value">
                    {count}
                    <span className="visually-hidden"> {count === 1 ? 'time' : 'times'}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <dl className="fb-comm-facts">
            <div>
              <dt>Interruptions of the patient</dt>
              <dd>{communication.interruptions}</dd>
            </div>
            <div>
              <dt>Medical jargon</dt>
              <dd>
                {communication.jargonTerms.length === 0 ? (
                  <span className="muted">None — you kept to plain language.</span>
                ) : (
                  <ul className="tag-list" data-testid="summary-jargon">
                    {communication.jargonTerms.map((term) => (
                      <li key={term} className="tag">
                        {term}
                      </li>
                    ))}
                  </ul>
                )}
              </dd>
            </div>
          </dl>
          {acts.length > 0 ? (
            <Accordion title="All behaviours as a table">
              <table className="table table--compact">
                <thead>
                  <tr>
                    <th scope="col">Behaviour</th>
                    <th scope="col" className="num">
                      Times
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(communication.acts).map(([act, count]) => (
                    <tr key={act}>
                      <th scope="row">{humanise(act)}</th>
                      <td className="num">{count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Accordion>
          ) : null}
        </section>

        <section className="card" aria-labelledby="fb-emotion-heading">
          <h2 id="fb-emotion-heading">Emotional development</h2>
          <p className="muted">Trust, anxiety and openness are variables of the simulation, not clinical measurements.</p>
          <EmotionChart points={summary.emotion.timeline} title="Patient trust, anxiety and openness over the turns of the consultation" />
        </section>
      </div>

      {/* Notes board idea and component by Max Ernst: compare what you wrote with what was said. */}
      <section className="card fb-notes" aria-labelledby="fb-notes-heading" data-testid="summary-notes">
        <h2 id="fb-notes-heading">Your notes</h2>
        <p className="muted">Compare what you wrote down with what the patient actually told you.</p>
        <NotesBoard notes={notes} readOnly />
      </section>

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

      <ExportMenu summary={summary} recordedAt={recordedAt} notes={notes} transcript={transcript} patientName={patientName} />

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
    </div>
  );
}
