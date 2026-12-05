import { validateRecord, refTargets } from '../core/entity.js';
import { parseCsv, toCsv } from '../utils/csv.js';

export const MAX_IMPORT_ROWS = 5000;
const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

export class RecordError extends Error {
  /** `field` names the form field the problem belongs to, so saves and imports can report it like a validation error. */
  constructor(message, code = 'RECORD_ERROR', field = '') {
    super(message);
    this.name = 'RecordError';
    this.code = code;
    this.field = field;
  }
}

export function newRecordId(prefix, random = defaultRandom) {
  return `${prefix}-${random()}`;
}

/** Default id generator for saveRecord and importCsv. A custom one is called as makeId(prefix, checkedValue). */
const randomId = (prefix) => newRecordId(prefix);

function defaultRandom() {
  const bytes = new Uint8Array(5);
  globalThis.crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function listRecords(db, entity) {
  return db.getAll(entity.store);
}

/** Loads every record of every store the entity's ref fields point to, as { store: Map<id, record> }. */
export async function loadRelated(db, entity) {
  const related = {};
  for (const store of refTargets(entity)) related[store] = new Map((await db.getAll(store)).map((record) => [record.id, record]));
  return related;
}

/** The id sets that validateRecord needs, taken from loadRelated's result. */
export function refsOf(related) {
  return Object.fromEntries(Object.entries(related).map(([store, records]) => [store, new Set(records.keys())]));
}

/** Loads the ids of every store the entity's ref fields point to. */
export async function loadRefs(db, entity) {
  return refsOf(await loadRelated(db, entity));
}

/** Runs the entity's cross-record rules. Call only for a value that passed validateRecord. */
export function ruleErrors(entity, value, { related, existing, selfId }) {
  const errors = [];
  for (const rule of entity.rules) errors.push(...rule(value, { related, existing, selfId }));
  return errors;
}

const norm = (text) => String(text).trim().toLocaleLowerCase();

/** Internal fields (kept by the app, not shown in forms) survive an update that does not mention them. */
function keepInternal(entity, value, previous) {
  if (!previous) return value;
  const kept = { ...value };
  for (const field of entity.fields) {
    if (field.internal && kept[field.key] === undefined && previous[field.key] !== undefined) kept[field.key] = previous[field.key];
  }
  return kept;
}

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
export async function saveRecord(db, entity, input, { id = null, now = new Date(), makeId = randomId } = {}) {
  const related = await loadRelated(db, entity);
  const checked = validateRecord(entity, input, { refs: refsOf(related) });
  const existing = await db.getAll(entity.store);
  const errors = [...checked.errors, ...uniqueErrors(entity, checked.value, existing, id)];
  if (checked.valid) errors.push(...ruleErrors(entity, checked.value, { related, existing: existing.filter((record) => record.id !== id), selfId: id }));

  // makeId gets the checked values (a part code depends on the project) and may refuse with a RecordError.
  let newId = id;
  if (id === null && errors.length === 0) {
    try {
      newId = makeId(entity.idPrefix, checked.value);
    } catch (error) {
      if (!(error instanceof RecordError)) throw error;
      errors.push({ field: error.field, code: error.code });
    }
  }

  let previous = null;
  if (id !== null) {
    previous = existing.find((record) => record.id === id) ?? null;
    if (!previous) errors.push({ field: '', code: 'NOT_FOUND' });
  }
  if (errors.length > 0) return { ok: false, errors };

  const timestamp = now.toISOString();
  const record = {
    id: newId,
    ...keepInternal(entity, checked.value, previous),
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

/**
 * Changes the same fields on many records at once, all or nothing. `patch` holds raw field values (as typed);
 * every changed record is checked as if it had been edited in the form. If any record fails, nothing is written.
 * @returns {Promise<{ok: true, updated: number} | {ok: false, errors: {id: string, field: string, code: string}[]}>}
 */
export async function bulkUpdate(db, entity, ids, patch, { now = new Date() } = {}) {
  const keys = Object.keys(patch);
  if (keys.length === 0) return { ok: false, errors: [{ id: '', field: '', code: 'EMPTY_PATCH' }] };
  const notAllowed = keys.find((key) => !entity.bulkFields.includes(key));
  if (notAllowed !== undefined) return { ok: false, errors: [{ id: '', field: notAllowed, code: 'NOT_BULK' }] };
  const wanted = [...new Set(ids)];
  if (wanted.length === 0) return { ok: false, errors: [{ id: '', field: '', code: 'NOTHING_SELECTED' }] };

  const related = await loadRelated(db, entity);
  const refs = refsOf(related);
  const existing = await db.getAll(entity.store);
  const byId = new Map(existing.map((record) => [record.id, record]));
  const errors = [];
  const staged = new Map();
  for (const id of wanted) {
    const previous = byId.get(id);
    if (!previous) {
      errors.push({ id, field: '', code: 'NOT_FOUND' });
      continue;
    }
    const checked = validateRecord(entity, { ...previous, ...patch }, { refs });
    for (const error of checked.errors) errors.push({ id, ...error });
    if (checked.valid) staged.set(id, { previous, value: checked.value });
  }
  if (errors.length === 0 && entity.rules.length > 0) {
    const finalState = existing.map((record) => (staged.has(record.id) ? { id: record.id, ...staged.get(record.id).value } : record));
    for (const [id, row] of staged) {
      for (const error of ruleErrors(entity, row.value, { related, existing: finalState.filter((record) => record.id !== id), selfId: id })) errors.push({ id, ...error });
    }
  }
  if (errors.length > 0) return { ok: false, errors };

  const timestamp = now.toISOString();
  const records = [...staged].map(([id, row]) => ({ id, ...row.value, createdAt: row.previous.createdAt, updatedAt: timestamp }));
  await db.writeStores({ [entity.store]: records });
  return { ok: true, updated: records.length };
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
/**
 * @param {{ now?: Date, makeId?: Function, scope?: { field: string, value: string } | null }} [options]
 *   scope: import into one slice of the store (for example the parts of one project). The column of `scope.field` becomes
 *   optional; rows without it get `scope.value`; rows for another value, or that would replace a record of another
 *   value, are errors with code SCOPE.
 */
export async function importCsv(db, entity, text, { now = new Date(), makeId = randomId, scope = null } = {}) {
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
    if (field.required && !header.includes(field.key) && field.key !== scope?.field) errors.push({ line: 1, field: field.key, code: 'MISSING_COLUMN' });
  }
  if (new Set(header).size !== header.length) errors.push({ line: 1, field: '', code: 'DUPLICATE_COLUMN' });
  if (errors.length > 0) return { ok: false, errors };

  const related = await loadRelated(db, entity);
  const refs = refsOf(related);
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
    // A scoped import (one project's list) fills in the scope field when the row leaves it out and refuses rows that
    // belong to another scope, whether by their own value or because the id they replace belongs to another scope.
    if (scope) {
      const given = input[scope.field];
      if (given === undefined || String(given).trim() === '') input[scope.field] = scope.value;
      else if (given !== scope.value) errors.push({ line, field: scope.field, code: 'SCOPE' });
      const replaced = id === null ? null : byId.get(id);
      if (replaced && replaced[scope.field] !== scope.value) errors.push({ line, field: 'id', code: 'SCOPE' });
    }
    const checked = validateRecord(entity, input, { refs });
    for (const error of checked.errors) errors.push({ line, ...error });
    let recordId = id;
    if (recordId === null) {
      try {
        recordId = checked.valid ? makeId(entity.idPrefix, checked.value) : `${entity.idPrefix}-invalid-${line}`;
      } catch (error) {
        if (!(error instanceof RecordError)) throw error;
        errors.push({ line, field: error.field, code: error.code });
        recordId = `${entity.idPrefix}-refused-${line}`;
      }
    }
    stagedIds.add(recordId);
    staged.push({ line, id: recordId, existing: byId.get(recordId) ?? null, value: checked.value, valid: checked.valid });
  });

  // Cross-record rules see the state the file would produce: existing records not replaced, plus the file's rows.
  if (entity.rules.length > 0) {
    const finalState = [...existing.filter((record) => !stagedIds.has(record.id)), ...staged.map((row) => ({ id: row.id, ...row.value }))];
    for (const row of staged) {
      if (!row.valid) continue;
      for (const error of ruleErrors(entity, row.value, { related, existing: finalState.filter((record) => record.id !== row.id), selfId: row.id })) {
        errors.push({ line: row.line, ...error });
      }
    }
  }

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
    ...keepInternal(entity, row.value, row.existing),
    createdAt: row.existing?.createdAt ?? timestamp,
    updatedAt: timestamp,
  }));
  if (records.length > 0) await db.writeStores({ [entity.store]: records });
  return { ok: true, created: staged.filter((row) => row.existing === null).length, updated: staged.filter((row) => row.existing !== null).length };
}
