import { calculations, ENTITY_LIST } from '../data/entities.js';
import { saveRecord, deleteRecord } from './records.js';

/**
 * Saved calculations: the inputs of a calculator, kept so the calculation can be opened again and worked out
 * again, optionally filed under a project.
 *
 * A calculator's state is `{ values: { key: text }, rows: [{ position, size1, size2 }] }`: the text the person
 * typed, the units and options they chose, and for an irregular piece the rows of its stations. It is stored as
 * typed (so Arabic digits and decimal separators come back exactly as they were) and checked by the
 * `calculations` entity like any other record.
 *
 * The figures are NOT stored as the truth. Opening a calculation works them out again with the current formulas.
 * `summary` keeps the headline figures as they were when the calculation was saved, only to show in the list.
 */

const text = (value) => (value === undefined || value === null ? '' : String(value));
const NUMERIC = /^-?\d+(\.\d+)?(e[+-]?\d+)?$/i;

/** The fields of a calculation record for a calculator state. Blank values are left out. */
export function packState(state) {
  const values = Object.entries(state?.values ?? {})
    .map(([key, value]) => [key, text(value).trim()])
    .filter(([, value]) => value !== '')
    .map(([key, value]) => ({ key, value }));
  const rows = (state?.rows ?? []).map((row) => ({ position: text(row?.position), size1: text(row?.size1), size2: text(row?.size2) }));
  return { values, rows };
}

/** The calculator state kept in a calculation record. A value that was blank comes back as ''. */
export function unpackState(record) {
  return {
    values: Object.fromEntries((record?.values ?? []).map((item) => [item.key, item.value ?? ''])),
    rows: (record?.rows ?? []).map((row) => ({ position: row.position ?? '', size1: row.size1 ?? '', size2: row.size2 ?? '' })),
  };
}

/** Headline figures as key/value pairs: finite numbers and non-empty text only (a missing figure is left out, never 0). */
export function packSummary(summary) {
  return Object.entries(summary ?? {})
    .filter(([, value]) => (typeof value === 'number' && Number.isFinite(value)) || (typeof value === 'string' && value.trim() !== ''))
    .map(([key, value]) => ({ key, value: String(value) }));
}

/** The summary of a record as an object; numbers come back as numbers. */
export function unpackSummary(record) {
  return Object.fromEntries((record?.summary ?? []).map((item) => [item.key, item.value !== undefined && NUMERIC.test(item.value) ? Number(item.value) : (item.value ?? null)]));
}

/**
 * Saves a calculation (or, with `id`, replaces the one with that id and keeps its creation time).
 * @param {{ tool: string, name: string, projectId?: string, notes?: string, state: object, summary?: object }} calculation
 * @returns {Promise<{ok: true, record: object, created: boolean} | {ok: false, errors: object[]}>}
 */
export function saveCalculation(db, { tool, name, projectId, notes, state, summary }, options = {}) {
  const input = { name, tool, projectId, notes, ...packState(state), summary: packSummary(summary) };
  return saveRecord(db, calculations, input, options);
}

/** Saved calculations, newest first. `tools` limits the list to some calculators, `projectId` to one project. */
export async function listCalculations(db, { tools = null, projectId = null } = {}) {
  const all = await db.getAll(calculations.store);
  return all
    .filter((record) => (tools === null || tools.includes(record.tool)) && (projectId === null || record.projectId === projectId))
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : a.id < b.id ? -1 : 1));
}

export function getCalculation(db, id) {
  return db.get(calculations.store, id);
}

/** @returns {Promise<{ok: true} | {ok: false, code: 'NOT_FOUND'}>} */
export function deleteCalculation(db, id) {
  return deleteRecord(db, calculations, id, ENTITY_LIST);
}
