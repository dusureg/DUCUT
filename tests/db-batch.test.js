import { describe, it, expect } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { openDatabase, DatabaseError } from '../src/database/db.js';

async function freshDb(name) {
  return openDatabase({ name, factory: new IDBFactory() });
}

describe('Database.writeStores', () => {
  it('writes several stores in one transaction', async () => {
    const db = await freshDb('batch-ok');
    const result = await db.writeStores({
      materials: [{ id: 'm1' }],
      suppliers: [{ id: 's1' }, { id: 's2' }],
    });
    expect(result).toEqual({ stores: 2, records: 3 });
    expect(await db.count('materials')).toBe(1);
    expect(await db.count('suppliers')).toBe(2);
    db.close();
  });

  it('is all-or-nothing: an invalid record in a later store writes nothing', async () => {
    const db = await freshDb('batch-atomic');
    await db.put('materials', { id: 'existing' });
    await expect(
      db.writeStores({ materials: [{ id: 'new-material' }], suppliers: [{ name: 'no id' }] }),
    ).rejects.toMatchObject({ code: 'INVALID_ID' });
    expect((await db.getAll('materials')).map((r) => r.id)).toEqual(['existing']);
    db.close();
  });

  it('replace mode clears only the stores it lists', async () => {
    const db = await freshDb('batch-replace');
    await db.put('materials', { id: 'old-material' });
    await db.put('suppliers', { id: 'old-supplier' });
    await db.writeStores({ materials: [{ id: 'fresh' }] }, { mode: 'replace' });
    expect((await db.getAll('materials')).map((r) => r.id)).toEqual(['fresh']);
    expect((await db.getAll('suppliers')).map((r) => r.id)).toEqual(['old-supplier']);
    db.close();
  });

  it('rejects unknown stores, non-array records and unknown modes', async () => {
    const db = await freshDb('batch-invalid');
    await expect(db.writeStores({ nope: [{ id: 'x' }] })).rejects.toMatchObject({ code: 'UNKNOWN_STORE' });
    await expect(db.writeStores({ materials: {} })).rejects.toMatchObject({ code: 'INVALID_RECORD' });
    await expect(db.writeStores({ materials: [] }, { mode: 'upsert' })).rejects.toBeInstanceOf(DatabaseError);
    db.close();
  });

  it('returns zero counts for an empty write', async () => {
    const db = await freshDb('batch-empty');
    expect(await db.writeStores({})).toEqual({ stores: 0, records: 0 });
    db.close();
  });
});

describe('Database.readStores', () => {
  it('returns every requested store in one snapshot', async () => {
    const db = await freshDb('read-many');
    await db.put('materials', { id: 'm1' });
    await db.put('parts', { id: 'p1', projectId: 'P1' });
    const result = await db.readStores(['materials', 'parts']);
    expect(result.materials).toEqual([{ id: 'm1' }]);
    expect(result.parts).toEqual([{ id: 'p1', projectId: 'P1' }]);
    db.close();
  });

  it('rejects unknown store names', async () => {
    const db = await freshDb('read-unknown');
    await expect(db.readStores(['materials', 'nope'])).rejects.toMatchObject({ code: 'UNKNOWN_STORE' });
    db.close();
  });
});
