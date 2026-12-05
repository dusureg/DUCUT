import { parseNumber, normalizeDigits } from '../utils/number.js';

/**
 * Turns table rows from an Excel sheet or a JSON file into part inputs, ready for services/parts.createParts().
 * Pure: no files, no database. Nothing is guessed: a material or edge band that cannot be matched to exactly one
 * record is reported with its row, and so is every value that cannot be read.
 *
 * Columns are matched by name, ignoring case, spaces, hyphens and underscores, in English or Arabic (see ALIASES).
 * Columns that are not recognised are listed in `ignored` and not used.
 */
export const MAX_ROWS = 5000;

const ALIASES = {
  name: ['name', 'part', 'partname', 'description', 'الاسم', 'اسم', 'القطعة', 'اسمالقطعة', 'البيان'],
  length: ['length', 'len', 'l', 'الطول', 'طول'],
  width: ['width', 'w', 'العرض', 'عرض'],
  thickness: ['thickness', 'thick', 't', 'السمك', 'سمك'],
  quantity: ['quantity', 'qty', 'count', 'pcs', 'pieces', 'العدد', 'عدد', 'الكمية', 'كمية'],
  material: ['material', 'materialname', 'materialid', 'الخامة', 'الخامه', 'خامة', 'المادة'],
  grain: ['grain', 'graindirection', 'العرق', 'اتجاهالعرق'],
  surface: ['surface', 'face', 'showface', 'الوجه', 'الوجهالظاهر'],
  color: ['color', 'colour', 'اللون', 'لون'],
  edgeNorth: ['edgenorth', 'northedge', 'north', 'الحافةالشمالية', 'شمال'],
  edgeSouth: ['edgesouth', 'southedge', 'south', 'الحافةالجنوبية', 'جنوب'],
  edgeEast: ['edgeeast', 'eastedge', 'east', 'الحافةالشرقية', 'شرق'],
  edgeWest: ['edgewest', 'westedge', 'west', 'الحافةالغربية', 'غرب'],
  cuttingAllowance: ['cuttingallowance', 'cutallowance', 'بدلالقص'],
  machiningAllowance: ['machiningallowance', 'machineallowance', 'بدلالتشغيل'],
  notes: ['notes', 'note', 'comment', 'comments', 'remarks', 'ملاحظات', 'ملاحظة'],
  cutList: ['cutlist', 'قائمةالقص'],
};
// Columns of this app's own export. They are known but never used: a new part always gets a new code in the chosen project.
const IGNORED_SILENTLY = new Set(['id', 'projectid', 'createdat', 'updatedat', 'cutlistid']);
const EDGE_FIELDS = ['edgeNorth', 'edgeSouth', 'edgeEast', 'edgeWest'];
const REQUIRED_COLUMNS = ['name', 'length', 'width', 'thickness'];

const squash = (text) => normalizeDigits(String(text ?? '')).toLocaleLowerCase().replace(/[\s_\-.:/]+/g, '');
const clean = (value) => (typeof value === 'string' ? value.trim() : value);
const isBlank = (value) => value === undefined || value === null || (typeof value === 'string' && value.trim() === '');

const aliasToField = new Map();
for (const [field, names] of Object.entries(ALIASES)) for (const name of names) aliasToField.set(squash(name), field);

const GRAIN = new Map([
  ['none', 'none'], ['no', 'none'], ['-', 'none'], ['بدون', 'none'], ['لا', 'none'],
  ['along', 'along'], ['length', 'along'], ['lengthwise', 'along'], ['long', 'along'], ['بالطول', 'along'], ['طول', 'along'], ['الطول', 'along'],
  ['across', 'across'], ['width', 'across'], ['widthwise', 'across'], ['cross', 'across'], ['بالعرض', 'across'], ['عرض', 'across'], ['العرض', 'across'],
]);
const SURFACE = new Map([
  ['any', 'any'], ['either', 'any'], ['أي', 'any'], ['اي', 'any'],
  ['top', 'top'], ['up', 'top'], ['faceup', 'top'], ['أعلى', 'top'], ['اعلى', 'top'],
  ['bottom', 'bottom'], ['down', 'bottom'], ['facedown', 'bottom'], ['أسفل', 'bottom'], ['اسفل', 'bottom'],
  ['both', 'both'], ['two', 'both'], ['الوجهين', 'both'], ['كلاهما', 'both'],
]);
const NO = new Set(['', '-', '0', 'no', 'n', 'none', 'false', 'لا', 'بدون']);
const YES = new Set(['1', 'yes', 'y', 'x', 'true', '✓', '✔', 'نعم', 'ايوه', 'أيوه']);

/** Index of records by lowercase text; a text used by two records maps to `null` (ambiguous). */
function indexBy(records, keysOf) {
  const index = new Map();
  for (const record of records) {
    for (const key of new Set(keysOf(record).filter(Boolean).map((text) => String(text).trim().toLocaleLowerCase()))) {
      index.set(key, index.has(key) && index.get(key).id !== record.id ? null : record);
    }
  }
  return index;
}

/**
 * Reads a table. The first row that is not empty is the header.
 * @param {unknown[][]} table  rows of cells (text, numbers, null)
 */
export function normalizeTable(table, context) {
  if (!Array.isArray(table)) return failure([{ row: 1, field: '', code: 'NO_HEADER' }]);
  const firstAt = table.findIndex((row) => Array.isArray(row) && row.some((cell) => !isBlank(cell)));
  if (firstAt < 0) return failure([{ row: 1, field: '', code: 'EMPTY' }]);
  const header = table[firstAt].map((cell) => (isBlank(cell) ? '' : String(cell)));
  const objects = [];
  const rowNumbers = [];
  for (let i = firstAt + 1; i < table.length; i += 1) {
    const cells = table[i];
    if (!Array.isArray(cells) || cells.every(isBlank)) continue;
    // When two columns have the same header text, the first one is the one that is used.
    const object = {};
    header.forEach((name, column) => {
      if (!(name in object)) object[name] = cells[column] ?? null;
    });
    objects.push(object);
    rowNumbers.push(i + 1); // the row number the person sees in the sheet
  }
  return build(header, objects, rowNumbers, context);
}

/** Reads JSON text: an array of objects, or an object with a `parts` array. */
export function normalizeJson(text, context) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return failure([{ row: 0, field: '', code: 'JSON_INVALID' }]);
  }
  const list = Array.isArray(data) ? data : Array.isArray(data?.parts) ? data.parts : null;
  if (!list || list.some((item) => item === null || typeof item !== 'object' || Array.isArray(item))) return failure([{ row: 0, field: '', code: 'JSON_SHAPE' }]);
  if (list.length === 0) return failure([{ row: 0, field: '', code: 'EMPTY' }]);
  const header = [...new Set(list.flatMap((item) => Object.keys(item)))];
  return build(header, list, list.map((_, i) => i + 1), context);
}

const failure = (errors) => ({ ok: false, errors, rows: [], ignored: [] });

/**
 * @param {string[]} header
 * @param {object[]} objects  one per row, keyed by header text
 * @param {number[]} rowNumbers
 * @param {{ materials: {id: string, name: string}[], bands: {id: string, name: string, productCode?: string}[],
 *           cutLists?: {id: string, name: string}[], defaultMaterialId?: string, defaultBandId?: string }} context
 */
function build(header, objects, rowNumbers, context) {
  if (objects.length > MAX_ROWS) return failure([{ row: 0, field: '', code: 'TOO_MANY_ROWS', params: { max: MAX_ROWS } }]);

  const columns = new Map(); // field -> header text
  const ignored = [];
  for (const name of header) {
    if (name === '') continue;
    const key = squash(name);
    const field = aliasToField.get(key);
    if (field && !columns.has(field)) columns.set(field, name);
    else if (field) ignored.push(name); // a second column for the same thing
    else if (!IGNORED_SILENTLY.has(key)) ignored.push(name);
  }
  const errors = [];
  for (const field of REQUIRED_COLUMNS) if (!columns.has(field)) errors.push({ row: 1, field, code: 'MISSING_COLUMN' });
  if (!columns.has('material') && !context.defaultMaterialId) errors.push({ row: 1, field: 'materialId', code: 'MISSING_COLUMN' });
  if (errors.length > 0) return { ok: false, errors, rows: [], ignored };

  const materials = indexBy(context.materials, (m) => [m.id, m.name]);
  const bands = indexBy(context.bands, (b) => [b.id, b.name, b.productCode]);
  const lists = indexBy(context.cutLists ?? [], (l) => [l.id, l.name]);
  const rows = [];

  objects.forEach((object, index) => {
    const row = rowNumbers[index];
    const cell = (field) => (columns.has(field) ? clean(object[columns.get(field)]) : undefined);
    const input = {};
    const fail = (field, code, params) => errors.push({ row, field, code, ...(params ? { params } : {}) });

    for (const field of ['name', 'length', 'width', 'thickness', 'color', 'notes', 'cuttingAllowance', 'machiningAllowance']) {
      const value = cell(field);
      if (!isBlank(value)) input[field] = value;
    }
    // No quantity column, or a JSON item without a "quantity" key, means one piece. A cell that is there but empty
    // (an empty Excel cell, null or "" in JSON) is a mistake worth reporting.
    const quantity = columns.has('quantity') ? cell('quantity') : undefined;
    if (quantity === undefined) input.quantity = 1;
    else if (!isBlank(quantity)) input.quantity = quantity;

    const materialCell = cell('material');
    if (!isBlank(materialCell)) {
      const found = materials.get(String(materialCell).trim().toLocaleLowerCase());
      if (found === undefined) fail('materialId', 'UNKNOWN_MATERIAL', { value: String(materialCell) });
      else if (found === null) fail('materialId', 'AMBIGUOUS_MATERIAL', { value: String(materialCell) });
      else input.materialId = found.id;
    } else if (context.defaultMaterialId) input.materialId = context.defaultMaterialId;

    mapWord('grain', GRAIN);
    mapWord('surface', SURFACE);

    for (const field of EDGE_FIELDS) {
      const value = cell(field);
      if (isBlank(value)) continue;
      const text = String(value).trim().toLocaleLowerCase();
      if (NO.has(text)) continue;
      if (YES.has(text)) {
        if (context.defaultBandId) input[field] = context.defaultBandId;
        else fail(field, 'EDGE_DEFAULT_MISSING');
        continue;
      }
      const found = bands.get(text);
      if (found === undefined) fail(field, 'UNKNOWN_EDGE', { value: String(value) });
      else if (found === null) fail(field, 'AMBIGUOUS_EDGE', { value: String(value) });
      else input[field] = found.id;
    }

    const listCell = cell('cutList');
    if (!isBlank(listCell)) {
      const found = lists.get(String(listCell).trim().toLocaleLowerCase());
      if (!found) fail('cutListId', 'UNKNOWN_CUTLIST', { value: String(listCell) });
      else input.cutListId = found.id;
    }

    // Numbers typed as text (including Arabic digits) are read here so that a bad one is reported with its column.
    for (const field of ['length', 'width', 'thickness', 'quantity', 'cuttingAllowance', 'machiningAllowance']) {
      if (typeof input[field] === 'string') {
        const number = parseNumber(input[field]);
        if (Number.isNaN(number)) fail(field, 'NUMBER');
        else input[field] = number;
      }
    }
    if (typeof input.name === 'number') input.name = String(input.name);
    rows.push({ row, input });

    function mapWord(field, words) {
      const value = cell(field);
      if (isBlank(value)) return;
      const mapped = words.get(squash(value)) ?? words.get(String(value).trim().toLocaleLowerCase());
      if (mapped === undefined) fail(field, 'UNKNOWN_VALUE', { value: String(value) });
      else input[field] = mapped;
    }
  });

  if (rows.length === 0 && errors.length === 0) return failure([{ row: 0, field: '', code: 'EMPTY' }]);
  return errors.length > 0 ? { ok: false, errors, rows: [], ignored } : { ok: true, errors: [], rows, ignored };
}
