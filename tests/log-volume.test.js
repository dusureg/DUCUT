import { describe, it, expect } from 'vitest';
import { logVolume, LOG_METHODS, LOG_METHOD_NEEDS } from '../src/engines/log-volume.js';
import { LIMITS } from '../src/engines/measure.js';

const mm = (value) => ({ value, unit: 'mm' });
const m = (value) => ({ value, unit: 'm' });
const codes = (result) => result.errors.map((error) => `${error.field}:${error.code}`);
const volumeOf = (result, id) => result.methods.find((method) => method.id === id);

/**
 * Reference logs with an exact answer worked out by integration, so each formula can be checked against the truth
 * and not only against itself.
 */
describe('a cylinder: every formula but Hoppus gives the exact volume', () => {
  const result = logVolume({ length: m(5), smallEnd: mm(400), largeEnd: mm(400), middle: { ...mm(400), kind: 'diameter' }, quantity: 1 });
  const exact = Math.PI * 0.2 ** 2 * 5; // pi r² L = 0.6283185307

  it.each(['smalian', 'huber', 'newton'])('%s', (id) => {
    expect(volumeOf(result, id).volumePerLogM3).toBeCloseTo(exact, 10);
  });

  it('Hoppus is pi/4 of it, 0.4934802: not a true volume', () => {
    expect(volumeOf(result, 'hoppus').volumePerLogM3).toBeCloseTo(0.4934802201, 9);
    expect(volumeOf(result, 'hoppus').volumePerLogM3 / exact).toBeCloseTo(Math.PI / 4, 10);
  });
});

describe('a straight cone frustum (200 mm to 400 mm over 6 m, middle 300 mm)', () => {
  const result = logVolume({ length: m(6), smallEnd: mm(200), largeEnd: mm(400), middle: { ...mm(300), kind: 'diameter' }, quantity: 1 });
  // exact: V = pi L / 12 x (d1² + d1 d2 + d2²) = 0.14 pi
  const exact = 0.14 * Math.PI;

  it('Newton is exact', () => {
    expect(volumeOf(result, 'newton').volumePerLogM3).toBeCloseTo(exact, 10);
  });

  it('Smalian reads high (0.15 pi) and Huber reads low (0.135 pi), as the theory says', () => {
    expect(volumeOf(result, 'smalian').volumePerLogM3).toBeCloseTo(0.15 * Math.PI, 10);
    expect(volumeOf(result, 'huber').volumePerLogM3).toBeCloseTo(0.135 * Math.PI, 10);
    expect(volumeOf(result, 'smalian').volumePerLogM3).toBeGreaterThan(exact);
    expect(volumeOf(result, 'huber').volumePerLogM3).toBeLessThan(exact);
  });

  it('Hoppus is (0.3 pi / 4)² x 6 = 0.3330991', () => {
    expect(volumeOf(result, 'hoppus').volumePerLogM3).toBeCloseTo(0.3330991485, 9);
  });

  it('states each difference from Newton: +7.1429 %, -3.5714 %, -24.2652 %', () => {
    expect(result.comparedWith).toBe('newton');
    expect(volumeOf(result, 'newton').differenceFromNewtonPct).toBeNull();
    expect(volumeOf(result, 'smalian').differenceFromNewtonPct).toBeCloseTo(7.142857, 5);
    expect(volumeOf(result, 'huber').differenceFromNewtonPct).toBeCloseTo(-3.571429, 5);
    expect(volumeOf(result, 'hoppus').differenceFromNewtonPct).toBeCloseTo(-24.265177, 5);
  });
});

describe('a paraboloid (cross-section area changes in a straight line): all three true-volume formulas agree', () => {
  // diameters 100 mm and 300 mm: areas pi/4 x 0.01 and pi/4 x 0.09, so the middle area is pi/4 x 0.05
  const middle = Math.sqrt(0.05) * 1000; // 223.6068 mm
  const result = logVolume({ length: m(4), smallEnd: mm(100), largeEnd: mm(300), middle: { value: middle, unit: 'mm', kind: 'diameter' }, quantity: 1 });
  const exact = 0.05 * Math.PI; // L x mean end area = 4 x pi/4 x 0.05

  it.each(['smalian', 'huber', 'newton'])('%s is exact', (id) => {
    expect(volumeOf(result, id).volumePerLogM3).toBeCloseTo(exact, 9);
  });
});

describe('Hoppus in the old imperial measure', () => {
  it('a log with a 6 ft mid-girth and 20 ft long is (6/4)² x 20 = 45 Hoppus cubic feet', () => {
    const result = logVolume({ length: { value: 20, unit: 'ft' }, middle: { value: 6, unit: 'ft', kind: 'girth' }, quantity: 1 });
    const hoppus = volumeOf(result, 'hoppus');
    expect(hoppus.volumePerLogM3).toBeCloseTo(45 * 0.028316846592, 10); // 45 ft³ in m³
    expect(hoppus.volumePerLogM3 / 0.028316846592).toBeCloseTo(45, 9);
  });

  it('writes out the girth, the quarter girth and the volume', () => {
    const result = logVolume({ length: m(5), middle: { ...mm(400), kind: 'diameter' }, quantity: 1 });
    expect(volumeOf(result, 'hoppus').details.map((step) => step.id)).toEqual(['girth', 'quarterGirth', 'volumeLog', 'volumeTotal']);
  });
});

describe('the middle measured as a girth', () => {
  it('gives the same results as the diameter it corresponds to (girth = pi x d)', () => {
    const byDiameter = logVolume({ length: m(5), smallEnd: mm(350), largeEnd: mm(450), middle: { ...mm(400), kind: 'diameter' }, quantity: 1 });
    const byGirth = logVolume({ length: m(5), smallEnd: mm(350), largeEnd: mm(450), middle: { value: Math.PI * 400, unit: 'mm', kind: 'girth' }, quantity: 1 });
    for (const id of LOG_METHODS) {
      expect(volumeOf(byGirth, id).volumePerLogM3).toBeCloseTo(volumeOf(byDiameter, id).volumePerLogM3, 10);
    }
  });

  it('Hoppus from a girth is exactly (girth/4)² x length, with no rounding through a diameter', () => {
    const result = logVolume({ length: m(2), middle: { value: 120, unit: 'cm', kind: 'girth' }, quantity: 1 });
    expect(volumeOf(result, 'hoppus').volumePerLogM3).toBeCloseTo(0.3 ** 2 * 2, 12);
  });
});

describe('bark', () => {
  it('is taken off every diameter on both sides: 400 mm over bark with 20 mm bark is a 360 mm log', () => {
    const result = logVolume({ length: m(5), smallEnd: mm(400), largeEnd: mm(400), middle: { ...mm(400), kind: 'diameter' }, bark: mm(20), quantity: 1 });
    expect(volumeOf(result, 'newton').volumePerLogM3).toBeCloseTo((Math.PI * 0.36 ** 2 * 5) / 4, 10); // 0.5089380
    expect(result.diametersM).toEqual({ smallEnd: 0.36, largeEnd: 0.36, middle: 0.36 });
    expect(result.barkDeductionM).toBe(0.04);
    expect(result.limitations).toContain('BARK_DEDUCTED');
  });

  it('is taken off a girth too, as a deduction from the diameter it corresponds to', () => {
    const result = logVolume({ length: m(5), middle: { value: Math.PI * 400, unit: 'mm', kind: 'girth' }, bark: mm(20), quantity: 1 });
    expect(volumeOf(result, 'huber').volumePerLogM3).toBeCloseTo((Math.PI * 0.36 ** 2 * 5) / 4, 10);
  });

  it('without bark nothing is taken off, and the result says so', () => {
    const result = logVolume({ length: m(5), middle: { ...mm(400), kind: 'diameter' }, quantity: 1 });
    expect(result.barkDeductionM).toBe(0);
    expect(result.limitations).toContain('BARK_NONE');
    expect(logVolume({ length: m(5), middle: { ...mm(400), kind: 'diameter' }, bark: mm(0), quantity: 1 }).limitations).toContain('BARK_NONE');
    expect(logVolume({ length: m(5), middle: { ...mm(400), kind: 'diameter' }, bark: { value: '', unit: 'mm' }, quantity: 1 }).ok).toBe(true);
  });

  it('is refused when it would leave no wood', () => {
    expect(codes(logVolume({ length: m(5), middle: { ...mm(100), kind: 'diameter' }, bark: mm(50), quantity: 1 }))).toEqual(['bark:BARK_TOO_THICK']);
    expect(codes(logVolume({ length: m(5), smallEnd: mm(100), largeEnd: mm(400), bark: mm(60), quantity: 1 }))).toEqual(['bark:BARK_TOO_THICK']);
    expect(codes(logVolume({ length: m(5), middle: { ...mm(300), kind: 'diameter' }, bark: mm(-5), quantity: 1 }))).toEqual(['bark:NEGATIVE']);
  });
});

describe('which formulas can be used with which measurements', () => {
  it('documents what each formula needs', () => {
    expect(LOG_METHOD_NEEDS).toEqual({ smalian: ['smallEnd', 'largeEnd'], huber: ['middle'], newton: ['smallEnd', 'largeEnd', 'middle'], hoppus: ['middle'] });
  });

  it('with the two ends only, Smalian works and the others say what they lack', () => {
    const result = logVolume({ length: m(4), smallEnd: mm(200), largeEnd: mm(300), quantity: 1 });
    expect(result.methods.map((method) => [method.id, method.available])).toEqual([['smalian', true], ['huber', false], ['newton', false], ['hoppus', false]]);
    expect(volumeOf(result, 'huber')).toMatchObject({ missing: ['middle'], volumePerLogM3: null, totalVolumeM3: null, details: [] });
    expect(volumeOf(result, 'newton').missing).toEqual(['middle']);
    expect(result.comparedWith).toBeNull();
    expect(volumeOf(result, 'smalian').differenceFromNewtonPct).toBeNull();
  });

  it('with the middle only, Huber and Hoppus work', () => {
    const result = logVolume({ length: m(4), middle: { ...mm(250), kind: 'diameter' }, quantity: 1 });
    expect(result.methods.filter((method) => method.available).map((method) => method.id)).toEqual(['huber', 'hoppus']);
    expect(volumeOf(result, 'smalian').missing).toEqual(['smallEnd', 'largeEnd']);
    expect(volumeOf(result, 'newton').missing).toEqual(['smallEnd', 'largeEnd']);
  });

  it('with no measurement, or only one end, no formula can be used and that is an error, not a zero', () => {
    expect(codes(logVolume({ length: m(4), quantity: 1 }))).toEqual(['measurements:NO_METHOD']);
    expect(codes(logVolume({ length: m(4), smallEnd: mm(200), quantity: 1 }))).toEqual(['measurements:NO_METHOD']);
    expect(codes(logVolume({ length: m(4), smallEnd: { value: '', unit: 'mm' }, quantity: 1 }))).toEqual(['measurements:NO_METHOD']);
  });
});

describe('quantity and totals', () => {
  it('the total is the volume of one log times the number of logs, for every formula', () => {
    const result = logVolume({ length: m(6), smallEnd: mm(200), largeEnd: mm(400), middle: { ...mm(300), kind: 'diameter' }, quantity: 12 });
    expect(result.quantity).toBe(12);
    for (const method of result.methods) expect(method.totalVolumeM3).toBeCloseTo(method.volumePerLogM3 * 12, 9);
    expect(volumeOf(result, 'newton').details.at(-1)).toMatchObject({ id: 'volumeTotal', unit: 'm3' });
  });

  it('shows the steps of every formula it used', () => {
    const result = logVolume({ length: m(6), smallEnd: mm(200), largeEnd: mm(400), middle: { ...mm(300), kind: 'diameter' }, quantity: 1 });
    expect(volumeOf(result, 'smalian').details.map((step) => step.id)).toEqual(['area1', 'area2', 'volumeLog', 'volumeTotal']);
    expect(volumeOf(result, 'huber').details.map((step) => step.id)).toEqual(['areaMiddle', 'volumeLog', 'volumeTotal']);
    expect(volumeOf(result, 'newton').details.map((step) => step.id)).toEqual(['area1', 'areaMiddle', 'area2', 'volumeLog', 'volumeTotal']);
    expect(volumeOf(result, 'newton').details.find((step) => step.id === 'volumeLog').formula).toBe('V = (A₁ + 4 × Aₘ + A₂) ÷ 6 × L');
  });
});

describe('invalid input', () => {
  const good = { length: m(5), smallEnd: mm(300), largeEnd: mm(400), middle: { ...mm(350), kind: 'diameter' }, quantity: 1 };

  it('reports every problem at once', () => {
    const result = logVolume({ length: { value: 0, unit: 'm' }, smallEnd: { value: -1, unit: 'mm' }, largeEnd: { value: 'x', unit: 'mm' }, quantity: 0 });
    expect(codes(result)).toEqual(['length:NOT_POSITIVE', 'smallEnd:NOT_POSITIVE', 'largeEnd:NOT_A_NUMBER', 'quantity:NOT_POSITIVE']);
  });

  it('needs a length and a quantity, and does not throw on missing input', () => {
    for (const input of [undefined, null, {}]) expect(codes(logVolume(input))).toEqual(['length:REQUIRED', 'quantity:REQUIRED']);
  });

  it('refuses a wrong middle kind and a wrong unit', () => {
    expect(codes(logVolume({ ...good, middle: { ...mm(350), kind: 'radius' } }))).toEqual(['middle:OPTION']);
    expect(codes(logVolume({ ...good, middle: { value: 350, unit: 'mm' } }))).toEqual(['middle:OPTION']);
    expect(codes(logVolume({ ...good, smallEnd: { value: 300, unit: 'kg' } }))).toEqual(['smallEnd:UNIT']);
    expect(codes(logVolume({ ...good, length: { value: 5 } }))).toEqual(['length:UNIT']);
  });

  it('refuses a length beyond a kilometre and an impossible quantity', () => {
    expect(codes(logVolume({ ...good, length: m(LIMITS.maxLengthM + 1) }))).toEqual(['length:TOO_LARGE']);
    expect(codes(logVolume({ ...good, quantity: 1.5 }))).toEqual(['quantity:NOT_INTEGER']);
  });
});

describe('warnings', () => {
  it('flags ends that look swapped (the result does not change)', () => {
    const a = logVolume({ length: m(5), smallEnd: mm(300), largeEnd: mm(400), quantity: 1 });
    const b = logVolume({ length: m(5), smallEnd: mm(400), largeEnd: mm(300), quantity: 1 });
    expect(a.warnings).toEqual([]);
    expect(b.warnings).toEqual([{ code: 'ENDS_SWAPPED', params: {} }]);
    expect(volumeOf(b, 'smalian').volumePerLogM3).toBe(volumeOf(a, 'smalian').volumePerLogM3);
  });

  it('flags a middle diameter that is outside the two ends', () => {
    const outside = logVolume({ length: m(5), smallEnd: mm(300), largeEnd: mm(400), middle: { ...mm(450), kind: 'diameter' }, quantity: 1 });
    expect(outside.warnings).toEqual([{ code: 'MIDDLE_OUTSIDE_ENDS', params: {} }]);
    const inside = logVolume({ length: m(5), smallEnd: mm(300), largeEnd: mm(400), middle: { ...mm(350), kind: 'diameter' }, quantity: 1 });
    expect(inside.warnings).toEqual([]);
  });

  it('flags a diameter that is probably in the wrong unit, and compares a girth as a diameter', () => {
    const result = logVolume({ length: m(5), smallEnd: m(300), largeEnd: mm(400), quantity: 1 });
    expect(result.warnings[0]).toEqual({ code: 'UNUSUAL_SIZE', params: { field: 'smallEnd', value: 300, unit: 'm', tooSmall: false } });
    const girth = logVolume({ length: m(5), middle: { value: 1.2, unit: 'm', kind: 'girth' }, quantity: 1 });
    expect(girth.warnings).toEqual([]); // a 1.2 m girth is a 38 cm log
  });

  it('always carries the limitations of the log formulas', () => {
    const result = logVolume({ length: m(5), middle: { ...mm(300), kind: 'diameter' }, quantity: 1 });
    expect(result.limitations).toEqual(['MEASUREMENT', 'DEFECTS', 'BARK_NONE']);
  });
});

describe('benchmark logs (regression values)', () => {
  // Reference values computed independently (Python, double precision) so that a change in the formulas shows up
  // as a test failure. The first two logs are the exact-answer shapes above; the third is a small tapered pole.
  const benchmarks = [
    { name: 'cylinder 400 mm x 5 m', input: { length: m(5), smallEnd: mm(400), largeEnd: mm(400), middle: { ...mm(400), kind: 'diameter' } }, expected: { smalian: 0.6283185307, huber: 0.6283185307, newton: 0.6283185307, hoppus: 0.4934802201 } },
    { name: 'frustum 200/300/400 mm x 6 m', input: { length: m(6), smallEnd: mm(200), largeEnd: mm(400), middle: { ...mm(300), kind: 'diameter' } }, expected: { smalian: 0.471238898, huber: 0.4241150082, newton: 0.4398229715, hoppus: 0.3330991485 } },
    { name: 'pole 120/150/180 mm x 3.2 m', input: { length: m(3.2), smallEnd: mm(120), largeEnd: mm(180), middle: { ...mm(150), kind: 'diameter' } }, expected: { smalian: 0.0588106145, huber: 0.0565486678, newton: 0.0573026500, hoppus: 0.0444132198 } },
  ];
  it.each(benchmarks)('$name', ({ input, expected }) => {
    const result = logVolume({ ...input, quantity: 1 });
    for (const [id, value] of Object.entries(expected)) expect(volumeOf(result, id).volumePerLogM3).toBeCloseTo(value, 9);
  });
});
