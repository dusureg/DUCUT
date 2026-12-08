import { describe, it, expect } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { openDatabase } from '../src/database/db.js';
import { ENTITY_LIST, ENTITIES, timberSpecies, layeredMaterials, plywood } from '../src/data/entities.js';
import { TIMBER_REFERENCE } from '../src/data/timber-reference.js';
import { seedMissing, saveRecord, exportCsv, importCsv } from '../src/services/records.js';
import { validateRecord } from '../src/core/entity.js';
import { analyzeLayers, sheetWeight } from '../src/engines/layered.js';
import en from '../src/i18n/en.js';
import ar from '../src/i18n/ar.js';

const open = (name) => openDatabase({ name, factory: new IDBFactory() });

describe('entity registry', () => {
  it('has an entity for every store that holds user-entered reference data', () => {
    expect(ENTITY_LIST.map((e) => e.id).sort()).toEqual(
      ['calculations', 'cutLists', 'industrialPanels', 'layeredMaterials', 'materials', 'parts', 'plywood', 'projects', 'sheetInventory', 'suppliers', 'timberSpecies'],
    );
    for (const entity of ENTITY_LIST) expect(ENTITIES[entity.id]).toBe(entity);
  });

  it('has unique id prefixes', () => {
    const prefixes = ENTITY_LIST.map((e) => e.idPrefix);
    expect(new Set(prefixes).size).toBe(prefixes.length);
  });

  it('has an English and an Arabic translation for every label, option, computed column and entity name', () => {
    const keys = new Set();
    for (const entity of ENTITY_LIST) {
      keys.add(`entity.${entity.id}`);
      if (entity.bannerKey) keys.add(entity.bannerKey);
      for (const column of entity.computed) keys.add(column.label);
      const visit = (fields) => {
        for (const field of fields) {
          keys.add(field.label);
          for (const option of field.options ?? []) keys.add(option.label);
          if (field.itemFields) visit(field.itemFields);
        }
      };
      visit(entity.fields);
    }
    for (const key of keys) {
      expect(en[key], `en ${key}`).toBeTypeOf('string');
      expect(ar[key], `ar ${key}`).toBeTypeOf('string');
    }
  });
});

describe('timber reference data', () => {
  it('every reference record passes the entity validation', () => {
    for (const { id, ...fields } of TIMBER_REFERENCE) {
      const result = validateRecord(timberSpecies, fields);
      expect(result.errors, id).toEqual([]);
    }
  });

  it('has unique ids and names and density inside its stated range', () => {
    expect(new Set(TIMBER_REFERENCE.map((r) => r.id)).size).toBe(TIMBER_REFERENCE.length);
    expect(new Set(TIMBER_REFERENCE.map((r) => r.commonName)).size).toBe(TIMBER_REFERENCE.length);
    for (const record of TIMBER_REFERENCE) {
      if (record.densityMin !== undefined) {
        expect(record.density, record.id).toBeGreaterThanOrEqual(record.densityMin);
        expect(record.density, record.id).toBeLessThanOrEqual(record.densityMax);
      }
    }
  });

  it('every softwood in the list is below 600 kg/m3', () => {
    const soft = TIMBER_REFERENCE.filter((r) => r.type === 'softwood');
    expect(soft.length).toBeGreaterThan(3);
    expect(Math.max(...soft.map((r) => r.density))).toBeLessThan(600);
  });

  it('seeds into an empty database, then adds nothing the second time', async () => {
    const db = await open('seed-timber');
    expect(await seedMissing(db, timberSpecies, TIMBER_REFERENCE)).toEqual({ added: TIMBER_REFERENCE.length, skipped: 0 });
    expect(await seedMissing(db, timberSpecies, TIMBER_REFERENCE)).toEqual({ added: 0, skipped: TIMBER_REFERENCE.length });
    expect(await db.count('timberSpecies')).toBe(TIMBER_REFERENCE.length);
    db.close();
  });
});

describe('analyzeLayers', () => {
  const ply = [
    { name: 'face', thickness: 1, density: 600, pricePerM2: 50, grain: 'along' },
    { name: 'cross', thickness: 2, density: 500, pricePerM2: 30, grain: 'across' },
    { name: 'core', thickness: 12, density: 450, pricePerM2: 80, grain: 'along' },
    { name: 'cross', thickness: 2, density: 500, pricePerM2: 30, grain: 'across' },
    { name: 'face', thickness: 1, density: 600, pricePerM2: 50, grain: 'along' },
  ];

  it('adds thickness, weight and cost (hand-checked)', () => {
    const result = analyzeLayers(ply);
    expect(result.totalThickness).toBe(18);
    // 600*0.001*2 + 500*0.002*2 + 450*0.012 = 1.2 + 2.0 + 5.4 = 8.6 kg/m2
    expect(result.weightPerM2).toBeCloseTo(8.6, 10);
    expect(result.costPerM2).toBe(240);
    expect(result.balanced).toBe(true);
    expect(result.missingDensity).toBe(0);
    expect(result.layerCount).toBe(5);
  });

  it('flags a stack that is not a mirror image', () => {
    const lopsided = [...ply];
    lopsided[4] = { ...ply[4], thickness: 1.5 };
    const result = analyzeLayers(lopsided);
    expect(result.balanced).toBe(false);
    expect(result.mismatches).toEqual([0]);
    const wrongGrain = ply.map((l, i) => (i === 3 ? { ...l, grain: 'along' } : l));
    expect(analyzeLayers(wrongGrain).mismatches).toEqual([1]);
  });

  it('treats a single layer and an odd centre layer as balanced', () => {
    expect(analyzeLayers([{ thickness: 18 }]).balanced).toBe(true);
    expect(analyzeLayers([{ thickness: 1 }, { thickness: 5 }, { thickness: 1 }]).balanced).toBe(true);
  });

  it('does not invent values for layers without a density or price', () => {
    const partial = analyzeLayers([{ thickness: 10, density: 500 }, { thickness: 5 }]);
    expect(partial.weightPerM2).toBeCloseTo(5, 10);
    expect(partial.missingDensity).toBe(1);
    expect(partial.costPerM2).toBeNull();
    expect(partial.missingPrice).toBe(2);
    expect(analyzeLayers([{ thickness: 4 }]).weightPerM2).toBeNull();
  });

  it('refuses empty or non-positive input', () => {
    expect(() => analyzeLayers([])).toThrow(RangeError);
    expect(() => analyzeLayers([{ thickness: 0 }])).toThrow(RangeError);
    expect(() => analyzeLayers([{ thickness: Number.NaN }])).toThrow(RangeError);
  });

  it('computes a sheet weight only when every layer has a density', () => {
    expect(sheetWeight(ply, 2440, 1220)).toBeCloseTo(8.6 * 2.44 * 1.22, 8);
    expect(sheetWeight([{ thickness: 10, density: 500 }, { thickness: 5 }], 2440, 1220)).toBeNull();
  });
});

describe('layered materials entity', () => {
  it('validates layers and exposes computed columns', async () => {
    const db = await open('layered');
    const saved = await saveRecord(db, layeredMaterials, {
      name: 'Birch ply 18',
      layers: [{ name: 'face', thickness: '1', density: '600' }, { name: 'core', thickness: '16', density: '450' }, { name: 'face', thickness: '1', density: '600' }],
    });
    expect(saved.ok).toBe(true);
    const total = layeredMaterials.computed.find((c) => c.key === 'totalThickness');
    expect(total.compute(saved.record)).toBe(18);
    db.close();
  });

  it('rejects a layer without a thickness and a stack with no layers', () => {
    const bad = validateRecord(layeredMaterials, { name: 'x', layers: [{ name: 'a' }] });
    expect(bad.errors).toContainEqual(expect.objectContaining({ field: 'layers[0].thickness', code: 'REQUIRED' }));
    expect(validateRecord(layeredMaterials, { name: 'x', layers: [] }).errors).toContainEqual(expect.objectContaining({ field: 'layers', code: 'MIN_ITEMS' }));
  });
});

describe('sheet inventory and plywood', () => {
  it('a sheet stock record must point at a real material', async () => {
    const db = await open('sheets');
    const sheets = ENTITIES.sheetInventory;
    const bad = await saveRecord(db, sheets, { materialId: 'PLY-none', length: 2440, width: 1220, quantity: 5, status: 'available' });
    expect(bad.errors).toContainEqual(expect.objectContaining({ field: 'materialId', code: 'REF' }));
    const p = await saveRecord(db, plywood, { name: 'Birch 18', thickness: 18, length: 2440, width: 1220 });
    const good = await saveRecord(db, sheets, { materialId: p.record.id, length: 2440, width: 1220, quantity: 5, status: 'available' });
    expect(good.ok).toBe(true);
    db.close();
  });

  it('currency must be three capital letters', () => {
    expect(validateRecord(plywood, { name: 'a', thickness: 1, length: 1, width: 1, currency: 'egp' }).errors).toContainEqual(expect.objectContaining({ field: 'currency', code: 'PATTERN' }));
    expect(validateRecord(plywood, { name: 'a', thickness: 1, length: 1, width: 1, currency: 'EGP' }).valid).toBe(true);
  });

  it('exports and re-imports plywood through CSV', async () => {
    const db = await open('ply-csv');
    await saveRecord(db, plywood, { name: 'Marine 12', thickness: 12, length: 2440, width: 1220, glue: 'exterior', pricePerSheet: 1450, currency: 'EGP' });
    const csv = exportCsv(plywood, await db.getAll('plywood'));
    const other = await open('ply-csv-2');
    expect(await importCsv(other, plywood, csv)).toEqual({ ok: true, created: 1, updated: 0 });
    expect((await other.getAll('plywood'))[0]).toMatchObject({ name: 'Marine 12', glue: 'exterior', pricePerSheet: 1450 });
    db.close();
    other.close();
  });
});
