import { reviewHref, setupHref } from '../../app/useHashRoute';
import { Icon, ProgressBar } from '../../ui';
import { formatDateTime } from './format';
import type { PracticeRecord } from './history';

/** Past practice consultations as rows. `repeat` adds a link back to the same patient and personality. */
export function SessionList({ records, repeat = false }: { records: readonly PracticeRecord[]; repeat?: boolean }) {
  return (
    <ol className="session-list">
      {records.map((record) => {
        const { found, total } = record.summary.coverage;
        return (
          <li key={record.id} className="session-row" data-testid="session-row">
            <div className="session-row-who">
              <span className="session-row-name">{record.patientName}</span>
              <span className="session-row-meta">
                <time dateTime={record.endedAt}>{formatDateTime(record.endedAt)}</time>
                <span aria-hidden="true"> · </span>
                <span>{record.summary.persona}</span>
              </span>
            </div>
            <div className="session-row-coverage">
              <span className="session-row-figure">
                <strong>{found}</strong> of {total} key facts found
              </span>
              <ProgressBar value={found} max={total} label={`History coverage with ${record.patientName}`} />
            </div>
            <div className="session-row-actions">
              {repeat ? (
                <a className="stu-action" href={setupHref('practice', record.caseId, record.personaId)} aria-label={`Repeat the consultation with ${record.patientName}`}>
                  <Icon name="reset" size={16} />
                  Repeat
                </a>
              ) : null}
              <a className="stu-action stu-action--strong" href={reviewHref(record.id)} aria-label={`Review the consultation with ${record.patientName} from ${formatDateTime(record.endedAt)}`}>
                Review
                <Icon name="arrowRight" size={16} />
              </a>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
