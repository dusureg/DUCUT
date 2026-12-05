import JsBarcode from 'jsbarcode';
import qrcode from 'qrcode-generator';
import { node } from './svg.js';

/**
 * Barcode and QR code drawing. The patterns come from two small libraries (JsBarcode for Code 128, qrcode-generator
 * for QR); this module turns them into SVG shapes with the right quiet zones and checks the input first.
 *
 * Only printable ASCII is accepted. Part and piece codes are letters, digits, hyphen and underscore, so this is not a
 * limit in practice, and it keeps every scanner's output identical to what was encoded.
 */
export const BARCODE_QUIET_MODULES = 10; // Code 128 needs 10 modules of white on each side
export const QR_QUIET_MODULES = 4;
export const QR_LEVELS = Object.freeze(['L', 'M', 'Q', 'H']);
export const MAX_CODE_LENGTH = 80;

export class CodeError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'CodeError';
    this.code = code;
  }
}

function checkText(text) {
  if (typeof text !== 'string' || text === '') throw new CodeError('Nothing to encode.', 'EMPTY');
  if (text.length > MAX_CODE_LENGTH) throw new CodeError(`At most ${MAX_CODE_LENGTH} characters.`, 'TOO_LONG');
  if (!/^[\x20-\x7e]+$/.test(text)) throw new CodeError('Only printable ASCII characters can be encoded.', 'NOT_ASCII');
}

/** Code 128 as a string of modules: '1' is a bar, '0' a space. Includes start, check digit and stop symbols; no quiet zone. */
export function code128Modules(text) {
  checkText(text);
  const out = {};
  JsBarcode(out, text, { format: 'CODE128' });
  return out.encodings.map((encoding) => encoding.data).join('');
}

/** QR code as an array of rows of booleans (true is dark); no quiet zone. */
export function qrMatrix(text, { level = 'M' } = {}) {
  checkText(text);
  if (!QR_LEVELS.includes(level)) throw new CodeError(`Unknown error correction level: ${level}`, 'LEVEL');
  const qr = qrcode(0, level);
  qr.addData(text, 'Byte');
  qr.make();
  const size = qr.getModuleCount();
  return Array.from({ length: size }, (_, row) => Array.from({ length: size }, (_, column) => qr.isDark(row, column)));
}

const num = (value) => Number(value.toFixed(4));

/**
 * A Code 128 barcode inside the box (x, y, width, height), quiet zones included. Draws its own white background.
 * @returns {{ tree: object, moduleSize: number, modules: number }} moduleSize is the width of the narrowest bar
 */
export function barcodeShape(text, { x, y, width, height, color = '#000', background = '#fff' }) {
  const modules = code128Modules(text);
  const total = modules.length + 2 * BARCODE_QUIET_MODULES;
  const moduleSize = width / total;
  let path = '';
  for (let i = 0; i < modules.length; ) {
    if (modules[i] !== '1') {
      i += 1;
      continue;
    }
    let run = 1;
    while (modules[i + run] === '1') run += 1;
    path += `M${num(x + (BARCODE_QUIET_MODULES + i) * moduleSize)} ${num(y)}h${num(run * moduleSize)}v${num(height)}h${num(-run * moduleSize)}z`;
    i += run;
  }
  return {
    tree: node('g', {}, node('rect', { x, y, width, height, fill: background }), node('path', { d: path, fill: color })),
    moduleSize,
    modules: modules.length,
  };
}

/**
 * A QR code inside the square (x, y, size), quiet zone included. Draws its own white background.
 * @returns {{ tree: object, moduleSize: number, modules: number }}
 */
export function qrShape(text, { x, y, size, level = 'M', color = '#000', background = '#fff' }) {
  const matrix = qrMatrix(text, { level });
  const total = matrix.length + 2 * QR_QUIET_MODULES;
  const moduleSize = size / total;
  let path = '';
  matrix.forEach((row, r) => {
    for (let c = 0; c < row.length; ) {
      if (!row[c]) {
        c += 1;
        continue;
      }
      let run = 1;
      while (row[c + run]) run += 1;
      path += `M${num(x + (QR_QUIET_MODULES + c) * moduleSize)} ${num(y + (QR_QUIET_MODULES + r) * moduleSize)}h${num(run * moduleSize)}v${num(moduleSize)}h${num(-run * moduleSize)}z`;
      c += run;
    }
  });
  return {
    tree: node('g', {}, node('rect', { x, y, width: size, height: size, fill: background }), node('path', { d: path, fill: color })),
    moduleSize,
    modules: matrix.length,
  };
}
