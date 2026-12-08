import { DB_VERSION, STORE_NAMES, STORE_SINCE } from '../database/schema.js';

/**
 * Portable JSON export format. Shape:
 * {
 *   format: 'timber-industrial-export', formatVersion: 1, schemaVersion: <int>,
 *   exportedAt: <ISO string>,
 *   stores: { <storeName>: [ { id, ...fields }, ... ], ... }   // every exchanged store, always present
 * }
 * A file made by an older version of the app lacks the stores that were added later (see STORE_SINCE). Those are
 * accepted and read as empty, so an old backup still restores. A store that the file's own version has must be there.
 */
export const EXPORT_FORMAT = 'timber-industrial-export';
export const EXPORT_FORMAT_VERSION = 1;

/** Settings holds per-device interface state, so it is not exchanged. */
export const EXCHANGED_STORES = Object.freeze(STORE_NAMES.filter((name) => name !== 'settings'));

export class ExchangeError extends Error {
  constructor(message, code = 'EXCHANGE_ERROR') {
    super(message);
    this.name = 'ExchangeError';
    this.code = code;
  }
}

const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export function totalRecords(stores) {
  return Object.values(stores).reduce((sum, records) => sum + records.length, 0);
}

/** Reads all exchanged stores in one consistent snapshot. Records are sorted by id so the output is stable. */
export async function buildExport(db, { now = new Date() } = {}) {
  const raw = await db.readStores(EXCHANGED_STORES);
  const stores = {};
  for (const name of EXCHANGED_STORES) {
    stores[name] = [...raw[name]].sort(byId);
  }
  return {
    format: EXPORT_FORMAT,
    formatVersion: EXPORT_FORMAT_VERSION,
    schemaVersion: DB_VERSION,
    exportedAt: now.toISOString(),
    stores,
  };
}

export function serializeExport(envelope) {
  return `${JSON.stringify(envelope, null, 2)}\n`;
}

/** Checks an export object strictly. Every problem is an ExchangeError with a code. */
export function validateExport(data) {
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new ExchangeError('The file does not contain a JSON object.', 'INVALID_ENVELOPE');
  }
  if (data.format !== EXPORT_FORMAT) {
    throw new ExchangeError('This is not a Timber & Industrial export file.', 'WRONG_FORMAT');
  }
  if (data.formatVersion !== EXPORT_FORMAT_VERSION) {
    throw new ExchangeError(`Unsupported export format version: ${data.formatVersion}.`, 'UNSUPPORTED_VERSION');
  }
  if (!Number.isInteger(data.schemaVersion) || data.schemaVersion < 1 || data.schemaVersion > DB_VERSION) {
    throw new ExchangeError(
      `Export schema version ${data.schemaVersion} is not supported (this app supports up to ${DB_VERSION}).`,
      'UNSUPPORTED_SCHEMA',
    );
  }
  if (typeof data.exportedAt !== 'string' || Number.isNaN(Date.parse(data.exportedAt))) {
    throw new ExchangeError('Export has no valid exportedAt date.', 'INVALID_DATE');
  }
  if (data.stores === null || typeof data.stores !== 'object' || Array.isArray(data.stores)) {
    throw new ExchangeError('Export has no stores object.', 'MISSING_STORES');
  }

  const names = Object.keys(data.stores);
  const unknown = names.filter((name) => !EXCHANGED_STORES.includes(name));
  if (unknown.length > 0) {
    throw new ExchangeError(`Unknown stores in export: ${unknown.join(', ')}.`, 'UNKNOWN_STORE');
  }
  const sinceOf = (name) => STORE_SINCE[name] ?? 1;
  const missing = EXCHANGED_STORES.filter((name) => sinceOf(name) <= data.schemaVersion && !names.includes(name));
  if (missing.length > 0) {
    throw new ExchangeError(`Export is missing stores: ${missing.join(', ')}.`, 'MISSING_STORE');
  }

  const stores = {};
  for (const name of EXCHANGED_STORES) {
    if (!names.includes(name)) {
      stores[name] = []; // a store added after this file was made
      continue;
    }
    const records = data.stores[name];
    if (!Array.isArray(records)) {
      throw new ExchangeError(`Store "${name}" must be a list.`, 'INVALID_STORE');
    }
    const seen = new Set();
    records.forEach((record, index) => {
      if (record === null || typeof record !== 'object' || Array.isArray(record)) {
        throw new ExchangeError(`Record ${index} in "${name}" is not an object.`, 'INVALID_RECORD');
      }
      if (typeof record.id !== 'string' || record.id.trim() === '') {
        throw new ExchangeError(`Record ${index} in "${name}" has no valid id.`, 'INVALID_ID');
      }
      if (seen.has(record.id)) {
        throw new ExchangeError(`Duplicate id "${record.id}" in "${name}".`, 'DUPLICATE_ID');
      }
      seen.add(record.id);
    });
    stores[name] = records;
  }
  return { ...data, stores };
}

export function parseExport(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ExchangeError('The file is not valid JSON.', 'INVALID_JSON');
  }
  return validateExport(data);
}

/**
 * Writes an export into the database in one transaction.
 * mode 'merge' adds or updates records by id; mode 'replace' empties the exchanged stores first.
 * @returns {Promise<{ records: number }>}
 */
export async function importExport(db, envelope, { mode = 'merge' } = {}) {
  if (mode !== 'merge' && mode !== 'replace') {
    throw new ExchangeError(`Unknown import mode: ${mode}.`, 'INVALID_MODE');
  }
  const checked = validateExport(envelope);
  const result = await db.writeStores(checked.stores, { mode });
  return { records: result.records };
}

export function exportFileName(date = new Date()) {
  return `timber-industrial-export-${date.toISOString().slice(0, 10)}.json`;
}
