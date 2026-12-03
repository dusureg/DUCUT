/**
 * CSV reading and writing (RFC 4180 quoting) with delimiter detection for comma, semicolon and tab.
 * Excel in Arabic and many European locales writes semicolons, so detection matters.
 */

export function detectDelimiter(text) {
  const firstLine = text.split(/\r\n|\n|\r/, 1)[0] ?? '';
  const counts = { '\t': 0, ';': 0, ',': 0 };
  let inQuotes = false;
  for (const ch of firstLine) {
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && Object.hasOwn(counts, ch)) counts[ch] += 1;
  }
  let best = ',';
  let bestCount = 0;
  for (const delimiter of ['\t', ';', ',']) {
    if (counts[delimiter] > bestCount) {
      best = delimiter;
      bestCount = counts[delimiter];
    }
  }
  return best;
}

export class CsvError extends Error {
  constructor(message, code = 'CSV_ERROR') {
    super(message);
    this.name = 'CsvError';
    this.code = code;
  }
}

/** @returns {string[][]} rows of cells. Fully empty lines are skipped. */
export function parseCsv(text, { delimiter } = {}) {
  if (typeof text !== 'string') throw new CsvError('CSV input must be text.', 'INVALID_INPUT');
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const sep = delimiter ?? detectDelimiter(source);
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  let cellWasQuoted = false;

  const endCell = () => {
    row.push(cell);
    cell = '';
    cellWasQuoted = false;
  };
  const endRow = () => {
    endCell();
    if (!(row.length === 1 && row[0].trim() === '' && !cellWasQuoted)) rows.push(row);
    row = [];
  };

  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (inQuotes) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"' && cell === '') {
      inQuotes = true;
      cellWasQuoted = true;
    } else if (ch === sep) {
      endCell();
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && source[i + 1] === '\n') i += 1;
      endRow();
    } else {
      cell += ch;
    }
  }
  if (inQuotes) throw new CsvError('A quoted field is not closed.', 'UNCLOSED_QUOTE');
  if (cell !== '' || row.length > 0) endRow();
  return rows;
}

/**
 * Text cells that a spreadsheet would run as a formula are prefixed with an apostrophe.
 * Numbers are written as they are, so negative numbers stay numbers.
 */
function guard(text) {
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

function encodeCell(value, delimiter) {
  if (value === null || value === undefined) return '';
  const text = typeof value === 'number' || typeof value === 'boolean' ? String(value) : guard(String(value));
  return text.includes(delimiter) || /["\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(rows, { delimiter = ',', bom = false } = {}) {
  const body = rows.map((row) => row.map((value) => encodeCell(value, delimiter)).join(delimiter)).join('\r\n');
  return `${bom ? '﻿' : ''}${body}\r\n`;
}
