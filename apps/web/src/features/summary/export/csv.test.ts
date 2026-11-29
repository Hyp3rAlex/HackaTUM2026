import { describe, expect, it } from 'vitest';
import { CSV_BOM, buildFeedbackCsv, escapeCsvField, feedbackRows, guardFormula, toCsv } from './csv';
import { feedbackFileName, localDay, slugify } from './feedbackData';
import { sampleFeedback } from './fixture';

/** A strict RFC 4180 reader, so the tests check the file the way a spreadsheet would read it. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\r' && text[index + 1] === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      index += 1;
    } else field += char;
  }
  if (field || row.length > 0) rows.push([...row, field]);
  return rows;
}

describe('CSV escaping', () => {
  it('leaves plain fields alone and quotes commas, quotes and line breaks', () => {
    expect(escapeCsvField('plain')).toBe('plain');
    expect(escapeCsvField('a,b')).toBe('"a,b"');
    expect(escapeCsvField('say "hi"')).toBe('"say ""hi"""');
    expect(escapeCsvField('two\nlines')).toBe('"two\nlines"');
    expect(escapeCsvField('two\r\nlines')).toBe('"two\r\nlines"');
    expect(escapeCsvField(undefined)).toBe('');
    expect(escapeCsvField(42)).toBe('42');
    expect(escapeCsvField(Number.NaN)).toBe('');
  });

  it('ends every record with CRLF', () => {
    expect(toCsv([['a', 'b'], ['c', 'd']])).toBe('a,b\r\nc,d\r\n');
  });

  it('keeps a formula from running: = + - @ and tab get an apostrophe', () => {
    for (const start of ['=', '+', '-', '@', '\t', '\r']) expect(guardFormula(`${start}cmd`)).toBe(`'${start}cmd`);
    expect(guardFormula('safe = text')).toBe('safe = text');
    expect(escapeCsvField('=HYPERLINK("http://x","y")')).toBe('"\'=HYPERLINK(""http://x"",""y"")"');
    // Numbers we computed ourselves are not text and are not prefixed.
    expect(escapeCsvField(-1)).toBe('-1');
  });
});

describe('buildFeedbackCsv', () => {
  const data = sampleFeedback();
  const csv = buildFeedbackCsv(data);
  const table = parseCsv(csv.slice(CSV_BOM.length));

  it('starts with a UTF-8 byte-order mark and the header', () => {
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect([...new TextEncoder().encode(csv).slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(table[0]).toEqual(['section', 'item', 'value', 'detail']);
  });

  it('is rectangular and uses only CRLF between records', () => {
    for (const row of table) expect(row).toHaveLength(4);
    // The one bare line feed in the file is inside the quoted note text.
    expect(csv.replace(/\r\n/g, '').split('\n')).toHaveLength(2);
    expect(csv.endsWith('\r\n')).toBe(true);
  });

  it('has every section', () => {
    const sections = new Set(table.slice(1).map((row) => row[0]));
    expect([...sections]).toEqual([
      'consultation',
      'coverage',
      'found',
      'partially elicited',
      'missed topic',
      'withheld topic',
      'communication',
      'jargon',
      'coaching tip',
      'emotion timeline',
      'note',
      'documented symptom',
      'transcript',
    ]);
  });

  it('carries the figures and the quoted text unchanged', () => {
    const find = (section: string, item: string) => table.find((row) => row[0] === section && row[1] === item);
    expect(find('consultation', 'Patient')?.[2]).toBe('Elena Ruiz, 32');
    expect(find('consultation', 'Patient mood at the end')?.[2]).toBe('Relieved');
    expect(find('coverage', 'Percent')?.[2]).toBe('33');
    expect(find('found', 'Smoking')).toEqual(['found', 'Smoking', 'Ten a day, "more or less".', 'Social history; shared after trust was built: yes']);
    expect(find('communication', 'Open question')?.[2]).toBe('2');
    expect(find('communication', 'Closed question')).toBeUndefined();
    expect(find('communication', 'Interruptions (total)')?.[2]).toBe('1');
    expect(find('coaching tip', 'You named the worry')?.slice(2)).toEqual(['Went well', 'Naming the feeling helped the patient open up.']);
    expect(find('note', 'Red flags')?.[2]).toBe('Ask about onset\nand radiation');
    expect(table.filter((row) => row[0] === 'emotion timeline')).toHaveLength(9);
    expect(table.find((row) => row[0] === 'emotion timeline' && row[1] === 'Turn 2' && row[3] === 'anxiety')?.[2]).toBe('0.5');
    expect(find('transcript', '2 patient')?.slice(2)).toEqual(['Honestly, it’s probably nothing.', 'interrupted: yes']);
  });

  it('gives missed and withheld topics as labels only, never a patient quote', () => {
    const missed = feedbackRows(data).filter((row) => row[0] === 'missed topic');
    expect(missed.map((row) => row[1])).toEqual(['Current medication', 'Heart disease in the family']);
    for (const row of missed) expect(row.slice(2).filter(Boolean)).toEqual([]);
    for (const row of table.filter((line) => line[0] === 'missed topic')) expect(row.slice(2)).toEqual(['', '']);
    expect(table.find((row) => row[0] === 'withheld topic')?.[2]).toBe('');
  });

  it('guards text that came from people against formula injection', () => {
    const hostile = sampleFeedback({
      patientName: '=cmd|calc',
      notes: [{ id: 'n', title: '@SUM(A1)', text: '+1+1', color: 'pink', x: 0, y: 0 }],
      transcript: [{ role: 'student', text: '-2+3', interrupted: false }],
    });
    const rows = parseCsv(buildFeedbackCsv(hostile).slice(1));
    expect(rows.find((row) => row[1] === 'Patient')?.[2]).toBe("'=cmd|calc");
    expect(rows.find((row) => row[0] === 'note')?.slice(1, 3)).toEqual(["'@SUM(A1)", "'+1+1"]);
    expect(rows.find((row) => row[0] === 'transcript')?.[2]).toBe("'-2+3");
  });
});

describe('file names', () => {
  it('slugs the patient name and keeps the day', () => {
    expect(slugify('Elena Ruiz, 32')).toBe('elena-ruiz-32');
    expect(slugify('Jürgen Müller-Großé')).toBe('jurgen-muller-gro-e');
    expect(slugify('***')).toBe('patient');
    expect(feedbackFileName({ patientName: 'Klaus Becker, 58', date: '2026-11-28' }, 'pdf')).toBe('sentia-feedback-klaus-becker-58-2026-11-28.pdf');
    expect(feedbackFileName({ patientName: 'x', date: 'soon' }, 'csv')).toBe('sentia-feedback-x-undated.csv');
  });

  it('reads the local day and falls back when the timestamp is unusable', () => {
    const fallback = new Date(2026, 10, 28, 9, 30);
    expect(localDay(undefined, fallback)).toBe('2026-11-28');
    expect(localDay('not a date', fallback)).toBe('2026-11-28');
    expect(localDay(new Date(2025, 0, 5, 12).toISOString(), fallback)).toBe('2025-01-05');
  });
});
