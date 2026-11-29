import { CATEGORY_LABELS, CATEGORY_ORDER, EMOTION_LABELS, humanise } from '../../../app/labels';
import { rankActs } from '../summary';
import { FEEDBACK_DISCLAIMER, FEEDBACK_TAGLINE, FEEDBACK_TITLE, percent, type FeedbackData } from './feedbackData';
import { encodeText, textWidth } from './pdfText';
import { A4, BLUE, CONTENT_WIDTH, GREY, INK, MARGIN, RULE, assemblePdf, createLayout, lineOp, polylineOp, textOp, type Layout, type Rgb } from './pdfWriter';

type Timeline = FeedbackData['summary']['emotion']['timeline'];

const DARK_GREY: Rgb = [0.2, 0.2, 0.2];
const MID_GREY: Rgb = [0.56, 0.56, 0.56];

/** The three series: told apart by colour and by dash pattern, so a greyscale print still works. */
const SERIES = [
  { key: 'trust', label: 'Trust', color: BLUE, width: 1.6, dash: '[]' },
  { key: 'anxiety', label: 'Anxiety', color: DARK_GREY, width: 1.2, dash: '[5 3]' },
  { key: 'openness', label: 'Openness', color: MID_GREY, width: 1.4, dash: '[1.5 3]' },
] as const;

function heading(layout: Layout, title: string): void {
  // Keep a heading together with the first lines under it.
  layout.ensure(64);
  layout.space(10);
  layout.paragraph(title, { font: 'bold', size: 13, after: 3 });
  layout.rule(7);
}

function keyValue(layout: Layout, label: string, value: string): void {
  layout.row([label, value], [0, 150], { size: 10 });
}

function header(layout: Layout, data: FeedbackData): void {
  layout.paragraph(FEEDBACK_TITLE, { font: 'bold', size: 19, color: BLUE, after: 2 });
  layout.paragraph(FEEDBACK_TAGLINE, { size: 10.5, color: GREY, after: 1 });
  layout.paragraph(`Consultation on ${data.date}`, { size: 10.5, color: GREY, after: 6 });
}

function outcome(layout: Layout, data: FeedbackData): void {
  const { summary } = data;
  heading(layout, 'Consultation outcome');
  keyValue(layout, 'Patient', data.patientName);
  keyValue(layout, 'Personality', summary.persona);
  keyValue(layout, 'Turns', String(summary.turns));
  keyValue(layout, 'Patient mood at the end', EMOTION_LABELS[summary.emotion.endLabel]);
  keyValue(layout, 'Coverage', `${summary.coverage.found} of ${summary.coverage.total} key facts`);
}

function tips(layout: Layout, data: FeedbackData): void {
  heading(layout, 'Coaching tips');
  if (data.summary.tips.length === 0) {
    layout.paragraph('No tips for this consultation.', { color: GREY });
    return;
  }
  for (const tip of data.summary.tips) {
    layout.ensure(40);
    layout.paragraph(tip.tone === 'good' ? 'WENT WELL' : 'TO WORK ON', { font: 'bold', size: 7.5, color: tip.tone === 'good' ? BLUE : GREY });
    layout.paragraph(tip.title, { font: 'bold', size: 10.5 });
    layout.paragraph(tip.detail, { after: 7 });
  }
}

function coverage(layout: Layout, data: FeedbackData): void {
  const { found } = data.summary;
  heading(layout, 'History coverage');
  if (found.length === 0) {
    layout.paragraph('No key facts were heard in this consultation.', { color: GREY });
    return;
  }
  for (const category of CATEGORY_ORDER) {
    const facts = found.filter((fact) => fact.category === category);
    if (facts.length === 0) continue;
    layout.ensure(44);
    layout.paragraph(CATEGORY_LABELS[category], { font: 'bold', size: 10.5, color: BLUE, after: 1 });
    for (const fact of facts) {
      layout.paragraph(fact.viaTrust ? `${fact.topic} (shared after trust was built)` : fact.topic, { font: 'bold', size: 9.5, indent: 10 });
      layout.paragraph(`“${fact.patientQuote}”`, { size: 9.5, color: GREY, indent: 10, after: 4 });
    }
    layout.space(3);
  }
}

/** Topic labels only: this section never repeats what the patient said or would have said. */
function opportunities(layout: Layout, data: FeedbackData): void {
  const { partiallyElicited, withheldTopics, missedTopics } = data.summary;
  heading(layout, 'Learning opportunities');
  if (partiallyElicited.length + withheldTopics.length + missedTopics.length === 0) {
    layout.paragraph('Nothing left open: every topic was covered.', { color: GREY });
    return;
  }
  const list = (title: string, hint: string, topics: readonly string[]): void => {
    if (topics.length === 0) return;
    layout.ensure(44);
    layout.paragraph(title, { font: 'bold', size: 10.5 });
    layout.paragraph(hint, { size: 9, color: GREY, after: 2 });
    for (const topic of topics) layout.paragraph(`• ${topic}`, { size: 9.5, indent: 10 });
    layout.space(6);
  };
  list('Partially elicited', 'You heard a first, vague answer and did not follow up.', partiallyElicited.map((item) => item.topic));
  list('Withheld', 'You asked before the patient trusted you enough.', withheldTopics);
  list('Not yet covered', 'Topics you did not reach.', missedTopics.map((item) => `${CATEGORY_LABELS[item.category]}: ${item.topic}`));
}

function communication(layout: Layout, data: FeedbackData): void {
  const { acts, interruptions, jargonTerms } = data.summary.communication;
  const columns = [0, 220];
  heading(layout, 'Communication behaviours');
  layout.row(['Behaviour', 'Count'], columns, { font: 'bold', size: 9, color: GREY });
  for (const { act, count } of rankActs(acts)) layout.row([humanise(act), String(count)], columns);
  layout.row(['Interruptions (total)', String(interruptions)], columns);
  layout.row(['Jargon terms', String(jargonTerms.length)], columns, { after: 2 });
  if (jargonTerms.length > 0) layout.paragraph(`Terms a patient may not know: ${jargonTerms.join(', ')}`, { size: 9.5, color: GREY });
}

/** A line chart drawn with path operators: frame, grid, three polylines, axis labels, legend. */
export function emotionChart(timeline: Timeline, left: number, top: number, width: number, height: number): string {
  const axis = 26;
  const legend = 16;
  const x0 = left + axis;
  const x1 = left + width;
  const y1 = top - legend;
  const y0 = top - height + 14;
  const ops: string[] = [];
  const label = (text: string, x: number, y: number, color: Rgb = GREY): number => {
    const bytes = encodeText(text);
    ops.push(textOp(bytes, x, y, 'regular', 7.5, color));
    return textWidth(bytes, 'regular', 7.5);
  };

  let cursor = x0;
  for (const series of SERIES) {
    ops.push(polylineOp([[cursor, top - 7], [cursor + 20, top - 7]], series.color, series.width, series.dash));
    cursor += 24;
    cursor += label(series.label, cursor, top - 9.5, INK) + 14;
  }

  for (const tick of [0, 50, 100]) {
    const y = y0 + ((y1 - y0) * tick) / 100;
    ops.push(lineOp(x0, y, x1, y, RULE, tick === 0 ? 0.8 : 0.4));
    const text = String(tick);
    ops.push(textOp(text, x0 - 5 - textWidth(text, 'regular', 7.5), y - 2.6, 'regular', 7.5, GREY));
  }
  ops.push(lineOp(x0, y0, x0, y1, RULE, 0.8));

  const span = Math.max(1, timeline.length - 1);
  const xAt = (index: number): number => (timeline.length === 1 ? (x0 + x1) / 2 : x0 + ((x1 - x0) * index) / span);
  const yAt = (unit: number): number => y0 + ((y1 - y0) * percent(unit)) / 100;
  for (const series of SERIES) {
    ops.push(polylineOp(timeline.map((point, index) => [xAt(index), yAt(point[series.key])] as const), series.color, series.width, series.dash));
  }

  const first = timeline[0];
  const last = timeline[timeline.length - 1];
  if (first) label(`Turn ${first.seq}`, x0, y0 - 10);
  if (last && last !== first) {
    const text = `Turn ${last.seq}`;
    label(text, x1 - textWidth(encodeText(text), 'regular', 7.5), y0 - 10);
  }
  label('Simulation variables, 0 to 100', (x0 + x1) / 2 - 52, y0 - 10);
  return ops.filter(Boolean).join('\n');
}

function emotion(layout: Layout, data: FeedbackData): void {
  const { timeline, start, end } = data.summary.emotion;
  const columns = [0, 90, 170, 250];
  heading(layout, 'Emotional development');
  layout.paragraph('Trust, anxiety and openness are variables of the simulation, not measurements of a person.', { size: 9, color: GREY, after: 6 });
  if (timeline.length > 0) {
    const height = 150;
    const top = layout.block(height);
    layout.raw(emotionChart(timeline, MARGIN.left, top, CONTENT_WIDTH, height));
    layout.space(8);
  }
  layout.row(['', 'Trust', 'Anxiety', 'Openness'], columns, { font: 'bold', size: 9, color: GREY });
  const numbers = (label: string, state: { trust: number; anxiety: number; openness: number }): void =>
    layout.row([label, String(percent(state.trust)), String(percent(state.anxiety)), String(percent(state.openness))], columns, { size: 9 });
  numbers('Start', start);
  for (const point of timeline) numbers(`Turn ${point.seq}`, point);
  numbers('End', end);
}

function notes(layout: Layout, data: FeedbackData): void {
  heading(layout, 'Your notes');
  if (data.notes.length === 0) {
    layout.paragraph('You did not write any notes.', { color: GREY });
    return;
  }
  for (const note of data.notes) {
    layout.ensure(30);
    if (note.title?.trim()) layout.paragraph(note.title, { font: 'bold', size: 10 });
    layout.paragraph(note.text.trim() || '(empty note)', { size: 9.5, after: 6 });
  }
}

function symptoms(layout: Layout, data: FeedbackData): void {
  if (data.symptoms.length === 0) return;
  heading(layout, 'Symptoms you documented');
  layout.paragraph('Your own entries, not verified.', { color: GREY });
  for (const symptom of data.symptoms) {
    layout.ensure(30);
    layout.paragraph(symptom.label, { font: 'bold', size: 10, after: symptom.detail ? undefined : 6 });
    if (symptom.detail) layout.paragraph(symptom.detail, { size: 9.5, after: 6 });
  }
}

function transcript(layout: Layout, data: FeedbackData): void {
  heading(layout, 'Transcript');
  if (data.transcript.length === 0) {
    layout.paragraph('No transcript was recorded.', { color: GREY });
    return;
  }
  for (const line of data.transcript) {
    const student = line.role === 'student';
    layout.ensure(26);
    layout.paragraph(student ? 'You' : data.patientName, { font: 'bold', size: 8.5, color: student ? BLUE : GREY });
    layout.paragraph(`${line.text.trim() || '(not heard)'}${line.interrupted ? ' (interrupted)' : ''}`, { size: 9.5, after: 5 });
  }
}

/** Footer for one page: a rule, the disclaimer on the left, the page number on the right. */
export function footer(page: number, pages: number): string {
  const size = 7.5;
  const label = `Page ${page} of ${pages}`;
  return [
    lineOp(MARGIN.left, 46, A4.width - MARGIN.right, 46, RULE),
    textOp(encodeText(FEEDBACK_DISCLAIMER), MARGIN.left, 34, 'regular', size, GREY),
    textOp(label, A4.width - MARGIN.right - textWidth(label, 'regular', size), 22, 'regular', size, GREY),
  ].join('\n');
}

/** The content streams of the feedback document, one per page. */
export function feedbackPages(data: FeedbackData): string[] {
  const layout = createLayout();
  for (const section of [header, outcome, tips, coverage, opportunities, communication, emotion, notes, symptoms, transcript]) section(layout, data);
  return layout.finish(footer);
}

/** A complete PDF 1.4 file with the learning feedback. Pure: same data, same bytes. */
export function buildFeedbackPdf(data: FeedbackData): Uint8Array {
  return assemblePdf(feedbackPages(data), { title: `${FEEDBACK_TITLE} — ${data.patientName}`, date: data.date });
}
