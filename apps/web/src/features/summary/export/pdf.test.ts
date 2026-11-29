import { describe, expect, it } from 'vitest';
import { FEEDBACK_DISCLAIMER } from './feedbackData';
import { longTranscript, sampleFeedback } from './fixture';
import { buildFeedbackPdf, feedbackPages } from './pdf';
import { charWidth, encodeText, pdfLiteral, textWidth, wrapText } from './pdfText';
import { CONTENT_WIDTH, MARGIN, WRAP_ALLOWANCE, assemblePdf, num, pdfTextString } from './pdfWriter';

/** Bytes as a string with one char per byte, so string offsets are byte offsets. */
function latin1(bytes: Uint8Array): string {
  let text = '';
  for (let index = 0; index < bytes.length; index += 0x8000) text += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return text;
}

interface ParsedPdf {
  text: string;
  startxref: number;
  /** Object number -> byte offset, from the cross-reference table. */
  offsets: Map<number, number>;
  size: number;
  streams: string[];
  pageCount: number;
}

/** Read the file back the way a PDF reader does: from the end, through `startxref`, to the objects. */
function parsePdf(bytes: Uint8Array): ParsedPdf {
  const text = latin1(bytes);
  const tail = /startxref\n(\d+)\n%%EOF\n?$/.exec(text);
  if (!tail) throw new Error('no startxref / %%EOF at the end');
  const startxref = Number(tail[1]);
  const table = /^xref\n0 (\d+)\n((?:\d{10} \d{5} [nf] \n)+)trailer\n<< \/Size (\d+) \/Root 1 0 R \/Info 5 0 R >>\n/.exec(text.slice(startxref));
  if (!table) throw new Error('no cross-reference table at startxref');
  const entries = (table[2] ?? '').match(/.{20}/gs) ?? [];
  const offsets = new Map<number, number>();
  entries.forEach((entry, index) => {
    if (entry[17] === 'n') offsets.set(index, Number(entry.slice(0, 10)));
  });
  const streams = [...text.matchAll(/<< \/Length (\d+) >>\nstream\n([\s\S]*?)\nendstream/g)].map((match) => {
    if ((match[2] ?? '').length !== Number(match[1])) throw new Error('stream /Length does not match its data');
    return match[2] ?? '';
  });
  const pages = /\/Type \/Pages \/Kids \[([^\]]*)\] \/Count (\d+)/.exec(text);
  if (!pages) throw new Error('no page tree');
  if ((pages[1] ?? '').split(' R').filter((kid) => kid.trim()).length !== Number(pages[2])) throw new Error('/Count does not match /Kids');
  return { text, startxref, offsets, size: Number(table[3]), streams, pageCount: Number(pages[2]) };
}

describe('WinAnsi text', () => {
  it('keeps Latin-1 and maps typographic characters to their cp1252 codes', () => {
    expect(encodeText('Müller café')).toBe('M\xfcller caf\xe9');
    expect([...encodeText('‘a’ “b” – — … • €')].map((char) => char.charCodeAt(0))).toEqual([
      0x91, 0x61, 0x92, 0x20, 0x93, 0x62, 0x94, 0x20, 0x96, 0x20, 0x97, 0x20, 0x85, 0x20, 0x95, 0x20, 0x80,
    ]);
  });

  it('transliterates what has a plain spelling and turns the rest into a question mark', () => {
    expect(encodeText('a\u00a0b\u2192c\u2212d\u200be')).toBe('a b->c-de');
    expect(encodeText('日本 😀 Ω')).toBe('?? ? ?');
    expect(encodeText('e\u0301')).toBe('\xe9');
    expect(encodeText('a\tb\r\nc\u0007')).toBe('a b\nc');
    for (const char of encodeText('Zażółć gęślą jaźń — 𝒳')) expect(char.charCodeAt(0)).toBeLessThan(256);
  });

  it('escapes parentheses and backslashes and writes high bytes as octal', () => {
    expect(pdfLiteral('a(b)c\\d')).toBe('(a\\(b\\)c\\\\d)');
    expect(pdfLiteral(encodeText('é—'))).toBe('(\\351\\227)');
    expect(pdfLiteral('')).toBe('()');
  });
});

describe('Helvetica metrics and wrapping', () => {
  it('knows the standard widths', () => {
    expect(charWidth(0x20, 'regular')).toBe(278);
    expect(charWidth('A'.charCodeAt(0), 'regular')).toBe(667);
    expect(charWidth('W'.charCodeAt(0), 'bold')).toBe(944);
    expect(charWidth('~'.charCodeAt(0), 'regular')).toBe(584);
    expect(charWidth('i'.charCodeAt(0), 'regular')).toBe(222);
    expect(charWidth('i'.charCodeAt(0), 'bold')).toBe(278);
    // Accented letters are as wide as their base letter; the accented i is the dotless width.
    expect(charWidth(0xe9, 'regular')).toBe(charWidth('e'.charCodeAt(0), 'regular'));
    expect(charWidth(0xdc, 'bold')).toBe(charWidth('U'.charCodeAt(0), 'bold'));
    expect(charWidth(0xed, 'regular')).toBe(278);
    expect(charWidth(0x97, 'regular')).toBe(1000);
    expect(charWidth(0xf8, 'regular')).toBe(611);
    for (let code = 32; code < 256; code += 1) {
      expect(charWidth(code, 'regular')).toBeGreaterThan(150);
      expect(charWidth(code, 'bold')).toBeLessThanOrEqual(1015);
    }
    expect(textWidth('Hello', 'regular', 10)).toBeCloseTo((722 + 556 + 222 + 222 + 556) / 100, 6);
  });

  it('wraps at word boundaries and never exceeds the width', () => {
    const text = encodeText('The patient said that the pain started three days ago and has been getting worse every single evening since then.');
    const lines = wrapText(text, 'regular', 10, 180);
    expect(lines.length).toBeGreaterThan(2);
    for (const line of lines) expect(textWidth(line, 'regular', 10)).toBeLessThanOrEqual(180);
    expect(lines.join(' ')).toBe(text);
  });

  it('keeps line breaks, breaks a word that is too long, and always returns a line', () => {
    expect(wrapText('one\n\ntwo', 'regular', 10, 200)).toEqual(['one', '', 'two']);
    expect(wrapText('', 'regular', 10, 200)).toEqual(['']);
    const pieces = wrapText('x'.repeat(200), 'regular', 10, 100);
    expect(pieces.length).toBeGreaterThan(5);
    for (const piece of pieces) expect(textWidth(piece, 'regular', 10)).toBeLessThanOrEqual(100);
    expect(pieces.join('')).toBe('x'.repeat(200));
  });

  it('writes document information as ASCII or as UTF-16BE hex', () => {
    expect(pdfTextString('Plain (title)')).toBe('(Plain \\(title\\))');
    expect(pdfTextString('A — é')).toBe('<FEFF004100202014002000E9>');
    expect(pdfTextString('😀')).toBe('<FEFFD83DDE00>');
  });

  it('writes numbers without exponents or trailing zeros', () => {
    expect([num(1), num(1.5), num(0.125), num(1e-9), num(595.28), num(Number.NaN)]).toEqual(['1', '1.5', '0.13', '0', '595.28', '0']);
  });
});

describe('buildFeedbackPdf', () => {
  const data = sampleFeedback();
  const bytes = buildFeedbackPdf(data);
  const pdf = parsePdf(bytes);

  it('is a PDF 1.4 file from the first byte to %%EOF', () => {
    expect(pdf.text.startsWith('%PDF-1.4\n')).toBe(true);
    expect(pdf.text.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(bytes).toBeInstanceOf(Uint8Array);
  });

  it('has a cross-reference table whose every offset points at its object', () => {
    expect(pdf.offsets.size).toBe(pdf.size - 1);
    for (const [number, offset] of pdf.offsets) expect(pdf.text.slice(offset, offset + `${number} 0 obj\n`.length)).toBe(`${number} 0 obj\n`);
    // Every object in the file is listed, and nothing else is.
    expect([...pdf.text.matchAll(/^(\d+) 0 obj$/gm)].map((match) => Number(match[1]))).toEqual([...pdf.offsets.keys()]);
  });

  it('has a startxref that is the byte offset of the table', () => {
    expect(pdf.text.slice(pdf.startxref, pdf.startxref + 5)).toBe('xref\n');
    expect(pdf.startxref).toBe(pdf.text.lastIndexOf('\nxref\n') + 1);
  });

  it('declares A4 pages, the two standard fonts and one content stream per page', () => {
    expect(pdf.streams).toHaveLength(pdf.pageCount);
    expect(pdf.size).toBe(6 + pdf.pageCount * 2);
    expect(pdf.text.match(/\/MediaBox \[0 0 595\.28 841\.89\]/g)).toHaveLength(pdf.pageCount);
    expect(pdf.text).toContain('/BaseFont /Helvetica /Encoding /WinAnsiEncoding');
    expect(pdf.text).toContain('/BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding');
    expect(pdf.text).toContain('/CreationDate (D:20261128000000Z)');
  });

  it('carries the content in order, with a known tip in a content stream', () => {
    const all = pdf.streams.join('\n');
    expect(all).toContain('(Ask open questions first) Tj');
    expect(all).toContain('(2 of 6 key facts) Tj');
    const order = ['Sentia \\227 Learning feedback', 'Consultation outcome', 'Coaching tips', 'History coverage', 'Learning opportunities', 'Communication behaviours', 'Emotional development', 'Your notes', 'Transcript'];
    const positions = order.map((title) => all.indexOf(`(${title}) Tj`));
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it('escapes parentheses and backslashes in the text it writes', () => {
    const tricky = sampleFeedback({ notes: [{ id: 'n', title: 'Path C:\\notes (draft)', text: 'f(x) = (a\\b)', color: 'blue', x: 0, y: 0 }] });
    const parsed = parsePdf(buildFeedbackPdf(tricky));
    const all = parsed.streams.join('\n');
    expect(all).toContain('(Path C:\\\\notes \\(draft\\)) Tj');
    expect(all).toContain('(f\\(x\\) = \\(a\\\\b\\)) Tj');
    // Outside of escapes, every literal string is balanced: each text operator is one "( ... ) Tj".
    for (const line of all.split('\n').filter((entry) => entry.startsWith('BT '))) expect(line).toMatch(/^BT \/F[12] [\d.]+ Tf [\d. ]+ rg 1 0 0 1 [\d.]+ [\d.]+ Tm \((?:[^()\\]|\\[()\\]|\\[0-7]{3})*\) Tj ET$/);
  });

  it('never repeats a patient quote for a missed, withheld or partially elicited topic', () => {
    const all = pdf.streams.join('\n');
    expect(all).toContain('Current medication');
    expect(all).toContain('(\\225 Duration) Tj');
    expect(all).not.toContain('A while now.');
  });

  it('draws the emotion chart with path operators and prints the numbers', () => {
    const all = pdf.streams.join('\n');
    // Three series plus three legend samples, each a stroked path with its own dash pattern.
    expect(all.match(/ 1 J 1 j \[\] 0 d /g)).toHaveLength(2);
    expect(all.match(/ 1 J 1 j \[5 3\] 0 d /g)).toHaveLength(2);
    expect(all.match(/ 1 J 1 j \[1\.5 3\] 0 d /g)).toHaveLength(2);
    expect(all).toMatch(/\d m [\d.]+ [\d.]+ l [\d.]+ [\d.]+ l S Q/);
    expect(all).toContain('(Turn 2) Tj');
    expect(all).toContain('(Openness) Tj');
  });

  it('puts the disclaimer and the page number on every page', () => {
    const many = parsePdf(buildFeedbackPdf(sampleFeedback({ transcript: longTranscript(120) })));
    expect(many.pageCount).toBeGreaterThan(2);
    many.streams.forEach((stream, index) => {
      expect(stream).toContain(`(${FEEDBACK_DISCLAIMER}) Tj`);
      expect(stream).toContain(`(Page ${index + 1} of ${many.pageCount}) Tj`);
    });
    expect(textWidth(encodeText(FEEDBACK_DISCLAIMER), 'regular', 7.5)).toBeLessThanOrEqual(CONTENT_WIDTH);
  });

  it('wraps paragraphs with room to spare for a substituted, wider font', () => {
    const limit = CONTENT_WIDTH * WRAP_ALLOWANCE + 0.01;
    const stream = feedbackPages(sampleFeedback({ transcript: longTranscript(6) })).join('\n');
    let checked = 0;
    for (const match of stream.matchAll(/BT \/F1 9\.5 Tf [\d. ]+ rg 1 0 0 1 ([\d.]+) [\d.]+ Tm \(((?:[^()\\]|\\.)*)\) Tj ET/g)) {
      if (Number(match[1]) !== MARGIN.left) continue;
      expect(textWidth(match[2] ?? '', 'regular', 9.5)).toBeLessThanOrEqual(limit);
      checked += 1;
    }
    expect(checked).toBeGreaterThan(6);
  });

  it('adds pages as the transcript grows and keeps every line inside the page', () => {
    const counts = [0, 40, 160].map((lines) => parsePdf(buildFeedbackPdf(sampleFeedback({ transcript: longTranscript(lines) }))).pageCount);
    expect(counts[1]).toBeGreaterThan(counts[0] ?? 0);
    expect(counts[2]).toBeGreaterThan(counts[1] ?? 0);
    for (const stream of feedbackPages(sampleFeedback({ transcript: longTranscript(160) }))) {
      for (const match of stream.matchAll(/1 0 0 1 ([\d.]+) ([\d.]+) Tm/g)) {
        expect(Number(match[1])).toBeGreaterThanOrEqual(20);
        expect(Number(match[2])).toBeGreaterThanOrEqual(20);
        expect(Number(match[2])).toBeLessThanOrEqual(841.89 - 40);
      }
    }
  });

  it('survives characters outside WinAnsi and stays a valid file', () => {
    const odd = sampleFeedback({
      patientName: 'Zoë Nguyễn 日本 😀',
      notes: [{ id: 'n', title: 'Ω ≥ 3', text: 'naïve — “quoted” … ✓\u0000\u0001', color: 'green', x: 0, y: 0 }],
      transcript: [{ role: 'patient', text: 'Привет, мне плохо. Ça va?', interrupted: false }],
    });
    const out = buildFeedbackPdf(odd);
    const parsed = parsePdf(out);
    for (const [number, offset] of parsed.offsets) expect(parsed.text.startsWith(`${number} 0 obj\n`, offset)).toBe(true);
    // Content streams are 7-bit: every non-ASCII character went out as an octal escape or a "?".
    for (const stream of parsed.streams) expect(/^[\x0a\x20-\x7e]*$/.test(stream)).toBe(true);
    expect(parsed.streams.join('\n')).toContain('(Zo\\353 Nguy?n ?? ?) Tj');
    expect(parsed.streams.join('\n')).toContain('(na\\357ve \\227 \\223quoted\\224 \\205 ?) Tj');
  });

  it('is deterministic and handles an empty consultation', () => {
    expect(latin1(buildFeedbackPdf(data))).toBe(latin1(bytes));
    const empty = sampleFeedback({ notes: [], symptoms: [], transcript: [] });
    empty.summary = { ...empty.summary, found: [], partiallyElicited: [], missedTopics: [], withheldTopics: [], tips: [], emotion: { ...empty.summary.emotion, timeline: [] } };
    const parsed = parsePdf(buildFeedbackPdf(empty));
    expect(parsed.pageCount).toBe(1);
    expect(parsed.streams[0]).toContain('(You did not write any notes.) Tj');
    expect(parsePdf(assemblePdf([], { title: 'Empty' })).pageCount).toBe(1);
  });
});
