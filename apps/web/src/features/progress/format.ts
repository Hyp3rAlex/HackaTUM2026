import { type PracticeRecord, coverageRatio } from './history';

/** `0.667` -> `67%`. */
export const formatPercent = (ratio: number): string => `${Math.round(ratio * 100)}%`;

/** `600` -> `10 minutes`, `450` -> `7 min 30 s`. */
export function formatDuration(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds % 60);
  if (rest === 0) return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
  return minutes === 0 ? `${rest} seconds` : `${minutes} min ${rest} s`;
}

/** `'Calm. Practise X.'` -> `['Calm.', 'Practise X.']`; one sentence -> `[text, '']`. */
export function splitFirstSentence(text: string): [string, string] {
  const end = text.search(/[.!?]\s/);
  return end === -1 ? [text, ''] : [text.slice(0, end + 1), text.slice(end + 1).trim()];
}

export interface TrendText {
  direction: 'up' | 'down' | 'level';
  /** e.g. `12 points higher than your earlier average`. */
  text: string;
}

/** A difference between two coverage ratios, worded in percentage points. */
export function describeTrend(delta: number): TrendText {
  const points = Math.round(delta * 100);
  if (points === 0) return { direction: 'level', text: 'Level with your earlier average' };
  const size = `${Math.abs(points)} ${Math.abs(points) === 1 ? 'point' : 'points'}`;
  return points > 0
    ? { direction: 'up', text: `${size} higher than your earlier average` }
    : { direction: 'down', text: `${size} lower than your earlier average` };
}

const DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const DATE_SHORT = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
const TIME = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });

function parse(iso: string): Date | null {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** `14 Nov 2026, 09:30`; falls back to the raw text when the timestamp is unreadable. */
export function formatDateTime(iso: string): string {
  const date = parse(iso);
  return date ? `${DATE.format(date)}, ${TIME.format(date)}` : iso;
}

export function formatDay(iso: string): string {
  const date = parse(iso);
  return date ? DATE_SHORT.format(date) : iso;
}

export interface CoveragePoint {
  id: string;
  /** Position on the chart, in viewBox units. */
  x: number;
  y: number;
  ratio: number;
  label: string;
  endedAt: string;
  patientName: string;
  found: number;
  total: number;
}

export interface ChartFrame {
  width: number;
  height: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Oldest session on the left. Records arrive newest first, as the store keeps them. */
export function coveragePoints(records: readonly PracticeRecord[], frame: ChartFrame): CoveragePoint[] {
  const ordered = [...records].reverse();
  const innerWidth = frame.width - frame.left - frame.right;
  const innerHeight = frame.height - frame.top - frame.bottom;
  const step = ordered.length > 1 ? innerWidth / (ordered.length - 1) : 0;
  return ordered.map((record, index) => {
    const ratio = coverageRatio(record);
    return {
      id: record.id,
      x: ordered.length > 1 ? frame.left + index * step : frame.left + innerWidth / 2,
      y: frame.top + (1 - ratio) * innerHeight,
      ratio,
      label: formatPercent(ratio),
      endedAt: record.endedAt,
      patientName: record.patientName,
      found: record.summary.coverage.found,
      total: record.summary.coverage.total,
    };
  });
}
