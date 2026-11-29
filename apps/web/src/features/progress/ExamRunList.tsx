import type { ExamRun } from '@vip/shared';
import { Icon, StatusBadge } from '../../ui';
import { formatDateTime } from './format';

/** Past exams as the candidate may see them: that they happened, never how they went. */
export function ExamRunList({ runs }: { runs: readonly ExamRun[] }) {
  return (
    <ol className="session-list">
      {runs.map((run) => (
        <li key={run.id} className="session-row" data-testid="exam-run-row">
          <div className="session-row-who">
            <span className="session-row-name">{run.patientName}</span>
            <span className="session-row-meta">
              <time dateTime={run.endedAt}>{formatDateTime(run.endedAt)}</time>
              <span aria-hidden="true"> · </span>
              <span>{run.persona}</span>
            </span>
          </div>
          <div className="exam-run-facts">
            <StatusBadge tone={run.receipt.timedOut ? 'warning' : 'success'} icon={run.receipt.timedOut ? 'clock' : 'check'}>
              {run.receipt.timedOut ? 'Time up — submitted automatically' : 'Submitted'}
            </StatusBadge>
            <span className="session-row-meta">
              Candidate {run.receipt.candidate} · {run.receipt.turns} {run.receipt.turns === 1 ? 'question' : 'questions'} · reference{' '}
              <code>{run.id.slice(0, 8)}</code>
            </span>
          </div>
          <div className="session-row-actions">
            <span className="session-row-meta exam-run-note">
              <Icon name="lock" size={14} /> Results are with your instructor
            </span>
          </div>
        </li>
      ))}
    </ol>
  );
}
