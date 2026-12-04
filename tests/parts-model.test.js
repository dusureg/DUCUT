import { describe, it, expect } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { openDatabase } from '../src/database/db.js';
import { defineEntity, EntityDefinitionError } from '../src/core/entity.js';
import { ENTITY_LIST, projects, materials, plywood, cutLists, parts, EDGE_KEYS } from '../src/data/entities.js';
import { saveRecord, bulkUpdate, importCsv, exportCsv, deleteRecord } from '../src/services/records.js';

const open = (name) => openDatabase({ name, factory: new IDBFactory() });
const codes = (result) => result.errors.map((e) => `${e.field}:${e.code}`).sort();
// Status is a required field. The form pre-fills a default, but a direct save must say it.
const proj = (name, extra = {}) => ({ name, status: 'planned', ...extra });
const mkList = (name, projectId, extra = {}) => ({ name, projectId, status: 'draft', ...extra });

/** A database with two projects, one sheet material, one edge band, and one non-edge material. */
async function seed(name) {
  const db = await open(name);
  const a = (await saveRecord(db, projects, proj('Kitchen', { code: 'KIT' }))).record;
  const b = (await saveRecord(db, projects, proj('Wardrobe', { code: 'WRD' }))).record;
  const mdf = (await saveRecord(db, plywood, { name: 'Birch 18', thickness: '18', length: '2440', width: '1220' })).record;
  const band = (await saveRecord(db, materials, { name: 'PVC white 22x1', category: 'edge-banding', unit: 'm', unitPrice: '4.5', currency: 'EGP', productCode: 'W-22', bandMaterial: 'pvc', color: 'White', bandThickness: '1' })).record;
  const glue = (await saveRecord(db, materials, { name: 'Wood glue', category: 'adhesive', unit: 'kg' })).record;
  return { db, a, b, mdf, band, glue };
}

const part = (ctx, extra = {}) => ({ name: 'Door', projectId: ctx.a.id, materialId: ctx.mdf.id, length: '720', width: '396', thickness: '18', quantity: '2', ...extra });

describe('entity definition: rules and bulkFields', () => {
  const base = { id: 'x', store: 'suppliers', fields: [{ key: 'name', type: 'text', label: 'l' }, { key: 'note', type: 'textarea', label: 'l' }] };

  it('accepts rules that are functions', () => {
    expect(() => defineEntity({ ...base, rules: [() => []] })).not.toThrow();
  });
  it('rejects rules that are not functions', () => {
    expect(() => defineEntity({ ...base, rules: ['no'] })).toThrow(EntityDefinitionError);
    expect(() => defineEntity({ ...base, rules: () => [] })).toThrow(EntityDefinitionError);
  });
  it('rejects bulk fields that are unknown, long text, lists, or unique', () => {
    expect(() => defineEntity({ ...base, bulkFields: ['nope'] })).toThrow(/bulk field/);
    expect(() => defineEntity({ ...base, bulkFields: ['note'] })).toThrow(/bulk field/);
    expect(() => defineEntity({ ...base, unique: ['name'], bulkFields: ['name'] })).toThrow(/unique/);
  });
  it('defaults to no rules and no bulk fields', () => {
    const e = defineEntity(base);
    expect(e.rules).toEqual([]);
    expect(e.bulkFields).toEqual([]);
  });
});

describe('registry additions', () => {
  it('registers parts and cut lists with their own id prefixes', () => {
    expect(ENTITY_LIST.map((e) => e.idPrefix)).toContain('CUT');
    expect(ENTITY_LIST.map((e) => e.idPrefix)).toContain('PRT');
    expect(new Set(ENTITY_LIST.map((e) => e.idPrefix)).size).toBe(ENTITY_LIST.length);
  });
  it('lists the four edges in north, south, east, west order', () => {
    expect(EDGE_KEYS).toEqual(['edgeNorth', 'edgeSouth', 'edgeEast', 'edgeWest']);
  });
  it('lets a part point at plywood, panels, layered materials or timber, and nothing else', () => {
    const field = parts.fields.find((f) => f.key === 'materialId');
    expect([...field.to].sort()).toEqual(['industrialPanels', 'layeredMaterials', 'plywood', 'timberSpecies']);
  });
});

describe('project code', () => {
  it('accepts capital letters and digits, 2 to 10 long', async () => {
    const db = await open('code-ok');
    for (const [i, code] of ['AB', 'KIT2', 'ABCDEFGHIJ'].entries()) {
      expect((await saveRecord(db, projects, proj(`P${i}`, { code }))).ok).toBe(true);
    }
    db.close();
  });
  it('rejects lowercase, short, long and punctuation', async () => {
    const db = await open('code-bad');
    for (const [code, expected] of [['kit', 'PATTERN'], ['A', 'PATTERN'], ['ABCDEFGHIJK', 'TOO_LONG'], ['KI-T', 'PATTERN'], ['KI T', 'PATTERN']]) {
      const r = await saveRecord(db, projects, proj('P', { code }));
      expect(r.ok, code).toBe(false);
      expect(codes(r), code).toEqual([`code:${expected}`]);
    }
    db.close();
  });
  it('is optional but unique ignoring case', async () => {
    const ctx = await seed('code-unique');
    expect((await saveRecord(ctx.db, projects, proj('No code'))).ok).toBe(true);
    expect((await saveRecord(ctx.db, projects, proj('No code 2'))).ok).toBe(true);
    const clash = await saveRecord(ctx.db, projects, proj('Other', { code: 'KIT' }));
    expect(codes(clash)).toEqual(['code:DUPLICATE']);
    ctx.db.close();
  });
});

describe('cut lists', () => {
  it('has a name that is unique inside a project but not across projects', async () => {
    const ctx = await seed('cl-unique');
    expect((await saveRecord(ctx.db, cutLists, mkList('Base cabinets', ctx.a.id))).ok).toBe(true);
    expect(codes(await saveRecord(ctx.db, cutLists, mkList(' base CABINETS ', ctx.a.id)))).toEqual(['name:DUPLICATE']);
    expect((await saveRecord(ctx.db, cutLists, mkList('Base cabinets', ctx.b.id))).ok).toBe(true);
    ctx.db.close();
  });
  it('can be renamed to itself but not to a sibling', async () => {
    const ctx = await seed('cl-rename');
    const one = (await saveRecord(ctx.db, cutLists, mkList('One', ctx.a.id))).record;
    await saveRecord(ctx.db, cutLists, mkList('Two', ctx.a.id));
    expect((await saveRecord(ctx.db, cutLists, mkList('One', ctx.a.id, { status: 'approved' }), { id: one.id })).ok).toBe(true);
    expect(codes(await saveRecord(ctx.db, cutLists, mkList('Two', ctx.a.id), { id: one.id }))).toEqual(['name:DUPLICATE']);
    ctx.db.close();
  });
  it('needs an existing project', async () => {
    const ctx = await seed('cl-project');
    expect(codes(await saveRecord(ctx.db, cutLists, mkList('X', 'PRJ-missing')))).toEqual(['projectId:REF']);
    ctx.db.close();
  });
});

describe('parts: rules', () => {
  it('saves a part and stores numbers as numbers', async () => {
    const ctx = await seed('p-ok');
    const result = await saveRecord(ctx.db, parts, part(ctx, { notes: 'Left hinge' }));
    expect(result.ok).toBe(true);
    expect(result.record).toMatchObject({ name: 'Door', length: 720, width: 396, thickness: 18, quantity: 2, notes: 'Left hinge' });
    ctx.db.close();
  });
  it('leaves optional fields absent when they are not given (defaults are filled by the form, not the service)', async () => {
    const ctx = await seed('p-absent');
    const { record } = await saveRecord(ctx.db, parts, part(ctx));
    for (const key of ['grain', 'surface', 'color', 'cutListId', 'cuttingAllowance', 'machiningAllowance', ...EDGE_KEYS]) expect(record, key).not.toHaveProperty(key);
    ctx.db.close();
  });
  it('has form defaults of no grain direction, any face and no allowances', () => {
    const byKey = Object.fromEntries(parts.fields.map((f) => [f.key, f]));
    expect(byKey.grain.default).toBe('none');
    expect(byKey.surface.default).toBe('any');
    expect(byKey.cuttingAllowance.default).toBe('0');
    expect(byKey.machiningAllowance.default).toBe('0');
    expect(byKey.quantity.default).toBe('1');
  });
  it('requires name, project, material, size and quantity', async () => {
    const ctx = await seed('p-required');
    const result = await saveRecord(ctx.db, parts, {});
    expect(codes(result)).toEqual(['length:REQUIRED', 'materialId:REQUIRED', 'name:REQUIRED', 'projectId:REQUIRED', 'quantity:REQUIRED', 'thickness:REQUIRED', 'width:REQUIRED']);
    ctx.db.close();
  });
  it('rejects zero or negative size, fractional or zero quantity', async () => {
    const ctx = await seed('p-numbers');
    expect(codes(await saveRecord(ctx.db, parts, part(ctx, { length: '0' })))).toEqual(['length:GREATER_THAN']);
    expect(codes(await saveRecord(ctx.db, parts, part(ctx, { width: '-5' })))).toEqual(['width:GREATER_THAN']);
    expect(codes(await saveRecord(ctx.db, parts, part(ctx, { quantity: '1.5' })))).toEqual(['quantity:INTEGER']);
    expect(codes(await saveRecord(ctx.db, parts, part(ctx, { quantity: '0' })))).toEqual(['quantity:MIN']);
    expect(codes(await saveRecord(ctx.db, parts, part(ctx, { quantity: '10001' })))).toEqual(['quantity:MAX']);
    ctx.db.close();
  });
  it('accepts Arabic-Indic digits in sizes', async () => {
    const ctx = await seed('p-arabic');
    const result = await saveRecord(ctx.db, parts, part(ctx, { length: '٧٢٠', width: '٣٩٦٫٥' }));
    expect(result.record).toMatchObject({ length: 720, width: 396.5 });
    ctx.db.close();
  });
  it('accepts an edge product of the category edge banding on any side', async () => {
    const ctx = await seed('p-edge-ok');
    const input = part(ctx, Object.fromEntries(EDGE_KEYS.map((k) => [k, ctx.band.id])));
    const result = await saveRecord(ctx.db, parts, input);
    expect(result.ok).toBe(true);
    for (const key of EDGE_KEYS) expect(result.record[key]).toBe(ctx.band.id);
    ctx.db.close();
  });
  it('rejects an edge that is a material of another category', async () => {
    const ctx = await seed('p-edge-bad');
    const result = await saveRecord(ctx.db, parts, part(ctx, { edgeNorth: ctx.glue.id, edgeWest: ctx.band.id }));
    expect(codes(result)).toEqual(['edgeNorth:EDGE_CATEGORY']);
    ctx.db.close();
  });
  it('rejects an edge that does not exist', async () => {
    const ctx = await seed('p-edge-missing');
    expect(codes(await saveRecord(ctx.db, parts, part(ctx, { edgeSouth: 'MAT-nope' })))).toEqual(['edgeSouth:REF']);
    ctx.db.close();
  });
  it('rejects a cut list from another project', async () => {
    const ctx = await seed('p-cutlist');
    const cl = (await saveRecord(ctx.db, cutLists, mkList('Wardrobe doors', ctx.b.id))).record;
    expect(codes(await saveRecord(ctx.db, parts, part(ctx, { cutListId: cl.id })))).toEqual(['cutListId:CUTLIST_PROJECT']);
    expect((await saveRecord(ctx.db, parts, part(ctx, { projectId: ctx.b.id, cutListId: cl.id }))).ok).toBe(true);
    ctx.db.close();
  });
  it('rejects a material that is not a sheet or timber record', async () => {
    const ctx = await seed('p-material');
    expect(codes(await saveRecord(ctx.db, parts, part(ctx, { materialId: ctx.glue.id })))).toEqual(['materialId:REF']);
    ctx.db.close();
  });
});

describe('parts: delete protection', () => {
  it('refuses to delete a cut list, project, material or edge band that a part uses', async () => {
    const ctx = await seed('p-delete');
    const list = (await saveRecord(ctx.db, cutLists, mkList('L', ctx.a.id))).record;
    await saveRecord(ctx.db, parts, part(ctx, { cutListId: list.id, edgeNorth: ctx.band.id }));
    for (const [entity, id] of [[cutLists, list.id], [projects, ctx.a.id], [plywood, ctx.mdf.id], [materials, ctx.band.id]]) {
      const result = await deleteRecord(ctx.db, entity, id, ENTITY_LIST);
      expect(result.ok, entity.id).toBe(false);
      expect(result.code).toBe('REFERENCED');
      expect(result.referrers.map((r) => r.entityId)).toContain('parts');
    }
    // unused ones can go
    expect((await deleteRecord(ctx.db, materials, ctx.glue.id, ENTITY_LIST)).ok).toBe(true);
    ctx.db.close();
  });
});

describe('bulkUpdate', () => {
  async function three(name) {
    const ctx = await seed(name);
    const ids = [];
    for (const n of ['A', 'B', 'C']) ids.push((await saveRecord(ctx.db, parts, part(ctx, { name: `Part ${n}` }), { now: new Date('2026-12-01T00:00:00Z') })).record.id);
    return { ...ctx, ids };
  }

  it('changes the chosen fields on every selected record and nothing else', async () => {
    const ctx = await three('bulk-ok');
    const result = await bulkUpdate(ctx.db, parts, ctx.ids.slice(0, 2), { grain: 'along', edgeNorth: ctx.band.id, color: 'Oak' }, { now: new Date('2026-12-04T10:00:00Z') });
    expect(result).toEqual({ ok: true, updated: 2 });
    const [a, b, c] = await Promise.all(ctx.ids.map((id) => ctx.db.get('parts', id)));
    for (const r of [a, b]) expect(r).toMatchObject({ grain: 'along', edgeNorth: ctx.band.id, color: 'Oak', updatedAt: '2026-12-04T10:00:00.000Z', createdAt: '2026-12-01T00:00:00.000Z' });
    expect(c.grain).toBeUndefined();
    expect(c.updatedAt).toBe('2026-12-01T00:00:00.000Z');
    expect(a.name).toBe('Part A'); // untouched fields survive
    ctx.db.close();
  });
  it('writes nothing when any record fails (all or nothing)', async () => {
    const ctx = await three('bulk-atomic');
    const otherProjectPart = (await saveRecord(ctx.db, parts, part(ctx, { name: 'W', projectId: ctx.b.id }))).record;
    const list = (await saveRecord(ctx.db, cutLists, mkList('K list', ctx.a.id))).record;
    const result = await bulkUpdate(ctx.db, parts, [...ctx.ids, otherProjectPart.id], { cutListId: list.id });
    expect(result.ok).toBe(false);
    expect(result.errors).toEqual([{ id: otherProjectPart.id, field: 'cutListId', code: 'CUTLIST_PROJECT' }]);
    for (const id of ctx.ids) expect((await ctx.db.get('parts', id)).cutListId).toBeUndefined();
    ctx.db.close();
  });
  it('checks values the same way the form does', async () => {
    const ctx = await three('bulk-values');
    expect((await bulkUpdate(ctx.db, parts, ctx.ids, { thickness: '-1' })).errors.map((e) => e.code)).toEqual(['GREATER_THAN', 'GREATER_THAN', 'GREATER_THAN']);
    expect((await bulkUpdate(ctx.db, parts, ctx.ids, { edgeEast: ctx.glue.id })).errors[0].code).toBe('EDGE_CATEGORY');
    ctx.db.close();
  });
  it('refuses empty patches, empty selections, unknown ids and fields that are not bulk fields', async () => {
    const ctx = await three('bulk-guards');
    expect((await bulkUpdate(ctx.db, parts, ctx.ids, {})).errors[0].code).toBe('EMPTY_PATCH');
    expect((await bulkUpdate(ctx.db, parts, [], { grain: 'along' })).errors[0].code).toBe('NOTHING_SELECTED');
    expect((await bulkUpdate(ctx.db, parts, ['PRT-nope'], { grain: 'along' })).errors).toEqual([{ id: 'PRT-nope', field: '', code: 'NOT_FOUND' }]);
    expect((await bulkUpdate(ctx.db, parts, ctx.ids, { name: 'Same' })).errors[0]).toEqual({ id: '', field: 'name', code: 'NOT_BULK' });
    expect((await bulkUpdate(ctx.db, parts, ctx.ids, { projectId: ctx.b.id })).errors[0].code).toBe('NOT_BULK');
    ctx.db.close();
  });
  it('counts a repeated id once', async () => {
    const ctx = await three('bulk-dupe-ids');
    expect(await bulkUpdate(ctx.db, parts, [ctx.ids[0], ctx.ids[0]], { color: 'Red' })).toEqual({ ok: true, updated: 1 });
    ctx.db.close();
  });
  it('can clear an optional field', async () => {
    const ctx = await three('bulk-clear');
    await bulkUpdate(ctx.db, parts, ctx.ids, { color: 'Red' });
    await bulkUpdate(ctx.db, parts, ctx.ids, { color: '' });
    for (const id of ctx.ids) expect((await ctx.db.get('parts', id)).color).toBeUndefined();
    ctx.db.close();
  });
});

describe('parts CSV with rules', () => {
  it('round-trips parts including edge references', async () => {
    const ctx = await seed('csv-roundtrip');
    await saveRecord(ctx.db, parts, part(ctx, { edgeNorth: ctx.band.id, grain: 'along', notes: 'a, "b"' }));
    const csv = exportCsv(parts, await ctx.db.getAll('parts'));
    const other = await seed('csv-roundtrip-2');
    // ids differ between databases, so rewrite the references in the text
    const rewritten = csv.replaceAll(ctx.a.id, other.a.id).replaceAll(ctx.mdf.id, other.mdf.id).replaceAll(ctx.band.id, other.band.id);
    const result = await importCsv(other.db, parts, rewritten);
    expect(result).toEqual({ ok: true, created: 1, updated: 0 });
    const [saved] = await other.db.getAll('parts');
    expect(saved).toMatchObject({ edgeNorth: other.band.id, grain: 'along', notes: 'a, "b"' });
    ctx.db.close();
    other.db.close();
  });
  it('reports a rule failure with its line number and writes nothing', async () => {
    const ctx = await seed('csv-rule');
    const header = 'name,projectId,materialId,length,width,thickness,quantity,edgeNorth';
    const text = [header, `Good,${ctx.a.id},${ctx.mdf.id},700,300,18,1,${ctx.band.id}`, `Bad,${ctx.a.id},${ctx.mdf.id},700,300,18,1,${ctx.glue.id}`].join('\n');
    const result = await importCsv(ctx.db, parts, text);
    expect(result.ok).toBe(false);
    expect(result.errors).toEqual([{ line: 3, field: 'edgeNorth', code: 'EDGE_CATEGORY' }]);
    expect(await ctx.db.count('parts')).toBe(0);
    ctx.db.close();
  });
  it('checks cut list names against the file as a whole', async () => {
    const ctx = await seed('csv-cutlist-names');
    const text = ['name,projectId,status', `Same,${ctx.a.id},draft`, `same,${ctx.a.id},draft`, `Same,${ctx.b.id},draft`].join('\n');
    const result = await importCsv(ctx.db, cutLists, text);
    expect(result.ok).toBe(false);
    expect(result.errors).toEqual([{ line: 2, field: 'name', code: 'DUPLICATE' }, { line: 3, field: 'name', code: 'DUPLICATE' }]);
    ctx.db.close();
  });
});
