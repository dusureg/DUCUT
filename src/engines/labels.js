import { node } from './svg.js';
import { barcodeShape, qrShape } from './codes.js';

/**
 * Production labels as SVG. One label is one piece of one part. Sizes are in millimetres and the drawing is
 * black on white, so it prints the same on any printer and in any colour theme.
 *
 * The drawing is always left-to-right at its root, whatever page it is shown in: a page set to right-to-left would otherwise
 * flip what text-anchor means. Arabic text lines set their own direction.
 *
 * The label shows: project code, piece number ("2/4"), part name, finished size and thickness, material and
 * colour, grain and show-face when they matter, edge-banding by side, and notes. The QR code and the Code 128
 * barcode both encode the piece code exactly (see identification.js), and the code is printed in words as well.
 */
export const LABEL_TEMPLATES = Object.freeze([
  { id: 'mini', width: 50, height: 30, codes: 'qr' },
  { id: 'compact', width: 70, height: 40, codes: 'both' },
  { id: 'standard', width: 100, height: 60, codes: 'both' },
  { id: 'large', width: 148, height: 105, codes: 'both' },
]);
export const CODE_MODES = Object.freeze(['qr', 'barcode', 'both']);
export const LIMITS = Object.freeze({ minWidth: 30, maxWidth: 210, minHeight: 20, maxHeight: 297 });
export const A4 = Object.freeze({ width: 210, height: 297 });

// Narrowest bar or dark square that ordinary scanners read reliably. These are rules of thumb, not guarantees:
// the printer's resolution and the scanner decide in the end, so the label drawing reports when it goes below them.
export const MIN_BAR_MM = 0.2;
export const MIN_QR_MODULE_MM = 0.3;

const MIN_FONT = 1.7; // mm, about 5 pt
const INK = '#000';
const PAPER = '#fff';
const FONT = 'Arial, Helvetica, sans-serif';

export const DEFAULT_CAPTIONS = Object.freeze({
  mm: 'mm',
  edges: 'Edges',
  grain: { along: 'Grain along length', across: 'Grain across width' },
  surface: { top: 'Show face up', bottom: 'Show face down', both: 'Both faces visible' },
  sides: { N: 'N', S: 'S', E: 'E', W: 'W' },
  number: (value) => String(value),
});

const ARABIC = /[֐-ࣿיִ-﷿ﹰ-﻿]/;
export const isRtlText = (text) => ARABIC.test(text);

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const num = (value) => Number(value.toFixed(3));

/** Rough text width in mm. Deliberately generous so text never runs outside its box. */
export function estimateWidth(text, fontSize, bold = false) {
  let em = 0;
  for (const char of text) {
    if (/[0-9]/.test(char)) em += 0.58;
    else if (/[A-Z]/.test(char)) em += 0.68;
    else if (/[a-z]/.test(char)) em += 0.54;
    else if (char === ' ') em += 0.3;
    else if (ARABIC.test(char)) em += 0.6;
    else if (/[.,:;'"!|·\-–—]/.test(char)) em += 0.32;
    else em += 0.62;
  }
  return em * fontSize * (bold ? 1.08 : 1);
}

/** Shrinks the text to at most 60 % of its size (never below the minimum) and then shortens it with an ellipsis until it fits `maxWidth`. */
export function fitText(text, fontSize, maxWidth, { bold = false, minFont = MIN_FONT } = {}) {
  let size = fontSize;
  while (size > Math.max(minFont, fontSize * 0.6) && estimateWidth(text, size, bold) > maxWidth) size -= 0.1;
  size = Math.max(size, Math.min(minFont, fontSize));
  let shown = [...text];
  if (estimateWidth(text, size, bold) <= maxWidth) return { text, size };
  while (shown.length > 1 && estimateWidth(`${shown.join('')}…`, size, bold) > maxWidth) shown = shown.slice(0, -1);
  return { text: `${shown.join('').trimEnd()}…`, size };
}

function textNode(text, { x, y, size, bold = false, anchor = 'start', mono = false, rtlAt = null }) {
  const rtl = rtlAt !== null && isRtlText(text);
  return node(
    'text',
    {
      x: num(rtl ? rtlAt : x),
      y: num(y),
      'font-size': num(size),
      'font-family': mono ? 'Consolas, "Courier New", monospace' : FONT,
      'font-weight': bold ? 700 : 400,
      'text-anchor': rtl && anchor === 'start' ? 'start' : anchor,
      direction: rtl ? 'rtl' : undefined,
      fill: INK,
    },
    text,
  );
}

/** The lines of the details column, most important first. `data` is the result of identification.labelData(). */
export function detailLines(data, captions = DEFAULT_CAPTIONS) {
  const c = { ...DEFAULT_CAPTIONS, ...captions };
  const n = c.number;
  const lines = [{ id: 'name', text: data.name, bold: true }];
  lines.push({ id: 'size', text: `${n(data.length)} × ${n(data.width)} × ${n(data.thickness)} ${c.mm}` });
  const materialLine = [data.material, data.color].filter(Boolean).join(' · ');
  if (materialLine) lines.push({ id: 'material', text: materialLine });
  const surface = data.surface && data.surface !== 'any' ? c.surface[data.surface] : null;
  const grain = data.grain && data.grain !== 'none' ? c.grain[data.grain] : null;
  const direction = [grain, surface].filter(Boolean).join(' · ');
  if (direction) lines.push({ id: 'direction', text: direction });
  if (data.edges.length > 0) {
    const edges = data.edges.map((group) => `${group.sides.map((side) => c.sides[side] ?? side).join('+')} ${group.name}`).join(' · ');
    lines.push({ id: 'edges', text: `${c.edges}: ${edges}` });
  }
  if (data.notes) lines.push({ id: 'notes', text: data.notes.replace(/\s+/g, ' ') });
  return lines;
}

/** Fits as many lines as the column can hold at a readable size. Lines are dropped from the end; the name never is. */
function layoutLines(lines, height, maxFont) {
  let count = lines.length;
  for (;;) {
    const weight = lines.slice(0, count).reduce((sum, line) => sum + (line.bold ? 1.25 : 1), 0);
    const size = clamp(height / (1.32 * weight), 0, maxFont);
    if (size >= MIN_FONT || count === 1) return { lines: lines.slice(0, count), size: Math.max(size, 0.1), dropped: lines.slice(count).map((line) => line.id) };
    count -= 1;
  }
}

/**
 * Draws one label.
 * @param {object} data       from identification.labelData()
 * @param {{ width: number, height: number, codes?: 'qr'|'barcode'|'both', qrLevel?: string }} options  mm
 * @param {object} [captions] translated words (see DEFAULT_CAPTIONS)
 * @returns {{ tree: object, width: number, height: number, warnings: {code: string, moduleMm?: number, lines?: string[]}[] }}
 */
export function buildLabel(data, { width, height, codes = 'both', qrLevel = 'M' }, captions = DEFAULT_CAPTIONS) {
  const c = { ...DEFAULT_CAPTIONS, ...captions };
  if (!CODE_MODES.includes(codes)) throw new RangeError(`Unknown code mode: ${codes}`);
  if (!(width >= LIMITS.minWidth && width <= LIMITS.maxWidth && height >= LIMITS.minHeight && height <= LIMITS.maxHeight)) {
    throw new RangeError(`Label size ${width} × ${height} mm is outside ${LIMITS.minWidth}–${LIMITS.maxWidth} × ${LIMITS.minHeight}–${LIMITS.maxHeight} mm.`);
  }
  const wantQr = codes === 'qr' || codes === 'both';
  const wantBar = codes === 'barcode' || codes === 'both';
  const warnings = [];
  const margin = clamp(Math.min(width, height) * 0.05, 1.5, 4);
  const innerW = width - 2 * margin;
  const left = margin;
  const children = [node('rect', { x: 0.15, y: 0.15, width: width - 0.3, height: height - 0.3, fill: PAPER, stroke: INK, 'stroke-width': 0.3 })];

  // Header: project code on the left, piece number on the right.
  const headerH = clamp(height * 0.12, 4, 8);
  const headerFont = headerH * 0.62;
  const headerBaseline = margin + headerH * 0.72;
  const piece = `${c.number(data.instance)}/${c.number(data.of)}`;
  const pieceFit = fitText(piece, headerFont, innerW * 0.4, { bold: true });
  const headerLeft = fitText(data.projectCode ?? data.partId, headerFont, innerW - estimateWidth(piece, pieceFit.size, true) - 2, { bold: true });
  children.push(
    textNode(headerLeft.text, { x: left, y: headerBaseline, size: headerLeft.size, bold: true }),
    textNode(pieceFit.text, { x: left + innerW, y: headerBaseline, size: pieceFit.size, bold: true, anchor: 'end' }),
    node('line', { x1: left, y1: margin + headerH, x2: left + innerW, y2: margin + headerH, stroke: INK, 'stroke-width': 0.2 }),
  );

  // Bottom band: the barcode with the code in words under it. Without a barcode the words go under the QR code.
  const bandGap = 1;
  let bottom = height - margin;
  if (wantBar) {
    const bandH = clamp(height * 0.22, 8, 17);
    const wordsH = clamp(bandH * 0.3, 2.2, 3.6);
    const barsH = bandH - wordsH - 0.4;
    const barTop = bottom - bandH;
    const bar = barcodeShape(data.code, { x: left, y: barTop, width: innerW, height: barsH, color: INK, background: PAPER });
    if (bar.moduleSize < MIN_BAR_MM) warnings.push({ code: 'BARCODE_TOO_DENSE', moduleMm: num(bar.moduleSize) });
    const words = fitText(data.code, wordsH * 0.9, innerW, { bold: true });
    children.push(bar.tree, textNode(words.text, { x: left + innerW / 2, y: bottom - 0.5, size: words.size, bold: true, anchor: 'middle', mono: true }));
    bottom = barTop - bandGap;
  }

  // Body: QR code on the left, details on the right.
  const bodyTop = margin + headerH + bandGap;
  const bodyH = bottom - bodyTop;
  let detailsLeft = left;
  if (wantQr) {
    const wordsH = wantBar ? 0 : clamp(bodyH * 0.12, 2.2, 3.4);
    const side = Math.max(5, Math.min(bodyH - wordsH, innerW * 0.4));
    const qr = qrShape(data.code, { x: left, y: bodyTop, size: side, level: qrLevel, color: INK, background: PAPER });
    if (qr.moduleSize < MIN_QR_MODULE_MM) warnings.push({ code: 'QR_TOO_DENSE', moduleMm: num(qr.moduleSize) });
    children.push(qr.tree);
    if (!wantBar) {
      const words = fitText(data.code, wordsH * 0.9, side, { bold: true });
      children.push(textNode(words.text, { x: left + side / 2, y: bodyTop + side + wordsH * 0.85, size: words.size, bold: true, anchor: 'middle', mono: true }));
    }
    detailsLeft = left + side + 3;
  }
  const columnW = left + innerW - detailsLeft;
  const layout = layoutLines(detailLines(data, c), bodyH, clamp(height * 0.075, 3, 6.5));
  if (layout.dropped.length > 0) warnings.push({ code: 'LINES_DROPPED', lines: layout.dropped });
  let y = bodyTop;
  for (const line of layout.lines) {
    const size = layout.size * (line.bold ? 1.25 : 1);
    const fitted = fitText(line.text, size, columnW, { bold: line.bold });
    y += size * 1.0;
    children.push(textNode(fitted.text, { x: detailsLeft, y, size: fitted.size, bold: line.bold, rtlAt: detailsLeft + columnW }));
    y += size * 0.32;
  }

  const tree = node(
    'svg',
    { xmlns: 'http://www.w3.org/2000/svg', viewBox: `0 0 ${width} ${height}`, width: `${width}mm`, height: `${height}mm`, direction: 'ltr', role: 'img', 'aria-label': `${data.code} ${data.name}` },
    node('title', {}, `${data.code} ${data.name}`),
    children,
  );
  return { tree, width, height, warnings };
}

/** How many labels of this size fit on one page, in a grid, and where each goes. Used for A4 sheet printing. */
export function tileLabels(labelWidth, labelHeight, { page = A4, margin = 8, gap = 2 } = {}) {
  const columns = Math.max(0, Math.floor((page.width - 2 * margin + gap) / (labelWidth + gap)));
  const rows = Math.max(0, Math.floor((page.height - 2 * margin + gap) / (labelHeight + gap)));
  return { columns, rows, perPage: columns * rows, margin, gap };
}
