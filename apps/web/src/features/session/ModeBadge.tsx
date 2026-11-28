import type { Mode } from '@vip/shared';

/** MOCK MODE = deterministic engine without paid APIs. LIVE = the live model is configured. */
export function ModeBadge({ mode }: { mode: Mode | null }) {
  const label = mode === 'live' ? 'LIVE' : mode === 'mock' ? 'MOCK MODE' : 'MODE UNKNOWN';
  const title =
    mode === 'live'
      ? 'Live mode: replies come from the configured language model.'
      : mode === 'mock'
        ? 'Mock mode: deterministic patient engine, no external AI service.'
        : 'The server did not report its mode.';
  return (
    <span className={`badge badge--${mode ?? 'unknown'}`} data-testid="mode-badge" data-mode={mode ?? 'unknown'} title={title}>
      {label}
    </span>
  );
}
