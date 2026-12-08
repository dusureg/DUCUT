import { describe, it, expect } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { openDatabase, runMigrations, validateMigrations, DatabaseError } from '../src/database/db.js';
import { MIGRATIONS, STORE_NAMES, DB_VERSION } from '../src/database/schema.js';

const freshFactory = () => new IDBFactory();

describe('schema', () => {
  it('declares a migration for every version up to DB_VERSION', () => {
    expect(MIGRATIONS.at(-1).version).toBe(DB_VERSION);
  });

  it('defines all stores required by the specification, plus the saved calculations added in version 2', () => {
    const required = [
      'projects', 'timberSpecies', 'plywood', 'industrialPanels', 'materials', 'layeredMaterials',
      'sheetInventory', 'parts', 'cutLists', 'cuttingLayouts', 'offcuts', 'suppliers',
      'costRecords', 'settings', 'projectVersions',
    ];
    expect([...STORE_NAMES].sort()).toEqual([...required, 'calculations'].sort());
  });
});

describe('validateMigrations', () => {
  const up = () => {};

  it('accepts strictly increasing versions within the target', () => {
    expect(validateMigrations([{ version: 1, up }, { version: 2, up }], 2)).toBe(true);
  });

  it('rejects non-increasing versions', () => {
    expect(() => validateMigrations([{ version: 2, up }, { version: 1, up }], 2)).toThrow(DatabaseError);
    expect(() => validateMigrations([{ version: 1, up }, { version: 1, up }], 1)).toThrow(DatabaseError);
  });

  it('rejects a migration without up()', () => {
    expect(() => validateMigrations([{ version: 1 }], 1)).toThrow(/no up\(\) function/);
  });

  it('rejects a migration newer than the target version', () => {
    expect(() => validateMigrations([{ version: 3, up }], 2)).toThrow(/exceeds target version/);
  });

  it('rejects non-integer versions', () => {
    expect(() => validateMigrations([{ version: 1.5, up }], 2)).toThrow(DatabaseError);
  });
});

describe('runMigrations', () => {
  it('applies only migrations newer than the old version, in order', () => {
    const calls = [];
    const migrations = [1, 2, 3].map((version) => ({ version, up: () => calls.push(version) }));
    runMigrations({}, {}, 1, 3, migrations);
    expect(calls).toEqual([2, 3]);
  });

  it('applies nothing when the database is already current', () => {
    const calls = [];
    runMigrations({}, {}, 2, 2, [{ version: 1, up: () => calls.push(1) }, { version: 2, up: () => calls.push(2) }]);
    expect(calls).toEqual([]);
  });
});

describe('openDatabase', () => {
  it('creates every store on first open', async () => {
    const db = await openDatabase({ name: 'create-test', factory: freshFactory() });
    expect([...db.storeNames].sort()).toEqual([...STORE_NAMES].sort());
    expect(db.version).toBe(DB_VERSION);
    db.close();
  });

  it('rejects when IndexedDB is unavailable', async () => {
    await expect(openDatabase({ factory: null })).rejects.toMatchObject({ code: 'UNAVAILABLE' });
  });

  it('reports a failing migration and does not leave a half-upgraded database', async () => {
    const factory = freshFactory();
    const failing = [{ version: 1, up() { throw new Error('boom'); } }];
    await expect(openDatabase({ name: 'failing', migrations: failing, version: 1, factory }))
      .rejects.toMatchObject({ code: 'MIGRATION_FAILED' });
    // A correct open afterwards must still succeed from scratch.
    const db = await openDatabase({ name: 'failing', factory });
    expect(db.storeNames.length).toBe(STORE_NAMES.length);
    db.close();
  });

  it('keeps data when a later migration upgrades the schema', async () => {
    const factory = freshFactory();
    const v1 = [MIGRATIONS[0]];
    const first = await openDatabase({ name: 'upgrade', migrations: v1, version: 1, factory });
    await first.put('projects', { id: 'p1', name: 'Kitchen', status: 'active' });
    first.close();

    const v2 = [
      MIGRATIONS[0],
      {
        version: 2,
        up(db, tx) {
          tx.objectStore('projects').createIndex('client', 'client', { unique: false });
        },
      },
    ];
    const second = await openDatabase({ name: 'upgrade', migrations: v2, version: 2, factory });
    expect(second.version).toBe(2);
    expect(await second.get('projects', 'p1')).toEqual({ id: 'p1', name: 'Kitchen', status: 'active' });
    second.close();
  });
});

describe('Database operations', () => {
  async function openTestDb(name) {
    return openDatabase({ name, factory: freshFactory() });
  }

  it('put/get/getAll/remove round-trip', async () => {
    const db = await openTestDb('roundtrip');
    expect(await db.put('timberSpecies', { id: 'oak', commonName: 'Oak' })).toBe('oak');
    await db.put('timberSpecies', { id: 'teak', commonName: 'Teak' });
    expect(await db.get('timberSpecies', 'oak')).toEqual({ id: 'oak', commonName: 'Oak' });
    expect((await db.getAll('timberSpecies')).map((r) => r.id).sort()).toEqual(['oak', 'teak']);
    await db.remove('timberSpecies', 'oak');
    expect(await db.get('timberSpecies', 'oak')).toBeNull();
    expect(await db.count('timberSpecies')).toBe(1);
    db.close();
  });

  it('put replaces an existing record with the same id', async () => {
    const db = await openTestDb('replace');
    await db.put('suppliers', { id: 's1', name: 'Old' });
    await db.put('suppliers', { id: 's1', name: 'New' });
    expect(await db.get('suppliers', 's1')).toEqual({ id: 's1', name: 'New' });
    expect(await db.count('suppliers')).toBe(1);
    db.close();
  });

  it('queries by index', async () => {
    const db = await openTestDb('index');
    await db.put('projects', { id: 'a', status: 'active' });
    await db.put('projects', { id: 'b', status: 'archived' });
    await db.put('projects', { id: 'c', status: 'active' });
    const active = await db.getAllByIndex('projects', 'status', 'active');
    expect(active.map((r) => r.id).sort()).toEqual(['a', 'c']);
    db.close();
  });

  it('persists data across close and reopen', async () => {
    const factory = freshFactory();
    const first = await openDatabase({ name: 'persist', factory });
    await first.put('settings', { id: 'ui', locale: 'ar' });
    first.close();
    const second = await openDatabase({ name: 'persist', factory });
    expect(await second.get('settings', 'ui')).toEqual({ id: 'ui', locale: 'ar' });
    second.close();
  });

  it('rejects unknown store names', async () => {
    const db = await openTestDb('unknown-store');
    await expect(db.getAll('nope')).rejects.toMatchObject({ code: 'UNKNOWN_STORE' });
    await expect(db.put('nope', { id: 'x' })).rejects.toMatchObject({ code: 'UNKNOWN_STORE' });
    db.close();
  });

  it.each([
    ['missing id', {}],
    ['empty id', { id: '   ' }],
    ['numeric id', { id: 5 }],
    ['array', []],
    ['null', null],
    ['string', 'record'],
  ])('rejects an invalid record (%s)', async (_label, record) => {
    const db = await openTestDb(`invalid-${_label.replace(/\s/g, '-')}`);
    await expect(db.put('projects', record)).rejects.toBeInstanceOf(DatabaseError);
    expect(await db.count('projects')).toBe(0);
    db.close();
  });

  it('rejects an empty id on get and remove', async () => {
    const db = await openTestDb('invalid-get');
    await expect(db.get('projects', '')).rejects.toMatchObject({ code: 'INVALID_ID' });
    await expect(db.remove('projects', null)).rejects.toMatchObject({ code: 'INVALID_ID' });
    db.close();
  });

  it('reports an unknown index as an operation error', async () => {
    const db = await openTestDb('bad-index');
    await expect(db.getAllByIndex('projects', 'doesNotExist', 'x')).rejects.toMatchObject({ code: 'OPERATION_FAILED' });
    db.close();
  });

  it('clear removes all records in one store only', async () => {
    const db = await openTestDb('clear');
    await db.put('offcuts', { id: 'o1', status: 'available' });
    await db.put('suppliers', { id: 's1', name: 'Keep' });
    await db.clear('offcuts');
    expect(await db.count('offcuts')).toBe(0);
    expect(await db.count('suppliers')).toBe(1);
    db.close();
  });
});
