/** Small inline icons. Decorative only: every use sits next to a text label or an aria-label. */

export function ArrowIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" className="icon icon--stroke">
      <path d="M5 12h13M13 6l6 6-6 6" />
    </svg>
  );
}

export function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" className="choice-check">
      <circle cx="12" cy="12" r="12" />
      <path d="M7 12.5l3.2 3.2L17 9" />
    </svg>
  );
}

export function MicIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" className="icon icon--mic">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
    </svg>
  );
}

/** Animated level bars for the "Speaking" pill; static for the other activities. */
export function LevelIcon() {
  return (
    <span className="level-icon" aria-hidden="true">
      <span />
      <span />
      <span />
      <span />
    </span>
  );
}
