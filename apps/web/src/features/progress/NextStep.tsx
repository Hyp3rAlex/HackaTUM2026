import { setupHref } from '../../app/useHashRoute';
import { Icon } from '../../ui';
import { type PracticeRecord, recommendNext } from './history';

/** One suggestion derived from the latest stored summary. Renders nothing without history. */
export function NextStep({ records }: { records: readonly PracticeRecord[] }) {
  const recommendation = recommendNext(records);
  const latest = records[0];
  if (!recommendation || !latest) return null;
  return (
    <section className="next-step" aria-labelledby="next-step-title" data-testid="next-step">
      <p className="next-step-eyebrow">
        <Icon name="target" size={16} />
        Next step
      </p>
      <h2 id="next-step-title" className="next-step-title">
        {recommendation.title}
      </h2>
      <p className="next-step-detail">{recommendation.detail}</p>
      <p className="next-step-basis">{recommendation.basis}.</p>
      <a className="btn btn--primary btn--pill" href={setupHref('practice', latest.caseId, latest.personaId)}>
        Practise this again
        <Icon name="arrowRight" size={16} />
      </a>
    </section>
  );
}
