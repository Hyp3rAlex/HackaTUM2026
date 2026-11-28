import { useId } from 'react';

/**
 * Sentia symbol: two overlapping presences whose shared space is the brightest part — the
 * conversation between a clinician and a patient. Original artwork; legible down to 16 px.
 */
export function BrandSymbol({ size = 32, title }: { size?: number; title?: string }) {
  const id = useId();
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} role={title ? 'img' : undefined} aria-hidden={title ? undefined : true} className="brand-symbol">
      {title ? <title>{title}</title> : null}
      <defs>
        <linearGradient id={`${id}-bg`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2a5ce0" />
          <stop offset="1" stopColor="#173aa3" />
        </linearGradient>
        <clipPath id={`${id}-left`}>
          <circle cx="12.5" cy="16" r="7.5" />
        </clipPath>
      </defs>
      <rect width="32" height="32" rx="9" fill={`url(#${id}-bg)`} />
      <circle cx="12.5" cy="16" r="7.5" fill="#ffffff" fillOpacity="0.34" />
      <circle cx="19.5" cy="16" r="7.5" fill="#ffffff" fillOpacity="0.34" />
      <circle cx="19.5" cy="16" r="7.5" fill="#ffffff" clipPath={`url(#${id}-left)`} />
    </svg>
  );
}

export const BRAND = {
  name: 'Sentia',
  tagline: 'Where medicine meets human connection.',
  promise: 'Practise medicine. Understand people.',
  disclosure: 'The patient, voice and face are AI-generated. Educational simulation with synthetic cases — not medical advice.',
} as const;

/** Symbol plus wordmark. `compact` hides the word visually but keeps it for screen readers. */
export function BrandMark({ size = 32, compact = false, sub }: { size?: number; compact?: boolean; sub?: string }) {
  return (
    <span className="brand">
      <BrandSymbol size={size} />
      <span className={compact ? 'visually-hidden' : 'brand-word'}>
        {BRAND.name}
        {sub ? <span className="brand-sub">{sub}</span> : null}
      </span>
    </span>
  );
}
