import { describe, it, expect } from 'vitest';
import { analyseSheet } from '../src/engines/cuts.js';

// A standard sheet with a 10 mm offset and a 3 mm blade, as in the SketchCut example: 2420 x 1200 is usable.
const SHEET = { length: 2440, width: 1220, margin: 10, kerf: 3, minRemnant: 100 };

/** Four columns of two 500 x 500 parts, the layout "cut by width" makes: columns side by side, two parts in each. */
function grid() {
  const parts = [];
  for (let column = 0; column < 4; column += 1) {
    for (let row = 0; row < 2; row += 1) parts.push({ x: 10 + column * 503, y: 10 + row * 503, w: 500, h: 500 });
  }
  return parts;
}

const sizes = (remnants) => remnants.map((r) => `${r.w}x${r.h}`).sort();

describe('analyseSheet: edge trims', () => {
  it('a part that fills the usable area needs only the four edge trims', () => {
    // Trim the two long edges across the whole length (2 x 2440), then the two short edges across what is left (2 x 1200).
    const found = analyseSheet([{ x: 10, y: 10, w: 2420, h: 1200 }], SHEET);
    expect(found).toMatchObject({ edgeToEdge: true, count: 4, length: 7280 });
    expect(found.remnants).toEqual([]);
  });

  it('with no offset and a part as big as the sheet there is nothing to cut', () => {
    const found = analyseSheet([{ x: 0, y: 0, w: 2440, h: 1220 }], { ...SHEET, margin: 0 });
    expect(found).toMatchObject({ edgeToEdge: true, count: 0, length: 0, remnants: [] });
  });

  it('the trims cost the same whichever pair is cut first', () => {
    const part = [{ x: 10, y: 10, w: 2420, h: 1200 }];
    expect(analyseSheet(part, { ...SHEET, first: 'length' }).length).toBe(7280);
    expect(analyseSheet(part, { ...SHEET, first: 'width' }).length).toBe(7280);
  });

  it('an empty sheet still has its trims', () => {
    expect(analyseSheet([], SHEET)).toMatchObject({ edgeToEdge: true, count: 4, length: 7280, remnants: [] });
  });
});

describe('analyseSheet: hand-worked layouts', () => {
  it('cut by width: columns first, then each column. 16 cuts, 16 044 mm', () => {
    // 4 edge trims, 4 cuts between and after the columns, then 2 cuts in each of the 4 columns: 16 cuts.
    // Length: trims 7280, plus (outlines of 8 parts 16 000 + 4 leftovers of 500 x 194 5552 + the 408 x 1200 leftover 3216
    // - outline of the 2420 x 1200 trimmed sheet 7240) / 2 = 8764.
    const found = analyseSheet(grid(), { ...SHEET, first: 'width' });
    expect(found).toMatchObject({ edgeToEdge: true, count: 4 + 4 + 8, length: 7280 + 8764, first: 'width' });
    expect(sizes(found.remnants)).toEqual(['408x1200', '500x194', '500x194', '500x194', '500x194']);
  });

  it('cut by length: rows first, then each row. 14 cuts, 16 090 mm', () => {
    // 4 edge trims, 2 cuts between and after the rows, then 4 cuts in each of the 2 rows (3 between the parts, 1 for the
    // 408 mm end): 14 cuts. Length: trims 7280, plus (16 000 + the 2420 x 194 leftover 5228 + two 408 x 500 leftovers 3632
    // - 7240) / 2 = 8810.
    const found = analyseSheet(grid(), { ...SHEET, first: 'length' });
    expect(found).toMatchObject({ edgeToEdge: true, count: 4 + 2 + 8, length: 7280 + 8810, first: 'length' });
    expect(sizes(found.remnants)).toEqual(['2420x194', '408x500', '408x500']);
  });

  it('auto keeps the way that needs the shorter total cut', () => {
    const found = analyseSheet(grid(), { ...SHEET, first: 'auto' });
    expect(found.length).toBe(16044);
    expect(found.first).toBe('width');
  });

  it('a leftover is placed where the sheet really has material: right and below the parts', () => {
    const found = analyseSheet(grid(), { ...SHEET, first: 'width' });
    const right = found.remnants.find((r) => r.w === 408);
    expect(right).toMatchObject({ x: 2022, y: 10, w: 408, h: 1200 }); // 2019 end of the last column + 3 kerf; up to the usable edge 2430
    const below = found.remnants.filter((r) => r.w === 500).map((r) => r.x).sort((a, b) => a - b);
    expect(below).toEqual([10, 513, 1016, 1519]);
    expect(found.remnants.every((r) => (r.w === 500 ? r.y === 1016 : true))).toBe(true); // 1013 end of the second part + 3 kerf
  });

  it('one small part: the order of the first cut changes the length (894 against 1294 mm)', () => {
    const sheet = { length: 1000, width: 500, margin: 0, kerf: 3, minRemnant: 100 };
    const part = [{ x: 0, y: 0, w: 400, h: 300 }];
    // Along the width first: a cut 500 long at x = 400, then one 400 long at y = 300. Pieces: the part (outline 1400), a
    // 597 x 500 leftover (2194), a 400 x 197 leftover (1194); (4788 - outline of the sheet 3000) / 2 = 894.
    expect(analyseSheet(part, { ...sheet, first: 'width' })).toMatchObject({ count: 2, length: 894 });
    // Along the length first: a cut 1000 long at y = 300, then one 300 long at x = 400. Pieces: 1400, a 597 x 300 leftover
    // (1794), a 1000 x 197 leftover (2394); (5588 - 3000) / 2 = 1294.
    expect(analyseSheet(part, { ...sheet, first: 'length' })).toMatchObject({ count: 2, length: 1294 });
  });

  it('a gap wider than the blade is cut out with two cuts and leaves a strip', () => {
    // Parts 0..100 and 200..300 on a 300 x 50 sheet, blade 3: one cut against each part, and 94 mm (103..197) is left between them.
    // Length: (two parts 2 x 300 + the 94 x 50 leftover 288 - outline of the sheet 700) / 2 = 94.
    const sheet = { length: 300, width: 50, margin: 0, kerf: 3, minRemnant: 60, first: 'width' };
    const found = analyseSheet([{ x: 0, y: 0, w: 100, h: 50 }, { x: 200, y: 0, w: 100, h: 50 }], sheet);
    expect(found).toMatchObject({ edgeToEdge: true, count: 2, length: 94 });
    expect(found.remnants).toEqual([{ x: 103, y: 0, w: 94, h: 50, area: 4700, reusable: false }]);
  });

  it('parts exactly one blade apart are separated by one cut and leave nothing', () => {
    // The cut is 50 mm long, but measured along the pieces' edges the blade's 3 mm is not counted at the top and the bottom:
    // (2 x 300 - outline of the sheet 506) / 2 = 47.
    const sheet = { length: 203, width: 50, margin: 0, kerf: 3, minRemnant: 10, first: 'width' };
    const found = analyseSheet([{ x: 0, y: 0, w: 100, h: 50 }, { x: 103, y: 0, w: 100, h: 50 }], sheet);
    expect(found).toMatchObject({ edgeToEdge: true, count: 1, length: 47 });
    expect(found.remnants).toEqual([]);
  });

  it('works with no blade thickness', () => {
    const sheet = { length: 200, width: 100, margin: 0, kerf: 0, minRemnant: 10, first: 'width' };
    const found = analyseSheet([{ x: 0, y: 0, w: 100, h: 100 }, { x: 100, y: 0, w: 100, h: 100 }], sheet);
    expect(found).toMatchObject({ edgeToEdge: true, count: 1, length: 100 });
  });
});

describe('analyseSheet: leftovers', () => {
  it('a leftover is reusable when its shorter side reaches the minimum', () => {
    const base = { length: 1000, width: 500, margin: 0, kerf: 3, first: 'width' };
    const part = [{ x: 0, y: 0, w: 400, h: 300 }]; // leaves 597 x 500 on the right and 400 x 197 below
    const loose = analyseSheet(part, { ...base, minRemnant: 100 });
    expect(loose.remnants.map((r) => r.reusable)).toEqual([true, true]);
    const strict = analyseSheet(part, { ...base, minRemnant: 200 });
    expect(strict.remnants.map((r) => [r.w, r.h, r.reusable])).toEqual([
      [597, 500, true],
      [400, 197, false], // 197 < 200
    ]);
  });

  it('leftovers do not overlap the parts or each other, and keep a blade width away from them', () => {
    const parts = grid();
    const found = analyseSheet(parts, { ...SHEET, first: 'auto' });
    const apart = (a, b) => a.x + a.w + SHEET.kerf <= b.x + 1e-6 || b.x + b.w + SHEET.kerf <= a.x + 1e-6 || a.y + a.h + SHEET.kerf <= b.y + 1e-6 || b.y + b.h + SHEET.kerf <= a.y + 1e-6;
    for (const remnant of found.remnants) {
      expect(remnant.x).toBeGreaterThanOrEqual(10);
      expect(remnant.y).toBeGreaterThanOrEqual(10);
      expect(remnant.x + remnant.w).toBeLessThanOrEqual(2430 + 1e-6);
      expect(remnant.y + remnant.h).toBeLessThanOrEqual(1210 + 1e-6);
      for (const part of parts) expect(apart(remnant, part)).toBe(true);
    }
    for (let i = 0; i < found.remnants.length; i += 1) {
      for (let j = i + 1; j < found.remnants.length; j += 1) expect(apart(found.remnants[i], found.remnants[j])).toBe(true);
    }
  });
});

describe('analyseSheet: layouts a panel saw cannot cut', () => {
  it('a pinwheel has no cut that runs edge to edge', () => {
    // Four 200 x 100 bars around a 100 x 100 hole: any straight line through the sheet crosses a bar.
    const bars = [
      { x: 0, y: 0, w: 200, h: 100 },
      { x: 200, y: 0, w: 100, h: 200 },
      { x: 100, y: 200, w: 200, h: 100 },
      { x: 0, y: 100, w: 100, h: 200 },
    ];
    const found = analyseSheet(bars, { length: 300, width: 300, margin: 0, kerf: 0, minRemnant: 50, first: 'auto' });
    expect(found).toEqual({ edgeToEdge: false, count: null, length: null, first: null, remnants: null });
  });

  it('parts closer together than the blade cannot be cut apart', () => {
    const found = analyseSheet([{ x: 0, y: 0, w: 100, h: 100 }, { x: 101, y: 0, w: 100, h: 100 }], { length: 201, width: 100, margin: 0, kerf: 3, minRemnant: 50, first: 'auto' });
    expect(found.edgeToEdge).toBe(false);
  });
});

describe('analyseSheet: mirrored layouts', () => {
  it('a layout that starts in another corner needs the same cuts', () => {
    const parts = grid();
    const mirrored = parts.map((p) => ({ ...p, x: SHEET.length - p.x - p.w, y: SHEET.width - p.y - p.h }));
    const original = analyseSheet(parts, { ...SHEET, first: 'width' });
    const found = analyseSheet(mirrored, { ...SHEET, first: 'width' });
    expect(found.count).toBe(original.count);
    expect(found.length).toBe(original.length);
    expect(sizes(found.remnants)).toEqual(sizes(original.remnants));
  });
});
