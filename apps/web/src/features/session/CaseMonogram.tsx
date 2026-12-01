import type { Difficulty } from '@vip/shared';
import { initials } from './monogram';

/** The patient's initials, in the colours of the difficulty label next to them. */
export function CaseMonogram({ name, size = 'medium', difficulty }: { name: string; size?: 'small' | 'medium' | 'large'; difficulty?: Difficulty }) {
  return (
    <span className={`case-mono case-mono--${size} ${difficulty ? `case-mono--level-${difficulty}` : 'case-mono--0'}`} aria-hidden="true">
      {initials(name)}
    </span>
  );
}
