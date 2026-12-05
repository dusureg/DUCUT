import { node } from './svg.js';
import { barcodeShape, qrShape } from './codes.js';
import { fitText, MIN_BAR_MM, MIN_QR_MODULE_MM } from './labels.js';

/**
 * A single barcode or QR code as an SVG picture, for the Barcode and QR pages. Black on white, sizes in millimetres.
 * Quiet zones are inside the stated size, so the picture can be placed on a label or a page as it is.
 */
export const IMAGE_LIMITS = Object.freeze({
  barcode: { minWidth: 20, maxWidth: 200, minHeight: 8, maxHeight: 100 },
  qr: { minSize: 10, maxSize: 150 },
});

const INK = '#000';
const PAPER = '#fff';
const num = (value) => Number(value.toFixed(3));

/**
 * @param {'barcode'|'qr'} kind
 * @param {string} text  printable ASCII, at most MAX_CODE_LENGTH characters (throws CodeError otherwise)
 * @param {{ width?: number, height?: number, size?: number, level?: string, showText?: boolean }} options  mm. Barcode: width and height. QR: size (the side).
 * @returns {{ tree: object, width: number, height: number, warnings: {code: string, moduleMm: number}[] }}
 * @throws {RangeError} when a size is outside IMAGE_LIMITS
 */
export function codeImage(kind, text, { width = 60, height = 20, size = 40, level = 'M', showText = true } = {}) {
  if (kind === 'barcode') return barcodeImage(text, width, height, showText);
  if (kind === 'qr') return qrImage(text, size, level, showText);
  throw new RangeError(`Unknown kind: ${kind}`);
}

function wrap(text, kind, width, height, children) {
  return node(
    'svg',
    { xmlns: 'http://www.w3.org/2000/svg', viewBox: `0 0 ${num(width)} ${num(height)}`, width: `${num(width)}mm`, height: `${num(height)}mm`, direction: 'ltr', role: 'img', 'aria-label': `${kind} ${text}` },
    node('title', {}, text),
    children,
  );
}

function textNode(text, x, y, size, width) {
  const fitted = fitText(text, size, width, { bold: true });
  return node('text', { x: num(x), y: num(y), 'font-size': num(fitted.size), 'font-family': 'Consolas, "Courier New", monospace', 'font-weight': 700, 'text-anchor': 'middle', fill: INK }, fitted.text);
}

function barcodeImage(text, width, height, showText) {
  const lim = IMAGE_LIMITS.barcode;
  if (!(width >= lim.minWidth && width <= lim.maxWidth && height >= lim.minHeight && height <= lim.maxHeight)) {
    throw new RangeError(`Barcode size ${width} × ${height} mm is outside ${lim.minWidth}–${lim.maxWidth} × ${lim.minHeight}–${lim.maxHeight} mm.`);
  }
  const wordsH = showText ? Math.min(Math.max(height * 0.25, 2.4), 5) : 0;
  const pad = 0.5;
  const barsH = height - wordsH - pad * 2;
  const bar = barcodeShape(text, { x: 0, y: pad, width, height: barsH, color: INK, background: PAPER });
  const warnings = bar.moduleSize < MIN_BAR_MM ? [{ code: 'BARCODE_TOO_DENSE', moduleMm: num(bar.moduleSize) }] : [];
  const children = [node('rect', { x: 0, y: 0, width, height, fill: PAPER }), bar.tree];
  if (showText) children.push(textNode(text, width / 2, height - pad - wordsH * 0.12, wordsH * 0.85, width));
  return { tree: wrap(text, 'barcode', width, height, children), width, height, warnings };
}

function qrImage(text, size, level, showText) {
  const lim = IMAGE_LIMITS.qr;
  if (!(size >= lim.minSize && size <= lim.maxSize)) throw new RangeError(`QR code size ${size} mm is outside ${lim.minSize}–${lim.maxSize} mm.`);
  const wordsH = showText ? Math.min(Math.max(size * 0.1, 2.4), 4.5) : 0;
  const qr = qrShape(text, { x: 0, y: 0, size, level, color: INK, background: PAPER });
  const warnings = qr.moduleSize < MIN_QR_MODULE_MM ? [{ code: 'QR_TOO_DENSE', moduleMm: num(qr.moduleSize) }] : [];
  const total = size + wordsH;
  const children = [node('rect', { x: 0, y: 0, width: size, height: total, fill: PAPER }), qr.tree];
  if (showText) children.push(textNode(text, size / 2, size + wordsH * 0.8, wordsH * 0.85, size));
  return { tree: wrap(text, 'qr', size, total, children), width: size, height: total, warnings };
}
