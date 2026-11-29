import { CATEGORY_LABELS, EMOTION_LABELS, humanise } from '../../../app/labels';
import { rankActs } from '../summary';
import { coveragePercent, type FeedbackData } from './feedbackData';

export const CSV_COLUMNS = ['section', 'item', 'value', 'detail'] as const;
export const CSV_BOM = '﻿';

type Cell = string | number;
type Row = [section: string, item: Cell, value?: Cell, detail?: Cell];

/**
 * A spreadsheet treats a cell starting with = + - @ (or a tab / carriage return) as a formula.
 * Text we did not write ourselves is prefixed with an apostrophe so it stays text.
 */
export function guardFormula(text: string): string {
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

/** RFC 4180: quote a field that holds a comma, a quote or a line break; double the quotes inside. */
export function escapeCsvField(cell: Cell | undefined): string {
  if (cell === undefined) return '';
  if (typeof cell === 'number') return Number.isFinite(cell) ? String(cell) : '';
  const text = guardFormula(cell);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(rows: readonly (readonly (Cell | undefined)[])[]): string {
  return rows.map((row) => row.map(escapeCsvField).join(',')).join('\r\n') + '\r\n';
}

const yesNo = (flag: boolean): string => (flag ? 'yes' : 'no');
const round2 = (value: number): number => Math.round(value * 100) / 100;

/** The rows of the feedback table, without the header. Missed topics carry their label only. */
export function feedbackRows(data: FeedbackData): Row[] {
  const { summary } = data;
  const rows: Row[] = [
    ['consultation', 'Patient', data.patientName],
    ['consultation', 'Personality', summary.persona],
    ['consultation', 'Date', data.date],
    ['consultation', 'Turns', summary.turns],
    ['consultation', 'Patient mood at the end', EMOTION_LABELS[summary.emotion.endLabel]],
    ['coverage', 'Key facts found', summary.coverage.found],
    ['coverage', 'Key facts in total', summary.coverage.total],
    ['coverage', 'Percent', coveragePercent(summary.coverage)],
  ];

  for (const fact of summary.found) {
    rows.push(['found', fact.topic, fact.patientQuote, `${CATEGORY_LABELS[fact.category]}; shared after trust was built: ${yesNo(fact.viaTrust)}`]);
  }
  for (const item of summary.partiallyElicited) rows.push(['partially elicited', item.topic, item.patientQuote, 'Only a first, vague answer was heard']);
  for (const item of summary.missedTopics) rows.push(['missed topic', item.topic]);
  for (const topic of summary.withheldTopics) rows.push(['withheld topic', topic, '', 'Asked before the patient trusted you enough']);

  for (const { act, count } of rankActs(summary.communication.acts)) rows.push(['communication', humanise(act), count]);
  rows.push(['communication', 'Interruptions (total)', summary.communication.interruptions]);
  for (const term of summary.communication.jargonTerms) rows.push(['jargon', term]);

  for (const tip of summary.tips) rows.push(['coaching tip', tip.title, tip.tone === 'good' ? 'Went well' : 'To work on', tip.detail]);

  for (const point of summary.emotion.timeline) {
    rows.push(['emotion timeline', `Turn ${point.seq}`, round2(point.trust), 'trust']);
    rows.push(['emotion timeline', `Turn ${point.seq}`, round2(point.anxiety), 'anxiety']);
    rows.push(['emotion timeline', `Turn ${point.seq}`, round2(point.openness), 'openness']);
  }

  for (const note of data.notes) rows.push(['note', note.title ?? '', note.text]);
  for (const symptom of data.symptoms) rows.push(['documented symptom', symptom.label, symptom.detail, 'Documented by the student, not verified']);

  data.transcript.forEach((line, index) => {
    const who = line.role === 'student' ? 'student' : 'patient';
    rows.push(['transcript', `${index + 1} ${who}`, line.text, `interrupted: ${yesNo(line.interrupted)}`]);
  });

  return rows;
}

/** One tidy table, UTF-8 with a byte-order mark so Excel reads accents correctly. */
export function buildFeedbackCsv(data: FeedbackData): string {
  // Every record has all four fields, so the table stays rectangular.
  const rows = feedbackRows(data).map((row) => CSV_COLUMNS.map((_, column) => row[column]));
  return CSV_BOM + toCsv([CSV_COLUMNS, ...rows]);
}
