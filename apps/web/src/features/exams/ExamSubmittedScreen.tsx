import type { ExamReceipt } from '@vip/shared';
import { Icon } from '../../ui';

/** What a candidate sees after an exam: a receipt, not the results. */
export function ExamSubmittedScreen({ receipt, onStartNew }: { receipt: ExamReceipt; onStartNew: () => void }) {
  const submitted = new Date(receipt.submittedAt);
  const time = submitted.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const date = submitted.toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' });
  return (
    <div className="page page--narrow exam-receipt-page">
      <section className="card exam-receipt" data-testid="exam-submitted" aria-labelledby="exam-receipt-heading">
        <span className={`exam-receipt-icon${receipt.timedOut ? ' exam-receipt-icon--timeout' : ''}`}>
          <Icon name={receipt.timedOut ? 'clock' : 'check'} size={28} />
        </span>
        <p className="eyebrow">Examination receipt</p>
        <h1 id="exam-receipt-heading">{receipt.timedOut ? 'Time is up — your examination was submitted automatically' : 'Examination submitted'}</h1>
        <p className="lead">Your consultation has been recorded. You can close this page.</p>

        <dl className="exam-receipt-facts">
          <div>
            <dt>Candidate</dt>
            <dd data-testid="receipt-candidate">{receipt.candidate}</dd>
          </div>
          <div>
            <dt>Submitted</dt>
            <dd>
              {time}, {date}
            </dd>
          </div>
          <div>
            <dt>Questions asked</dt>
            <dd>{receipt.turns}</dd>
          </div>
          <div>
            <dt>Reference</dt>
            <dd>
              <code>{receipt.sessionId.slice(0, 8)}</code>
            </dd>
          </div>
        </dl>

        <div className="exam-receipt-next">
          <h2>What happens next</h2>
          <ul>
            <li>Your results go to your instructor, who will go through them with you.</li>
            <li>No feedback is shown to candidates after an examination.</li>
            <li>Keep the reference above in case you need to ask about this attempt.</li>
          </ul>
        </div>

        <p className="exam-receipt-note">
          <Icon name="info" size={14} />
          Sentia is a practice tool. This is not an accredited examination.
        </p>

        <button type="button" className="btn btn--primary" data-testid="start-new" onClick={onStartNew}>
          Back to the overview
        </button>
      </section>
    </div>
  );
}
