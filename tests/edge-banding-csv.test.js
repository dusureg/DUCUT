import { describe, it, expect } from 'vitest';
import { analyzeEdgeBanding, edgeBandingCsv, PRODUCT_COLUMNS } from '../src/engines/edge-banding.js';
import { parseCsv } from '../src/utils/csv.js';

const bands = new Map([
  ['B1', { id: 'B1', name: 'PVC white', category: 'edge-banding', unit: 'm', unitPrice: 4, currency: 'EGP', productCode: 'W-22', bandMaterial: 'PVC', color: 'White', bandThickness: 1, wastePercent: 10 }],
  ['B2', { id: 'B2', name: 'ABS, "oak"', category: 'edge-banding', unit: 'm', bandMaterial: 'ABS', color: 'Oak', bandThickness: 2 }],
]);
const parts = [{ id: 'A-1', name: 'Side', length: 1000, width: 500, quantity: 2, edgeNorth: 'B1', edgeSouth: 'B1', edgeEast: 'B2' }, { id: 'A-2', name: 'Gone', length: 100, width: 100, edgeWest: 'NOPE' }];

describe('edgeBandingCsv', () => {
  const rows = parseCsv(edgeBandingCsv(analyzeEdgeBanding(parts, bands)));
  it('has the fixed English columns', () => expect(rows[0]).toEqual([...PRODUCT_COLUMNS]));
  it('writes lengths, waste and cost for a priced product', () => {
    const r = Object.fromEntries(PRODUCT_COLUMNS.map((c, i) => [c, rows.find((row) => row[0] === 'PVC white')[i]]));
    expect(r).toEqual({ product: 'PVC white', productCode: 'W-22', bandMaterial: 'PVC', color: 'White', thickness: '1', wastePercent: '10', netM: '4', wasteM: '0.4', requiredM: '4.4', unitPrice: '4', currency: 'EGP', cost: '17.6' });
  });
  it('leaves price, currency and cost empty (not zero) when the product has no price', () => {
    const row = rows.find((r) => r[0] === 'ABS, "oak"');
    expect(row.slice(9)).toEqual(['', '', '']);
    expect(row[5]).toBe('10'); // the default waste
  });
  it('lists a product that cannot be found by its id, with empty details', () => {
    const row = rows.find((r) => r[0] === 'NOPE');
    expect(row.slice(1, 5)).toEqual(['', '', '', '']);
    expect(row[11]).toBe('');
  });
  it('is only the header when no part has an edge band', () => {
    expect(parseCsv(edgeBandingCsv(analyzeEdgeBanding([{ id: 'X', name: 'n', length: 1, width: 1 }], bands)))).toEqual([[...PRODUCT_COLUMNS]]);
  });
});
