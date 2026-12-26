import { parseNumber, normalizeDigits } from '../utils/number.js';
import { parseCsv, toCsv } from '../utils/csv.js';
import { DEFAULT_UNIT, MAX_DIMENSION_MM, mmOf, normalizeEntry, normalizeUnit, parseDimension } from './dimension.js';

/**
 * Between the form and the engine: the form keeps text, the engine needs numbers.
 * A draft stores every field as a string exactly as typed, and every size next to the unit chosen for it
 * (`kerf` and `kerfUnit`, `sheet.length` and `sheet.lengthUnit`, a part's `length` and `lengthUnit`).
 * The engine works in millimetres; `draftToInput` is where sizes are converted. A size with no unit stored
 * (a draft saved before units existed) is in millimetres.
 */
export const DEFAULT_SHEET = Object.freeze({ length: '2440', width: '1220' });
export const DEFAULT_KERF = '3';
export const DEFAULT_MARGIN = '10';
export const DEFAULT_MIN_REMNANT = '100';

/**
 * What a new draft starts with, for the unit a person works in: the usual sheet (2440 x 1220 mm, 8 x 4 ft), a saw
 * blade and a trim in a unit that suits it, and the smallest leftover worth keeping.
 */
export const SIZE_PRESETS = Object.freeze({
  mm: Object.freeze({ sheet: ['2440', '1220', 'mm'], kerf: ['3', 'mm'], margin: ['10', 'mm'], minRemnant: ['100', 'mm'] }),
  cm: Object.freeze({ sheet: ['244', '122', 'cm'], kerf: ['0.3', 'cm'], margin: ['1', 'cm'], minRemnant: ['10', 'cm'] }),
  m: Object.freeze({ sheet: ['2.44', '1.22', 'm'], kerf: ['3', 'mm'], margin: ['10', 'mm'], minRemnant: ['0.1', 'm'] }),
  in: Object.freeze({ sheet: ['96', '48', 'in'], kerf: ['1/8', 'in'], margin: ['3/8', 'in'], minRemnant: ['4', 'in'] }),
  ft: Object.freeze({ sheet: ['8', '4', 'ft'], kerf: ['1/8', 'in'], margin: ['3/8', 'in'], minRemnant: ['4', 'in'] }),
});

export function emptyPart(unit = DEFAULT_UNIT) {
  const chosen = normalizeUnit(unit) ?? DEFAULT_UNIT;
  return { label: '', length: '', lengthUnit: chosen, width: '', widthUnit: chosen, quantity: '1', rotate: true };
}

/** A new row for the table: it starts in the units of the row above it, because a person who types inches keeps typing inches. */
export function emptyPartLike(previous) {
  return { ...emptyPart(), lengthUnit: normalizeUnit(previous?.lengthUnit) ?? DEFAULT_UNIT, widthUnit: normalizeUnit(previous?.widthUnit) ?? DEFAULT_UNIT };
}

/** @param {string} unit  the unit a person works in (their preference); it decides the first sheet and the unit of new parts */
export function defaultDraft(unit = DEFAULT_UNIT) {
  const preset = SIZE_PRESETS[normalizeUnit(unit) ?? DEFAULT_UNIT];
  return {
    name: '',
    sheet: { length: preset.sheet[0], lengthUnit: preset.sheet[2], width: preset.sheet[1], widthUnit: preset.sheet[2] },
    kerf: preset.kerf[0],
    kerfUnit: preset.kerf[1],
    margin: preset.margin[0],
    marginUnit: preset.margin[1],
    algorithm: 'optimal',
    startCorner: 'top-left',
    minRemnant: preset.minRemnant[0],
    minRemnantUnit: preset.minRemnant[1],
    allowRotation: true,
    maxSheets: '',
    parts: [emptyPart(unit)],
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
    const length = mmOf(part.length, part.lengthUnit);
    const width = mmOf(part.width, part.widthUnit);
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

  /** A size with its unit, in millimetres. */
  const size = (text, unit, field, { allowZero = false, row } = {}) => {
    const raw = String(text ?? '').trim();
    if (raw === '') {
      errors.push({ field, row, code: 'REQUIRED' });
      return null;
    }
    const parsed = parseDimension(raw, unit);
    if (!parsed.ok) {
      errors.push({ field, row, code: parsed.code === 'UNIT' ? 'UNIT' : 'NUMBER' });
      return null;
    }
    if (allowZero ? parsed.mm < 0 : parsed.mm <= 0) {
      errors.push({ field, row, code: allowZero ? 'NON_NEGATIVE' : 'POSITIVE' });
      return null;
    }
    if (parsed.mm > MAX_DIMENSION_MM) {
      errors.push({ field, row, code: 'TOO_LARGE' });
      return null;
    }
    return parsed.mm;
  };

  const length = size(draft.sheet?.length, draft.sheet?.lengthUnit, 'sheetLength');
  const width = size(draft.sheet?.width, draft.sheet?.widthUnit, 'sheetWidth');
  const kerf = size(draft.kerf, draft.kerfUnit, 'kerf', { allowZero: true });
  const margin = size(draft.margin, draft.marginUnit, 'margin', { allowZero: true });
  const minRemnant = size(draft.minRemnant ?? DEFAULT_MIN_REMNANT, draft.minRemnantUnit, 'minRemnant', { allowZero: true });
  let maxSheets = number(draft.maxSheets, 'maxSheets', { optional: true });
  if (maxSheets !== null && !Number.isInteger(maxSheets)) {
    errors.push({ field: 'maxSheets', code: 'INTEGER' });
    maxSheets = null;
  }

  const parts = [];
  (draft.parts ?? []).forEach((part, index) => {
    if (isBlankPart(part)) return;
    const row = index + 1;
    const partLength = size(part.length, part.lengthUnit, 'partLength', { row });
    const partWidth = size(part.width, part.widthUnit, 'partWidth', { row });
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
    sheet: { length: String(input.sheet.length), lengthUnit: 'mm', width: String(input.sheet.width), widthUnit: 'mm' },
    kerf: String(input.kerf ?? 0),
    kerfUnit: 'mm',
    margin: String(input.margin ?? 0),
    marginUnit: 'mm',
    algorithm: input.algorithm ?? 'auto',
    startCorner: input.startCorner ?? 'top-left',
    minRemnant: String(input.minRemnant ?? DEFAULT_MIN_REMNANT),
    minRemnantUnit: 'mm',
    allowRotation: input.allowRotation !== false,
    maxSheets: input.maxSheets ? String(input.maxSheets) : '',
    parts: input.parts.map((part) => ({
      label: part.label ?? '',
      length: String(part.length),
      lengthUnit: 'mm',
      width: String(part.width),
      widthUnit: 'mm',
      quantity: String(part.quantity ?? 1),
      rotate: part.rotate !== false,
    })),
  };
}

/** The same text for the same data, whatever order the keys were written in. */
const canonical = (value) => JSON.stringify(value, (key, inner) => (inner && typeof inner === 'object' && !Array.isArray(inner) ? Object.fromEntries(Object.keys(inner).sort().map((name) => [name, inner[name]])) : inner));

/**
 * The draft to open a saved layout with. A layout saved together with its draft opens as it was typed, in the units it was typed in,
 * but only when that draft still gives exactly the saved request: a draft that was damaged, or edited by hand so that it no longer
 * matches, is not trusted. Every other layout (one saved before units existed, say) opens from its request, in millimetres.
 */
export function recordToDraft(record) {
  const saved = record.draft;
  if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
    try {
      const built = draftToInput(saved);
      if (built.ok && canonical(built.input) === canonical(record.input)) return { ...structuredClone(saved), name: record.name };
    } catch {
      // A draft that cannot be read is not used.
    }
  }
  return inputToDraft(record.input, record.name);
}

/**
 * A cutting job from the parts pages ({ name, sheet|null, rows: [{label, length, width, quantity, rotate}] }) as a draft.
 * The sheet keeps the default size when the job has none (timber and layered materials have no sheet size).
 * The sizes of a job are in millimetres and stay so; `unit` (the person's preference) only decides the blade, the offset and the
 * smallest leftover, which the job does not have.
 */
export function jobToDraft(job, unit = DEFAULT_UNIT) {
  const draft = defaultDraft(unit);
  draft.name = job.name ?? '';
  if (job.sheet) draft.sheet = { length: String(job.sheet.length), lengthUnit: 'mm', width: String(job.sheet.width), widthUnit: 'mm' };
  draft.parts = job.rows.map((row) => ({ label: row.label, length: String(row.length), lengthUnit: 'mm', width: String(row.width), widthUnit: 'mm', quantity: String(row.quantity), rotate: row.rotate !== false }));
  if (draft.parts.length === 0) draft.parts = [emptyPart()];
  return draft;
}

const YES = new Set(['yes', 'y', 'true', '1', 'نعم', 'ايوه', 'أيوه', 'ايوة']);
const NO = new Set(['no', 'n', 'false', '0', 'لا', 'لأ', 'fixed', 'ثابت']);

/**
 * Reads a pasted parts list. One part per line: name, length, width [, quantity [, may-turn]].
 * A size may carry its own unit (`2.5 m`, `3/4"`, `90cm`); a size without one is in `defaultUnit`.
 * A header line is detected and skipped. Bad lines are reported and skipped; nothing is guessed.
 * @returns {{parts: object[], errors: {line: number, code: string}[]}}  codes: COLUMNS, ROTATE, QUOTE
 */
export function parsePartsText(text, defaultUnit = DEFAULT_UNIT) {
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
    if (index === 0 && trimmed.length >= 3 && !parseDimension(trimmed[1], defaultUnit).ok) return; // header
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
    const lengthEntry = normalizeEntry(normalizeDigits(length), defaultUnit);
    const widthEntry = normalizeEntry(normalizeDigits(width), defaultUnit);
    parts.push({
      label,
      length: lengthEntry.text,
      lengthUnit: lengthEntry.unit,
      width: widthEntry.text,
      widthUnit: widthEntry.unit,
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
