import { describe, it, expect } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { openDatabase } from '../src/database/db.js';
import { MIGRATIONS, DB_VERSION } from '../src/database/schema.js';
import { saveRecord, deleteRecord } from '../src/services/records.js';
import { calculations, projects, ENTITY_LIST, CALC_TOOLS } from '../src/data/entities.js';
import { packState, unpackState, packSummary, unpackSummary, saveCalculation, listCalculations, getCalculation, deleteCalculation } from '../src/services/calculations.js';
import { buildExport, parseExport, serializeExport, importExport, validateExport, EXCHANGED_STORES, EXPORT_FORMAT } from '../src/services/data-exchange.js';

const open = (name = 'calc', factory = new IDBFactory()) => openDatabase({ name, factory });
const at = (iso) => ({ now: new Date(iso) });
const codes = (result) => result.errors.map((error) => `${error.field}:${error.code}`);

const state = {
  values: { length: '3', lengthUnit: 'm', width: '50', widthUnit: 'mm', height: '100', heightUnit: 'mm', quantity: '10', density: '', densityUnit: 'kgm3' },
  rows: [],
};

describe('packState and unpackState', () => {
  it('keeps what was typed and leaves out blank values', () => {
    const packed = packState(state);
    expect(packed.values.map((item) => item.key)).toEqual(['length', 'lengthUnit', 'width', 'widthUnit', 'height', 'heightUnit', 'quantity', 'densityUnit']);
    expect(packed.values.find((item) => item.key === 'density')).toBeUndefined();
    expect(packed.rows).toEqual([]);
  });

  it('round-trips: a blank value comes back as an empty string, and Arabic digits come back as typed', () => {
    const typed = { values: { length: '٣٫٥', width: '  50  ', density: '' }, rows: [{ position: '0', size1: '٢٠٠', size2: '' }] };
    const back = unpackState(packState(typed));
    expect(back.values).toEqual({ length: '٣٫٥', width: '50' }); // trimmed; the blank one is simply absent
    expect(back.rows).toEqual([{ position: '0', size1: '٢٠٠', size2: '' }]);
  });

  it('copes with missing parts', () => {
    expect(packState(undefined)).toEqual({ values: [], rows: [] });
    expect(unpackState(undefined)).toEqual({ values: {}, rows: [] });
    expect(unpackState({ values: [{ key: 'a' }], rows: [{}] })).toEqual({ values: { a: '' }, rows: [{ position: '', size1: '', size2: '' }] });
  });
});

describe('packSummary and unpackSummary', () => {
  it('keeps finite numbers and text, and leaves out what is missing instead of writing 0', () => {
    const packed = packSummary({ volumeM3: 0.15, massKg: null, cost: undefined, currency: 'EGP', nan: Number.NaN, empty: '  ' });
    expect(packed).toEqual([{ key: 'volumeM3', value: '0.15' }, { key: 'currency', value: 'EGP' }]);
  });

  it('brings numbers back as numbers and text as text', () => {
    const record = { summary: packSummary({ volumeM3: 0.15, sheets: 4, currency: 'EGP', tiny: 1e-7 }) };
    expect(unpackSummary(record)).toEqual({ volumeM3: 0.15, sheets: 4, currency: 'EGP', tiny: 1e-7 });
    expect(unpackSummary(undefined)).toEqual({});
  });
});

describe('saving, listing and opening', () => {
  it('saves a calculation with an id, the tool, the inputs and the summary, and reads it back', async () => {
    const db = await open();
    const saved = await saveCalculation(db, { tool: 'rectangular', name: 'Beams for the kitchen', notes: 'Pine, planed', state, summary: { volumeM3: 0.15, massKg: 76.5 } }, at('2026-12-08T10:00:00Z'));
    expect(saved.ok).toBe(true);
    expect(saved.created).toBe(true);
    expect(saved.record.id).toMatch(/^CAL-[0-9a-f]{10}$/);
    expect(saved.record).toMatchObject({ name: 'Beams for the kitchen', tool: 'rectangular', notes: 'Pine, planed', createdAt: '2026-12-08T10:00:00.000Z', updatedAt: '2026-12-08T10:00:00.000Z' });

    const read = await getCalculation(db, saved.record.id);
    expect(unpackState(read).values).toMatchObject({ length: '3', lengthUnit: 'm', quantity: '10' });
    expect(unpackSummary(read)).toEqual({ volumeM3: 0.15, massKg: 76.5 });
    db.close();
  });

  it('saves the stations of an irregular piece', async () => {
    const db = await open();
    const rows = [{ position: '0', size1: '200', size2: '' }, { position: '6', size1: '400', size2: '' }];
    const saved = await saveCalculation(db, { tool: 'irregular', name: 'Pole', state: { values: { shape: 'round', segmentMethod: 'taper' }, rows } });
    expect(unpackState(await getCalculation(db, saved.record.id)).rows).toEqual(rows);
    db.close();
  });

  it('replaces a calculation when given its id, keeping the creation time', async () => {
    const db = await open();
    const first = await saveCalculation(db, { tool: 'rectangular', name: 'A', state }, at('2026-12-08T10:00:00Z'));
    const second = await saveCalculation(db, { tool: 'rectangular', name: 'A (revised)', state: { values: { ...state.values, quantity: '12' }, rows: [] } }, { id: first.record.id, ...at('2026-12-09T08:00:00Z') });
    expect(second.ok).toBe(true);
    expect(second.created).toBe(false);
    expect(second.record).toMatchObject({ id: first.record.id, name: 'A (revised)', createdAt: '2026-12-08T10:00:00.000Z', updatedAt: '2026-12-09T08:00:00.000Z' });
    expect(await db.count('calculations')).toBe(1);
    expect((await saveCalculation(db, { tool: 'rectangular', name: 'x', state }, { id: 'CAL-nope' })).errors[0].code).toBe('NOT_FOUND');
    db.close();
  });

  it('lists newest first, and can be limited to some calculators or one project', async () => {
    const db = await open();
    const project = await saveRecord(db, projects, { name: 'Kitchen', status: 'active' });
    await saveCalculation(db, { tool: 'rectangular', name: 'one', state }, at('2026-12-01T00:00:00Z'));
    await saveCalculation(db, { tool: 'log', name: 'two', projectId: project.record.id, state: { values: { length: '5' }, rows: [] } }, at('2026-12-03T00:00:00Z'));
    await saveCalculation(db, { tool: 'cylindrical', name: 'three', state }, at('2026-12-02T00:00:00Z'));

    expect((await listCalculations(db)).map((record) => record.name)).toEqual(['two', 'three', 'one']);
    expect((await listCalculations(db, { tools: ['rectangular', 'cylindrical'] })).map((record) => record.name)).toEqual(['three', 'one']);
    expect((await listCalculations(db, { projectId: project.record.id })).map((record) => record.name)).toEqual(['two']);
    expect(await listCalculations(db, { tools: [] })).toEqual([]);
    db.close();
  });

  it('deletes one calculation and reports one that is not there', async () => {
    const db = await open();
    const saved = await saveCalculation(db, { tool: 'log', name: 'x', state });
    expect(await deleteCalculation(db, saved.record.id)).toEqual({ ok: true });
    expect(await getCalculation(db, saved.record.id)).toBeNull();
    expect(await deleteCalculation(db, saved.record.id)).toEqual({ ok: false, code: 'NOT_FOUND' });
    db.close();
  });
});

describe('what a saved calculation must satisfy', () => {
  const valid = { tool: 'log', name: 'Log 1', state };

  it('needs a name and a known calculator', async () => {
    const db = await open();
    expect(codes(await saveCalculation(db, { ...valid, name: '  ' }))).toEqual(['name:REQUIRED']);
    expect(codes(await saveCalculation(db, { ...valid, tool: 'pyramid' }))).toEqual(['tool:OPTION']);
    expect(codes(await saveCalculation(db, { ...valid, tool: undefined }))).toEqual(['tool:REQUIRED']);
    expect(codes(await saveCalculation(db, { ...valid, name: 'x'.repeat(121) }))).toEqual(['name:TOO_LONG']);
    expect(await db.count('calculations')).toBe(0);
    db.close();
  });

  it('knows every calculator', () => {
    expect(CALC_TOOLS).toEqual(['rectangular', 'cylindrical', 'irregular', 'log', 'material-timber', 'material-sheet']);
    expect(calculations.fields.find((field) => field.key === 'tool').options.map((option) => option.value)).toEqual([...CALC_TOOLS]);
  });

  it('can only be filed under a project that exists', async () => {
    const db = await open();
    expect(codes(await saveCalculation(db, { ...valid, projectId: 'PRJ-missing' }))).toEqual(['projectId:REF']);
    db.close();
  });

  it('refuses more values or stations than the limits, and repeated keys', async () => {
    const db = await open();
    const manyValues = Object.fromEntries(Array.from({ length: 61 }, (_, i) => [`k${i}`, '1']));
    expect(codes(await saveCalculation(db, { ...valid, state: { values: manyValues, rows: [] } }))).toEqual(['values:MAX_ITEMS']);
    const manyRows = Array.from({ length: 201 }, (_, i) => ({ position: String(i), size1: '100', size2: '' }));
    expect(codes(await saveCalculation(db, { ...valid, state: { values: {}, rows: manyRows } }))).toEqual(['rows:MAX_ITEMS']);
    const exactly200 = manyRows.slice(0, 200);
    expect((await saveCalculation(db, { ...valid, state: { values: {}, rows: exactly200 } })).ok).toBe(true);
    // a repeated key cannot come from a calculator state (an object), so it is checked at the record level
    const duplicate = await saveRecord(db, calculations, { name: 'dup', tool: 'log', values: [{ key: 'a', value: '1' }, { key: 'a', value: '2' }] });
    expect(codes(duplicate)).toEqual(['values:DUPLICATE']);
    db.close();
  });

  it('refuses keys and values that are not plain, and a value that is too long', async () => {
    const db = await open();
    expect(codes(await saveCalculation(db, { ...valid, state: { values: { 'bad key': '1' }, rows: [] } }))).toEqual(['values[0].key:PATTERN']);
    expect(codes(await saveCalculation(db, { ...valid, state: { values: { ok: 'y'.repeat(61) }, rows: [] } }))).toEqual(['values[0].value:TOO_LONG']);
    db.close();
  });
});

describe('projects and saved calculations', () => {
  it('a project with saved calculations cannot be deleted, until they are', async () => {
    const db = await open();
    const project = (await saveRecord(db, projects, { name: 'Wardrobe', status: 'active' })).record;
    const saved = await saveCalculation(db, { tool: 'rectangular', name: 'Frame', projectId: project.id, state });

    const blocked = await deleteRecord(db, projects, project.id, ENTITY_LIST);
    expect(blocked).toMatchObject({ ok: false, code: 'REFERENCED' });
    expect(blocked.referrers).toEqual([{ entityId: 'calculations', field: 'projectId', count: 1 }]);

    await deleteCalculation(db, saved.record.id);
    expect((await deleteRecord(db, projects, project.id, ENTITY_LIST)).ok).toBe(true);
    db.close();
  });
});

describe('the export and import files', () => {
  it('include the saved calculations', async () => {
    const db = await open();
    await saveCalculation(db, { tool: 'log', name: 'Log', state: { values: { length: '5' }, rows: [] } });
    const envelope = await buildExport(db);
    expect(envelope.schemaVersion).toBe(DB_VERSION);
    expect(envelope.stores.calculations).toHaveLength(1);

    const other = await open('other');
    await importExport(other, parseExport(serializeExport(envelope)));
    expect(await listCalculations(other)).toHaveLength(1);
    expect(unpackState((await listCalculations(other))[0]).values).toEqual({ length: '5' });
    db.close();
    other.close();
  });

  it('an export from before saved calculations existed (version 1, no such store) still imports, as empty', async () => {
    const stores = Object.fromEntries(EXCHANGED_STORES.filter((name) => name !== 'calculations').map((name) => [name, []]));
    stores.suppliers = [{ id: 'SUP-1', name: 'Nile Timber' }];
    const old = { format: EXPORT_FORMAT, formatVersion: 1, schemaVersion: 1, exportedAt: '2026-11-21T00:00:00.000Z', stores };
    const checked = validateExport(old);
    expect(checked.stores.calculations).toEqual([]);
    expect(Object.keys(checked.stores).sort()).toEqual([...EXCHANGED_STORES].sort());

    const db = await open();
    await saveCalculation(db, { tool: 'log', name: 'Kept on merge', state });
    await importExport(db, old); // merge adds the supplier and leaves the calculation
    expect(await db.count('calculations')).toBe(1);
    expect(await db.count('suppliers')).toBe(1);
    await importExport(db, old, { mode: 'replace' }); // replace means "make it match the file": no calculations in it
    expect(await db.count('calculations')).toBe(0);
    expect(await db.count('suppliers')).toBe(1);
    db.close();
  });

  it('a file of the current version must have the calculations store', () => {
    const stores = Object.fromEntries(EXCHANGED_STORES.filter((name) => name !== 'calculations').map((name) => [name, []]));
    const file = { format: EXPORT_FORMAT, formatVersion: 1, schemaVersion: DB_VERSION, exportedAt: '2026-12-08T00:00:00.000Z', stores };
    expect(() => validateExport(file)).toThrowError(expect.objectContaining({ code: 'MISSING_STORE' }));
  });
});

describe('database upgrade from version 1', () => {
  it('keeps every existing record and adds the calculations store', async () => {
    const factory = new IDBFactory();
    // A database exactly as version 1 of the app made it: only migration 1, some data in several stores.
    const old = await openDatabase({ name: 'upgrade', version: 1, migrations: [MIGRATIONS[0]], factory });
    expect(old.version).toBe(1);
    expect(old.storeNames).not.toContain('calculations');
    await old.put('suppliers', { id: 'SUP-1', name: 'Nile Timber', createdAt: '2026-11-01T00:00:00.000Z' });
    await old.put('plywood', { id: 'PLY-1', name: 'Birch 18', thickness: 18, length: 2440, width: 1220 });
    await old.put('projects', { id: 'PRJ-1', name: 'Kitchen', status: 'active', code: 'KIT' });
    await old.put('parts', { id: 'KIT-001', projectId: 'PRJ-1', name: 'Side', length: 700, width: 500, thickness: 18, quantity: 2, materialId: 'PLY-1' });
    old.close();

    // The same database opened by the current version of the app.
    const db = await openDatabase({ name: 'upgrade', factory });
    expect(db.version).toBe(DB_VERSION);
    expect(db.storeNames).toContain('calculations');
    expect(await db.get('suppliers', 'SUP-1')).toEqual({ id: 'SUP-1', name: 'Nile Timber', createdAt: '2026-11-01T00:00:00.000Z' });
    expect(await db.get('plywood', 'PLY-1')).toMatchObject({ name: 'Birch 18', thickness: 18 });
    expect(await db.get('projects', 'PRJ-1')).toMatchObject({ code: 'KIT' });
    expect(await db.get('parts', 'KIT-001')).toMatchObject({ quantity: 2 });
    expect(await db.getAllByIndex('parts', 'projectId', 'PRJ-1')).toHaveLength(1); // the old indexes still work
    expect(await db.count('calculations')).toBe(0);

    // and the new store works
    const saved = await saveCalculation(db, { tool: 'log', name: 'After the upgrade', state });
    expect(saved.ok).toBe(true);
    expect(await db.getAllByIndex('calculations', 'tool', 'log')).toHaveLength(1);
    db.close();
  });

  it('a fresh install gets the same stores as an upgraded one', async () => {
    const fresh = await open('fresh');
    const factory = new IDBFactory();
    const old = await openDatabase({ name: 'u', version: 1, migrations: [MIGRATIONS[0]], factory });
    old.close();
    const upgraded = await openDatabase({ name: 'u', factory });
    expect([...fresh.storeNames].sort()).toEqual([...upgraded.storeNames].sort());
    fresh.close();
    upgraded.close();
  });
});
