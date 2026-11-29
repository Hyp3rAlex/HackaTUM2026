/** Small pure helpers for the consultation studio. */

/** `m:ss` for a number of seconds, never negative. */
export function formatCountdown(seconds: number): string {
  const left = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
}

/** Share of the exam time still left, 0..1. */
export function timeFraction(secondsLeft: number, durationSec: number): number {
  if (!(durationSec > 0)) return 0;
  return Math.min(1, Math.max(0, secondsLeft / durationSec));
}

/** True when a scroller is close enough to its end that new messages should keep it there. */
export function isNearBottom(scrollTop: number, clientHeight: number, scrollHeight: number, threshold = 48): boolean {
  return scrollHeight - (scrollTop + clientHeight) <= threshold;
}
