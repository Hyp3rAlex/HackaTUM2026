import { initials, tintIndex } from './monogram';

/** Initials on a tint derived from the case id: tells cases apart without depicting anyone. */
export function CaseMonogram({ caseId, name, size = 'medium' }: { caseId: string; name: string; size?: 'small' | 'medium' | 'large' }) {
  return (
    <span className={`case-mono case-mono--${size} case-mono--${tintIndex(caseId)}`} aria-hidden="true">
      {initials(name)}
    </span>
  );
}
