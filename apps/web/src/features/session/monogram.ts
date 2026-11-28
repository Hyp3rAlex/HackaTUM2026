/** Number of tint variants defined in student.css (`.case-mono--0` …). */
export const MONOGRAM_TINTS = 4;

/** `Elena Ruiz` -> `ER`; a single name gives one letter. Never more than two. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = words[0]?.charAt(0) ?? '';
  const last = words.length > 1 ? (words[words.length - 1]?.charAt(0) ?? '') : '';
  return `${first}${last}`.toUpperCase() || '?';
}

/** The same case always gets the same tint; there is no meaning behind the colour. */
export function tintIndex(caseId: string, variants: number = MONOGRAM_TINTS): number {
  let hash = 0;
  for (let index = 0; index < caseId.length; index += 1) hash = (hash * 31 + caseId.charCodeAt(index)) >>> 0;
  return hash % variants;
}
