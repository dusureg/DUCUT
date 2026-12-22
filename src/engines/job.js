import { parseNumber, normalizeDigits } from '../utils/number.js';
import { parseCsv, toCsv } from '../utils/csv.js';

/**
 * Between the form and the engine: the form keeps text, the engine needs numbers.
 * A draft stores every field as a string exactly as typed.
 */
export const DEFAULT_SHEET = Object.freeze({ length: '2440', width: '1220' });
export const DEFAULT_KERF = '3';
export const DEFAULT_MARGIN = '10';
export const DEFAULT_MIN_REMNANT = '100';

export function emptyPart() {
  return { label: '', length: '', width: '', quantity: '1', rotate: true };
}

export function defaultDraft() {
  return {
    name: '',
    sheet: { ...DEFAULT_SHEET },
    kerf: DEFAULT_KERF,
    margin: DEFAULT_MARGIN,
    algorithm: 'optimal',
    startCorner: 'top-left',
    minRemnant: DEFAULT_MIN_REMNANT,
    allowRotation: true,
    maxSheets: '',
    parts: [emptyPart()],
  };
}

export const isBlankPart = (part) => ['label', 'length', 'width'].every((key) => String(part[key] ?? '').trim() === '') && ['', '1'].includes(String(part.quantity ?? '').trim());

/**
 * The totals under the parts table, worked out while the person types. Only a complete row (a length, a width and a whole
 * quantity above zero) is counted; `skipped` is the number of rows with something typed in them that cannot be counted
 * yet, so the page can say that the total is not the whole list. The area is in square millimetres.
 */
export function partTotals(draft) {
  let count = 0;
  let area = 0;
  let skipped = 0;
  for (const part of draft.parts ?? []) {
    if (isBlankPart(part)) continue;
    const length = parseNumber(String(part.length ?? '').trim());
    const width = parseNumber(String(part.width ?? '').trim());
    const quantity = parseNumber(String(part.quantity ?? '').trim());
    if (!(length > 0) || !(width > 0) || !Number.isInteger(quantity) || quantity < 1) {
      skipped += 1;
      continue;
    }
    count += quantity;
    area += length * width * quantity;
  }
  return { count, area, skipped };
}

/**
 * Turns a draft into an engine request.
 * @returns {{ok: boolean, input: object|null, errors: {field: string, row?: number, code: string}[]}}
 *   codes: NUMBER (not a number), POSITIVE, NON_NEGATIVE, INTEGER, REQUIRED
 */
export function draftToInput(draft) {
  const errors = [];

  const number = (text, field, { allowZero = false, row, optional = false } = {}) => {
    const raw = String(text ?? '').trim();
    if (raw === '') {
      if (!optional) errors.push({ field, row, code: 'REQUIRED' });
      return null;
    }
    const value = parseNumber(raw);
    if (Number.isNaN(value)) {
      errors.push({ field, row, code: 'NUMBER' });
      return null;
    }
    if (allowZero ? value < 0 : value <= 0) {
      errors.push({ field, row, code: allowZero ? 'NON_NEGATIVE' : 'POSITIVE' });
      return null;
    }
    return value;
  };

  const length = number(draft.sheet?.length, 'sheetLength');
  const width = number(draft.sheet?.width, 'sheetWidth');
  const kerf = number(draft.kerf, 'kerf', { allowZero: true });
  const margin = number(draft.margin, 'margin', { allowZero: true });
  const minRemnant = number(draft.minRemnant ?? DEFAULT_MIN_REMNANT, 'minRemnant', { allowZero: true });
  let maxSheets = number(draft.maxSheets, 'maxSheets', { optional: true });
  if (maxSheets !== null && !Number.isInteger(maxSheets)) {
    errors.push({ field: 'maxSheets', code: 'INTEGER' });
    maxSheets = null;
  }

  const parts = [];
  (draft.parts ?? []).forEach((part, index) => {
    if (isBlankPart(part)) return;
    const row = index + 1;
    const partLength = number(part.length, 'partLength', { row });
    const partWidth = number(part.width, 'partWidth', { row });
    const quantity = number(part.quantity, 'partQuantity', { row });
    if (quantity !== null && !Number.isInteger(quantity)) errors.push({ field: 'partQuantity', row, code: 'INTEGER' });
    if (partLength === null || partWidth === null || quantity === null || !Number.isInteger(quantity)) return;
    const label = String(part.label ?? '').trim();
    parts.push({ id: `P${row}`, label: label === '' ? `P${row}` : label, length: partLength, width: partWidth, quantity, rotate: part.rotate !== false });
  });
  if (parts.length === 0 && errors.length === 0) errors.push({ field: 'parts', code: 'REQUIRED' });

  if (errors.length > 0) return { ok: false, input: null, errors };
  return {
    ok: true,
    errors: [],
    input: {
      sheet: { length, width },
      kerf,
      margin,
      algorithm: draft.algorithm ?? 'optimal',
      startCorner: draft.startCorner ?? 'top-left',
      minRemnant,
      allowRotation: draft.allowRotation !== false,
      maxSheets,
      parts,
    },
  };
}

/** Inverse of draftToInput, used when a saved layout is opened. */
export function inputToDraft(input, name = '') {
  return {
    name,
    sheet: { length: String(input.sheet.length), width: String(input.sheet.width) },
    kerf: String(input.kerf ?? 0),
    margin: String(input.margin ?? 0),
    algorithm: input.algorithm ?? 'auto',
    startCorner: input.startCorner ?? 'top-left',
    minRemnant: String(input.minRemnant ?? DEFAULT_MIN_REMNANT),
    allowRotation: input.allowRotation !== false,
    maxSheets: input.maxSheets ? String(input.maxSheets) : '',
    parts: input.parts.map((part) => ({
      label: part.label ?? '',
      length: String(part.length),
      width: String(part.width),
      quantity: String(part.quantity ?? 1),
      rotate: part.rotate !== false,
    })),
  };
}

/**
 * A cutting job from the parts pages ({ name, sheet|null, rows: [{label, length, width, quantity, rotate}] }) as a draft.
 * The sheet keeps the default size when the job has none (timber and layered materials have no sheet size).
 */
export function jobToDraft(job) {
  const draft = defaultDraft();
  draft.name = job.name ?? '';
  if (job.sheet) draft.sheet = { length: String(job.sheet.length), width: String(job.sheet.width) };
  draft.parts = job.rows.map((row) => ({ label: row.label, length: String(row.length), width: String(row.width), quantity: String(row.quantity), rotate: row.rotate !== false }));
  if (draft.parts.length === 0) draft.parts = [emptyPart()];
  return draft;
}

const YES = new Set(['yes', 'y', 'true', '1', 'نعم', 'ايوه', 'أيوه', 'ايوة']);
const NO = new Set(['no', 'n', 'false', '0', 'لا', 'لأ', 'fixed', 'ثابت']);

/**
 * Reads a pasted parts list. One part per line: name, length, width [, quantity [, may-turn]].
 * A header line is detected and skipped. Bad lines are reported and skipped; nothing is guessed.
 * @returns {{parts: object[], errors: {line: number, code: string}[]}}  codes: COLUMNS, ROTATE, QUOTE
 */
export function parsePartsText(text) {
  let rows;
  try {
    rows = parseCsv(text);
  } catch {
    return { parts: [], errors: [{ line: 1, code: 'QUOTE' }] };
  }
  const parts = [];
  const errors = [];
  rows.forEach((cells, index) => {
    const line = index + 1;
    const trimmed = cells.map((cell) => cell.trim());
    if (index === 0 && trimmed.length >= 3 && Number.isNaN(parseNumber(trimmed[1]))) return; // header
    if (trimmed.length < 3 || trimmed.length > 5) {
      errors.push({ line, code: 'COLUMNS' });
      return;
    }
    const [label, length, width, quantity = '1', rotate = ''] = trimmed;
    let mayTurn = true;
    if (rotate !== '') {
      const token = normalizeDigits(rotate).toLowerCase();
      if (YES.has(token)) mayTurn = true;
      else if (NO.has(token)) mayTurn = false;
      else {
        errors.push({ line, code: 'ROTATE' });
        return;
      }
    }
    parts.push({
      label,
      length: normalizeDigits(length),
      width: normalizeDigits(width),
      quantity: quantity === '' ? '1' : normalizeDigits(quantity),
      rotate: mayTurn,
    });
  });
  return { parts, errors };
}

/** One CSV row per placed piece, for the saw operator or a spreadsheet. */
export function placementsToCsv(result, { delimiter = ',', bom = true } = {}) {
  const rows = [['sheet', 'part_id', 'name', 'instance', 'x_mm', 'y_mm', 'length_mm', 'width_mm', 'turned']];
  for (const sheet of result.sheets) {
    for (const p of sheet.placements) {
      rows.push([sheet.index, p.partId, p.label, p.instance, p.x, p.y, p.w, p.h, p.rotated ? 'yes' : 'no']);
    }
  }
  return toCsv(rows, { delimiter, bom });
}
