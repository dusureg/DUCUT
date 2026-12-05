import { describe, it, expect } from 'vitest';
import { cutSize, areaM2, volumeM3, bandedEdges, summarizeParts, findDuplicateParts, checkParts, fitsSheet, partsToCuttingJobs } from '../src/engines/parts.js';
import { analyzeEdgeBanding, DEFAULT_WASTE_PERCENT } from '../src/engines/edge-banding.js';
import { pieceCode, expandPieces, lookupPiece, edgeGroups, labelData, numberWidth } from '../src/engines/identification.js';

const P = (id, extra = {}) => ({ id, projectId: 'PRJ-1', name: 'Door', materialId: 'PLY-A', length: 720, width: 396, thickness: 18, quantity: 1, ...extra });

describe('cutSize, area and volume', () => {
  it('adds both allowances once to each dimension', () => {
    expect(cutSize(P('a', { cuttingAllowance: 2, machiningAllowance: 1 }))).toEqual({ length: 723, width: 399 });
  });
  it('is the finished size when there are no allowances', () => {
    expect(cutSize(P('a'))).toEqual({ length: 720, width: 396 });
  });
  it('does not accumulate float noise', () => {
    expect(cutSize(P('a', { length: 100.1, cuttingAllowance: 0.2 })).length).toBe(100.3);
  });
  it('computes finished area in m2 and volume in m3', () => {
    expect(areaM2(P('a'))).toBeCloseTo(0.28512, 10);
    expect(volumeM3(P('a'))).toBeCloseTo(0.00513216, 12);
  });
  it('lists banded sides with the right length: north and south use the length, east and west the width', () => {
    const part = P('a', { edgeNorth: 'B1', edgeSouth: 'B1', edgeEast: 'B2' });
    expect(bandedEdges(part)).toEqual([
      { key: 'edgeNorth', letter: 'N', bandId: 'B1', lengthMm: 720 },
      { key: 'edgeSouth', letter: 'S', bandId: 'B1', lengthMm: 720 },
      { key: 'edgeEast', letter: 'E', bandId: 'B2', lengthMm: 396 },
    ]);
  });
});

describe('summarizeParts', () => {
  const parts = [
    P('p1', { quantity: 2, edgeNorth: 'B1', edgeSouth: 'B1' }),
    P('p2', { quantity: 3 }),
    P('p3', { name: 'Top', materialId: 'PLY-B', length: 2000, width: 600, thickness: 25, edgeEast: 'B1' }),
  ];
  const s = summarizeParts(parts);

  it('totals lines, pieces, area and volume with hand-checked numbers', () => {
    expect(s.lines).toBe(3);
    expect(s.pieces).toBe(6);
    expect(s.area).toBeCloseTo(5 * 0.28512 + 1.2, 6); // 2.6256
    expect(s.volume).toBeCloseTo(5 * 0.00513216 + 0.03, 8); // 0.0556608
  });
  it('groups by material', () => {
    expect(s.byMaterial.map((m) => [m.materialId, m.lines, m.pieces])).toEqual([['PLY-A', 2, 5], ['PLY-B', 1, 1]]);
  });
  it('groups by thickness in ascending order', () => {
    expect(s.byThickness.map((t) => [t.thickness, t.pieces])).toEqual([[18, 5], [25, 1]]);
  });
  it('groups identical dimensions across lines', () => {
    expect(s.byDimensions).toHaveLength(2);
    expect(s.byDimensions[0]).toMatchObject({ length: 720, width: 396, thickness: 18, lines: 2, pieces: 5 });
  });
  it('counts edge-banding requirements', () => {
    expect(s.edgeBanding).toEqual({ bandedPieces: 3, bandedEdges: 5, unbandedPieces: 3, edgesBySide: { N: 2, S: 2, E: 1, W: 0 } });
  });
  it('returns zeros for no parts', () => {
    expect(summarizeParts([])).toMatchObject({ lines: 0, pieces: 0, area: 0, volume: 0, byMaterial: [], byThickness: [], byDimensions: [] });
  });
  it('treats a missing quantity as one piece', () => {
    expect(summarizeParts([{ ...P('x'), quantity: undefined }]).pieces).toBe(1);
  });
});

describe('findDuplicateParts', () => {
  it('finds the same part entered twice, ignoring quantity, notes, case and extra spaces', () => {
    const groups = findDuplicateParts([P('a', { quantity: 2, notes: 'x' }), P('b', { name: '  door ', quantity: 3 }), P('c', { name: 'Shelf' })]);
    expect(groups).toHaveLength(1);
    expect(groups[0].parts.map((p) => p.id)).toEqual(['a', 'b']);
    expect(groups[0].totalQuantity).toBe(5);
  });
  it('does not mix parts that differ in size, material, grain, colour, edges, allowance or project', () => {
    const base = P('a');
    const others = [
      P('b', { length: 721 }), P('c', { materialId: 'PLY-B' }), P('d', { grain: 'along' }), P('e', { color: 'Oak' }),
      P('f', { edgeNorth: 'B1' }), P('g', { cuttingAllowance: 1 }), P('h', { projectId: 'PRJ-2' }), P('i', { thickness: 19 }),
    ];
    expect(findDuplicateParts([base, ...others])).toEqual([]);
  });
  it('treats a missing grain as none and a missing surface as any', () => {
    expect(findDuplicateParts([P('a', { grain: 'none', surface: 'any' }), P('b')])).toHaveLength(1);
  });
  it('orders groups and members by id', () => {
    const groups = findDuplicateParts([P('p10', { name: 'B' }), P('p2', { name: 'B' }), P('p3', { name: 'A' }), P('p1', { name: 'A' })]);
    expect(groups.map((g) => g.parts.map((p) => p.id))).toEqual([['p1', 'p3'], ['p2', 'p10']]);
  });
});

describe('fitsSheet and checkParts', () => {
  const sheet = { length: 2440, width: 1220 };
  it('fits a normal part', () => expect(fitsSheet(P('a'), sheet)).toBe(true));
  it('turns a part without grain when that is needed', () => {
    expect(fitsSheet(P('a', { length: 1200, width: 2400 }), sheet)).toBe(true);
  });
  it('does not turn a part with grain along its length', () => {
    expect(fitsSheet(P('a', { length: 1200, width: 2400, grain: 'along' }), sheet)).toBe(false);
  });
  it('puts the width along the sheet for grain across', () => {
    expect(fitsSheet(P('a', { length: 1200, width: 2400, grain: 'across' }), sheet)).toBe(true);
    expect(fitsSheet(P('a', { length: 2400, width: 1200, grain: 'across' }), sheet)).toBe(false);
  });
  it('counts the allowance: exactly the sheet fits, one millimetre more does not', () => {
    expect(fitsSheet(P('a', { length: 2438, cuttingAllowance: 2 }), sheet)).toBe(true);
    expect(fitsSheet(P('a', { length: 2439, cuttingAllowance: 2 }), sheet)).toBe(false);
  });

  const lookup = (id) => (id === 'PLY-A' ? { name: 'Birch 18', thickness: 18, sheet } : id === 'TS-1' ? { name: 'Oak', thickness: null, sheet: null } : null);
  it('warns about a thickness that differs from the material', () => {
    expect(checkParts([P('a', { thickness: 12 })], lookup)).toEqual([
      { partId: 'a', code: 'THICKNESS_MISMATCH', params: { material: 'Birch 18', partThickness: 12, materialThickness: 18 } },
    ]);
  });
  it('allows a difference smaller than 0.01 mm', () => {
    expect(checkParts([P('a', { thickness: 18.005 })], lookup)).toEqual([]);
  });
  it('warns when the cut size cannot lie on the sheet', () => {
    const [w] = checkParts([P('a', { length: 2500, width: 1300 })], lookup);
    expect(w).toMatchObject({ partId: 'a', code: 'EXCEEDS_SHEET', params: { length: 2500, width: 1300, sheetLength: 2440, sheetWidth: 1220 } });
  });
  it('warns about a material that no longer exists', () => {
    expect(checkParts([P('a', { materialId: 'PLY-GONE' })], lookup)).toEqual([{ partId: 'a', code: 'MATERIAL_MISSING', params: { material: 'PLY-GONE' } }]);
  });
  it('has nothing to say about timber, which has no sheet size or fixed thickness', () => {
    expect(checkParts([P('a', { materialId: 'TS-1', thickness: 40, length: 5000 })], lookup)).toEqual([]);
  });
});

describe('partsToCuttingJobs', () => {
  const lookup = (id) => (id === 'PLY-A' ? { name: 'Birch', sheet: { length: 2440, width: 1220 } } : id === 'PAN-B' ? { name: 'MDF', sheet: null } : null);
  const parts = [
    P('KIT-002', { name: 'Side', length: 800, width: 500, quantity: 2, grain: 'along' }),
    P('KIT-001', { name: 'Door', quantity: 4, cuttingAllowance: 1 }),
    P('KIT-003', { name: 'Back', materialId: 'PAN-B', thickness: 6, length: 700, width: 500 }),
    P('KIT-004', { name: 'Rail', thickness: 12, length: 900, width: 60 }),
    P('KIT-005', { name: 'Panel', length: 1000, width: 400, grain: 'across' }),
  ];
  const jobs = partsToCuttingJobs(parts, lookup);

  it('makes one job per material and thickness', () => {
    expect(jobs.map((j) => [j.materialName, j.thickness, j.pieces])).toEqual([['Birch', 12, 1], ['Birch', 18, 7], ['MDF', 6, 1]]);
  });
  it('uses the sheet size of the material, or null when it has none', () => {
    expect(jobs[0].sheet).toEqual({ length: 2440, width: 1220 });
    expect(jobs[2].sheet).toBeNull();
  });
  it('gives cut sizes, quantities and rotation rights, rows ordered by code', () => {
    expect(jobs[1].rows).toEqual([
      { label: 'KIT-001 Door', length: 721, width: 397, quantity: 4, rotate: true },
      { label: 'KIT-002 Side', length: 800, width: 500, quantity: 2, rotate: false },
      { label: 'KIT-005 Panel', length: 400, width: 1000, quantity: 1, rotate: false }, // grain across: width runs along the sheet
    ]);
  });
  it('falls back to the id when the material is unknown', () => {
    const [job] = partsToCuttingJobs([P('x', { materialId: 'GONE' })], () => null);
    expect(job.materialName).toBe('GONE');
    expect(job.sheet).toBeNull();
  });
});

/* ---------- edge banding ---------- */

const bandA = { id: 'A', name: 'PVC white', category: 'edge-banding', unit: 'm', unitPrice: 4.5, currency: 'EGP', bandMaterial: 'pvc', color: 'White', bandThickness: 1, productCode: 'W1' };
const bandB = { id: 'B', name: 'ABS oak', category: 'edge-banding', unit: 'm', unitPrice: 6, currency: 'EGP', bandMaterial: 'abs', color: 'Oak', bandThickness: 2, wastePercent: 5 };
const bands = new Map([bandA, bandB].map((b) => [b.id, b]));

describe('analyzeEdgeBanding', () => {
  // 2 pieces of 720x396: north+south band A (2 x 720 x 2 = 2880 mm), east band B (2 x 396 = 792 mm)
  const parts = [P('p1', { quantity: 2, edgeNorth: 'A', edgeSouth: 'A', edgeEast: 'B' })];
  const r = analyzeEdgeBanding(parts, bands);

  it('measures net length per product, with hand-checked numbers', () => {
    const a = r.products.find((p) => p.id === 'A');
    const b = r.products.find((p) => p.id === 'B');
    expect(a.netM).toBe(2.88);
    expect(b.netM).toBe(0.792);
    expect(r.netM).toBe(3.672);
  });
  it('adds the default waste to products without their own, and uses the product waste when set', () => {
    expect(DEFAULT_WASTE_PERCENT).toBe(10);
    const a = r.products.find((p) => p.id === 'A');
    const b = r.products.find((p) => p.id === 'B');
    expect(a.wastePercent).toBe(10);
    expect(a.requiredM).toBe(3.168); // 2.88 x 1.10
    expect(b.wastePercent).toBe(5);
    expect(b.requiredM).toBe(0.8316); // 0.792 x 1.05
    expect(r.requiredM).toBe(3.9996);
    expect(r.wasteM).toBe(0.3276);
  });
  it('lets the caller change the default waste', () => {
    const r2 = analyzeEdgeBanding(parts, bands, { defaultWastePercent: 0 });
    expect(r2.products.find((p) => p.id === 'A').requiredM).toBe(2.88);
    expect(r2.products.find((p) => p.id === 'B').requiredM).toBe(0.8316); // its own 5 % still applies
  });
  it('estimates the cost from the required length times the price per metre', () => {
    expect(r.products.find((p) => p.id === 'A').cost).toBe(14.26); // 3.168 x 4.5 = 14.256
    expect(r.products.find((p) => p.id === 'B').cost).toBe(4.99); // 0.8316 x 6 = 4.9896
    expect(r.costs).toEqual([{ currency: 'EGP', total: 19.25, products: 2 }]); // from unrounded 19.2456
    expect(r.complete).toBe(true);
    expect(r.warnings).toEqual([]);
  });
  it('groups length by material, thickness and colour', () => {
    expect(r.byMaterial).toEqual([{ key: 'abs', netM: 0.792, requiredM: 0.8316 }, { key: 'pvc', netM: 2.88, requiredM: 3.168 }]);
    expect(r.byThickness.map((g) => g.key)).toEqual([1, 2]);
    expect(r.byColor.map((g) => g.key)).toEqual(['Oak', 'White']);
  });
  it('gives a per-part breakdown', () => {
    expect(r.perPart).toEqual([
      { partId: 'p1', name: 'Door', quantity: 2, netM: 3.672, edges: { edgeNorth: { bandId: 'A', lengthMm: 720 }, edgeSouth: { bandId: 'A', lengthMm: 720 }, edgeEast: { bandId: 'B', lengthMm: 396 }, edgeWest: null } },
    ]);
    expect(r.bandedPieces).toBe(2);
    expect(r.bandedEdges).toBe(6);
  });
  it('merges the same product used by several parts', () => {
    const more = analyzeEdgeBanding([P('a', { edgeNorth: 'A' }), P('b', { edgeWest: 'A', width: 500 })], bands);
    expect(more.products).toHaveLength(1);
    expect(more.products[0].netM).toBe(1.22); // 720 + 500
  });
  it('uses the finished size, not the cut size', () => {
    const withAllowance = analyzeEdgeBanding([P('a', { edgeNorth: 'A', cuttingAllowance: 5 })], bands);
    expect(withAllowance.netM).toBe(0.72);
  });
  it('returns zeros and a complete result for parts without edges', () => {
    expect(analyzeEdgeBanding([P('a')], bands)).toMatchObject({ netM: 0, requiredM: 0, bandedPieces: 0, products: [], costs: [], complete: true, warnings: [] });
  });

  it('gives no cost for a product without a price, and says the total is incomplete', () => {
    const noPrice = new Map([['A', { ...bandA, unitPrice: undefined }], ['B', bandB]]);
    const x = analyzeEdgeBanding(parts, noPrice);
    expect(x.products.find((p) => p.id === 'A').cost).toBeNull();
    expect(x.complete).toBe(false);
    expect(x.unpricedProducts).toBe(1);
    expect(x.warnings).toEqual([{ code: 'NO_PRICE', bandId: 'A' }]);
    expect(x.costs).toEqual([{ currency: 'EGP', total: 4.99, products: 1 }]); // only what is priced
  });
  it('treats a price of zero as a price', () => {
    const free = analyzeEdgeBanding(parts, new Map([['A', { ...bandA, unitPrice: 0 }], ['B', bandB]]));
    expect(free.products.find((p) => p.id === 'A').cost).toBe(0);
    expect(free.complete).toBe(true);
  });
  it('gives no cost when the unit is not a metre', () => {
    const roll = new Map([['A', { ...bandA, unit: 'roll' }], ['B', bandB]]);
    const x = analyzeEdgeBanding(parts, roll);
    expect(x.products.find((p) => p.id === 'A').cost).toBeNull();
    expect(x.warnings).toEqual([{ code: 'UNIT_NOT_METRE', bandId: 'A', unit: 'roll' }]);
    expect(x.complete).toBe(false);
  });
  it('accepts metre spelled in common ways', () => {
    for (const unit of ['m', 'M', ' metre ', 'Meter', 'متر']) {
      const x = analyzeEdgeBanding([P('a', { edgeNorth: 'A' })], new Map([['A', { ...bandA, unit }]]));
      expect(x.products[0].cost, unit).not.toBeNull();
    }
  });
  it('reports a product that no longer exists but still counts its length', () => {
    const x = analyzeEdgeBanding([P('a', { edgeNorth: 'GONE' })], bands);
    expect(x.netM).toBe(0.72);
    expect(x.products[0]).toMatchObject({ id: 'GONE', found: false, name: null, cost: null });
    expect(x.warnings).toContainEqual({ code: 'PRODUCT_MISSING', bandId: 'GONE' });
    expect(x.complete).toBe(false);
  });
  it('reports a material that is not an edge band', () => {
    const x = analyzeEdgeBanding([P('a', { edgeNorth: 'G' })], new Map([['G', { id: 'G', name: 'Glue', category: 'adhesive', unit: 'm', unitPrice: 1 }]]));
    expect(x.warnings).toContainEqual({ code: 'NOT_EDGE_BAND', bandId: 'G' });
  });
  it('never adds different currencies together', () => {
    const usd = new Map([['A', bandA], ['B', { ...bandB, currency: 'USD' }]]);
    const x = analyzeEdgeBanding(parts, usd);
    expect(x.costs).toEqual([{ currency: 'EGP', total: 14.26, products: 1 }, { currency: 'USD', total: 4.99, products: 1 }]);
  });
  it('accepts a lookup function instead of a map', () => {
    expect(analyzeEdgeBanding(parts, (id) => bands.get(id)).netM).toBe(3.672);
  });
});

/* ---------- identification ---------- */

describe('piece codes', () => {
  it('pads the piece number to two digits, or more when the quantity needs it', () => {
    expect([numberWidth(1), numberWidth(99), numberWidth(100), numberWidth(10000)]).toEqual([2, 2, 3, 5]);
    expect(pieceCode('KIT-003', 4, 4)).toBe('KIT-003-04');
    expect(pieceCode('KIT-003', 7, 120)).toBe('KIT-003-007');
    expect(pieceCode('KIT-003', 10000, 10000)).toBe('KIT-003-10000');
  });
  it('expands every part into one piece per unit, ordered by part id then number', () => {
    const pieces = expandPieces([P('KIT-010', { quantity: 2 }), P('KIT-002', { quantity: 3 })]);
    expect(pieces.map((p) => p.code)).toEqual(['KIT-002-01', 'KIT-002-02', 'KIT-002-03', 'KIT-010-01', 'KIT-010-02']);
    expect(pieces[1]).toMatchObject({ partId: 'KIT-002', instance: 2, of: 3 });
  });
  it('never repeats a code, even for ids that look like piece codes', () => {
    const tricky = [P('A', { quantity: 120 }), P('A-01', { quantity: 3 }), P('A-1', { quantity: 12 }), P('A-001', { quantity: 100 }), P('A-01-01'), P('B'), P('B-01', { quantity: 2 })];
    const codes = expandPieces(tricky).map((p) => p.code);
    expect(new Set(codes).size).toBe(codes.length);
    expect(codes).toHaveLength(120 + 3 + 12 + 100 + 1 + 1 + 2);
  });
});

describe('lookupPiece', () => {
  const parts = [P('KIT-001', { quantity: 4 }), P('KIT-002', { quantity: 120 }), P('KIT-003')];

  it('finds every piece by its own code (round trip)', () => {
    for (const piece of expandPieces(parts)) {
      const found = lookupPiece(piece.code, parts);
      expect(found.ok, piece.code).toBe(true);
      expect(found).toMatchObject({ instance: piece.instance, of: piece.of, code: piece.code });
      expect(found.part.id).toBe(piece.partId);
    }
  });
  it('ignores spaces and line breaks that a scanner adds', () => {
    expect(lookupPiece('  KIT-001-02\r\n', parts).ok).toBe(true);
  });
  it('accepts a different letter case when only one part matches', () => {
    expect(lookupPiece('kit-001-02', parts)).toMatchObject({ ok: true, code: 'KIT-001-02' });
  });
  it('prefers an exact match, and refuses a letter-case match that is ambiguous', () => {
    const twins = [P('ABC'), P('abc')];
    expect(lookupPiece('abc-01', twins).part.id).toBe('abc');
    expect(lookupPiece('ABC-01', twins).part.id).toBe('ABC');
    expect(lookupPiece('Abc-01', twins)).toEqual({ ok: false, reason: 'NOT_FOUND' });
  });
  it('does not accept a number with the wrong padding', () => {
    expect(lookupPiece('KIT-001-2', parts)).toEqual({ ok: false, reason: 'NO_SUCH_PIECE' });
    expect(lookupPiece('KIT-002-07', parts)).toEqual({ ok: false, reason: 'NO_SUCH_PIECE' }); // needs three digits
    expect(lookupPiece('KIT-002-007', parts).ok).toBe(true);
  });
  it('reports a piece number that does not exist', () => {
    for (const text of ['KIT-001-00', 'KIT-001-05', 'KIT-001-99']) expect(lookupPiece(text, parts), text).toEqual({ ok: false, reason: 'NO_SUCH_PIECE' });
  });
  it('reports codes that match no part', () => {
    for (const text of ['NOPE-01', 'KIT-001', 'KIT', 'KIT-001-ab', '-01']) expect(lookupPiece(text, parts), text).toEqual({ ok: false, reason: 'NOT_FOUND' });
  });
  it('reports empty input', () => {
    for (const text of ['', '   ', null, undefined]) expect(lookupPiece(text, parts)).toEqual({ ok: false, reason: 'EMPTY' });
  });
  it('does not guess a nearby code', () => {
    expect(lookupPiece('KIT-001-0', parts).ok).toBe(false);
    expect(lookupPiece('KIT-00-01', parts).ok).toBe(false);
  });
});

describe('label data', () => {
  const part = P('KIT-003', { quantity: 2, color: 'Oak', grain: 'along', notes: 'Drill for hinges', edgeNorth: 'A', edgeSouth: 'A', edgeEast: 'B' });
  const piece = expandPieces([part])[1];

  it('groups edges by product', () => {
    expect(edgeGroups(part)).toEqual([{ sides: ['N', 'S'], bandId: 'A' }, { sides: ['E'], bandId: 'B' }]);
    expect(edgeGroups(P('x'))).toEqual([]);
  });
  it('collects everything the label must show', () => {
    expect(labelData(piece, { projectCode: 'KIT', materialName: 'Birch 18', bandName: (id) => bands.get(id).name })).toEqual({
      code: 'KIT-003-02', partId: 'KIT-003', instance: 2, of: 2, projectCode: 'KIT', name: 'Door', length: 720, width: 396, thickness: 18,
      material: 'Birch 18', color: 'Oak', grain: 'along', surface: 'any',
      edges: [{ sides: ['N', 'S'], name: 'PVC white' }, { sides: ['E'], name: 'ABS oak' }], notes: 'Drill for hinges',
    });
  });
  it('uses null for what is not set', () => {
    const d = labelData(expandPieces([P('x')])[0]);
    expect(d).toMatchObject({ projectCode: null, material: null, color: null, notes: null, grain: 'none', edges: [] });
  });
});
