import { describe, it, expect } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { openDatabase } from '../src/database/db.js';
import {
  buildExport,
  serializeExport,
  parseExport,
  validateExport,
  importExport,
  exportFileName,
  EXCHANGED_STORES,
  EXPORT_FORMAT,
  ExchangeError,
} from '../src/services/data-exchange.js';
import { DB_VERSION } from '../src/database/schema.js';

async function freshDb(name) {
  return openDatabase({ name, factory: new IDBFactory() });
}

function validEnvelope(overrides = {}) {
  const stores = Object.fromEntries(EXCHANGED_STORES.map((name) => [name, []]));
  return { format: EXPORT_FORMAT, formatVersion: 1, schemaVersion: DB_VERSION, exportedAt: '2026-11-21T00:00:00.000Z', stores, ...overrides };
}

describe('buildExport', () => {
  it('includes every exchanged store, excludes settings, and sorts records by id', async () => {
    const db = await freshDb('export-shape');
    await db.put('materials', { id: 'm2', name: 'MDF' });
    await db.put('materials', { id: 'm1', name: 'Oak' });
    await db.put('settings', { id: 'ui', locale: 'ar' });

    const envelope = await buildExport(db, { now: new Date('2026-11-21T10:00:00Z') });

    expect(envelope.format).toBe(EXPORT_FORMAT);
    expect(envelope.schemaVersion).toBe(DB_VERSION);
    expect(envelope.exportedAt).toBe('2026-11-21T10:00:00.000Z');
    expect(Object.keys(envelope.stores).sort()).toEqual([...EXCHANGED_STORES].sort());
    expect(envelope.stores.settings).toBeUndefined();
    expect(envelope.stores.materials.map((r) => r.id)).toEqual(['m1', 'm2']);
    db.close();
  });
});

describe('serialize and parse', () => {
  it('round-trips an export with Arabic text unchanged', async () => {
    const db = await freshDb('roundtrip');
    await db.put('suppliers', { id: 's1', name: 'مورد الخشب' });
    const envelope = await buildExport(db);
    const parsed = parseExport(serializeExport(envelope));
    expect(parsed.stores.suppliers).toEqual([{ id: 's1', name: 'مورد الخشب' }]);
    db.close();
  });

  it('reports invalid JSON as an ExchangeError', () => {
    expect(() => parseExport('{not json')).toThrowError(expect.objectContaining({ code: 'INVALID_JSON' }));
  });
});

describe('validateExport', () => {
  it('accepts a complete envelope', () => {
    expect(() => validateExport(validEnvelope())).not.toThrow();
  });

  it.each([
    ['not an object', [], 'INVALID_ENVELOPE'],
    ['wrong format', validEnvelope({ format: 'other' }), 'WRONG_FORMAT'],
    ['unknown format version', validEnvelope({ formatVersion: 2 }), 'UNSUPPORTED_VERSION'],
    ['schema from a newer app', validEnvelope({ schemaVersion: DB_VERSION + 1 }), 'UNSUPPORTED_SCHEMA'],
    ['missing exportedAt', validEnvelope({ exportedAt: undefined }), 'INVALID_DATE'],
    ['missing stores object', validEnvelope({ stores: undefined }), 'MISSING_STORES'],
    ['unknown store', validEnvelope({ stores: { ...validEnvelope().stores, hacked: [] } }), 'UNKNOWN_STORE'],
  ])('rejects: %s', (_label, data, code) => {
    expect(() => validateExport(data)).toThrowError(expect.objectContaining({ code }));
  });

  it('rejects an envelope that is missing one of the exchanged stores', () => {
    const stores = { ...validEnvelope().stores };
    delete stores.parts;
    expect(() => validateExport(validEnvelope({ stores }))).toThrowError(expect.objectContaining({ code: 'MISSING_STORE' }));
  });

  it.each([
    ['record without id', [{ name: 'x' }], 'INVALID_ID'],
    ['record with blank id', [{ id: '  ' }], 'INVALID_ID'],
    ['record that is not an object', ['text'], 'INVALID_RECORD'],
    ['duplicate id', [{ id: 'a' }, { id: 'a' }], 'DUPLICATE_ID'],
  ])('rejects a %s', (_label, records, code) => {
    const stores = { ...validEnvelope().stores, materials: records };
    expect(() => validateExport(validEnvelope({ stores }))).toThrowError(expect.objectContaining({ code }));
  });

  it('error objects are ExchangeError instances', () => {
    try {
      validateExport([]);
    } catch (error) {
      expect(error).toBeInstanceOf(ExchangeError);
    }
  });
});

describe('importExport', () => {
  it('merge keeps records that are not in the file and updates matching ids', async () => {
    const db = await freshDb('merge');
    await db.put('materials', { id: 'keep', name: 'Local only' });
    await db.put('materials', { id: 'same', name: 'Old name' });
    const envelope = validEnvelope({
      stores: { ...validEnvelope().stores, materials: [{ id: 'same', name: 'New name' }, { id: 'new', name: 'Added' }] },
    });

    const result = await importExport(db, envelope, { mode: 'merge' });

    expect(result.records).toBe(2);
    expect((await db.getAll('materials')).map((r) => r.id).sort()).toEqual(['keep', 'new', 'same']);
    expect((await db.get('materials', 'same')).name).toBe('New name');
    db.close();
  });

  it('replace removes records that are not in the file', async () => {
    const db = await freshDb('replace');
    await db.put('materials', { id: 'gone', name: 'Removed' });
    const envelope = validEnvelope({ stores: { ...validEnvelope().stores, materials: [{ id: 'only', name: 'Kept' }] } });

    await importExport(db, envelope, { mode: 'replace' });

    expect((await db.getAll('materials')).map((r) => r.id)).toEqual(['only']);
    db.close();
  });

  it('writes nothing when the file is invalid', async () => {
    const db = await freshDb('invalid-import');
    await db.put('materials', { id: 'safe', name: 'Untouched' });
    const bad = validEnvelope({ stores: { ...validEnvelope().stores, materials: [{ name: 'no id' }] } });

    await expect(importExport(db, bad, { mode: 'replace' })).rejects.toMatchObject({ code: 'INVALID_ID' });
    expect((await db.getAll('materials')).map((r) => r.id)).toEqual(['safe']);
    db.close();
  });

  it('rejects an unknown mode', async () => {
    const db = await freshDb('bad-mode');
    await expect(importExport(db, validEnvelope(), { mode: 'overwrite' })).rejects.toMatchObject({ code: 'INVALID_MODE' });
    db.close();
  });
});

describe('exportFileName', () => {
  it('uses the date in YYYY-MM-DD form', () => {
    expect(exportFileName(new Date('2026-11-21T08:30:00Z'))).toBe('timber-industrial-export-2026-11-21.json');
  });
});
