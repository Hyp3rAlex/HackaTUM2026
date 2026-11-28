import type { ExamReceipt } from '@vip/shared';

/** What a candidate sees after an exam: a receipt, not the results. */
export function ExamSubmittedScreen({ receipt, onStartNew }: { receipt: ExamReceipt; onStartNew: () => void }) {
  const time = new Date(receipt.submittedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return (
    <div className="shell">
      <header className="topbar glass">
        <span className="brand-mark" aria-hidden="true">
          VIP
        </span>
        <span className="topbar-title">Virtual Interview Patient</span>
        <div className="topbar-right">
          <span className="badge badge--exam">EXAM</span>
        </div>
      </header>
      <main className="welcome glass" data-testid="exam-submitted">
        <p className="eyebrow">Exam submitted</p>
        <h1 className="welcome-title">{receipt.timedOut ? 'Time is up' : 'Thank you'}</h1>
        <p className="lead">
          Your consultation has been submitted at {time}
          {receipt.timedOut ? ', when the time limit ended it' : ''}. Your instructor will go through the results with you.
        </p>
        <dl className="receipt">
          <dt>Candidate</dt>
          <dd data-testid="receipt-candidate">{receipt.candidate}</dd>
          <dt>Questions asked</dt>
          <dd>{receipt.turns}</dd>
          <dt>Reference</dt>
          <dd>
            <code>{receipt.sessionId.slice(0, 8)}</code>
          </dd>
        </dl>
        <div className="start-row">
          <button type="button" className="btn btn--pill" data-testid="start-new" onClick={onStartNew}>
            Back to the start
          </button>
        </div>
      </main>
      <p className="disclosure">The patient, voice and face are AI-generated. Educational simulation, not medical advice.</p>
    </div>
  );
}
