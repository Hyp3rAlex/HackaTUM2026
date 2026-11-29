import type { DocumentedSymptom, StickyNote, SummaryView, TranscriptLine } from '@vip/shared';

/** Everything a feedback file is built from. Builders are pure: the date comes in as text. */
export interface FeedbackData {
  summary: SummaryView;
  patientName: string;
  /** Day of the consultation, `YYYY-MM-DD`. */
  date: string;
  notes: StickyNote[];
  symptoms: DocumentedSymptom[];
  transcript: TranscriptLine[];
}

export const FEEDBACK_TITLE = 'Sentia — Learning feedback';
export const FEEDBACK_TAGLINE = 'Where medicine meets human connection.';
export const FEEDBACK_DISCLAIMER =
  'Practice indicators from a simulation with a synthetic patient. Not a grade, not a medical record, not medical advice.';

const pad = (value: number): string => String(value).padStart(2, '0');

/** Local calendar day as `YYYY-MM-DD`. Falls back to `fallback` when the timestamp cannot be read. */
export function localDay(iso: string | undefined, fallback: Date): string {
  const parsed = iso ? new Date(iso) : fallback;
  const date = Number.isNaN(parsed.getTime()) ? fallback : parsed;
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** `Elena Ruiz, 32` -> `elena-ruiz-32`. Accents are folded; anything else becomes a hyphen. */
export function slugify(text: string): string {
  const slug = text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/, '');
  return slug || 'patient';
}

export function feedbackFileName(data: Pick<FeedbackData, 'patientName' | 'date'>, extension: 'pdf' | 'csv'): string {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(data.date) ? data.date : 'undated';
  return `sentia-feedback-${slugify(data.patientName)}-${day}.${extension}`;
}

/** Emotion values are stored as 0–1; people read them as 0–100. */
export const percent = (unit: number): number => Math.round(Math.min(1, Math.max(0, unit)) * 100);

export function coveragePercent(coverage: SummaryView['coverage']): number {
  return coverage.total > 0 ? Math.round((coverage.found / coverage.total) * 100) : 0;
}
