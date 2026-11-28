/** Pure helpers for the consultation flow. No DOM, no network, no React. */

/**
 * Number of segments heard to the end, counted as an unbroken prefix: once a segment was cut off,
 * nothing after it counts as communicated.
 */
export function countHeardSegments(completed: readonly boolean[]): number {
  let heard = 0;
  for (const done of completed) {
    if (!done) break;
    heard += 1;
  }
  return heard;
}

export interface TokenGuard {
  /** Invalidate everything issued so far and return a fresh token. */
  next(): number;
  current(): number;
  isCurrent(token: number): boolean;
}

/** Monotonically increasing token. Work started under an older token must drop its results. */
export function createTokenGuard(): TokenGuard {
  let value = 0;
  return {
    next: () => {
      value += 1;
      return value;
    },
    current: () => value,
    isCurrent: (token) => token === value,
  };
}

export type Delivery = 'text' | 'audio';

/** How the next patient reply should be delivered. */
export function chooseDelivery(input: {
  voiceReplies: boolean;
  /** `audioAvailable` of the most recent turn, or null before any turn was seen. */
  lastTurnAudioAvailable: boolean | null;
  healthLocalTts: boolean;
  /** Audio failed earlier in this session (fetch error, no working audio output). */
  audioFailed: boolean;
}): Delivery {
  if (!input.voiceReplies || input.audioFailed) return 'text';
  return input.lastTurnAudioAvailable === true || input.healthLocalTts ? 'audio' : 'text';
}

/** Trim and cap an utterance to what the server accepts. Returns null when nothing is left. */
export function normaliseUtterance(text: string, maxChars: number): string | null {
  const trimmed = text.replace(/\s+/g, ' ').trim();
  if (!trimmed) return null;
  return trimmed.length > maxChars ? trimmed.slice(0, maxChars).trim() : trimmed;
}
