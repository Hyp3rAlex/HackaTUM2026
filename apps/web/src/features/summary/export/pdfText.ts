/**
 * Text for the hand-written PDF: WinAnsi encoding, Helvetica metrics, word wrapping.
 *
 * A "byte string" below is a JS string in which every char code is one WinAnsi byte (0–255).
 * Text is encoded once at the edge; measuring, wrapping and writing all work on byte strings.
 */

export type PdfFont = 'regular' | 'bold';

/** Unicode code points that WinAnsi (cp1252) places in 0x80–0x9F. */
const CP1252_HIGH: Record<number, number> = {
  0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88,
  0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93,
  0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b,
  0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f,
};

/** Characters with no WinAnsi glyph that have an obvious plain spelling. */
const TRANSLITERATE: Record<number, string> = {
  0x00a0: ' ', 0x2002: ' ', 0x2003: ' ', 0x2009: ' ', 0x200a: ' ', 0x202f: ' ', 0x2010: '-', 0x2011: '-', 0x2012: '-',
  0x2015: '-', 0x2212: '-', 0x2032: "'", 0x2033: '"', 0x2190: '<-', 0x2192: '->', 0x2264: '<=', 0x2265: '>=', 0x2260: '!=',
  0x00ad: '', 0x200b: '', 0x200c: '', 0x200d: '', 0x2060: '', 0xfeff: '', 0xfe0f: '',
};

const QUESTION_MARK = 0x3f;

/** Encode text to a byte string. Line breaks survive as `\n`; anything unknown becomes `?`. */
export function encodeText(text: string): string {
  let out = '';
  for (const char of text.normalize('NFC').replace(/\r\n?/g, '\n')) {
    const code = char.codePointAt(0) ?? QUESTION_MARK;
    if (code === 0x0a) out += '\n';
    else if (code === 0x09) out += ' ';
    else if (code < 0x20 || code === 0x7f) continue;
    else if (code < 0x7f) out += char;
    else if (TRANSLITERATE[code] !== undefined) out += TRANSLITERATE[code];
    else if (code >= 0xa1 && code <= 0xff) out += String.fromCharCode(code);
    else if (CP1252_HIGH[code] !== undefined) out += String.fromCharCode(CP1252_HIGH[code]);
    else if (code >= 0x80 && code <= 0x9f) continue;
    else out += '?';
  }
  return out;
}

/** A PDF literal string for a byte string: `(`, `)` and `\` escaped, bytes above 126 as octal. */
export function pdfLiteral(bytes: string): string {
  let out = '(';
  for (let index = 0; index < bytes.length; index += 1) {
    const code = bytes.charCodeAt(index);
    if (code === 0x28 || code === 0x29 || code === 0x5c) out += `\\${bytes[index]}`;
    else if (code < 0x20 || code > 0x7e) out += `\\${(code & 0xff).toString(8).padStart(3, '0')}`;
    else out += bytes[index];
  }
  return `${out})`;
}

// ---- Helvetica metrics (Adobe core-font AFM, units per 1000 em) --------------------------------

/** Codes 32–126. */
const ASCII_REGULAR = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556,
  556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556,
  556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];

const ASCII_BOLD = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556,
  556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611,
  611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
];

/**
 * Codes 192–255: an accented letter is as wide as its base letter, so the table stores the base.
 * `*` marks the few glyphs that are not accented letters; they are listed in HIGH_SPECIAL.
 */
const ACCENT_BASE = 'AAAAAA*CEEEEIIIIDNOOOOO*OUUUUYP*aaaaaa*ceeeeııııonooooo**uuuuypy';

/** Codes 128–191 and the `*` entries above: [regular, bold]. Bold falls back to regular. */
const HIGH_SPECIAL: Record<number, [number, number?]> = {
  0x80: [556], 0x82: [222, 278], 0x83: [556], 0x84: [333, 500], 0x85: [1000], 0x86: [556], 0x87: [556], 0x88: [333],
  0x89: [1000], 0x8a: [667], 0x8b: [333], 0x8c: [1000], 0x8e: [611], 0x91: [222, 278], 0x92: [222, 278], 0x93: [333, 500],
  0x94: [333, 500], 0x95: [350], 0x96: [556], 0x97: [1000], 0x98: [333], 0x99: [1000], 0x9a: [500, 556], 0x9b: [333],
  0x9c: [944], 0x9e: [500], 0x9f: [667], 0xa0: [278], 0xa1: [333], 0xa2: [556], 0xa3: [556], 0xa4: [556], 0xa5: [556],
  0xa6: [260, 280], 0xa7: [556], 0xa8: [333], 0xa9: [737], 0xaa: [370], 0xab: [556], 0xac: [584], 0xad: [333], 0xae: [737],
  0xaf: [333], 0xb0: [400], 0xb1: [584], 0xb2: [333], 0xb3: [333], 0xb4: [333], 0xb5: [556, 611], 0xb6: [537, 556],
  0xb7: [278], 0xb8: [333], 0xb9: [333], 0xba: [365], 0xbb: [556], 0xbc: [834], 0xbd: [834], 0xbe: [834], 0xbf: [611],
  0xc6: [1000], 0xd7: [584], 0xdf: [611], 0xe6: [889], 0xf7: [584], 0xf8: [611],
};

const FALLBACK_WIDTH = 556;
/** Dotless i: the accented i glyphs are 278 wide in both weights (a plain `i` is narrower). */
const DOTLESS_I = 0x131;

/** Width of one WinAnsi code in 1/1000 em. Unknown codes get the width of a digit. */
export function charWidth(code: number, font: PdfFont): number {
  const ascii = font === 'bold' ? ASCII_BOLD : ASCII_REGULAR;
  if (code >= 32 && code <= 126) return ascii[code - 32] ?? FALLBACK_WIDTH;
  if (code >= 192 && code <= 255) {
    const base = ACCENT_BASE.charCodeAt(code - 192);
    if (base === DOTLESS_I) return 278;
    if (base !== 0x2a) return ascii[base - 32] ?? FALLBACK_WIDTH;
  }
  const special = HIGH_SPECIAL[code];
  if (special) return (font === 'bold' ? special[1] : undefined) ?? special[0];
  return FALLBACK_WIDTH;
}

/** Width in points of a byte string set in `font` at `size`. */
export function textWidth(bytes: string, font: PdfFont, size: number): number {
  let units = 0;
  for (let index = 0; index < bytes.length; index += 1) units += charWidth(bytes.charCodeAt(index), font);
  return (units * size) / 1000;
}

/** Split one over-long word into pieces that each fit `maxWidth`. */
function breakWord(word: string, font: PdfFont, size: number, maxWidth: number): string[] {
  const pieces: string[] = [];
  let piece = '';
  for (const char of word) {
    if (piece && textWidth(piece + char, font, size) > maxWidth) {
      pieces.push(piece);
      piece = char;
    } else {
      piece += char;
    }
  }
  if (piece) pieces.push(piece);
  return pieces;
}

/**
 * Wrap a byte string to `maxWidth` points. `\n` starts a new line; an empty paragraph stays as
 * one empty line so the writer keeps the gap. Always returns at least one line.
 */
export function wrapText(bytes: string, font: PdfFont, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const paragraph of bytes.split('\n')) {
    let line = '';
    for (const word of paragraph.split(' ').filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word;
      if (textWidth(candidate, font, size) <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      if (textWidth(word, font, size) <= maxWidth) {
        line = word;
      } else {
        const pieces = breakWord(word, font, size, maxWidth);
        line = pieces.pop() ?? '';
        lines.push(...pieces);
      }
    }
    lines.push(line);
  }
  return lines;
}
