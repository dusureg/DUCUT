import { validateRecord, refTargets } from '../core/entity.js';
import { parseCsv, toCsv } from '../utils/csv.js';

export const MAX_IMPORT_ROWS = 5000;
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export class RecordError extends Error {
  constructor(message, code = 'RECORD_ERROR') {
    super(message);
    this.name = 'RecordError';
    this.code = code;
  }
}

export function newRecordId(prefix, random = defaultRandom) {
  return `${prefix}-${random()}`;
}

function defaultRandom() {
  const bytes = new Uint8Array(5);
  globalThis.crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function listRecords(db, entity) {
  return db.getAll(entity.store);
}

/** Loads the ids of every store the entity's ref fields point to. */
export async function loadRefs(db, entity) {
  const refs = {};
  for (const store of refTargets(entity)) refs[store] = new Set((await db.getAll(store)).map((record) => record.id));
  return refs;
}

const norm = (text) => String(text).trim().toLocaleLowerCase();

function uniqueErrors(entity, value, existing, selfId) {
  const errors = [];
  for (const key of entity.unique) {
    if (value[key] === undefined) continue;
    const clash = existing.some((record) => record.id !== selfId && record[key] !== undefined && norm(record[key]) === norm(value[key]));
    if (clash) errors.push({ field: key, code: 'DUPLICATE' });
  }
  return errors;
}

/**
 * Creates or updates one record after checking it. Pass `id` to update.
 * An update replaces all fields; keys the definition does not know are dropped.
 * @returns {Promise<{ok: true, record: object, created: boolean} | {ok: false, errors: object[]}>}
 */
export async function saveRecord(db, entity, input, { id = null, now = new Date(), makeId = newRecordId } = {}) {
  const refs = await loadRefs(db, entity);
  const checked = validateRecord(entity, input, { refs });
  const existing = await db.getAll(entity.store);
  const errors = [...checked.errors, ...uniqueErrors(entity, checked.value, existing, id)];

  let previous = null;
  if (id !== null) {
    previous = existing.find((record) => record.id === id) ?? null;
    if (!previous) errors.push({ field: '', code: 'NOT_FOUND' });
  }
  if (errors.length > 0) return { ok: false, errors };

  const timestamp = now.toISOString();
  const record = {
    id: id ?? makeId(entity.idPrefix),
    ...checked.value,
    createdAt: previous?.createdAt ?? timestamp,
    updatedAt: timestamp,
  };
  await db.put(entity.store, record);
  return { ok: true, record, created: previous === null };
}

/**
 * Records in other stores that point at (store, id). Used to refuse deleting something that is in use.
 * @returns {Promise<{entityId: string, field: string, count: number}[]>}
 */
export async function findReferrers(db, registry, store, id) {
  const found = [];
  for (const entity of registry) {
    const fields = [];
    for (const field of entity.fields) {
      if (field.type === 'ref' && (Array.isArray(field.to) ? field.to : [field.to]).includes(store)) fields.push({ field, list: null });
      if (field.type === 'list') {
        for (const item of field.itemFields) {
          if (item.type === 'ref' && (Array.isArray(item.to) ? item.to : [item.to]).includes(store)) fields.push({ field: item, list: field.key });
        }
      }
    }
    if (fields.length === 0) continue;
    const records = await db.getAll(entity.store);
    for (const { field, list } of fields) {
      const count = records.filter((record) =>
        list === null ? record[field.key] === id : Array.isArray(record[list]) && record[list].some((item) => item?.[field.key] === id),
      ).length;
      if (count > 0) found.push({ entityId: entity.id, field: list ? `${list}.${field.key}` : field.key, count });
    }
  }
  return found;
}

/** Deletes a record unless another record refers to it. */
export async function deleteRecord(db, entity, id, registry) {
  const existing = await db.get(entity.store, id);
  if (!existing) return { ok: false, code: 'NOT_FOUND' };
  const referrers = await findReferrers(db, registry, entity.store, id);
  if (referrers.length > 0) return { ok: false, code: 'REFERENCED', referrers };
  await db.remove(entity.store, id);
  return { ok: true };
}

/**
 * Adds reference records that are not in the database yet. Records already there (matched by id) are never
 * overwritten, so edits to seeded records survive. Every seed record is validated; an invalid one throws.
 */
export async function seedMissing(db, entity, items, { now = new Date() } = {}) {
  const refs = await loadRefs(db, entity);
  const existingIds = new Set((await db.getAll(entity.store)).map((record) => record.id));
  const timestamp = now.toISOString();
  const toWrite = [];
  for (const item of items) {
    if (typeof item.id !== 'string' || !ID_PATTERN.test(item.id)) throw new RecordError(`Seed record has an invalid id: ${item.id}`, 'INVALID_SEED');
    const { id, ...fields } = item;
    const checked = validateRecord(entity, fields, { refs });
    if (!checked.valid) throw new RecordError(`Seed record ${id} is invalid: ${checked.errors.map((e) => `${e.field} ${e.code}`).join(', ')}`, 'INVALID_SEED');
    if (!existingIds.has(id)) toWrite.push({ id, ...checked.value, createdAt: timestamp, updatedAt: timestamp });
  }
  if (toWrite.length > 0) await db.writeStores({ [entity.store]: toWrite });
  return { added: toWrite.length, skipped: items.length - toWrite.length };
}

/* ---------- CSV ---------- */

const fieldKeys = (entity) => entity.fields.map((field) => field.key);

function cellOf(field, value) {
  if (value === undefined || value === null) return '';
  if (field.type === 'list') return JSON.stringify(value);
  return value;
}

/** One row per record: id, every field, then the timestamps. Lists are written as JSON text in one cell. */
export function exportCsv(entity, records, { delimiter = ',', bom = true } = {}) {
  const header = ['id', ...fieldKeys(entity)];
  const rows = [header];
  for (const record of records) rows.push([record.id, ...entity.fields.map((field) => cellOf(field, record[field.key]))]);
  return toCsv(rows, { delimiter, bom });
}

// toCsv puts an apostrophe in front of text that a spreadsheet would run as a formula; take it off again.
const unguard = (cell) => cell.replace(/^'(?=[=+\-@\t\r])/, '');

/**
 * Reads a CSV made by exportCsv (or written by hand with the same column names) and saves it in one
 * transaction. If any row is wrong, nothing is written and every problem is returned with its line number.
 * @returns {Promise<{ok: true, created: number, updated: number} | {ok: false, errors: {line: number, field: string, code: string}[]}>}
 */
export async function importCsv(db, entity, text, { now = new Date(), makeId = newRecordId } = {}) {
  let rows;
  try {
    rows = parseCsv(text);
  } catch (error) {
    return { ok: false, errors: [{ line: 1, field: '', code: error.code ?? 'CSV_ERROR' }] };
  }
  if (rows.length === 0) return { ok: false, errors: [{ line: 1, field: '', code: 'EMPTY' }] };
  if (rows.length - 1 > MAX_IMPORT_ROWS) return { ok: false, errors: [{ line: 1, field: '', code: 'TOO_MANY_ROWS' }] };

  const header = rows[0].map((cell) => cell.trim());
  const known = new Set(['id', ...fieldKeys(entity), 'createdAt', 'updatedAt']);
  const errors = [];
  for (const column of header) if (!known.has(column)) errors.push({ line: 1, field: column, code: 'UNKNOWN_COLUMN' });
  for (const field of entity.fields) {
    if (field.required && !header.includes(field.key)) errors.push({ line: 1, field: field.key, code: 'MISSING_COLUMN' });
  }
  if (new Set(header).size !== header.length) errors.push({ line: 1, field: '', code: 'DUPLICATE_COLUMN' });
  if (errors.length > 0) return { ok: false, errors };

  const refs = await loadRefs(db, entity);
  const existing = await db.getAll(entity.store);
  const byId = new Map(existing.map((record) => [record.id, record]));
  const timestamp = now.toISOString();
  const staged = [];
  const stagedIds = new Set();

  rows.slice(1).forEach((cells, index) => {
    const line = index + 2;
    const input = {};
    let id = null;
    header.forEach((column, position) => {
      const raw = unguard(cells[position] ?? '');
      if (column === 'id') id = raw.trim() === '' ? null : raw.trim();
      else if (column === 'createdAt' || column === 'updatedAt') return;
      else {
        const field = entity.fields.find((candidate) => candidate.key === column);
        if (field.type === 'list') {
          if (raw.trim() === '') input[column] = [];
          else {
            try {
              input[column] = JSON.parse(raw);
            } catch {
              errors.push({ line, field: column, code: 'LIST_JSON' });
            }
          }
        } else input[column] = raw;
      }
    });
    if (id !== null && (!ID_PATTERN.test(id) || stagedIds.has(id))) {
      errors.push({ line, field: 'id', code: stagedIds.has(id) ? 'DUPLICATE' : 'INVALID_ID' });
      return;
    }
    const checked = validateRecord(entity, input, { refs });
    for (const error of checked.errors) errors.push({ line, ...error });
    const recordId = id ?? makeId(entity.idPrefix);
    stagedIds.add(recordId);
    staged.push({ line, id: recordId, existing: byId.get(recordId) ?? null, value: checked.value });
  });

  // Unique fields: compare against the final state (existing records not replaced by this file, plus the file's rows).
  for (const key of entity.unique) {
    const seen = new Map();
    for (const record of existing) if (!stagedIds.has(record.id) && record[key] !== undefined) seen.set(norm(record[key]), true);
    for (const row of staged) {
      if (row.value[key] === undefined) continue;
      const name = norm(row.value[key]);
      if (seen.has(name)) errors.push({ line: row.line, field: key, code: 'DUPLICATE' });
      seen.set(name, true);
    }
  }
  if (errors.length > 0) return { ok: false, errors };

  const records = staged.map((row) => ({
    id: row.id,
    ...row.value,
    createdAt: row.existing?.createdAt ?? timestamp,
    updatedAt: timestamp,
  }));
  if (records.length > 0) await db.writeStores({ [entity.store]: records });
  return { ok: true, created: staged.filter((row) => row.existing === null).length, updated: staged.filter((row) => row.existing !== null).length };
}
