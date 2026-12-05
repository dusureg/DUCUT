import { describe, it, expect } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import writeExcelFile from 'write-excel-file/node';
import { readSheet } from 'read-excel-file/browser';
import { openDatabase } from '../src/database/db.js';
import { projects, materials, plywood } from '../src/data/entities.js';
import { saveRecord } from '../src/services/records.js';
import { createParts } from '../src/services/parts.js';
import { normalizeTable, normalizeJson, MAX_ROWS } from '../src/engines/parts-import.js';

const context = {
  materials: [{ id: 'PLY-1', name: 'Birch 18' }, { id: 'PLY-2', name: 'MDF 12' }, { id: 'PAN-1', name: 'Twin' }, { id: 'PLY-3', name: 'twin' }],
  bands: [{ id: 'MAT-1', name: 'PVC white', productCode: 'W-22' }, { id: 'MAT-2', name: 'ABS oak', productCode: 'O-22' }],
  cutLists: [{ id: 'CUT-1', name: 'Base' }],
};
const H = ['Name', 'Length', 'Width', 'Thickness', 'Qty', 'Material'];

describe('normalizeTable: columns', () => {
  it('reads a simple table and numbers the sheet rows from the header', () => {
    const r = normalizeTable([H, ['Side', 800, 500, 18, 2, 'Birch 18'], ['Shelf', 700, 300, 12, 3, 'mdf 12']], context);
    expect(r.ok).toBe(true);
    expect(r.rows).toEqual([
      { row: 2, input: { name: 'Side', length: 800, width: 500, thickness: 18, quantity: 2, materialId: 'PLY-1' } },
      { row: 3, input: { name: 'Shelf', length: 700, width: 300, thickness: 12, quantity: 3, materialId: 'PLY-2' } },
    ]);
  });
  it('skips empty lines above the header and empty rows between data, keeping the real row numbers', () => {
    const r = normalizeTable([[null, null], H, ['A', 1, 1, 1, 1, 'Birch 18'], [null, '', '  '], ['B', 2, 2, 2, 2, 'Birch 18']], context);
    expect(r.rows.map((x) => x.row)).toEqual([3, 5]);
  });
  it('matches column names ignoring case, spaces, hyphens and underscores', () => {
    const r = normalizeTable([['PART NAME', 'l', 'W', 'T', 'pcs', 'Material_Name'], ['X', 1, 2, 3, 4, 'Birch 18']], context);
    expect(r.ok).toBe(true);
    expect(r.rows[0].input).toEqual({ name: 'X', length: 1, width: 2, thickness: 3, quantity: 4, materialId: 'PLY-1' });
  });
  it('matches Arabic column names', () => {
    const r = normalizeTable([['الاسم', 'الطول', 'العرض', 'السمك', 'العدد', 'الخامة', 'اللون'], ['باب', 720, 396, 18, 2, 'Birch 18', 'بلوط']], context);
    expect(r.ok).toBe(true);
    expect(r.rows[0].input).toMatchObject({ name: 'باب', length: 720, quantity: 2, color: 'بلوط' });
  });
  it('lists columns it does not know, and does not complain about this app\'s own id columns', () => {
    const r = normalizeTable([[...H, 'Drawer', 'id', 'projectId', 'Lenght'], ['A', 1, 1, 1, 1, 'Birch 18', 'x', 'KIT-001', 'p', 5]], context);
    expect(r.ok).toBe(true);
    expect(r.ignored).toEqual(['Drawer', 'Lenght']);
    expect(r.rows[0].input).not.toHaveProperty('id');
  });
  it('ignores a second column for the same field and says so', () => {
    const r = normalizeTable([[...H, 'Qty'], ['A', 1, 1, 1, 1, 'Birch 18', 9]], context);
    expect(r.ignored).toEqual(['Qty']);
    expect(r.rows[0].input.quantity).toBe(1);
  });
  it('reports a missing required column once, at the header row', () => {
    const r = normalizeTable([['Name', 'Length', 'Thickness', 'Material'], ['A', 1, 1, 'Birch 18']], context);
    expect(r).toMatchObject({ ok: false, errors: [{ row: 1, field: 'width', code: 'MISSING_COLUMN' }] });
  });
  it('needs a material column unless a default material is given', () => {
    const table = [['Name', 'Length', 'Width', 'Thickness'], ['A', 1, 2, 3]];
    expect(normalizeTable(table, context).errors).toEqual([{ row: 1, field: 'materialId', code: 'MISSING_COLUMN' }]);
    const ok = normalizeTable(table, { ...context, defaultMaterialId: 'PLY-1' });
    expect(ok.ok).toBe(true);
    expect(ok.rows[0].input).toMatchObject({ materialId: 'PLY-1', quantity: 1 });
  });
  it('uses one piece when there is no quantity column, but reports an empty quantity cell', () => {
    expect(normalizeTable([H.filter((x) => x !== 'Qty'), ['A', 1, 2, 3, 'Birch 18']], context).rows[0].input.quantity).toBe(1);
    const r = normalizeTable([H, ['A', 1, 2, 3, null, 'Birch 18']], context);
    expect(r.ok).toBe(true);
    expect(r.rows[0].input).not.toHaveProperty('quantity'); // left out so the part check reports it with its row
  });
  it('fails on an empty or headerless input', () => {
    expect(normalizeTable([], context).errors[0].code).toBe('EMPTY');
    expect(normalizeTable([[null]], context).errors[0].code).toBe('EMPTY');
    expect(normalizeTable([H], context).errors[0].code).toBe('EMPTY');
    expect(normalizeTable('nope', context).errors[0].code).toBe('NO_HEADER');
  });
  it('refuses more rows than the limit', () => {
    const rows = Array.from({ length: MAX_ROWS + 1 }, () => ['A', 1, 1, 1, 1, 'Birch 18']);
    expect(normalizeTable([H, ...rows], context).errors[0]).toMatchObject({ code: 'TOO_MANY_ROWS', params: { max: MAX_ROWS } });
  });
});

describe('normalizeTable: values', () => {
  const one = (extraHeader, extraCells, ctx = context) => normalizeTable([[...H, ...extraHeader], ['A', 1, 2, 3, 1, 'Birch 18', ...extraCells]], ctx);

  it('reads numbers typed as text, including Arabic digits and decimal commas', () => {
    const r = normalizeTable([H, ['A', '٧٢٠', '396,5', ' 18 ', '٢', 'Birch 18']], context);
    expect(r.rows[0].input).toMatchObject({ length: 720, width: 396.5, thickness: 18, quantity: 2 });
  });
  it('reports text that is not a number, with its column', () => {
    const r = normalizeTable([H, ['A', 'abc', 2, 3, 1, 'Birch 18'], ['B', 1, 2, 3, 'two', 'Birch 18']], context);
    expect(r.errors).toEqual([{ row: 2, field: 'length', code: 'NUMBER' }, { row: 3, field: 'quantity', code: 'NUMBER' }]);
  });
  it('finds a material by id or by name, and refuses unknown and ambiguous ones', () => {
    expect(normalizeTable([H, ['A', 1, 2, 3, 1, 'PLY-2']], context).rows[0].input.materialId).toBe('PLY-2');
    const bad = normalizeTable([H, ['A', 1, 2, 3, 1, 'Oak'], ['B', 1, 2, 3, 1, 'Twin']], context);
    expect(bad.errors).toEqual([
      { row: 2, field: 'materialId', code: 'UNKNOWN_MATERIAL', params: { value: 'Oak' } },
      { row: 3, field: 'materialId', code: 'AMBIGUOUS_MATERIAL', params: { value: 'Twin' } },
    ]);
  });
  it('leaves a blank material for the part check (required) unless a default is given', () => {
    expect(normalizeTable([H, ['A', 1, 2, 3, 1, null]], context).rows[0].input).not.toHaveProperty('materialId');
    expect(normalizeTable([H, ['A', 1, 2, 3, 1, null]], { ...context, defaultMaterialId: 'PLY-2' }).rows[0].input.materialId).toBe('PLY-2');
  });
  it('reads grain in English and Arabic and rejects other words', () => {
    const words = [['none', 'none'], ['Along', 'along'], ['across', 'across'], ['بالطول', 'along'], ['بالعرض', 'across'], ['Length', 'along'], ['width', 'across']];
    for (const [word, expected] of words) expect(one(['Grain'], [word]).rows[0].input.grain, word).toBe(expected);
    expect(one(['Grain'], ['diagonal']).errors).toEqual([{ row: 2, field: 'grain', code: 'UNKNOWN_VALUE', params: { value: 'diagonal' } }]);
  });
  it('reads the show face', () => {
    for (const [word, expected] of [['top', 'top'], ['Face up', 'top'], ['bottom', 'bottom'], ['both', 'both'], ['أعلى', 'top'], ['any', 'any']]) {
      expect(one(['Face'], [word]).rows[0].input.surface, word).toBe(expected);
    }
  });
  it('finds edge bands by name, id or product code', () => {
    const r = one(['Edge North', 'Edge South', 'Edge East', 'Edge West'], ['PVC white', 'mat-2', 'W-22', null]);
    expect(r.rows[0].input).toMatchObject({ edgeNorth: 'MAT-1', edgeSouth: 'MAT-2', edgeEast: 'MAT-1' });
    expect(r.rows[0].input).not.toHaveProperty('edgeWest');
  });
  it('treats no, dash, zero and empty as no edge band', () => {
    const r = one(['North', 'South', 'East', 'West'], ['no', '-', 0, 'لا']);
    expect(r.ok).toBe(true);
    for (const key of ['edgeNorth', 'edgeSouth', 'edgeEast', 'edgeWest']) expect(r.rows[0].input).not.toHaveProperty(key);
  });
  it('treats yes or x as the default edge band, and says so when there is none', () => {
    const r = one(['North', 'South'], ['x', 'yes']);
    expect(r.errors).toEqual([{ row: 2, field: 'edgeNorth', code: 'EDGE_DEFAULT_MISSING' }, { row: 2, field: 'edgeSouth', code: 'EDGE_DEFAULT_MISSING' }]);
    const ok = one(['North', 'South'], ['x', 'نعم'], { ...context, defaultBandId: 'MAT-2' });
    expect(ok.rows[0].input).toMatchObject({ edgeNorth: 'MAT-2', edgeSouth: 'MAT-2' });
  });
  it('refuses an unknown edge band', () => {
    expect(one(['North'], ['Walnut']).errors).toEqual([{ row: 2, field: 'edgeNorth', code: 'UNKNOWN_EDGE', params: { value: 'Walnut' } }]);
  });
  it('resolves a cut list by name and refuses an unknown one', () => {
    expect(one(['Cut list'], ['base']).rows[0].input.cutListId).toBe('CUT-1');
    expect(one(['Cut list'], ['Tall']).errors).toEqual([{ row: 2, field: 'cutListId', code: 'UNKNOWN_CUTLIST', params: { value: 'Tall' } }]);
  });
  it('keeps text fields trimmed and turns a numeric name into text', () => {
    const r = normalizeTable([H, [101, 1, 2, 3, 1, 'Birch 18']], context);
    expect(r.rows[0].input.name).toBe('101');
    expect(one(['Notes'], ['  hinge side  ']).rows[0].input.notes).toBe('hinge side');
  });
  it('reports every problem in the file, not only the first', () => {
    const r = normalizeTable([H, ['A', 'x', 2, 3, 1, 'Oak'], ['B', 1, 'y', 3, 1, 'Birch 18']], context);
    expect(r.errors.map((e) => `${e.row}:${e.field}:${e.code}`)).toEqual(['2:materialId:UNKNOWN_MATERIAL', '2:length:NUMBER', '3:width:NUMBER']);
    expect(r.rows).toEqual([]);
  });
});

describe('normalizeJson', () => {
  it('reads an array of objects, using the same names', () => {
    const r = normalizeJson(JSON.stringify([{ name: 'Side', length: 800, width: 500, thickness: 18, quantity: 2, material: 'Birch 18', grain: 'along' }]), context);
    expect(r.rows).toEqual([{ row: 1, input: { name: 'Side', length: 800, width: 500, thickness: 18, quantity: 2, materialId: 'PLY-1', grain: 'along' } }]);
  });
  it('treats a JSON item without a quantity key as one piece, but reports a null or empty quantity', () => {
    const base = { name: 'Side', length: 800, width: 500, thickness: 18, material: 'Birch 18' };
    const r = normalizeJson(JSON.stringify([{ ...base, quantity: 3 }, base]), context);
    expect(r.ok).toBe(true);
    expect(r.rows.map((row) => row.input.quantity)).toEqual([3, 1]);
    for (const empty of [null, '']) {
      const bad = normalizeJson(JSON.stringify([{ ...base, quantity: 3 }, { ...base, quantity: empty }]), context);
      expect(bad.ok, String(empty)).toBe(true); // reported later, with the row, by the part check
      expect(bad.rows[1].input).not.toHaveProperty('quantity');
    }
  });
  it('reads this app\'s own part records (materialId) and ignores their ids and project', () => {
    const r = normalizeJson(JSON.stringify({ parts: [{ id: 'KIT-001', projectId: 'PRJ-1', name: 'Side', length: 800, width: 500, thickness: 18, quantity: 2, materialId: 'PLY-1', notes: 'n' }] }), context);
    expect(r.ok).toBe(true);
    expect(r.rows[0].input).toEqual({ name: 'Side', length: 800, width: 500, thickness: 18, quantity: 2, materialId: 'PLY-1', notes: 'n' });
  });
  it('unites the keys of all objects, so a key that only some rows have still counts', () => {
    const r = normalizeJson(JSON.stringify([{ name: 'A', length: 1, width: 1, thickness: 1, material: 'Birch 18' }, { name: 'B', length: 1, width: 1, thickness: 1, material: 'Birch 18', color: 'Oak' }]), context);
    expect(r.rows.map((x) => x.input.color)).toEqual([undefined, 'Oak']);
  });
  it('rejects bad JSON, wrong shapes and empty lists', () => {
    expect(normalizeJson('{oops', context).errors[0].code).toBe('JSON_INVALID');
    expect(normalizeJson('"text"', context).errors[0].code).toBe('JSON_SHAPE');
    expect(normalizeJson('[1,2]', context).errors[0].code).toBe('JSON_SHAPE');
    expect(normalizeJson('{"parts": 5}', context).errors[0].code).toBe('JSON_SHAPE');
    expect(normalizeJson('[]', context).errors[0].code).toBe('EMPTY');
  });
});

/* ---------- real .xlsx files, through to saved parts ---------- */

async function sheetFrom(rows) {
  const data = rows.map((row, r) => row.map((value) => (value === null ? null : { value, ...(typeof value === 'number' ? { type: Number } : {}), ...(r === 0 ? { fontWeight: 'bold' } : {}) })));
  const buffer = await writeExcelFile(data).toBuffer();
  return readSheet(new Blob([buffer]));
}

describe('Excel files end to end', () => {
  it('reads a real .xlsx, with Arabic text and empty cells, into the same rows', async () => {
    const table = await sheetFrom([['الاسم', 'الطول', 'العرض', 'السمك', 'العدد', 'الخامة'], ['باب', 720, 396, 18, 2, 'Birch 18'], ['رف', 700.5, 300, 12, 3, 'MDF 12'], [null, null, null, null, null, null]]);
    const r = normalizeTable(table, context);
    expect(r.ok).toBe(true);
    expect(r.rows.map((x) => x.input)).toEqual([
      { name: 'باب', length: 720, width: 396, thickness: 18, quantity: 2, materialId: 'PLY-1' },
      { name: 'رف', length: 700.5, width: 300, thickness: 12, quantity: 3, materialId: 'PLY-2' },
    ]);
  });

  it('saves the rows of an .xlsx as numbered parts in one go', async () => {
    const db = await openDatabase({ name: 'xlsx-e2e', factory: new IDBFactory() });
    const project = (await saveRecord(db, projects, { name: 'Kitchen', status: 'planned', code: 'KIT' })).record;
    const ply = (await saveRecord(db, plywood, { name: 'Birch 18', thickness: 18, length: 2440, width: 1220 })).record;
    const band = (await saveRecord(db, materials, { name: 'PVC white', category: 'edge-banding', unit: 'm' })).record;
    const table = await sheetFrom([['Name', 'L', 'W', 'T', 'Qty', 'Material', 'North', 'West'], ['Side', 800, 500, 18, 2, 'Birch 18', 'PVC white', null], ['Shelf', 700, 300, 18, 3, ply.id, null, 'x']]);
    const parsed = normalizeTable(table, {
      materials: [{ id: ply.id, name: ply.name }], bands: [{ id: band.id, name: band.name }], cutLists: [], defaultBandId: band.id,
    });
    expect(parsed.ok).toBe(true);
    const saved = await createParts(db, parsed.rows.map((x) => x.input), { defaults: { projectId: project.id } });
    expect(saved).toEqual({ ok: true, created: 2 });
    const all = (await db.getAll('parts')).sort((a, b) => a.id.localeCompare(b.id));
    expect(all.map((p) => [p.id, p.name, p.quantity, p.edgeNorth, p.edgeWest])).toEqual([['KIT-001', 'Side', 2, band.id, undefined], ['KIT-002', 'Shelf', 3, undefined, band.id]]);
    db.close();
  });

  it('reports a bad row of an .xlsx with the sheet row number, and saves nothing', async () => {
    const db = await openDatabase({ name: 'xlsx-bad', factory: new IDBFactory() });
    const project = (await saveRecord(db, projects, { name: 'Kitchen', status: 'planned', code: 'KIT' })).record;
    const ply = (await saveRecord(db, plywood, { name: 'Birch 18', thickness: 18, length: 2440, width: 1220 })).record;
    const table = await sheetFrom([['Name', 'Length', 'Width', 'Thickness', 'Qty', 'Material'], ['Good', 800, 500, 18, 2, 'Birch 18'], ['Bad', -5, 300, 18, 1, 'Birch 18']]);
    const parsed = normalizeTable(table, { materials: [{ id: ply.id, name: ply.name }], bands: [] });
    const saved = await createParts(db, parsed.rows.map((x) => x.input), { defaults: { projectId: project.id } });
    expect(saved.ok).toBe(false);
    // createParts counts rows from 1 in the order given; the page maps them back to sheet rows through `rows[n-1].row`
    expect(saved.errors).toEqual([expect.objectContaining({ row: 2, field: 'length', code: 'GREATER_THAN' })]);
    expect(parsed.rows[saved.errors[0].row - 1].row).toBe(3);
    expect(await db.count('parts')).toBe(0);
    db.close();
  });
});
