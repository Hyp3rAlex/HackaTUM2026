import { initials } from './monogram';

/** The patient's initials, in one style for everyone. */
export function CaseMonogram({ name, size = 'medium' }: { name: string; size?: 'small' | 'medium' | 'large' }) {
  return (
    <span className={`case-mono case-mono--${size} case-mono--0`} aria-hidden="true">
      {initials(name)}
    </span>
  );
}
