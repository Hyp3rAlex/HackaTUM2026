/**
 * A small PDF 1.4 writer: a page/layout writer that turns text and lines into content streams,
 * and the document assembly (objects, cross-reference table, trailer). No compression, the two
 * standard Helvetica fonts, nothing embedded.
 */
import { encodeText, pdfLiteral, textWidth, wrapText, type PdfFont } from './pdfText';

export const A4 = { width: 595.28, height: 841.89 } as const;
export const MARGIN = { left: 48, right: 48, top: 56, bottom: 66 } as const;
export const CONTENT_WIDTH = A4.width - MARGIN.left - MARGIN.right;
/**
 * Helvetica is not embedded, so a reader without it substitutes a font, and common substitutes
 * (DejaVu Sans, Liberation Sans) run up to about 15 % wider. Paragraphs wrap to this share of the
 * content width so a substituted font still stays inside the page.
 */
export const WRAP_ALLOWANCE = 0.86;

export type Rgb = readonly [number, number, number];
export const INK: Rgb = [0.078, 0.137, 0.255];
export const GREY: Rgb = [0.353, 0.408, 0.502];
export const BLUE: Rgb = [0.125, 0.306, 0.812];
export const RULE: Rgb = [0.78, 0.81, 0.86];

const FONT_NAME: Record<PdfFont, string> = { regular: 'F1', bold: 'F2' };

/** Numbers in content streams: at most two decimals, no exponent, no trailing zeros. */
export function num(value: number): string {
  const fixed = (Number.isFinite(value) ? value : 0).toFixed(2);
  return fixed.replace(/\.?0+$/, '') || '0';
}

const rgb = (color: Rgb): string => color.map(num).join(' ');

export interface TextStyle {
  font?: PdfFont;
  size?: number;
  color?: Rgb;
  /** Left indent in points from the left margin. */
  indent?: number;
  /** Line height as a multiple of the font size. */
  leading?: number;
  /** Space after the block, in points. */
  after?: number;
}

export interface Layout {
  /** Wrapped text that flows over page breaks. */
  paragraph(text: string, style?: TextStyle): void;
  /** One line at an absolute x; does not move the cursor. Returns the width drawn. */
  textAt(text: string, x: number, y: number, style?: Pick<TextStyle, 'font' | 'size' | 'color'>): number;
  /** A row of cells at fixed column offsets from the left margin; breaks the page first if needed. */
  row(cells: readonly string[], offsets: readonly number[], style?: TextStyle): void;
  /** A thin horizontal rule across the content width. */
  rule(after?: number): void;
  /** Move the cursor down. */
  space(points: number): void;
  /** Start a new page unless `height` points still fit on this one. */
  ensure(height: number): void;
  /** Reserve a block of `height` points and return its top y, for drawing with `raw`. */
  block(height: number): number;
  /** Append raw content-stream operators to the current page. */
  raw(operators: string): void;
  /** Current baseline cursor (y grows upwards, as in PDF). */
  readonly y: number;
  /** Content streams, one per page, each finished by `footer(pageNumber, pageCount)`. */
  finish(footer: (page: number, pages: number) => string): string[];
}

/** One line of text as content-stream operators. `bytes` is already WinAnsi-encoded. */
export function textOp(bytes: string, x: number, y: number, font: PdfFont, size: number, color: Rgb): string {
  return `BT /${FONT_NAME[font]} ${num(size)} Tf ${rgb(color)} rg 1 0 0 1 ${num(x)} ${num(y)} Tm ${pdfLiteral(bytes)} Tj ET`;
}

export function lineOp(x1: number, y1: number, x2: number, y2: number, color: Rgb, width = 0.5): string {
  return `q ${num(width)} w ${rgb(color)} RG ${num(x1)} ${num(y1)} m ${num(x2)} ${num(y2)} l S Q`;
}

/** An open path through `points`; `dash` is a PDF dash array such as `[4 2]`. */
export function polylineOp(points: readonly (readonly [number, number])[], color: Rgb, width: number, dash = '[]'): string {
  if (points.length === 0) return '';
  const path = points.map(([x, y], index) => `${num(x)} ${num(y)} ${index === 0 ? 'm' : 'l'}`).join(' ');
  // A single point has no length: close it into a dot so it is still visible.
  const single = points.length === 1 ? ` ${num((points[0]?.[0] ?? 0) + 0.01)} ${num(points[0]?.[1] ?? 0)} l` : '';
  return `q ${num(width)} w 1 J 1 j ${dash} 0 d ${rgb(color)} RG ${path}${single} S Q`;
}

export function createLayout(): Layout {
  const pages: string[][] = [[]];
  let y = A4.height - MARGIN.top;

  const current = (): string[] => pages[pages.length - 1] ?? [];
  const newPage = (): void => {
    pages.push([]);
    y = A4.height - MARGIN.top;
  };
  const ensure = (height: number): void => {
    if (y - height < MARGIN.bottom) newPage();
  };

  const layout: Layout = {
    get y() {
      return y;
    },
    ensure,
    space(points) {
      y -= points;
    },
    raw(operators) {
      if (operators) current().push(operators);
    },
    block(height) {
      ensure(height);
      const top = y;
      y -= height;
      return top;
    },
    textAt(text, x, baseline, style = {}) {
      const { font = 'regular', size = 10, color = INK } = style;
      const bytes = encodeText(text).replace(/\n/g, ' ');
      current().push(textOp(bytes, x, baseline, font, size, color));
      return textWidth(bytes, font, size);
    },
    paragraph(text, style = {}) {
      const { font = 'regular', size = 10, color = INK, indent = 0, leading = 1.38, after = 0 } = style;
      const lineHeight = size * leading;
      for (const line of wrapText(encodeText(text), font, size, (CONTENT_WIDTH - indent) * WRAP_ALLOWANCE)) {
        ensure(lineHeight);
        y -= lineHeight;
        if (line) current().push(textOp(line, MARGIN.left + indent, y + lineHeight - size, font, size, color));
      }
      y -= after;
    },
    row(cells, offsets, style = {}) {
      const { font = 'regular', size = 9.5, color = INK, leading = 1.5, after = 0 } = style;
      const lineHeight = size * leading;
      ensure(lineHeight);
      y -= lineHeight;
      cells.forEach((cell, index) => {
        const bytes = encodeText(cell).replace(/\n/g, ' ');
        current().push(textOp(bytes, MARGIN.left + (offsets[index] ?? 0), y + lineHeight - size, font, size, color));
      });
      y -= after;
    },
    rule(after = 8) {
      ensure(after + 1);
      current().push(lineOp(MARGIN.left, y, A4.width - MARGIN.right, y, RULE));
      y -= after;
    },
    finish(footer) {
      return pages.map((operators, index) => [...operators, footer(index + 1, pages.length)].filter(Boolean).join('\n'));
    },
  };
  return layout;
}

// ---- document assembly -------------------------------------------------------------------------

export interface PdfMeta {
  title: string;
  /** `YYYY-MM-DD`; written as the creation date when it has that shape. */
  date?: string;
}

/**
 * A text string for the document information dictionary. Those are not WinAnsi: anything beyond
 * ASCII has to be UTF-16BE with a byte-order mark, written here as a hex string.
 */
export function pdfTextString(text: string): string {
  if (/^[\x20-\x7e]*$/.test(text)) return pdfLiteral(text);
  let hex = 'FEFF';
  for (let index = 0; index < text.length; index += 1) hex += text.charCodeAt(index).toString(16).toUpperCase().padStart(4, '0');
  return `<${hex}>`;
}

/** A byte string (char codes 0–255) as bytes. */
export function toBytes(binary: string): Uint8Array {
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index) & 0xff;
  return bytes;
}

/**
 * Put content streams into a PDF 1.4 file. Object numbers: 1 catalog, 2 page tree, 3 and 4 the
 * fonts, 5 document information, then a page object and its content stream for every page.
 */
export function assemblePdf(contents: readonly string[], meta: PdfMeta): Uint8Array {
  const pageCount = Math.max(1, contents.length);
  const pageObject = (index: number): number => 6 + index * 2;
  const kids = Array.from({ length: pageCount }, (_, index) => `${pageObject(index)} 0 R`).join(' ');
  const created = meta.date && /^\d{4}-\d{2}-\d{2}$/.test(meta.date) ? ` /CreationDate (D:${meta.date.replace(/-/g, '')}000000Z)` : '';

  const objects: string[] = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${kids}] /Count ${pageCount} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    `<< /Title ${pdfTextString(meta.title)} /Producer (Sentia)${created} >>`,
  ];
  for (let index = 0; index < pageCount; index += 1) {
    const stream = contents[index] ?? '';
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(A4.width)} ${num(A4.height)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pageObject(index) + 1} 0 R >>`,
    );
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  }

  // The second line is a comment of four high bytes: it tells tools the file is binary-safe.
  let file = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  const offsets: number[] = [];
  objects.forEach((body, index) => {
    offsets.push(file.length);
    file += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });

  const xrefOffset = file.length;
  const entries = offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${entries}`;
  file += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return toBytes(file);
}
