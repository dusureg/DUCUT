import { describe, it, expect } from 'vitest';
import { cutListCsv, cutListJson, groupForReport, sortParts, CUTLIST_COLUMNS } from '../src/engines/cutlist-export.js';
import { parseCsv } from '../src/utils/csv.js';

const names = { materialName: (id) => ({ 'PLY-1': 'Birch 18', 'PLY-2': 'MDF 12' })[id] ?? id, bandName: (id) => ({ B1: 'PVC white', B2: 'ABS oak' })[id] ?? id, cutListName: (id) => ({ C1: 'Base' })[id] ?? id };
const part = (id, extra = {}) => ({ id, projectId: 'P', name: 'Door', materialId: 'PLY-1', length: 720, width: 396, thickness: 18, quantity: 2, ...extra });
const parts = [
  part('KIT-010', { name: 'Back', materialId: 'PLY-2', thickness: 12, length: 700, width: 500 }),
  part('KIT-002', { grain: 'along', surface: 'top', color: 'Oak', edgeNorth: 'B1', edgeSouth: 'B1', edgeEast: 'B2', cutListId: 'C1', notes: 'Drill, "hinges"', cuttingAllowance: 2 }),
  part('KIT-001'),
];

describe('cutListCsv', () => {
  const rows = parseCsv(cutListCsv(parts, names));
  it('has the fixed English columns first', () => expect(rows[0]).toEqual([...CUTLIST_COLUMNS]));
  it('orders parts by code in natural order', () => expect(rows.slice(1).map((r) => r[0])).toEqual(['KIT-001', 'KIT-002', 'KIT-010']));
  it('writes names for materials, edge bands and cut lists, and cut sizes with allowances', () => {
    const r = Object.fromEntries(CUTLIST_COLUMNS.map((c, i) => [c, rows[2][i]]));
    expect(r).toEqual({
      code: 'KIT-002', name: 'Door', material: 'Birch 18', thickness: '18', length: '720', width: '396', cutLength: '722', cutWidth: '398', quantity: '2',
      grain: 'along', surface: 'top', color: 'Oak', edgeNorth: 'PVC white', edgeSouth: 'PVC white', edgeEast: 'ABS oak', edgeWest: '', cutList: 'Base', notes: 'Drill, "hinges"',
    });
  });
  it('uses defaults for parts without grain, face or quantity', () => {
    const r = Object.fromEntries(CUTLIST_COLUMNS.map((c, i) => [c, rows[1][i]]));
    expect(r).toMatchObject({ grain: 'none', surface: 'any', color: '', cutList: '', notes: '', cutLength: '720' });
    const noQty = parseCsv(cutListCsv([{ ...part('X-1'), quantity: undefined }], names))[1];
    expect(noQty[CUTLIST_COLUMNS.indexOf('quantity')]).toBe('1');
  });
  it('protects text that a spreadsheet would run as a formula', () => {
    const csv = cutListCsv([part('X-1', { name: '=SUM(A1)', notes: '+cmd', color: '@x' })], names);
    expect(csv).not.toMatch(/(^|,)=SUM/m);
    const r = parseCsv(csv)[1];
    expect(r[1]).toBe("'=SUM(A1)");
  });
  it('is only the header for no parts', () => expect(parseCsv(cutListCsv([], names))).toEqual([[...CUTLIST_COLUMNS]]));
});

describe('cutListJson', () => {
  const json = JSON.parse(cutListJson(parts, { project: { id: 'PRJ-1', code: 'KIT', name: 'Kitchen' }, cutList: { id: 'C1', name: 'Base' }, ...names, now: new Date('2026-12-05T10:00:00Z') }));
  it('names the format, project and cut list', () => {
    expect(json).toMatchObject({ format: 'ducut-cutlist', version: 1, exportedAt: '2026-12-05T10:00:00.000Z', project: { id: 'PRJ-1', code: 'KIT', name: 'Kitchen' }, cutList: { id: 'C1', name: 'Base' } });
  });
  it('keeps parts exactly as stored, ordered, with the names of what they use', () => {
    expect(json.parts.map((p) => p.id)).toEqual(['KIT-001', 'KIT-002', 'KIT-010']);
    expect(json.parts[1].notes).toBe('Drill, "hinges"');
    expect(json.materials).toEqual({ 'PLY-1': 'Birch 18', 'PLY-2': 'MDF 12' });
    expect(json.edgeBands).toEqual({ B1: 'PVC white', B2: 'ABS oak' });
  });
  it('allows no cut list and a project without a code', () => {
    const j = JSON.parse(cutListJson([], { project: { id: 'P', name: 'N' }, ...names }));
    expect(j).toMatchObject({ cutList: null, project: { code: null }, parts: [] });
  });
});

describe('groupForReport', () => {
  const groups = groupForReport(parts, names.materialName);
  it('groups by material and thickness, ordered by material name then thickness', () => {
    expect(groups.map((g) => [g.materialName, g.thickness, g.pieces])).toEqual([['Birch 18', 18, 4], ['MDF 12', 12, 2]]);
  });
  it('sums the finished area and orders parts inside a group', () => {
    expect(groups[0].area).toBeCloseTo(4 * 0.28512, 6);
    expect(groups[0].parts.map((p) => p.id)).toEqual(['KIT-001', 'KIT-002']);
  });
  it('separates the same material at different thicknesses', () => {
    const g = groupForReport([part('A-1'), part('A-2', { thickness: 19 })], names.materialName);
    expect(g.map((x) => x.thickness)).toEqual([18, 19]);
  });
  it('sorts parts naturally', () => expect(sortParts([{ id: 'K-10' }, { id: 'K-2' }]).map((p) => p.id)).toEqual(['K-2', 'K-10']));
});
