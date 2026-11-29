/** Lower-case, straighten quotes, replace punctuation with spaces, collapse whitespace. */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[^a-z0-9' -]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const termCache = new Map<string, RegExp>();

function termPattern(term: string): RegExp {
  let pattern = termCache.get(term);
  if (!pattern) {
    const escaped = normalize(term).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Anchored at a word start; open at the end, so "allerg" matches "allergies".
    pattern = new RegExp(`(?:^|[^a-z0-9])${escaped}`);
    termCache.set(term, pattern);
  }
  return pattern;
}

/** True if `term` occurs in `text` starting at a word boundary (prefix match). */
export function containsTerm(text: string, term: string): boolean {
  return termPattern(term).test(normalize(text));
}

/** Position of the first occurrence of `term` in the normalised text, or -1. */
export function termIndex(normalizedText: string, term: string): number {
  const match = termPattern(term).exec(normalizedText);
  return match ? match.index : -1;
}

export function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function median(values: number[]): number | null {
  return percentile(values, 0.5);
}

/** Nearest-rank percentile. Null for an empty list. */
export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[rank] ?? null;
}

const phraseCache = new Map<string, RegExp>();

/** True if `phrase` occurs in the normalised text as whole words (boundaries on both sides). */
export function containsPhrase(normalizedText: string, phrase: string): boolean {
  let pattern = phraseCache.get(phrase);
  if (!pattern) {
    const escaped = normalize(phrase).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    pattern = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`);
    phraseCache.set(phrase, pattern);
  }
  return pattern.test(normalizedText);
}
