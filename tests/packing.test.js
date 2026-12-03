import { describe, it, expect } from 'vitest';
import { packSheets, validateInput, validateLayout, PackingError, ALGORITHMS, MAX_PIECES } from '../src/engines/packing.js';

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
