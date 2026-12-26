import { describe, it, expect } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { openDatabase, DatabaseError } from '../src/database/db.js';
import { projects, materials, plywood, parts, layeredMaterials, timberSpecies } from '../src/data/entities.js';
import { saveRecord, deleteRecord, exportCsv } from '../src/services/records.js';
import { ENTITY_LIST } from '../src/data/entities.js';
import { savePart, importParts, createParts, mergeParts, numberOf, formatPartCode, loadMaterialLookup, loadProduction } from '../src/services/parts.js';
import { setCuttingHandoff, takeCuttingHandoff } from '../src/services/handoff.js';
import { jobToDraft, draftToInput, defaultDraft } from '../src/engines/job.js';
import { partsToCuttingJobs } from '../src/engines/parts.js';

const open = (name) => openDatabase({ name, factory: new IDBFactory() });
const proj = (name, extra = {}) => ({ name, status: 'planned', ...extra });
const NOW = new Date('2026-12-05T08:00:00Z');

async function seed(name) {
  const db = await open(name);
  const a = (await saveRecord(db, projects, proj('Kitchen', { code: 'KIT' }))).record;
  const b = (await saveRecord(db, projects, proj('Wardrobe', { code: 'WRD' }))).record;
  const nocode = (await saveRecord(db, projects, proj('No code'))).record;
  const mdf = (await saveRecord(db, plywood, { name: 'Birch 18', thickness: '18', length: '2440', width: '1220' })).record;
  const band = (await saveRecord(db, materials, { name: 'PVC white', category: 'edge-banding', unit: 'm', unitPrice: '4.5', currency: 'EGP' })).record;
  return { db, a, b, nocode, mdf, band };
}
const input = (ctx, extra = {}) => ({ name: 'Door', projectId: ctx.a.id, materialId: ctx.mdf.id, length: '720', width: '396', thickness: '18', quantity: '2', ...extra });
const ids = async (db) => (await db.getAll('parts')).map((p) => p.id).sort();

describe('part codes', () => {
  it('formats and reads codes', () => {
    expect(formatPartCode('KIT', 7)).toBe('KIT-007');
    expect(formatPartCode('KIT', 1234)).toBe('KIT-1234');
    expect(numberOf('KIT', 'KIT-007')).toBe(7);
    expect(numberOf('KIT', 'KIT-1234')).toBe(1234);
    for (const other of ['KIT-', 'KIT-ab', 'WRD-007', 'KIT-007-01', 'xKIT-007', undefined, null]) expect(numberOf('KIT', other), String(other)).toBeNull();
  });
  it('treats regex characters in a code as plain text', () => {
    expect(numberOf('A.B', 'A.B-001')).toBe(1);
    expect(numberOf('A.B', 'AxB-001')).toBeNull();
  });

  it('numbers new parts one after another from 001 within each project', async () => {
    const ctx = await seed('num-seq');
    for (let i = 0; i < 3; i += 1) expect((await savePart(ctx.db, input(ctx), { now: NOW })).ok).toBe(true);
    expect((await savePart(ctx.db, input(ctx, { projectId: ctx.b.id }), { now: NOW })).record.id).toBe('WRD-001');
    expect((await savePart(ctx.db, input(ctx), { now: NOW })).record.id).toBe('KIT-004');
    expect(await ids(ctx.db)).toEqual(['KIT-001', 'KIT-002', 'KIT-003', 'KIT-004', 'WRD-001']);
    ctx.db.close();
  });
  it('never issues a code again, even after the highest part was deleted', async () => {
    const ctx = await seed('num-never-reuse');
    for (let i = 0; i < 3; i += 1) await savePart(ctx.db, input(ctx), { now: NOW });
    expect((await deleteRecord(ctx.db, parts, 'KIT-003', ENTITY_LIST)).ok).toBe(true);
    const next = await savePart(ctx.db, input(ctx), { now: NOW });
    expect(next.record.id).toBe('KIT-004');
    expect((await ctx.db.get('projects', ctx.a.id)).lastPartCode).toBe('KIT-004');
    ctx.db.close();
  });
  it('fills no gaps left by deleted lower numbers', async () => {
    const ctx = await seed('num-gaps');
    for (let i = 0; i < 3; i += 1) await savePart(ctx.db, input(ctx), { now: NOW });
    await deleteRecord(ctx.db, parts, 'KIT-001', ENTITY_LIST);
    expect((await savePart(ctx.db, input(ctx), { now: NOW })).record.id).toBe('KIT-004');
    ctx.db.close();
  });
  it('keeps a part code when the part is edited', async () => {
    const ctx = await seed('num-edit');
    const { record } = await savePart(ctx.db, input(ctx), { now: NOW });
    const edited = await savePart(ctx.db, input(ctx, { quantity: '5' }), { id: record.id, now: new Date('2026-12-06T00:00:00Z') });
    expect(edited.ok).toBe(true);
    expect(edited.record).toMatchObject({ id: 'KIT-001', quantity: 5, createdAt: NOW.toISOString() });
    expect(await ids(ctx.db)).toEqual(['KIT-001']);
    ctx.db.close();
  });
  it('does not use up a number when the save fails', async () => {
    const ctx = await seed('num-failed');
    expect((await savePart(ctx.db, input(ctx, { length: '-1' }), { now: NOW })).ok).toBe(false);
    expect((await savePart(ctx.db, input(ctx), { now: NOW })).record.id).toBe('KIT-001');
    ctx.db.close();
  });
  it('refuses to number parts of a project without a code, and says which field', async () => {
    const ctx = await seed('num-nocode');
    const result = await savePart(ctx.db, input(ctx, { projectId: ctx.nocode.id }), { now: NOW });
    expect(result).toMatchObject({ ok: false, errors: [{ field: 'projectId', code: 'PROJECT_NO_CODE' }] });
    expect(await ctx.db.count('parts')).toBe(0);
    ctx.db.close();
  });
  it('continues after the highest existing number, also for codes that came from an import', async () => {
    const ctx = await seed('num-existing');
    await ctx.db.put('parts', { id: 'KIT-040', ...input(ctx), length: 700, width: 300, thickness: 18, quantity: 1, createdAt: 'x', updatedAt: 'x' });
    expect((await savePart(ctx.db, input(ctx), { now: NOW })).record.id).toBe('KIT-041');
    ctx.db.close();
  });
  it('grows past three digits', async () => {
    const ctx = await seed('num-wide');
    await ctx.db.put('parts', { id: 'KIT-999', ...input(ctx), length: 700, width: 300, thickness: 18, quantity: 1, createdAt: 'x', updatedAt: 'x' });
    expect((await savePart(ctx.db, input(ctx), { now: NOW })).record.id).toBe('KIT-1000');
    ctx.db.close();
  });
  it('starts again under a new project code and ignores the old counter', async () => {
    const ctx = await seed('num-recode');
    for (let i = 0; i < 2; i += 1) await savePart(ctx.db, input(ctx), { now: NOW });
    await saveRecord(ctx.db, projects, proj('Kitchen', { code: 'KTC' }), { id: ctx.a.id });
    expect((await savePart(ctx.db, input(ctx), { now: NOW })).record.id).toBe('KTC-001');
    expect(await ids(ctx.db)).toEqual(['KIT-001', 'KIT-002', 'KTC-001']);
    ctx.db.close();
  });
});

describe('internal fields', () => {
  it('survive editing the project in the form (which does not send them)', async () => {
    const ctx = await seed('internal-edit');
    await savePart(ctx.db, input(ctx), { now: NOW });
    const edited = await saveRecord(ctx.db, projects, proj('Kitchen renamed', { code: 'KIT' }), { id: ctx.a.id });
    expect(edited.ok).toBe(true);
    expect(edited.record).toMatchObject({ name: 'Kitchen renamed', lastPartCode: 'KIT-001' });
    ctx.db.close();
  });
  it('survive a project CSV import that has no such column', async () => {
    const ctx = await seed('internal-csv');
    await savePart(ctx.db, input(ctx), { now: NOW });
    const { importCsv } = await import('../src/services/records.js');
    const result = await importCsv(ctx.db, projects, `id,name,status,code\n${ctx.a.id},Kitchen CSV,active,KIT`);
    expect(result.ok).toBe(true);
    expect(await ctx.db.get('projects', ctx.a.id)).toMatchObject({ name: 'Kitchen CSV', lastPartCode: 'KIT-001' });
    ctx.db.close();
  });
  it('are not offered as form fields but are written to a CSV export', async () => {
    expect(projects.fields.find((f) => f.key === 'lastPartCode').internal).toBe(true);
    const ctx = await seed('internal-export');
    await savePart(ctx.db, input(ctx), { now: NOW });
    expect(exportCsv(projects, await ctx.db.getAll('projects')).split('\n')[0]).toContain('lastPartCode');
    ctx.db.close();
  });
  it('only goes forward', async () => {
    const ctx = await seed('internal-forward');
    for (let i = 0; i < 3; i += 1) await savePart(ctx.db, input(ctx), { now: NOW });
    expect((await ctx.db.get('projects', ctx.a.id)).lastPartCode).toBe('KIT-003');
    ctx.db.close();
  });
});

describe('importParts (CSV)', () => {
  it('numbers rows without an id in file order, per project', async () => {
    const ctx = await seed('imp-ok');
    const csv = ['name,projectId,materialId,length,width,thickness,quantity', `Side,${ctx.a.id},${ctx.mdf.id},800,500,18,2`, `Shelf,${ctx.a.id},${ctx.mdf.id},700,300,18,3`, `Door,${ctx.b.id},${ctx.mdf.id},2000,500,18,1`].join('\n');
    expect(await importParts(ctx.db, csv, { now: NOW })).toEqual({ ok: true, created: 3, updated: 0 });
    const all = Object.fromEntries((await ctx.db.getAll('parts')).map((p) => [p.id, p.name]));
    expect(all).toEqual({ 'KIT-001': 'Side', 'KIT-002': 'Shelf', 'WRD-001': 'Door' });
    expect((await ctx.db.get('projects', ctx.a.id)).lastPartCode).toBe('KIT-002');
    ctx.db.close();
  });
  it('keeps ids that are given and continues after them', async () => {
    const ctx = await seed('imp-ids');
    const csv = ['id,name,projectId,materialId,length,width,thickness,quantity', `KIT-010,Side,${ctx.a.id},${ctx.mdf.id},800,500,18,2`, `,Shelf,${ctx.a.id},${ctx.mdf.id},700,300,18,3`].join('\n');
    expect((await importParts(ctx.db, csv, { now: NOW })).ok).toBe(true);
    expect(await ids(ctx.db)).toEqual(['KIT-010', 'KIT-011']);
    ctx.db.close();
  });
  it('does not hand a generated code to a row that names the same code later in the file', async () => {
    const ctx = await seed('imp-reserved');
    const csv = ['id,name,projectId,materialId,length,width,thickness,quantity', `,First,${ctx.a.id},${ctx.mdf.id},800,500,18,1`, `KIT-001,Named,${ctx.a.id},${ctx.mdf.id},700,300,18,1`].join('\n');
    const result = await importParts(ctx.db, csv, { now: NOW });
    expect(result.ok).toBe(true);
    const byName = Object.fromEntries((await ctx.db.getAll('parts')).map((p) => [p.name, p.id]));
    expect(byName).toEqual({ Named: 'KIT-001', First: 'KIT-002' });
    ctx.db.close();
  });
  it('writes nothing and uses no numbers when one row is bad or a project has no code', async () => {
    const ctx = await seed('imp-bad');
    const csv = ['name,projectId,materialId,length,width,thickness,quantity', `Good,${ctx.a.id},${ctx.mdf.id},800,500,18,2`, `Bad,${ctx.nocode.id},${ctx.mdf.id},700,300,18,3`, `Worse,${ctx.a.id},${ctx.mdf.id},0,300,18,3`].join('\n');
    const result = await importParts(ctx.db, csv, { now: NOW });
    expect(result.ok).toBe(false);
    expect(result.errors).toEqual(expect.arrayContaining([{ line: 3, field: 'projectId', code: 'PROJECT_NO_CODE' }, expect.objectContaining({ line: 4, field: 'length', code: 'GREATER_THAN' })]));
    expect(await ctx.db.count('parts')).toBe(0);
    expect((await ctx.db.get('projects', ctx.a.id)).lastPartCode).toBeUndefined();
    ctx.db.close();
  });
});

describe('importParts scoped to one project', () => {
  it('needs no projectId column and puts every row into the project', async () => {
    const ctx = await seed('scope-fill');
    const csv = `name,length,width,thickness,quantity,materialId\nA,100,50,18,1,${ctx.mdf.id}\nB,200,50,18,2,${ctx.mdf.id}\n`;
    expect(await importParts(ctx.db, csv, { now: NOW, projectId: ctx.b.id })).toEqual({ ok: true, created: 2, updated: 0 });
    expect(await ids(ctx.db)).toEqual(['WRD-001', 'WRD-002']);
    expect((await ctx.db.get('parts', 'WRD-001')).projectId).toBe(ctx.b.id);
    ctx.db.close();
  });
  it('still requires the projectId column when there is no scope', async () => {
    const ctx = await seed('scope-none');
    const csv = `name,length,width,thickness,quantity,materialId\nA,100,50,18,1,${ctx.mdf.id}\n`;
    const result = await importParts(ctx.db, csv, { now: NOW });
    expect(result).toEqual({ ok: false, errors: [{ line: 1, field: 'projectId', code: 'MISSING_COLUMN' }] });
    expect(await ids(ctx.db)).toEqual([]);
    ctx.db.close();
  });
  it('accepts rows that name the same project, and a blank cell means the project', async () => {
    const ctx = await seed('scope-same');
    const csv = `projectId,name,length,width,thickness,quantity,materialId\n${ctx.a.id},A,100,50,18,1,${ctx.mdf.id}\n,B,100,50,18,1,${ctx.mdf.id}\n`;
    expect((await importParts(ctx.db, csv, { now: NOW, projectId: ctx.a.id })).created).toBe(2);
    expect(await ids(ctx.db)).toEqual(['KIT-001', 'KIT-002']);
    ctx.db.close();
  });
  it('refuses a row of another project and imports nothing', async () => {
    const ctx = await seed('scope-other');
    const csv = `projectId,name,length,width,thickness,quantity,materialId\n${ctx.a.id},A,100,50,18,1,${ctx.mdf.id}\n${ctx.b.id},B,100,50,18,1,${ctx.mdf.id}\n`;
    const result = await importParts(ctx.db, csv, { now: NOW, projectId: ctx.a.id });
    expect(result).toEqual({ ok: false, errors: [{ line: 3, field: 'projectId', code: 'SCOPE' }] });
    expect(await ids(ctx.db)).toEqual([]);
    ctx.db.close();
  });
  it('refuses a row that would replace a part of another project', async () => {
    const ctx = await seed('scope-replace');
    await savePart(ctx.db, input(ctx, { projectId: ctx.b.id }), { now: NOW }); // WRD-001
    const csv = `id,name,length,width,thickness,quantity,materialId\nWRD-001,Hijack,100,50,18,1,${ctx.mdf.id}\n`;
    const result = await importParts(ctx.db, csv, { now: NOW, projectId: ctx.a.id });
    expect(result).toEqual({ ok: false, errors: [{ line: 2, field: 'id', code: 'SCOPE' }] });
    expect((await ctx.db.get('parts', 'WRD-001')).name).toBe('Door');
    ctx.db.close();
  });
  it('still updates a part of the same project by id', async () => {
    const ctx = await seed('scope-update');
    await savePart(ctx.db, input(ctx), { now: NOW }); // KIT-001
    const csv = `id,name,length,width,thickness,quantity,materialId\nKIT-001,Renamed,720,396,18,2,${ctx.mdf.id}\n`;
    expect(await importParts(ctx.db, csv, { now: NOW, projectId: ctx.a.id })).toEqual({ ok: true, created: 0, updated: 1 });
    expect((await ctx.db.get('parts', 'KIT-001')).name).toBe('Renamed');
    ctx.db.close();
  });
  it('a list exported from the project can be imported back into it', async () => {
    const ctx = await seed('scope-roundtrip');
    await savePart(ctx.db, input(ctx, { name: 'One' }), { now: NOW });
    await savePart(ctx.db, input(ctx, { name: 'Two', quantity: '3' }), { now: NOW });
    const csv = exportCsv(parts, (await ctx.db.getAll('parts')).filter((p) => p.projectId === ctx.a.id));
    const result = await importParts(ctx.db, csv, { now: NOW, projectId: ctx.a.id });
    expect(result).toMatchObject({ ok: true, created: 0, updated: 2 });
    ctx.db.close();
  });
});

describe('createParts (rows from JSON or Excel)', () => {
  const row = (ctx, extra = {}) => ({ name: 'Side', materialId: ctx.mdf.id, length: 800, width: 500, thickness: 18, quantity: 2, ...extra });

  it('applies defaults, checks each row, and numbers in order', async () => {
    const ctx = await seed('cp-ok');
    const result = await createParts(ctx.db, [row(ctx), row(ctx, { name: 'Shelf', length: '700' })], { defaults: { projectId: ctx.a.id }, now: NOW });
    expect(result).toEqual({ ok: true, created: 2 });
    expect((await ctx.db.getAll('parts')).map((p) => [p.id, p.name, p.length]).sort()).toEqual([['KIT-001', 'Side', 800], ['KIT-002', 'Shelf', 700]]);
    expect((await ctx.db.get('projects', ctx.a.id)).lastPartCode).toBe('KIT-002');
    ctx.db.close();
  });
  it('reports every problem with its row number and writes nothing', async () => {
    const ctx = await seed('cp-bad');
    const result = await createParts(ctx.db, [row(ctx), row(ctx, { length: '' }), row(ctx, { materialId: 'PLY-nope' }), row(ctx, { edgeNorth: ctx.mdf.id })], { defaults: { projectId: ctx.a.id }, now: NOW });
    expect(result.ok).toBe(false);
    expect(result.errors).toEqual([{ row: 2, field: 'length', code: 'REQUIRED' }, { row: 3, field: 'materialId', code: 'REF' }, { row: 4, field: 'edgeNorth', code: 'REF' }]);
    expect(await ctx.db.count('parts')).toBe(0);
    ctx.db.close();
  });
  it('checks the cut list against the project', async () => {
    const ctx = await seed('cp-cutlist');
    const other = (await saveRecord(ctx.db, (await import('../src/data/entities.js')).cutLists, { name: 'W list', projectId: ctx.b.id, status: 'draft' })).record;
    const result = await createParts(ctx.db, [row(ctx, { cutListId: other.id })], { defaults: { projectId: ctx.a.id } });
    expect(result.errors).toEqual([{ row: 1, field: 'cutListId', code: 'CUTLIST_PROJECT' }]);
    ctx.db.close();
  });
  it('refuses a project without a code', async () => {
    const ctx = await seed('cp-nocode');
    const result = await createParts(ctx.db, [row(ctx)], { defaults: { projectId: ctx.nocode.id } });
    expect(result.errors).toEqual([{ row: 1, field: 'projectId', code: 'PROJECT_NO_CODE' }]);
    ctx.db.close();
  });
  it('accepts an empty list without writing', async () => {
    const ctx = await seed('cp-empty');
    expect(await createParts(ctx.db, [], { defaults: { projectId: ctx.a.id } })).toEqual({ ok: true, created: 0 });
    ctx.db.close();
  });
});

describe('mergeParts', () => {
  async function twins(name) {
    const ctx = await seed(name);
    const one = (await savePart(ctx.db, input(ctx, { quantity: '2' }), { now: NOW })).record;
    const two = (await savePart(ctx.db, input(ctx, { quantity: '3', notes: 'again' }), { now: NOW })).record;
    const three = (await savePart(ctx.db, input(ctx, { quantity: '1' }), { now: NOW })).record;
    return { ...ctx, one, two, three };
  }
  it('adds the quantities into the first part and removes the rest', async () => {
    const ctx = await twins('merge-ok');
    const result = await mergeParts(ctx.db, [ctx.three.id, ctx.one.id, ctx.two.id], { now: new Date('2026-12-06T00:00:00Z') });
    expect(result).toEqual({ ok: true, kept: 'KIT-001', removed: ['KIT-002', 'KIT-003'], quantity: 6 });
    expect(await ids(ctx.db)).toEqual(['KIT-001']);
    expect(await ctx.db.get('parts', 'KIT-001')).toMatchObject({ quantity: 6, updatedAt: '2026-12-06T00:00:00.000Z', createdAt: NOW.toISOString() });
    ctx.db.close();
  });
  it('does not reuse the removed codes', async () => {
    const ctx = await twins('merge-codes');
    await mergeParts(ctx.db, [ctx.one.id, ctx.two.id, ctx.three.id]);
    expect((await savePart(ctx.db, input(ctx, { name: 'Next' }), { now: NOW })).record.id).toBe('KIT-004');
    ctx.db.close();
  });
  it('refuses parts that are not duplicates of each other and changes nothing', async () => {
    const ctx = await twins('merge-not');
    const different = (await savePart(ctx.db, input(ctx, { length: '800' }), { now: NOW })).record;
    expect(await mergeParts(ctx.db, [ctx.one.id, different.id])).toEqual({ ok: false, code: 'NOT_DUPLICATES' });
    expect(await ids(ctx.db)).toHaveLength(4);
    ctx.db.close();
  });
  it('refuses fewer than two parts, unknown ids, and a total above the quantity limit', async () => {
    const ctx = await twins('merge-guards');
    expect(await mergeParts(ctx.db, [ctx.one.id])).toEqual({ ok: false, code: 'NEED_TWO' });
    expect(await mergeParts(ctx.db, [ctx.one.id, ctx.one.id])).toEqual({ ok: false, code: 'NEED_TWO' });
    expect(await mergeParts(ctx.db, [ctx.one.id, 'KIT-999'])).toEqual({ ok: false, code: 'NOT_FOUND' });
    await ctx.db.put('parts', { ...ctx.one, quantity: 9999 });
    await ctx.db.put('parts', { ...ctx.two, quantity: 2 });
    expect(await mergeParts(ctx.db, [ctx.one.id, ctx.two.id])).toEqual({ ok: false, code: 'QUANTITY_TOO_LARGE' });
    expect((await ctx.db.get('parts', ctx.two.id)).quantity).toBe(2);
    ctx.db.close();
  });
});

describe('Database.writeChanges', () => {
  it('puts and removes in one transaction', async () => {
    const db = await open('wc-ok');
    await db.writeStores({ suppliers: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] });
    expect(await db.writeChanges({ suppliers: { put: [{ id: 'a', n: 1 }], remove: ['b'] }, materials: { put: [{ id: 'm' }] } })).toEqual({ put: 2, removed: 1 });
    expect((await db.getAll('suppliers')).map((r) => r.id)).toEqual(['a', 'c']);
    expect(await db.get('suppliers', 'a')).toEqual({ id: 'a', n: 1 });
    expect(await db.count('materials')).toBe(1);
    db.close();
  });
  it('validates everything before writing anything', async () => {
    const db = await open('wc-validate');
    await db.writeStores({ suppliers: [{ id: 'a' }] });
    await expect(db.writeChanges({ suppliers: { put: [{ id: 'x' }], remove: [''] } })).rejects.toThrow(DatabaseError);
    await expect(db.writeChanges({ nope: { put: [] } })).rejects.toThrow(expect.objectContaining({ code: 'UNKNOWN_STORE' }));
    await expect(db.writeChanges({ suppliers: { put: 'x' } })).rejects.toThrow(expect.objectContaining({ code: 'INVALID_RECORD' }));
    await expect(db.writeChanges({ suppliers: { put: [{ nope: 1 }] } })).rejects.toThrow(expect.objectContaining({ code: 'INVALID_ID' }));
    expect((await db.getAll('suppliers')).map((r) => r.id)).toEqual(['a']);
    db.close();
  });
  it('accepts nothing to do', async () => {
    const db = await open('wc-empty');
    expect(await db.writeChanges({})).toEqual({ put: 0, removed: 0 });
    expect(await db.writeChanges({ suppliers: {} })).toEqual({ put: 0, removed: 0 });
    db.close();
  });
});

describe('material lookup and production loading', () => {
  it('describes sheets, layered stacks and timber', async () => {
    const ctx = await seed('lookup');
    const lay = (await saveRecord(ctx.db, layeredMaterials, { name: 'Stack', layers: [{ name: 'A', thickness: '4', density: '600', pricePerM2: '10', grain: 'along' }, { name: 'B', thickness: '6' }] })).record;
    const ts = (await saveRecord(ctx.db, timberSpecies, { commonName: 'Oak', type: 'hardwood', density: '700' })).record;
    const lookup = await loadMaterialLookup(ctx.db);
    expect(lookup(ctx.mdf.id)).toEqual({ name: 'Birch 18', kind: 'plywood', thickness: 18, sheet: { length: 2440, width: 1220 } });
    expect(lookup(lay.id)).toMatchObject({ name: 'Stack', kind: 'layered', thickness: 10, sheet: null });
    expect(lookup(ts.id)).toEqual({ name: 'Oak', kind: 'timber', thickness: null, sheet: null });
    expect(lookup('nope')).toBeNull();
    ctx.db.close();
  });
  it('loads projects sorted by name, the edge-band map, and a lookup', async () => {
    const ctx = await seed('load');
    const data = await loadProduction(ctx.db);
    expect(data.projects.map((p) => p.name)).toEqual(['Kitchen', 'No code', 'Wardrobe']);
    expect(data.bands.get(ctx.band.id).category).toBe('edge-banding');
    expect(data.lookup(ctx.mdf.id).name).toBe('Birch 18');
    ctx.db.close();
  });
});

describe('hand-off to the cutting sketch', () => {
  it('is taken once and then gone', () => {
    setCuttingHandoff({ rows: [] });
    expect(takeCuttingHandoff()).toEqual({ rows: [] });
    expect(takeCuttingHandoff()).toBeNull();
  });
  it('becomes a draft that the sketch accepts as input', async () => {
    const ctx = await seed('handoff');
    for (const extra of [{ name: 'Door', quantity: '4' }, { name: 'Side', length: '800', width: '500', grain: 'along' }]) await savePart(ctx.db, input(ctx, extra), { now: NOW });
    const data = await loadProduction(ctx.db);
    const [job] = partsToCuttingJobs(data.parts, data.lookup);
    const draft = jobToDraft({ ...job, name: 'Kitchen – Birch 18' });
    expect(draft.name).toBe('Kitchen – Birch 18');
    expect(draft.sheet).toEqual({ length: '2440', lengthUnit: 'mm', width: '1220', widthUnit: 'mm' });
    expect(draft.parts).toEqual([
      { label: 'KIT-001 Door', length: '720', lengthUnit: 'mm', width: '396', widthUnit: 'mm', quantity: '4', rotate: true },
      { label: 'KIT-002 Side', length: '800', lengthUnit: 'mm', width: '500', widthUnit: 'mm', quantity: '2', rotate: false },
    ]);
    const converted = draftToInput(draft);
    expect(converted.ok).toBe(true);
    expect(converted.input.parts.map((p) => [p.label, p.length, p.width, p.quantity, p.rotate])).toEqual([['KIT-001 Door', 720, 396, 4, true], ['KIT-002 Side', 800, 500, 2, false]]);
    ctx.db.close();
  });
  it('keeps the default sheet when the material has no sheet size, and always has a row to edit', () => {
    const draft = jobToDraft({ sheet: null, rows: [] });
    expect(draft.sheet).toEqual(defaultDraft().sheet);
    expect(draft.parts).toHaveLength(1);
  });
});
