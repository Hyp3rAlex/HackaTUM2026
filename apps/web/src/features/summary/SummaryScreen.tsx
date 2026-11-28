import type { SummaryView } from '@vip/shared';
import { CATEGORY_LABELS, CATEGORY_ORDER, EMOTION_LABELS, humanise } from '../../app/labels';
import { EmotionChart } from '../charts/EmotionChart';

export function SummaryScreen({ summary, onStartNew }: { summary: SummaryView; onStartNew: () => void }) {
  const { coverage, communication } = summary;
  const groups = CATEGORY_ORDER.map((category) => ({
    category,
    items: summary.found.filter((item) => item.category === category),
  })).filter((group) => group.items.length > 0);
  const acts = Object.entries(communication.acts)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1]);
  const ratio = coverage.total > 0 ? coverage.found / coverage.total : 0;

  return (
    <main className="page" data-testid="summary">
      <header className="page-header">
        <div>
          <p className="eyebrow">Consultation summary</p>
          <h1>{summary.caseTitle}</h1>
          <p className="muted">
            Patient personality: {summary.persona} · {summary.turns} {summary.turns === 1 ? 'turn' : 'turns'}
          </p>
        </div>
        <button type="button" className="btn btn--primary" data-testid="start-new" onClick={onStartNew}>
          Start a new consultation
        </button>
      </header>

      <section className="card coverage" aria-labelledby="coverage-heading">
        <h2 id="coverage-heading">History coverage</h2>
        <p className="coverage-figure" data-testid="summary-coverage" data-found={coverage.found} data-total={coverage.total}>
          <strong>{coverage.found}</strong> of <strong>{coverage.total}</strong> key facts found
        </p>
        <div
          className="meter"
          role="meter"
          aria-label="Key facts found"
          aria-valuemin={0}
          aria-valuemax={coverage.total}
          aria-valuenow={coverage.found}
        >
          <div className="meter-fill" style={{ width: `${Math.round(ratio * 100)}%` }} />
        </div>
      </section>

      {summary.tips.length > 0 ? (
        <section className="card" aria-labelledby="tips-heading" data-testid="summary-tips">
          <h2 id="tips-heading">{summary.tips.every((tip) => tip.tone === 'good') ? 'Feedback' : 'What to work on'}</h2>
          <ol className="tip-list">
            {summary.tips.map((tip) => (
              <li key={tip.title} className={`tip tip--${tip.tone}`}>
                <span className="tip-title">{tip.title}</span>
                <span className="tip-detail">{tip.detail}</span>
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      <div className="summary-grid">
        <section className="card" aria-labelledby="found-heading">
          <h2 id="found-heading">What you found</h2>
          {groups.length === 0 ? <p className="muted">No key facts were elicited in this consultation.</p> : null}
          {groups.map((group) => (
            <div key={group.category} className="found-group" data-testid={`found-${group.category}`}>
              <h3>{CATEGORY_LABELS[group.category]}</h3>
              <ul className="quote-list">
                {group.items.map((item, index) => (
                  <li key={`${item.topic}-${index}`}>
                    <span className="quote-topic">
                      {item.topic}
                      {item.viaTrust ? <span className="tag tag--trust">Shared once the patient trusted you</span> : null}
                    </span>
                    <q className="quote">{item.patientQuote}</q>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>

        <div className="summary-side">
          <section className="card" aria-labelledby="partial-heading">
            <h2 id="partial-heading">Partially elicited</h2>
            {summary.partiallyElicited.length === 0 ? (
              <p className="muted">Nothing was left half-answered.</p>
            ) : (
              <>
                <p className="muted">The patient gave a vague first answer and you did not follow up.</p>
                <ul className="quote-list" data-testid="summary-partial">
                  {summary.partiallyElicited.map((item, index) => (
                    <li key={`${item.topic}-${index}`}>
                      <span className="quote-topic">{item.topic}</span>
                      <q className="quote">{item.patientQuote}</q>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>

          <section className="card" aria-labelledby="missed-heading">
            <h2 id="missed-heading">Missed topics</h2>
            {summary.missedTopics.length === 0 ? (
              <p className="muted">You covered every topic of this case.</p>
            ) : (
              <ul className="plain-list" data-testid="summary-missed">
                {summary.missedTopics.map((item, index) => (
                  <li key={`${item.topic}-${index}`}>
                    Questions you could have asked about: <strong>{item.topic}</strong>
                    <span className="muted"> ({CATEGORY_LABELS[item.category]})</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card" aria-labelledby="withheld-heading">
            <h2 id="withheld-heading">Withheld by the patient</h2>
            {summary.withheldTopics.length === 0 ? (
              <p className="muted">The patient did not hold anything back that you asked about.</p>
            ) : (
              <>
                <p className="muted">You asked before the patient trusted you enough to answer.</p>
                <ul className="plain-list" data-testid="summary-withheld">
                  {summary.withheldTopics.map((topic) => (
                    <li key={topic}>
                      <strong>{topic}</strong> — asked before the patient trusted you
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        </div>
      </div>

      <div className="summary-grid">
        <section className="card" aria-labelledby="communication-heading">
          <h2 id="communication-heading">How you communicated</h2>
          {acts.length === 0 ? (
            <p className="muted">No communication behaviours were recorded.</p>
          ) : (
            <table className="table table--compact" data-testid="summary-acts">
              <thead>
                <tr>
                  <th scope="col">Behaviour</th>
                  <th scope="col" className="num">
                    Times
                  </th>
                </tr>
              </thead>
              <tbody>
                {acts.map(([act, count]) => (
                  <tr key={act}>
                    <th scope="row">{humanise(act)}</th>
                    <td className="num">{count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p>
            Interruptions of the patient: <strong>{communication.interruptions}</strong>
          </p>
          <h3>Medical jargon you used</h3>
          {communication.jargonTerms.length === 0 ? (
            <p className="muted">None — you kept to plain language.</p>
          ) : (
            <ul className="tag-list" data-testid="summary-jargon">
              {communication.jargonTerms.map((term) => (
                <li key={term} className="tag">
                  {term}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card" aria-labelledby="emotion-heading">
          <h2 id="emotion-heading">How the patient felt</h2>
          <p>
            At the end the patient seemed <strong>{EMOTION_LABELS[summary.emotion.endLabel].toLowerCase()}</strong>.
          </p>
          <EmotionChart points={summary.emotion.timeline} title="Patient trust, anxiety and openness over the turns of the consultation" />
        </section>
      </div>

      <p className="disclosure">
        The patient, voice and face are AI-generated. Educational simulation, not medical advice.
      </p>
    </main>
  );
}
