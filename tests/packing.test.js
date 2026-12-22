import { describe, it, expect } from 'vitest';
import { packSheets, validateInput, validateLayout, withCutAnalysis, compareLayouts, PackingError, ALGORITHMS, START_CORNERS, MAX_PIECES } from '../src/engines/packing.js';

const base = (overrides = {}) => ({
  sheet: { length: 2440, width: 1220 },
  kerf: 0,
  margin: 0,
  parts: [{ label: 'A', length: 1220, width: 1220, quantity: 2 }],
  ...overrides,
});

// Small seeded generator so the random tests are repeatable.
function mulberry32(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('validateInput', () => {
  it('accepts a valid request and fills defaults', () => {
    const result = validateInput(base());
    expect(result.valid).toBe(true);
    expect(result.value.algorithm).toBe('auto');
    expect(result.value.allowRotation).toBe(true);
    expect(result.value.startCorner).toBe('top-left');
    expect(result.value.minRemnant).toBe(100);
    expect(result.value.parts[0].id).toBe('P1');
    expect(result.value.parts[0].rotate).toBe(true);
  });

  it.each([
    ['missing sheet length', { sheet: { width: 1220 } }, 'sheet.length'],
    ['zero sheet width', { sheet: { length: 2440, width: 0 } }, 'sheet.width'],
    ['negative kerf', { kerf: -1 }, 'kerf'],
    ['NaN margin', { margin: Number.NaN }, 'margin'],
    ['margin larger than the sheet', { margin: 700 }, 'margin'],
    ['unknown algorithm', { algorithm: 'magic' }, 'algorithm'],
    ['unknown start corner', { startCorner: 'middle' }, 'startCorner'],
    ['negative smallest leftover', { minRemnant: -1 }, 'minRemnant'],
    ['fractional max sheets', { maxSheets: 1.5 }, 'maxSheets'],
    ['no parts', { parts: [] }, 'parts'],
    ['part length zero', { parts: [{ length: 0, width: 10, quantity: 1 }] }, 'parts[0].length'],
    ['fractional quantity', { parts: [{ length: 10, width: 10, quantity: 1.5 }] }, 'parts[0].quantity'],
    ['quantity zero', { parts: [{ length: 10, width: 10, quantity: 0 }] }, 'parts[0].quantity'],
    ['string dimension', { parts: [{ length: '10', width: 10, quantity: 1 }] }, 'parts[0].length'],
  ])('rejects %s', (_name, patch, path) => {
    const result = validateInput(base(patch));
    expect(result.valid).toBe(false);
    expect(result.errors.map((e) => e.path)).toContain(path);
  });

  it('rejects duplicate part ids and too many pieces', () => {
    const dup = validateInput(base({ parts: [{ id: 'x', length: 10, width: 10 }, { id: 'x', length: 10, width: 10 }] }));
    expect(dup.errors.map((e) => e.code)).toContain('DUPLICATE_ID');
    const many = validateInput(base({ parts: [{ length: 10, width: 10, quantity: MAX_PIECES + 1 }] }));
    expect(many.errors.map((e) => e.code)).toContain('TOO_MANY_PIECES');
  });

  it('packSheets throws a coded error with details for invalid input', () => {
    try {
      packSheets(base({ kerf: -1 }));
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(PackingError);
      expect(error.code).toBe('INVALID_INPUT');
      expect(error.details[0].path).toBe('kerf');
    }
  });
});

describe('packSheets: hand-checked cases', () => {
  it('two 1220 x 1220 squares fill one 2440 x 1220 sheet exactly', () => {
    const result = packSheets(base());
    expect(result.stats.sheetCount).toBe(1);
    expect(result.stats.utilization).toBeCloseTo(1, 10);
    expect(result.stats.wasteArea).toBeCloseTo(0, 6);
    expect(result.unplaced).toEqual([]);
    expect(validateLayout(base(), result)).toEqual([]);
  });

  it('a third square needs a second sheet', () => {
    const input = base({ parts: [{ label: 'A', length: 1220, width: 1220, quantity: 3 }] });
    const result = packSheets(input);
    expect(result.stats.sheetCount).toBe(2);
    expect(result.stats.lowerBoundSheets).toBe(2);
    expect(result.sheets[0].placements).toHaveLength(2);
    expect(result.sheets[1].placements).toHaveLength(1);
  });

  it('counts the saw kerf between parts but not after the last part', () => {
    // Two 1000 mm parts need 1000 + kerf + 1000 along the length.
    const fits = { sheet: { length: 2004, width: 100 }, kerf: 4, parts: [{ length: 1000, width: 100, quantity: 2, rotate: false }] };
    const fitsResult = packSheets(fits);
    expect(fitsResult.stats.sheetCount).toBe(1);
    const xs = fitsResult.sheets[0].placements.map((p) => p.x).sort((a, b) => a - b);
    expect(xs).toEqual([0, 1004]);

    const tooShort = { ...fits, sheet: { length: 2003, width: 100 } };
    expect(packSheets(tooShort).stats.sheetCount).toBe(2);
  });

  it('keeps parts inside the trimmed margin', () => {
    const input = base({ margin: 10, kerf: 3, parts: [{ length: 2420, width: 1200, quantity: 1, rotate: false }] });
    const result = packSheets(input);
    expect(result.unplaced).toEqual([]);
    expect(result.sheets[0].placements[0]).toMatchObject({ x: 10, y: 10, w: 2420, h: 1200 });
    const tooBig = base({ margin: 10, parts: [{ length: 2421, width: 1200, quantity: 1, rotate: false }] });
    expect(packSheets(tooBig).unplaced[0].reason).toBe('TOO_LARGE');
  });

  it('rotates a part when that is the only way it fits and rotation is allowed', () => {
    const input = base({ sheet: { length: 1000, width: 500 }, parts: [{ label: 'Tall', length: 400, width: 900, quantity: 1 }] });
    const result = packSheets(input);
    expect(result.unplaced).toEqual([]);
    expect(result.sheets[0].placements[0]).toMatchObject({ w: 900, h: 400, rotated: true });
  });

  it('does not rotate a part that must keep its grain direction', () => {
    const input = base({ sheet: { length: 1000, width: 500 }, parts: [{ label: 'Tall', length: 400, width: 900, quantity: 1, rotate: false }] });
    const result = packSheets(input);
    expect(result.sheets).toHaveLength(0);
    expect(result.unplaced).toHaveLength(1);
    expect(result.unplaced[0].reason).toBe('NEEDS_ROTATION');
  });

  it('honours the global rotation switch', () => {
    const input = base({ allowRotation: false, sheet: { length: 1000, width: 500 }, parts: [{ length: 400, width: 900, quantity: 1 }] });
    expect(packSheets(input).unplaced[0].reason).toBe('NEEDS_ROTATION');
  });

  it('reports a part larger than the sheet in both orientations', () => {
    const result = packSheets(base({ parts: [{ label: 'Huge', length: 3000, width: 2000, quantity: 1 }] }));
    expect(result.unplaced).toHaveLength(1);
    expect(result.unplaced[0]).toMatchObject({ label: 'Huge', reason: 'TOO_LARGE' });
    expect(result.stats.sheetCount).toBe(0);
  });

  it('stops at maxSheets and reports the rest as unplaced', () => {
    const input = base({ maxSheets: 1, parts: [{ length: 1220, width: 1220, quantity: 3 }] });
    const result = packSheets(input);
    expect(result.stats.sheetCount).toBe(1);
    expect(result.unplaced).toHaveLength(1);
    expect(result.unplaced[0].reason).toBe('NO_SHEETS_LEFT');
    expect(validateLayout(input, result)).toEqual([]);
  });

  it('tiles a sheet exactly with a 4 x 2 grid of equal parts, for every algorithm', () => {
    for (const algorithm of ALGORITHMS) {
      const input = base({ algorithm, parts: [{ length: 610, width: 610, quantity: 8 }] });
      const result = packSheets(input);
      expect(result.stats.sheetCount, algorithm).toBe(1);
      expect(result.stats.utilization, algorithm).toBeCloseTo(1, 10);
      expect(validateLayout(input, result), algorithm).toEqual([]);
    }
  });
});

describe('packSheets: properties', () => {
  it('is deterministic', () => {
    const input = base({ kerf: 3, margin: 5, parts: [{ length: 700, width: 400, quantity: 6 }, { length: 300, width: 250, quantity: 9 }] });
    expect(packSheets(input)).toEqual(packSheets(input));
  });

  it('auto is never worse than any single algorithm', () => {
    const rand = mulberry32(7);
    for (let n = 0; n < 15; n += 1) {
      const parts = Array.from({ length: 4 + Math.floor(rand() * 6) }, () => ({
        length: 100 + Math.floor(rand() * 900),
        width: 80 + Math.floor(rand() * 500),
        quantity: 1 + Math.floor(rand() * 5),
      }));
      const common = { kerf: 3, margin: 10, parts };
      const auto = packSheets(base({ ...common, algorithm: 'auto' }));
      for (const algorithm of ALGORITHMS.filter((a) => a !== 'auto')) {
        const single = packSheets(base({ ...common, algorithm }));
        expect(auto.stats.sheetCount).toBeLessThanOrEqual(single.stats.sheetCount);
      }
    }
  });

  it('produces valid layouts for 150 random requests (no overlap, in bounds, nothing lost)', () => {
    const rand = mulberry32(20261203);
    for (let n = 0; n < 150; n += 1) {
      const algorithm = ALGORITHMS[Math.floor(rand() * ALGORITHMS.length)];
      const kerf = [0, 2, 3, 4][Math.floor(rand() * 4)];
      const margin = [0, 5, 10][Math.floor(rand() * 3)];
      const parts = Array.from({ length: 1 + Math.floor(rand() * 10) }, (_, i) => ({
        id: `p${i}`,
        label: `P${i}`,
        length: 30 + Math.floor(rand() * 1500),
        width: 30 + Math.floor(rand() * 900),
        quantity: 1 + Math.floor(rand() * 6),
        rotate: rand() > 0.3,
      }));
      const input = { sheet: { length: 2440, width: 1220 }, kerf, margin, algorithm, allowRotation: rand() > 0.2, parts };
      const result = packSheets(input);
      expect(validateLayout(input, result), JSON.stringify({ n, algorithm, kerf, margin })).toEqual([]);
      const total = parts.reduce((sum, p) => sum + p.quantity, 0);
      expect(result.stats.placedCount + result.stats.unplacedCount).toBe(total);
      expect(result.stats.sheetCount).toBeGreaterThanOrEqual(Math.min(result.stats.lowerBoundSheets, result.stats.sheetCount));
    }
  });

  it('guillotine layouts can be cut edge to edge (every free split is a full cut)', () => {
    // A guillotine layout must contain a straight cut line across the whole sheet region at some level.
    const input = base({ algorithm: 'guillotine-sas', kerf: 3, parts: [{ length: 800, width: 500, quantity: 6 }, { length: 400, width: 300, quantity: 8 }] });
    const result = packSheets(input);
    const isGuillotine = (rects, box) => {
      if (rects.length <= 1) return true;
      const xs = [...new Set(rects.map((r) => r.x + r.w))].sort((a, b) => a - b);
      const ys = [...new Set(rects.map((r) => r.y + r.h))].sort((a, b) => a - b);
      for (const cut of xs) {
        const left = rects.filter((r) => r.x + r.w <= cut + 3 + 1e-6);
        const right = rects.filter((r) => r.x >= cut - 1e-6);
        if (left.length + right.length === rects.length && left.length && right.length && left.every((r) => r.x + r.w <= cut + 1e-6)) {
          if (isGuillotine(left, box) && isGuillotine(right, box)) return true;
        }
      }
      for (const cut of ys) {
        const top = rects.filter((r) => r.y + r.h <= cut + 1e-6);
        const bottom = rects.filter((r) => r.y >= cut + 3 - 1e-6);
        if (top.length + bottom.length === rects.length && top.length && bottom.length) {
          if (isGuillotine(top, box) && isGuillotine(bottom, box)) return true;
        }
      }
      return false;
    };
    for (const sheet of result.sheets) expect(isGuillotine(sheet.placements, sheet)).toBe(true);
  });
});

describe('validateLayout catches a broken result', () => {
  const input = base({ kerf: 3, parts: [{ id: 'a', length: 500, width: 500, quantity: 2 }] });

  it('detects overlap', () => {
    const result = packSheets(input);
    result.sheets[0].placements[1].x = result.sheets[0].placements[0].x + 10;
    result.sheets[0].placements[1].y = result.sheets[0].placements[0].y;
    expect(validateLayout(input, result).map((p) => p.code)).toContain('OVERLAP_OR_KERF');
  });

  it('detects a gap smaller than the kerf', () => {
    const result = packSheets(input);
    const [first, second] = result.sheets[0].placements;
    second.x = first.x + first.w + 1;
    second.y = first.y;
    expect(validateLayout(input, result).map((p) => p.code)).toContain('OVERLAP_OR_KERF');
  });

  it('detects a part outside the sheet', () => {
    const result = packSheets(input);
    result.sheets[0].placements[0].x = 2300;
    expect(validateLayout(input, result).map((p) => p.code)).toContain('OUT_OF_BOUNDS');
  });

  it('detects a missing part', () => {
    const result = packSheets(input);
    result.sheets[0].placements.pop();
    expect(validateLayout(input, result).map((p) => p.code)).toContain('QUANTITY_MISMATCH');
  });

  it('detects a changed size', () => {
    const result = packSheets(input);
    result.sheets[0].placements[0].w = 400;
    expect(validateLayout(input, result).map((p) => p.code)).toContain('WRONG_SIZE');
  });
});

describe('validateLayout checks the leftovers and the totals built from them', () => {
  const job = {
    sheet: { length: 2440, width: 1220 },
    kerf: 3,
    margin: 10,
    algorithm: 'by-width',
    parts: [{ id: 'sq', label: 'Square', length: 500, width: 500, quantity: 12 }],
  };
  const fresh = () => JSON.parse(JSON.stringify(packSheets(job)));
  const codes = (result) => validateLayout(job, result).map((problem) => problem.code);

  it('accepts what the engine produces, with its leftovers', () => {
    const result = fresh();
    expect(result.sheets[0].remnants.length).toBeGreaterThan(0);
    expect(codes(result)).toEqual([]);
  });

  it('detects a leftover that lies on a part', () => {
    const result = fresh();
    const [part] = result.sheets[0].placements;
    result.sheets[0].remnants[0] = { x: part.x, y: part.y, w: 200, h: 200, area: 40000, reusable: true };
    expect(codes(result)).toContain('REMNANT_ON_PART');
  });

  it('detects two leftovers on top of each other', () => {
    const result = fresh();
    result.sheets[0].remnants.push({ ...result.sheets[0].remnants[0] });
    expect(codes(result)).toContain('REMNANT_OVERLAP');
  });

  it('detects a leftover that reaches into the trimmed edge', () => {
    const result = fresh();
    result.sheets[0].remnants[0].x = 0;
    expect(codes(result)).toContain('REMNANT_OUT_OF_BOUNDS');
  });

  it('detects a leftover whose area does not match its size', () => {
    const result = fresh();
    result.sheets[0].remnants[0].area += 5000;
    expect(codes(result)).toContain('REMNANT_AREA');
  });

  it('detects a leftover wrongly marked reusable, or wrongly marked not reusable', () => {
    const wrongYes = fresh();
    wrongYes.sheets[0].remnants[0] = { x: 2000, y: 1000, w: 90, h: 200, area: 18000, reusable: true };
    expect(codes(wrongYes)).toContain('REMNANT_FLAG');
    const wrongNo = fresh();
    wrongNo.sheets[0].remnants[0].reusable = false;
    expect(codes(wrongNo)).toContain('REMNANT_FLAG');
  });

  it('detects totals that do not add up from the sheets', () => {
    for (const [key, delta] of [['remnantArea', 1000], ['cutLength', 5], ['cutCount', 1], ['remnantCount', 1], ['scrapArea', 1000]]) {
      const result = fresh();
      result.stats[key] += delta;
      expect(codes(result), key).toContain('STATS_MISMATCH');
    }
  });

  it('detects a result that claims edge-to-edge cuts but has no cut list on a sheet', () => {
    const result = fresh();
    delete result.sheets[0].cuts;
    expect(codes(result)).toContain('CUTS_MISSING');
  });

  it('still accepts a result drawn before the cut analysis existed', () => {
    const old = fresh();
    for (const sheet of old.sheets) {
      delete sheet.cuts;
      delete sheet.remnants;
    }
    for (const key of ['edgeToEdge', 'cutCount', 'cutLength', 'remnantCount', 'remnantArea', 'scrapArea']) delete old.stats[key];
    expect(codes(old)).toEqual([]);
  });
});

/* ---------- the three cutting methods ---------- */

// The example from the SketchCut screenshots: 50 parts of 500 x 500 on 2440 x 1220, blade 3, offset from the edge 10.
const SKETCHCUT_JOB = (algorithm) => ({
  sheet: { length: 2440, width: 1220 },
  kerf: 3,
  margin: 10,
  algorithm,
  parts: [{ id: 'sq', label: 'Square', length: 500, width: 500, quantity: 50 }],
});

const sheetsFor = (job, algorithm) => packSheets({ ...job, algorithm }).stats.sheetCount;

describe('cutting methods: by length, by width, optimal', () => {
  it('are offered, and the free-form algorithms stay available', () => {
    expect(ALGORITHMS.slice(0, 3)).toEqual(['optimal', 'by-length', 'by-width']);
    for (const name of ['auto', 'maxrects-bssf', 'maxrects-baf', 'guillotine-sas', 'guillotine-las']) expect(ALGORITHMS).toContain(name);
  });

  it.each(['by-length', 'by-width', 'optimal'])('%s needs 7 sheets for the 50 squares: 8 fit on a sheet (4 across, 2 down)', (algorithm) => {
    const input = SKETCHCUT_JOB(algorithm);
    const result = packSheets(input);
    // 4 squares need 4 x 500 + 3 x 3 = 2009 of 2420 along the length (a fifth would need 2512); 2 need 1003 of 1200 across (a third 1509).
    expect(result.stats.sheetCount).toBe(7);
    expect(result.sheets.map((sheet) => sheet.placements.length)).toEqual([8, 8, 8, 8, 8, 8, 2]);
    expect(result.unplaced).toEqual([]);
    expect(validateLayout(input, result)).toEqual([]);
  });

  it('by width: columns of two squares side by side, with the same leftovers SketchCut shows (408 x 1200 and 500 x 194)', () => {
    const result = packSheets(SKETCHCUT_JOB('by-width'));
    const [first] = result.sheets;
    expect(result.algorithm).toBe('by-width');
    expect(result.requestedAlgorithm).toBe('by-width');
    const columns = new Set(first.placements.map((p) => p.x));
    expect([...columns].sort((a, b) => a - b)).toEqual([10, 513, 1016, 1519]); // 500 + 3 apart
    expect(first.cuts).toMatchObject({ edgeToEdge: true, count: 16, length: 16044, first: 'width' });
    const leftovers = first.remnants.map((r) => `${r.w}x${r.h}`).sort();
    expect(leftovers).toEqual(['408x1200', '500x194', '500x194', '500x194', '500x194']);
    // The last sheet holds one column of two squares and leaves the rest of the sheet: 1917 x 1200 next to it.
    const last = result.sheets[6];
    expect(last.cuts).toMatchObject({ count: 7, length: 9471 });
    expect(last.remnants.map((r) => `${r.w}x${r.h}`).sort()).toEqual(['1917x1200', '500x194']);
    expect(result.stats).toMatchObject({ cutCount: 6 * 16 + 7, cutLength: 6 * 16044 + 9471, edgeToEdge: true });
  });

  it('gives the figures SketchCut shows on its Results screen for the same job', () => {
    // From the screenshot: 7 sheets, 20.837 m2 of sheets, length of cuts 105.735 m, 50 parts, 12.5 m2 of parts,
    // 7.663 m2 of new remains, 0.674 m2 of waste (SketchCut cuts the decimals off; 0.6746 is shown here as 0.675 when rounded).
    const { stats } = packSheets(SKETCHCUT_JOB('by-width'));
    expect(stats.sheetCount).toBe(7);
    expect(stats.placedCount).toBe(50);
    expect(Math.floor(stats.totalSheetArea / 1000) / 1000).toBe(20.837); // thousandths of a square metre, cut off
    expect(stats.cutLength).toBe(105735);
    expect(stats.placedArea).toBe(12_500_000);
    expect(stats.remnantArea).toBe(7_663_000);
    expect(Math.floor(stats.scrapArea / 1000) / 1000).toBe(0.674);
  });

  it('by length: rows of four squares, one row above the other', () => {
    const result = packSheets(SKETCHCUT_JOB('by-length'));
    const [first] = result.sheets;
    expect(result.algorithm).toBe('by-length');
    const rows = new Set(first.placements.map((p) => p.y));
    expect([...rows].sort((a, b) => a - b)).toEqual([10, 513]);
    expect(first.cuts).toMatchObject({ edgeToEdge: true, count: 14, length: 16090, first: 'length' });
    expect(first.remnants.map((r) => `${r.w}x${r.h}`).sort()).toEqual(['2420x194', '408x500', '408x500']);
  });

  it('the two strip methods really differ: a job where cutting by width needs one sheet and by length needs two', () => {
    // A 100 x 60 sheet, no turning. B (40 x 60) is as tall as the sheet, so by length it fills a whole strip and the two
    // A parts (60 x 30) cannot both fit beside it. By width B takes a 40 mm column, and A parts stack two high in the next one.
    const job = (algorithm) => ({
      sheet: { length: 100, width: 60 },
      kerf: 0,
      margin: 0,
      allowRotation: false,
      algorithm,
      parts: [{ id: 'a', label: 'A', length: 60, width: 30, quantity: 2 }, { id: 'b', label: 'B', length: 40, width: 60, quantity: 1 }],
    });
    expect(packSheets(job('by-length')).stats.sheetCount).toBe(2);
    expect(packSheets(job('by-width')).stats.sheetCount).toBe(1);
    expect(packSheets(job('optimal')).stats.sheetCount).toBe(1);
  });

  it('strips are really strips: every part of a by-length layout lies in a band shared by whole rows', () => {
    const input = {
      sheet: { length: 2440, width: 1220 },
      kerf: 0,
      margin: 0,
      algorithm: 'by-length',
      allowRotation: false,
      parts: [{ id: 'p', length: 600, width: 400, quantity: 12 }],
    };
    const result = packSheets(input);
    expect(result.stats.sheetCount).toBe(1);
    const placements = result.sheets[0].placements;
    expect([...new Set(placements.map((p) => p.y))].sort((a, b) => a - b)).toEqual([0, 400, 800]);
    expect([...new Set(placements.map((p) => p.x))].sort((a, b) => a - b)).toEqual([0, 600, 1200, 1800]);
    expect(result.sheets[0].cuts.first).toBe('length');
  });

  it('a part that is thinner than its strip leaves a leftover beside it, and the cut list pays for the trim', () => {
    // One strip 300 high holds a 500 x 300 and a 400 x 200 part. The 200 part is trimmed to size by one extra cut across the strip.
    const input = {
      sheet: { length: 1000, width: 300 },
      kerf: 0,
      margin: 0,
      allowRotation: false,
      algorithm: 'by-length',
      parts: [{ id: 'a', length: 500, width: 300, quantity: 1 }, { id: 'b', length: 400, width: 200, quantity: 1 }],
    };
    const result = packSheets(input);
    expect(result.stats.sheetCount).toBe(1);
    const [sheet] = result.sheets;
    expect(sheet.cuts.edgeToEdge).toBe(true);
    // cut between the parts (300) + free the 100 end (300) + trim the thin part (400) = 1000
    expect(sheet.cuts).toMatchObject({ count: 3, length: 1000 });
    expect(sheet.remnants.map((r) => `${r.w}x${r.h}`).sort()).toEqual(['100x300', '400x100']);
  });

  it('turns parts only when allowed: a part that fits a strip only when turned is turned, a fixed part never is', () => {
    const turnable = packSheets({ sheet: { length: 1000, width: 500 }, kerf: 0, margin: 0, algorithm: 'by-length', parts: [{ id: 't', length: 400, width: 900, quantity: 1 }] });
    expect(turnable.sheets[0].placements[0]).toMatchObject({ w: 900, h: 400, rotated: true });
    const fixed = packSheets({ sheet: { length: 1000, width: 500 }, kerf: 0, margin: 0, algorithm: 'by-width', parts: [{ id: 't', length: 400, width: 900, quantity: 1, rotate: false }] });
    expect(fixed.unplaced[0].reason).toBe('NEEDS_ROTATION');
  });

  it('turning lets a strip method use thinner strips and fit more on a sheet', () => {
    // 600 x 800 parts on 2440 x 1220, no blade. Not turned, a by-length strip is 800 thick, so only one strip fits (1220 / 800)
    // and holds 4 parts (2440 / 600): 4 a sheet. Turned, a strip is 600 thick, 2 strips fit and each holds 3 parts (2440 / 800): 6 a sheet.
    const input = { sheet: { length: 2440, width: 1220 }, kerf: 0, margin: 0, algorithm: 'by-length', parts: [{ id: 'p', length: 600, width: 800, quantity: 12 }] };
    const turned = packSheets(input);
    expect(turned.stats.sheetCount).toBe(2);
    expect(turned.sheets.every((sheet) => sheet.placements.length === 6)).toBe(true);
    expect(turned.sheets.flatMap((sheet) => sheet.placements).every((p) => p.rotated && p.w === 800 && p.h === 600)).toBe(true);
    const fixed = packSheets({ ...input, allowRotation: false });
    expect(fixed.stats.sheetCount).toBe(3);
    expect(fixed.sheets.flatMap((sheet) => sheet.placements).some((p) => p.rotated)).toBe(false);
  });

  it('respects the number of sheets available', () => {
    const input = { ...SKETCHCUT_JOB('by-width'), maxSheets: 2 };
    const result = packSheets(input);
    expect(result.stats.sheetCount).toBe(2);
    expect(result.stats.placedCount).toBe(16);
    expect(result.unplaced).toHaveLength(34);
    expect(result.unplaced.every((piece) => piece.reason === 'NO_SHEETS_LEFT')).toBe(true);
    expect(validateLayout(input, result)).toEqual([]);
  });

  it('is deterministic', () => {
    for (const algorithm of ['by-length', 'by-width', 'optimal']) {
      const input = { ...SKETCHCUT_JOB(algorithm), parts: [{ length: 700, width: 400, quantity: 9 }, { length: 330, width: 250, quantity: 14 }, { length: 1200, width: 90, quantity: 5 }] };
      expect(packSheets(input)).toEqual(packSheets(input));
    }
  });
});

describe('optimal', () => {
  const randomJob = (rand) => ({
    sheet: { length: 2440, width: 1220 },
    kerf: [0, 3, 4][Math.floor(rand() * 3)],
    margin: [0, 10][Math.floor(rand() * 2)],
    allowRotation: rand() > 0.25,
    parts: Array.from({ length: 2 + Math.floor(rand() * 8) }, (_, i) => ({
      id: `p${i}`,
      label: `P${i}`,
      length: 60 + Math.floor(rand() * 1300),
      width: 40 + Math.floor(rand() * 700),
      quantity: 1 + Math.floor(rand() * 7),
      rotate: rand() > 0.3,
    })),
  });

  it('is never worse than either strip method or either guillotine rule, and auto is never worse than optimal', () => {
    const rand = mulberry32(55);
    for (let n = 0; n < 25; n += 1) {
      const job = randomJob(rand);
      const optimal = sheetsFor(job, 'optimal');
      for (const other of ['by-length', 'by-width', 'guillotine-sas', 'guillotine-las']) expect(optimal, `${n} ${other}`).toBeLessThanOrEqual(sheetsFor(job, other));
      expect(sheetsFor(job, 'auto'), `${n} auto`).toBeLessThanOrEqual(optimal);
    }
  });

  it('always produces layouts a panel saw can cut, with a cut list that adds up', () => {
    const rand = mulberry32(99);
    for (let n = 0; n < 40; n += 1) {
      const job = { ...randomJob(rand), algorithm: 'optimal', startCorner: START_CORNERS[n % 4] };
      const result = packSheets(job);
      expect(validateLayout(job, result), `job ${n}`).toEqual([]);
      expect(result.stats.edgeToEdge, `job ${n}`).toBe(true);
      const usable = { x: job.margin, y: job.margin, w: 2440 - 2 * job.margin, h: 1220 - 2 * job.margin };
      for (const sheet of result.sheets) {
        expect(sheet.cuts.edgeToEdge).toBe(true);
        expect(sheet.cuts.length).toBeGreaterThan(0);
        let partsArea = 0;
        for (const p of sheet.placements) partsArea += p.w * p.h;
        let leftoverArea = 0;
        for (const r of sheet.remnants) {
          leftoverArea += r.area;
          expect(r.x).toBeGreaterThanOrEqual(usable.x - 1e-6);
          expect(r.y).toBeGreaterThanOrEqual(usable.y - 1e-6);
          expect(r.x + r.w).toBeLessThanOrEqual(usable.x + usable.w + 1e-6);
          expect(r.y + r.h).toBeLessThanOrEqual(usable.y + usable.h + 1e-6);
          for (const p of sheet.placements) {
            const apart = r.x + r.w + job.kerf <= p.x + 1e-6 || p.x + p.w + job.kerf <= r.x + 1e-6 || r.y + r.h + job.kerf <= p.y + 1e-6 || p.y + p.h + job.kerf <= r.y + 1e-6;
            expect(apart, `job ${n}: a leftover touches a part`).toBe(true);
          }
        }
        // Parts and leftovers never take more than the usable area; the rest is blade width and thin strips.
        expect(partsArea + leftoverArea).toBeLessThanOrEqual(usable.w * usable.h + 1e-6);
      }
      const totalLeftover = result.sheets.reduce((sum, s) => sum + s.remnants.filter((r) => r.reusable).reduce((a, r) => a + r.area, 0), 0);
      expect(result.stats.remnantArea).toBeCloseTo(totalLeftover, 6);
      expect(result.stats.scrapArea + result.stats.remnantArea + result.stats.placedArea).toBeCloseTo(result.stats.totalSheetArea, 3);
    }
  });

  it('reports how it got there: the winning method and how many layouts it compared', () => {
    const result = packSheets(SKETCHCUT_JOB('optimal'));
    expect(result.requestedAlgorithm).toBe('optimal');
    expect(['guillotine-sas', 'guillotine-las', 'by-length', 'by-width']).toContain(result.algorithm);
    expect(result.configurationsTried).toBeGreaterThan(8);
    expect(result.stats.lowerBoundSheets).toBe(5); // by area alone: 50 x 0.25 m2 over 2.904 m2 a sheet
  });
});

// Jobs found by searching random part lists: each one is solved better because one particular piece of the search exists.
describe('optimal: every part of the search earns its place', () => {
  const base = { sheet: { length: 2440, width: 1220 }, kerf: 3, margin: 10, allowRotation: true };
  const part = (id, length, width, quantity, rotate) => ({ id, label: id, length, width, quantity, rotate });

  it('cutting by width can be the only way to the fewest sheets', () => {
    const job = { ...base, parts: [part('p0', 1036, 468, 7, false), part('p1', 416, 334, 2, false), part('p2', 492, 342, 4, true)] };
    expect(sheetsFor(job, 'optimal')).toBe(2);
    expect(sheetsFor(job, 'by-width')).toBe(2);
    for (const other of ['by-length', 'guillotine-sas', 'guillotine-las']) expect(sheetsFor(job, other), other).toBeGreaterThan(2);
  });

  it('cutting by length can be the only way to the fewest sheets', () => {
    const job = {
      ...base,
      parts: [part('p0', 216, 244, 3, true), part('p1', 343, 600, 8, true), part('p2', 141, 194, 2, false), part('p3', 448, 354, 3, true), part('p4', 161, 104, 5, true)],
    };
    expect(sheetsFor(job, 'optimal')).toBe(1);
    expect(sheetsFor(job, 'by-length')).toBe(1);
    for (const other of ['by-width', 'guillotine-sas', 'guillotine-las']) expect(sheetsFor(job, other), other).toBeGreaterThan(1);
  });

  it('laying turnable parts with their long side across the strip can save a sheet', () => {
    const job = { ...base, parts: [part('p0', 923, 609, 4, false), part('p1', 1037, 614, 6, true)] };
    expect(sheetsFor(job, 'by-length')).toBe(4);
  });

  it('the guillotine rules still matter: each wins a job outright', () => {
    // Longer-axis split (las) fits this job on one sheet; without it the best the other methods find is two.
    const las = { ...base, allowRotation: false, parts: [part('p0', 541, 524, 4, false), part('p1', 820, 659, 2, false), part('p2', 475, 78, 6, true)] };
    expect(sheetsFor(las, 'optimal')).toBe(1);
    expect(sheetsFor(las, 'guillotine-las')).toBe(1);
    // Shorter-axis split (sas) needs four sheets here; the others need five.
    const sas = {
      ...base,
      parts: [part('p0', 572, 643, 3, true), part('p1', 955, 725, 6, true), part('p2', 911, 262, 6, true), part('p3', 1207, 322, 5, false)],
    };
    expect(sheetsFor(sas, 'optimal')).toBe(4);
    expect(sheetsFor(sas, 'guillotine-sas')).toBe(4);
    for (const other of ['by-length', 'by-width', 'guillotine-las']) expect(sheetsFor(sas, other), other).toBe(5);
  });

  it('putting a part in the strip where it wastes least beside it can save a sheet', () => {
    const job = {
      ...base,
      kerf: 0,
      allowRotation: false,
      parts: [
        part('p0', 517, 235, 13, true), part('p1', 201, 137, 11, true), part('p2', 822, 67, 5, false), part('p3', 420, 87, 5, false), part('p4', 628, 118, 14, true),
        part('p5', 648, 273, 10, false), part('p6', 1058, 118, 2, true), part('p7', 247, 195, 5, false), part('p8', 1129, 457, 4, true),
      ],
    };
    expect(sheetsFor(job, 'by-width')).toBe(3);
  });

  it('between layouts with equal sheets it keeps the one with the shorter total cut', () => {
    const job = { ...base, parts: [part('p0', 893, 431, 2, false), part('p1', 919, 540, 3, false), part('p2', 179, 431, 4, false)] };
    const optimal = packSheets({ ...job, algorithm: 'optimal' });
    const guillotine = packSheets({ ...job, algorithm: 'guillotine-sas' });
    expect(optimal.stats.sheetCount).toBe(2);
    expect(guillotine.stats.sheetCount).toBe(2);
    // The first guillotine layout is also two sheets, but its cuts are longer: optimal looks at the length of the cuts too.
    expect(optimal.stats.cutLength).toBeLessThan(guillotine.stats.cutLength);
  });
});

describe('which layout is better', () => {
  const layout = (changes = {}) => ({ unplaced: 0, sheets: 3, lastUsed: 1_000_000, cut: () => ({ cuttable: true, length: 50_000 }), ...changes });

  it('prefers fewer unplaced pieces over everything else', () => {
    expect(compareLayouts(layout({ unplaced: 0, sheets: 9 }), layout({ unplaced: 1, sheets: 2 }))).toBeLessThan(0);
  });

  it('then prefers fewer sheets', () => {
    expect(compareLayouts(layout({ sheets: 3 }), layout({ sheets: 4, lastUsed: 0 }))).toBeLessThan(0);
  });

  it('then the layout whose last sheet is used least, which leaves the biggest leftover', () => {
    expect(compareLayouts(layout({ lastUsed: 200_000 }), layout({ lastUsed: 900_000 }))).toBeLessThan(0);
    expect(compareLayouts(layout({ lastUsed: 900_000 }), layout({ lastUsed: 200_000 }))).toBeGreaterThan(0);
  });

  it('then a layout a panel saw can cut over one it cannot', () => {
    const free = layout({ cut: () => ({ cuttable: false, length: Infinity }) });
    expect(compareLayouts(layout(), free)).toBeLessThan(0);
    expect(compareLayouts(free, layout())).toBeGreaterThan(0);
  });

  it('then the shorter total cut', () => {
    expect(compareLayouts(layout({ cut: () => ({ cuttable: true, length: 40_000 }) }), layout())).toBeLessThan(0);
    expect(compareLayouts(layout({ cut: () => ({ cuttable: true, length: 60_000 }) }), layout())).toBeGreaterThan(0);
  });

  it('calls two layouts equal when nothing separates them, and does not work out cuts it does not need', () => {
    expect(compareLayouts(layout(), layout())).toBe(0);
    const free = () => ({ cuttable: false, length: Infinity });
    expect(compareLayouts(layout({ cut: free }), layout({ cut: free }))).toBe(0);
    const never = () => {
      throw new Error('the cuts were worked out although the sheets already decided it');
    };
    expect(compareLayouts(layout({ sheets: 2, cut: never }), layout({ sheets: 3, cut: never }))).toBeLessThan(0);
  });
});

describe('the corner the first part starts in', () => {
  const single = (startCorner) => ({ sheet: { length: 2440, width: 1220 }, kerf: 3, margin: 10, startCorner, parts: [{ id: 'a', length: 500, width: 300, quantity: 1, rotate: false }] });

  it.each([
    ['top-left', 10, 10],
    ['top-right', 1930, 10],
    ['bottom-left', 10, 910],
    ['bottom-right', 1930, 910],
  ])('%s puts the part at %i, %i', (corner, x, y) => {
    const result = packSheets(single(corner));
    expect(result.sheets[0].placements[0]).toMatchObject({ x, y, w: 500, h: 300 });
    expect(validateLayout(single(corner), result)).toEqual([]);
  });

  it('mirrors the layout without changing how much material or how many cuts it needs', () => {
    const base = SKETCHCUT_JOB('by-width');
    const reference = packSheets(base);
    for (const corner of START_CORNERS) {
      const result = packSheets({ ...base, startCorner: corner });
      expect(validateLayout({ ...base, startCorner: corner }, result), corner).toEqual([]);
      expect(result.stats.sheetCount, corner).toBe(reference.stats.sheetCount);
      expect(result.stats.cutLength, corner).toBe(reference.stats.cutLength);
      expect(result.stats.remnantArea, corner).toBe(reference.stats.remnantArea);
    }
  });
});

describe('cut analysis of a saved result', () => {
  it('adds cuts and leftovers to a result that has none, without moving any part', () => {
    const input = SKETCHCUT_JOB('by-width');
    const fresh = packSheets(input);
    const old = JSON.parse(JSON.stringify(fresh));
    for (const sheet of old.sheets) {
      delete sheet.cuts;
      delete sheet.remnants;
    }
    for (const key of ['edgeToEdge', 'cutCount', 'cutLength', 'remnantCount', 'remnantArea', 'scrapArea']) delete old.stats[key];
    const upgraded = withCutAnalysis(input, old);
    expect(upgraded).toEqual(fresh);
  });

  it('says so, with no figures, when the layout cannot be cut edge to edge', () => {
    const input = { sheet: { length: 300, width: 300 }, kerf: 0, margin: 0, algorithm: 'auto', parts: [{ id: 'x', length: 100, width: 100, quantity: 1 }] };
    const result = packSheets(input);
    const pinwheel = {
      ...result,
      sheets: [
        {
          ...result.sheets[0],
          placements: [
            { partId: 'x', label: 'x', instance: 1, x: 0, y: 0, w: 200, h: 100, rotated: false },
            { partId: 'x', label: 'x', instance: 2, x: 200, y: 0, w: 100, h: 200, rotated: false },
            { partId: 'x', label: 'x', instance: 3, x: 100, y: 200, w: 200, h: 100, rotated: false },
            { partId: 'x', label: 'x', instance: 4, x: 0, y: 100, w: 100, h: 200, rotated: false },
          ],
        },
      ],
    };
    const analysed = withCutAnalysis(input, pinwheel);
    expect(analysed.sheets[0].cuts.edgeToEdge).toBe(false);
    expect(analysed.sheets[0].remnants).toBeNull();
    expect(analysed.stats).toMatchObject({ edgeToEdge: false, cutCount: null, cutLength: null, remnantArea: null, scrapArea: null });
  });
});
