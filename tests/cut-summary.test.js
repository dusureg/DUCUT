import { describe, it, expect } from 'vitest';
import { truncateTo, summarise } from '../src/engines/cut-summary.js';
import { packSheets, withCutAnalysis } from '../src/engines/packing.js';

// The job on the SketchCut Results screen: 50 parts of 500 x 500 on 2440 x 1220 sheets, blade 3, offset from the edge 10, by width.
const SKETCHCUT_JOB = {
  sheet: { length: 2440, width: 1220 },
  kerf: 3,
  margin: 10,
  algorithm: 'by-width',
  parts: [{ id: 'sq', label: 'Square', length: 500, width: 500, quantity: 50 }],
};

describe('truncateTo', () => {
  it('cuts off after the third decimal and never rounds up', () => {
    expect(truncateTo(2.9768)).toBe(2.976);
    expect(truncateTo(20.8376)).toBe(20.837);
    expect(truncateTo(0.6746)).toBe(0.674);
    expect(truncateTo(0.9999)).toBe(0.999);
  });

  it('keeps a value that is exact in decimal, whatever the binary noise', () => {
    expect(truncateTo(7663000 / 1e6)).toBe(7.663);
    expect(truncateTo(105735 / 1000)).toBe(105.735);
    expect(truncateTo(0.1 + 0.2)).toBe(0.3);
    expect(truncateTo(12.5)).toBe(12.5);
    // In binary 1.005 * 1000 is 1004.9999999999999, so cutting off without an allowance would give 1.004.
    expect(1.005 * 1000).toBeLessThan(1005);
    for (const value of [1.001, 1.005, 1.007, 1.013, 4.035]) expect(truncateTo(value), String(value)).toBe(value);
    expect(truncateTo(0)).toBe(0);
  });

  it('takes the number of decimals', () => {
    expect(truncateTo(3.14159, 2)).toBe(3.14);
    expect(truncateTo(3.99, 0)).toBe(3);
  });
});

describe('summarise', () => {
  it('gives every figure of the SketchCut Results screen for the same job', () => {
    const result = packSheets(SKETCHCUT_JOB);
    expect(summarise(SKETCHCUT_JOB, result)).toMatchObject({
      sheetLength: 2440,
      sheetWidth: 1220,
      sheetCount: 7, // Number of sheets: 7
      sheetArea: 2.976, // Square of sheet: 2.976 sq.m.
      allSheetsArea: 20.837, // Square of all sheets: 20.837 sq.m.
      cutLength: 105.735, // Length of cuts: 105.735 m.
      partCount: 50, // Number of parts: 50
      partsArea: 12.5, // Square of parts: 12.5 sq.m.
      remainsArea: 7.663, // Square of new remains: 7.663 sq.m.
      wasteArea: 0.674, // Square of waste: 0.674 sq.m.
      unplacedCount: 0,
      edgeToEdge: true,
    });
  });

  it('counts the cuts and the reusable leftovers too', () => {
    const summary = summarise(SKETCHCUT_JOB, packSheets(SKETCHCUT_JOB));
    expect(summary.cutCount).toBe(6 * 16 + 7);
    // Six full sheets: 408 x 1200 and four 500 x 194. The last sheet: 1917 x 1200 and 500 x 194.
    expect(summary.remainsCount).toBe(6 * 5 + 2);
  });

  it('reports how much of the material the parts use', () => {
    const summary = summarise(SKETCHCUT_JOB, packSheets(SKETCHCUT_JOB));
    expect(summary.utilization).toBeCloseTo(12_500_000 / 20_837_600, 10);
  });

  it('counts parts that were not placed separately', () => {
    const job = { ...SKETCHCUT_JOB, maxSheets: 2 };
    const summary = summarise(job, packSheets(job));
    expect(summary.sheetCount).toBe(2);
    expect(summary.partCount).toBe(16);
    expect(summary.unplacedCount).toBe(34);
  });

  it('has no cut or leftover figures, and not zeros, for a layout that cannot be cut edge to edge', () => {
    const input = { sheet: { length: 300, width: 300 }, kerf: 0, margin: 0, algorithm: 'auto', parts: [{ id: 'x', length: 100, width: 100, quantity: 1 }] };
    const base = packSheets(input);
    const pinwheel = withCutAnalysis(input, {
      ...base,
      sheets: [
        {
          ...base.sheets[0],
          placements: [
            { partId: 'x', label: 'x', instance: 1, x: 0, y: 0, w: 200, h: 100, rotated: false },
            { partId: 'x', label: 'x', instance: 2, x: 200, y: 0, w: 100, h: 200, rotated: false },
            { partId: 'x', label: 'x', instance: 3, x: 100, y: 200, w: 200, h: 100, rotated: false },
            { partId: 'x', label: 'x', instance: 4, x: 0, y: 100, w: 100, h: 200, rotated: false },
          ],
        },
      ],
    });
    const summary = summarise(input, pinwheel);
    expect(summary.edgeToEdge).toBe(false);
    for (const key of ['cutCount', 'cutLength', 'remainsCount', 'remainsArea', 'wasteArea']) expect(summary[key], key).toBeNull();
    expect(summary.sheetCount).toBe(1);
  });
});
