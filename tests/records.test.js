import { describe, it, expect } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { openDatabase } from '../src/database/db.js';
import { defineEntity } from '../src/core/entity.js';
import { saveRecord, deleteRecord, findReferrers, seedMissing, exportCsv, importCsv, newRecordId } from '../src/services/records.js';

const supplier = defineEntity({
  id: 'supplier',
  store: 'suppliers',
  idPrefix: 'SUP',
  fields: [
    { key: 'name', type: 'text', label: 'x', required: true },
    { key: 'phone', type: 'text', label: 'x' },
  ],
  unique: ['name'],
});
const ply = defineEntity({
  id: 'ply',
  store: 'plywood',
  idPrefix: 'PLY',
  fields: [
    { key: 'name', type: 'text', label: 'x', required: true },
    { key: 'thickness', type: 'number', label: 'x', required: true, min: 0, minExclusive: true },
    { key: 'supplierId', type: 'ref', label: 'x', to: 'suppliers' },
    { key: 'layers', type: 'list', label: 'x', itemFields: [{ key: 'n', type: 'text', label: 'x', required: true }] },
  ],
  unique: ['name'],
});
const registry = [supplier, ply];

const open = (name) => openDatabase({ name, factory: new IDBFactory() });
const clock = (iso) => ({ now: new Date(iso) });
let counter = 0;
const makeId = (prefix) => `${prefix}-t${(counter += 1)}`;

describe('saveRecord', () => {
  it('creates a record with id and timestamps', async () => {
    const db = await open('rec-create');
    const result = await saveRecord(db, supplier, { name: ' Nile Wood ', phone: '' }, { ...clock('2026-12-03T08:00:00Z'), makeId });
    expect(result.ok).toBe(true);
    expect(result.created).toBe(true);
    expect(result.record).toMatchObject({ name: 'Nile Wood', createdAt: '2026-12-03T08:00:00.000Z', updatedAt: '2026-12-03T08:00:00.000Z' });
    expect(result.record.id).toMatch(/^SUP-/);
    expect(await db.get('suppliers', result.record.id)).toEqual(result.record);
    db.close();
  });

  it('writes nothing when the record is invalid', async () => {
    const db = await open('rec-invalid');
    const result = await saveRecord(db, ply, { name: 'x', thickness: '-1' });
    expect(result.ok).toBe(false);
    expect(await db.count('plywood')).toBe(0);
    db.close();
  });

  it('updates in place and keeps createdAt', async () => {
    const db = await open('rec-update');
    const first = await saveRecord(db, supplier, { name: 'A' }, { ...clock('2026-01-01T00:00:00Z'), makeId });
    const second = await saveRecord(db, supplier, { name: 'A2' }, { id: first.record.id, ...clock('2026-02-01T00:00:00Z') });
    expect(second.created).toBe(false);
    expect(second.record.createdAt).toBe('2026-01-01T00:00:00.000Z');
    expect(second.record.updatedAt).toBe('2026-02-01T00:00:00.000Z');
    expect(await db.count('suppliers')).toBe(1);
    db.close();
  });

  it('refuses to update a record that does not exist', async () => {
    const db = await open('rec-missing');
    const result = await saveRecord(db, supplier, { name: 'A' }, { id: 'SUP-nope' });
    expect(result).toEqual({ ok: false, errors: [{ field: '', code: 'NOT_FOUND' }] });
    db.close();
  });

  it('enforces unique names, ignoring case and spaces, but allows keeping your own name', async () => {
    const db = await open('rec-unique');
    const a = await saveRecord(db, supplier, { name: 'Nile Wood' }, { makeId });
    const dup = await saveRecord(db, supplier, { name: '  nile wood ' }, { makeId });
    expect(dup).toEqual({ ok: false, errors: [{ field: 'name', code: 'DUPLICATE' }] });
    const same = await saveRecord(db, supplier, { name: 'NILE WOOD' }, { id: a.record.id });
    expect(same.ok).toBe(true);
    db.close();
  });

  it('only accepts references to records that exist', async () => {
    const db = await open('rec-ref');
    const bad = await saveRecord(db, ply, { name: 'P', thickness: 18, supplierId: 'SUP-ghost' });
    expect(bad.errors).toContainEqual(expect.objectContaining({ field: 'supplierId', code: 'REF' }));
    const sup = await saveRecord(db, supplier, { name: 'S' }, { makeId });
    const good = await saveRecord(db, ply, { name: 'P', thickness: 18, supplierId: sup.record.id }, { makeId });
    expect(good.ok).toBe(true);
    db.close();
  });
});

describe('deleteRecord', () => {
  it('refuses to delete a record that another record uses, and says which', async () => {
    const db = await open('del-ref');
    const sup = await saveRecord(db, supplier, { name: 'S' }, { makeId });
    await saveRecord(db, ply, { name: 'P1', thickness: 18, supplierId: sup.record.id }, { makeId });
    await saveRecord(db, ply, { name: 'P2', thickness: 12, supplierId: sup.record.id }, { makeId });
    const result = await deleteRecord(db, supplier, sup.record.id, registry);
    expect(result).toEqual({ ok: false, code: 'REFERENCED', referrers: [{ entityId: 'ply', field: 'supplierId', count: 2 }] });
    expect(await db.count('suppliers')).toBe(1);
    db.close();
  });

  it('deletes an unused record and reports a missing one', async () => {
    const db = await open('del-ok');
    const sup = await saveRecord(db, supplier, { name: 'S' }, { makeId });
    expect(await deleteRecord(db, supplier, sup.record.id, registry)).toEqual({ ok: true });
    expect(await db.count('suppliers')).toBe(0);
    expect(await deleteRecord(db, supplier, sup.record.id, registry)).toEqual({ ok: false, code: 'NOT_FOUND' });
    db.close();
  });

  it('finds references inside list items', async () => {
    const db = await open('del-list');
    const layered = defineEntity({
      id: 'layered',
      store: 'layeredMaterials',
      fields: [
        { key: 'name', type: 'text', label: 'x', required: true },
        { key: 'layers', type: 'list', label: 'x', itemFields: [{ key: 'mat', type: 'ref', label: 'x', to: 'plywood' }] },
      ],
    });
    const p = await saveRecord(db, ply, { name: 'P', thickness: 18 }, { makeId });
    await saveRecord(db, layered, { name: 'L', layers: [{ mat: p.record.id }] }, { makeId });
    expect(await findReferrers(db, [layered], 'plywood', p.record.id)).toEqual([{ entityId: 'layered', field: 'layers.mat', count: 1 }]);
    db.close();
  });
});

describe('seedMissing', () => {
  const items = [
    { id: 'REF-a', name: 'A' },
    { id: 'REF-b', name: 'B' },
  ];

  it('adds missing records and never overwrites edited ones', async () => {
    const db = await open('seed');
    expect(await seedMissing(db, supplier, items, clock('2026-12-03T00:00:00Z'))).toEqual({ added: 2, skipped: 0 });
    await saveRecord(db, supplier, { name: 'A edited' }, { id: 'REF-a' });
    expect(await seedMissing(db, supplier, items)).toEqual({ added: 0, skipped: 2 });
    expect((await db.get('suppliers', 'REF-a')).name).toBe('A edited');
    await db.remove('suppliers', 'REF-b');
    expect(await seedMissing(db, supplier, items)).toEqual({ added: 1, skipped: 1 });
    db.close();
  });

  it('throws on an invalid seed record and writes nothing', async () => {
    const db = await open('seed-bad');
    await expect(seedMissing(db, supplier, [{ id: 'REF-a', name: 'A' }, { id: 'REF-b' }])).rejects.toMatchObject({ code: 'INVALID_SEED' });
    expect(await db.count('suppliers')).toBe(0);
    db.close();
  });
});

describe('CSV export and import', () => {
  it('round-trips records, including lists, Arabic text and awkward characters', async () => {
    const db = await open('csv-roundtrip');
    const sup = await saveRecord(db, supplier, { name: 'مورد الخشب' }, { makeId });
    await saveRecord(db, ply, { name: 'Birch, "premium"', thickness: 18.5, supplierId: sup.record.id, layers: [{ n: 'core' }, { n: 'face' }] }, { makeId });
    const csv = exportCsv(ply, await db.getAll('plywood'));

    const target = await open('csv-roundtrip-target');
    await target.put('suppliers', sup.record);
    const result = await importCsv(target, ply, csv);
    expect(result).toEqual({ ok: true, created: 1, updated: 0 });
    const [back] = await target.getAll('plywood');
    const [orig] = await db.getAll('plywood');
    expect(back).toMatchObject({ id: orig.id, name: orig.name, thickness: 18.5, supplierId: sup.record.id, layers: [{ n: 'core' }, { n: 'face' }] });
    db.close();
    target.close();
  });

  it('removes the formula guard on import so names are not changed', async () => {
    const db = await open('csv-guard');
    await saveRecord(db, supplier, { name: '=Special' }, { makeId });
    const csv = exportCsv(supplier, await db.getAll('suppliers'));
    expect(csv).toContain("'=Special");
    const other = await open('csv-guard-2');
    await importCsv(other, supplier, csv);
    expect((await other.getAll('suppliers'))[0].name).toBe('=Special');
    db.close();
    other.close();
  });

  it('is all-or-nothing and reports every bad row with its line number', async () => {
    const db = await open('csv-bad');
    const csv = 'name,thickness\nGood,18\nBad,abc\n,12\nAlso good,6\n';
    const result = await importCsv(db, ply, csv);
    expect(result.ok).toBe(false);
    expect(result.errors).toEqual([
      { line: 3, field: 'thickness', code: 'NUMBER' },
      { line: 4, field: 'name', code: 'REQUIRED' },
    ]);
    expect(await db.count('plywood')).toBe(0);
    db.close();
  });

  it('reports unknown and missing columns', async () => {
    const db = await open('csv-cols');
    expect((await importCsv(db, ply, 'name,colour\nA,red')).errors).toEqual([
      { line: 1, field: 'colour', code: 'UNKNOWN_COLUMN' },
      { line: 1, field: 'thickness', code: 'MISSING_COLUMN' },
    ]);
    expect((await importCsv(db, ply, '')).errors[0].code).toBe('EMPTY');
    expect((await importCsv(db, ply, 'name,name,thickness\nA,B,1')).errors.map((e) => e.code)).toContain('DUPLICATE_COLUMN');
    db.close();
  });

  it('rejects duplicate names inside the file and against existing records', async () => {
    const db = await open('csv-dup');
    await saveRecord(db, ply, { name: 'Existing', thickness: 10 }, { makeId });
    const result = await importCsv(db, ply, 'name,thickness\nNew,5\nnew,6\nEXISTING,7\n');
    expect(result.errors).toEqual([
      { line: 3, field: 'name', code: 'DUPLICATE' },
      { line: 4, field: 'name', code: 'DUPLICATE' },
    ]);
    db.close();
  });

  it('updates a record when the id matches and creates one when it does not', async () => {
    const db = await open('csv-update');
    const first = await saveRecord(db, ply, { name: 'Old', thickness: 10 }, { ...clock('2026-01-01T00:00:00Z'), makeId });
    const csv = `id,name,thickness\n${first.record.id},Renamed,11\nPLY-custom1,Fresh,5\n`;
    const result = await importCsv(db, ply, csv, clock('2026-06-01T00:00:00Z'));
    expect(result).toEqual({ ok: true, created: 1, updated: 1 });
    const renamed = await db.get('plywood', first.record.id);
    expect(renamed).toMatchObject({ name: 'Renamed', thickness: 11, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-06-01T00:00:00.000Z' });
    expect((await db.get('plywood', 'PLY-custom1')).name).toBe('Fresh');
    db.close();
  });

  it('rejects an unsafe or repeated id', async () => {
    const db = await open('csv-id');
    expect((await importCsv(db, ply, 'id,name,thickness\n../x,A,1')).errors).toEqual([{ line: 2, field: 'id', code: 'INVALID_ID' }]);
    expect((await importCsv(db, ply, 'id,name,thickness\nP1,A,1\nP1,B,2')).errors).toEqual([{ line: 3, field: 'id', code: 'DUPLICATE' }]);
    db.close();
  });

  it('reports bad list JSON and unreadable CSV', async () => {
    const db = await open('csv-json');
    expect((await importCsv(db, ply, 'name,thickness,layers\nA,1,"[bad"')).errors).toContainEqual({ line: 2, field: 'layers', code: 'LIST_JSON' });
    expect((await importCsv(db, ply, 'name,thickness\n"A,1')).errors[0].code).toBe('UNCLOSED_QUOTE');
    db.close();
  });
});

describe('newRecordId', () => {
  it('builds prefixed random ids', () => {
    expect(newRecordId('PLY', () => 'abc')).toBe('PLY-abc');
    expect(newRecordId('PLY')).toMatch(/^PLY-[0-9a-f]{10}$/);
    expect(newRecordId('PLY')).not.toBe(newRecordId('PLY'));
  });
});
