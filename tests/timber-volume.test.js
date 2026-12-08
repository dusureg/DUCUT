import { describe, it, expect } from 'vitest';
import { rectangularTimber, cylindricalTimber, irregularTimber } from '../src/engines/timber-volume.js';
import { LIMITS } from '../src/engines/measure.js';
import { convert } from '../src/engines/units.js';

const m = (value) => ({ value, unit: 'm' });
const mm = (value) => ({ value, unit: 'mm' });
const codes = (result) => result.errors.map((error) => `${error.field}:${error.code}`);

describe('rectangularTimber: values worked out by hand', () => {
  it('3 m x 50 mm x 100 mm, 10 pieces: 0.015 m³ each, 0.15 m³ in all', () => {
    const result = rectangularTimber({ length: m(3), width: mm(50), height: mm(100), quantity: 10 });
    expect(result.ok).toBe(true);
    expect(result.volumePerPieceM3).toBe(0.015);
    expect(result.totalVolumeM3).toBe(0.15);
    expect(result.quantity).toBe(10);
    expect(result.massPerPieceKg).toBeNull();
    expect(result.totalMassKg).toBeNull();
  });

  it('adds the weight from a density: 510 kg/m³ gives 7.65 kg a piece and 76.5 kg in all', () => {
    const result = rectangularTimber({ length: m(3), width: mm(50), height: mm(100), quantity: 10, density: { value: 510, unit: 'kgm3' } });
    expect(result.densityKgM3).toBe(510);
    expect(result.massPerPieceKg).toBe(7.65);
    expect(result.totalMassKg).toBe(76.5);
  });

  it('reads a density in other units: 0.51 g/cm³ is the same as 510 kg/m³', () => {
    const result = rectangularTimber({ length: m(3), width: mm(50), height: mm(100), quantity: 10, density: { value: 0.51, unit: 'gcm3' } });
    expect(result.totalMassKg).toBeCloseTo(76.5, 9);
    const imperial = rectangularTimber({ length: m(3), width: mm(50), height: mm(100), quantity: 1, density: { value: 40, unit: 'lbft3' } });
    expect(imperial.densityKgM3).toBeCloseTo(640.7385, 3); // 40 x 16.01846337
  });

  it('works in imperial units: 8 ft x 2 in x 4 in is 4/9 ft³ and 5 1/3 board feet', () => {
    const result = rectangularTimber({ length: { value: 8, unit: 'ft' }, width: { value: 2, unit: 'in' }, height: { value: 4, unit: 'in' }, quantity: 1 });
    expect(result.volumePerPieceM3).toBeCloseTo(0.012585265152, 12);
    expect(convert(result.volumePerPieceM3, 'm3', 'ft3')).toBeCloseTo(4 / 9, 9);
    expect(convert(result.volumePerPieceM3, 'm3', 'bf')).toBeCloseTo(16 / 3, 9);
  });

  it('accepts a different unit for each dimension and converts each one, never silently', () => {
    const result = rectangularTimber({ length: m(3), width: mm(50), height: { value: 4, unit: 'in' }, quantity: 1 });
    expect(result.volumePerPieceM3).toBeCloseTo(0.01524, 12); // 3 x 0.05 x 0.1016
    expect(result.inputsUsed).toEqual([
      { key: 'length', value: 3, unit: 'm', base: 3, baseUnit: 'm' },
      { key: 'width', value: 50, unit: 'mm', base: 0.05, baseUnit: 'm' },
      { key: 'height', value: 4, unit: 'in', base: 0.1016, baseUnit: 'm' },
    ]);
  });

  it('gives the same volume whatever unit the same size is entered in', () => {
    const a = rectangularTimber({ length: m(2.4), width: { value: 15, unit: 'cm' }, height: mm(38), quantity: 7 });
    const b = rectangularTimber({ length: { value: 2400, unit: 'mm' }, width: mm(150), height: { value: 0.038, unit: 'm' }, quantity: 7 });
    expect(a.totalVolumeM3).toBeCloseTo(b.totalVolumeM3, 12);
  });

  it('shows how the figure was reached', () => {
    const result = rectangularTimber({ length: m(3), width: mm(50), height: mm(100), quantity: 10, density: { value: 510, unit: 'kgm3' } });
    expect(result.details.map((step) => step.id)).toEqual(['volumePiece', 'volumeTotal', 'massPiece', 'massTotal']);
    expect(result.details[0]).toMatchObject({ formula: 'L × W × H', unit: 'm3', result: 0.015 });
    expect(result.details[0].expression).toEqual([3, '×', 0.05, '×', 0.1]);
    expect(result.method).toBe('rectangular');
  });

  it('always carries its accuracy limitations, and the density one only with a density', () => {
    const without = rectangularTimber({ length: m(1), width: mm(100), height: mm(100), quantity: 1 });
    expect(without.limitations).toEqual(['NOMINAL', 'MOISTURE']);
    const withDensity = rectangularTimber({ length: m(1), width: mm(100), height: mm(100), quantity: 1, density: { value: 500, unit: 'kgm3' } });
    expect(withDensity.limitations).toEqual(['NOMINAL', 'MOISTURE', 'DENSITY']);
  });
});

describe('rectangularTimber: invalid input is reported, field by field', () => {
  const good = { length: m(3), width: mm(50), height: mm(100), quantity: 1 };

  it('reports every problem at once, not only the first', () => {
    const result = rectangularTimber({ length: { value: 0, unit: 'm' }, width: { value: Number.NaN, unit: 'mm' }, height: { unit: 'mm' }, quantity: 0 });
    expect(result.ok).toBe(false);
    expect(codes(result)).toEqual(['length:NOT_POSITIVE', 'width:NOT_A_NUMBER', 'height:REQUIRED', 'quantity:NOT_POSITIVE']);
  });

  it('treats a missing input object as missing fields, without throwing', () => {
    for (const input of [undefined, null, {}]) {
      const result = rectangularTimber(input);
      expect(result.ok).toBe(false);
      expect(codes(result)).toEqual(['length:REQUIRED', 'width:REQUIRED', 'height:REQUIRED', 'quantity:REQUIRED']);
    }
  });

  it('requires a unit with every value and refuses one of the wrong kind', () => {
    expect(codes(rectangularTimber({ ...good, width: { value: 50 } }))).toEqual(['width:UNIT']);
    expect(codes(rectangularTimber({ ...good, width: { value: 50, unit: 'kg' } }))).toEqual(['width:UNIT']);
    expect(codes(rectangularTimber({ ...good, width: { value: 50, unit: 'yards' } }))).toEqual(['width:UNIT']);
    expect(codes(rectangularTimber({ ...good, width: { value: 50, unit: 'm3' } }))).toEqual(['width:UNIT']);
  });

  it('refuses text, negative and infinite numbers', () => {
    expect(codes(rectangularTimber({ ...good, length: { value: '3', unit: 'm' } }))).toEqual(['length:NOT_A_NUMBER']);
    expect(codes(rectangularTimber({ ...good, length: { value: -3, unit: 'm' } }))).toEqual(['length:NOT_POSITIVE']);
    expect(codes(rectangularTimber({ ...good, length: { value: Infinity, unit: 'm' } }))).toEqual(['length:NOT_A_NUMBER']);
  });

  it('guards against a length typed in the wrong unit: more than a kilometre is refused', () => {
    const result = rectangularTimber({ ...good, length: m(LIMITS.maxLengthM + 1) });
    expect(codes(result)).toEqual(['length:TOO_LARGE']);
    expect(rectangularTimber({ ...good, length: mm(5_000_000) }).ok).toBe(false);
  });

  it('accepts only whole quantities from 1 to the limit', () => {
    expect(codes(rectangularTimber({ ...good, quantity: 2.5 }))).toEqual(['quantity:NOT_INTEGER']);
    expect(codes(rectangularTimber({ ...good, quantity: LIMITS.maxQuantity + 1 }))).toEqual(['quantity:TOO_LARGE']);
    expect(rectangularTimber({ ...good, quantity: LIMITS.maxQuantity }).ok).toBe(true);
  });

  it('refuses a density outside the range timber can have', () => {
    expect(codes(rectangularTimber({ ...good, density: { value: 20, unit: 'kgm3' } }))).toEqual(['density:DENSITY_RANGE']);
    expect(codes(rectangularTimber({ ...good, density: { value: 5000, unit: 'kgm3' } }))).toEqual(['density:DENSITY_RANGE']);
    expect(codes(rectangularTimber({ ...good, density: { value: 500, unit: 'kg' } }))).toEqual(['density:UNIT']);
  });

  it('treats a blank density as "no density", not as zero', () => {
    for (const density of [undefined, null, { value: '', unit: 'kgm3' }, { value: undefined, unit: 'kgm3' }]) {
      const result = rectangularTimber({ ...good, density });
      expect(result.ok).toBe(true);
      expect(result.totalMassKg).toBeNull();
    }
  });
});

describe('rectangularTimber: warnings for sizes that usually mean a wrong unit', () => {
  it('flags a very wide, very thin or very long piece but still calculates it', () => {
    const wide = rectangularTimber({ length: m(3), width: m(5), height: mm(100), quantity: 1 });
    expect(wide.ok).toBe(true);
    expect(wide.warnings).toEqual([{ code: 'UNUSUAL_SIZE', params: { field: 'width', value: 5, unit: 'm', tooSmall: false } }]);
    const thin = rectangularTimber({ length: m(3), width: mm(50), height: { value: 0.5, unit: 'mm' }, quantity: 1 });
    expect(thin.warnings[0].params).toMatchObject({ field: 'height', tooSmall: true });
    const long = rectangularTimber({ length: m(50), width: mm(50), height: mm(100), quantity: 1 });
    expect(long.warnings[0].params).toMatchObject({ field: 'length', tooSmall: false });
  });

  it('gives no warning for ordinary sizes', () => {
    expect(rectangularTimber({ length: m(3), width: mm(50), height: mm(100), quantity: 1 }).warnings).toEqual([]);
  });
});

describe('cylindricalTimber', () => {
  it('200 mm diameter, 3 m long: 0.0314159 m² of end area, 0.0942478 m³', () => {
    const result = cylindricalTimber({ diameter: mm(200), length: m(3), quantity: 1 });
    expect(result.ok).toBe(true);
    expect(result.volumePerPieceM3).toBeCloseTo(0.0942477796, 10);
    expect(result.details[0]).toMatchObject({ id: 'area', unit: 'm2' });
    expect(result.details[0].result).toBeCloseTo(0.0314159265, 10);
  });

  it('multiplies by the quantity: four dowels 10 cm x 1 m', () => {
    const result = cylindricalTimber({ diameter: { value: 10, unit: 'cm' }, length: m(1), quantity: 4 });
    expect(result.volumePerPieceM3).toBeCloseTo(0.00785398163, 11);
    expect(result.totalVolumeM3).toBeCloseTo(0.0314159265, 10);
  });

  it('weighs it with a density: 700 kg/m³ gives 65.9734 kg for the 200 mm x 3 m pole', () => {
    const result = cylindricalTimber({ diameter: mm(200), length: m(3), quantity: 1, density: { value: 700, unit: 'kgm3' } });
    expect(result.totalMassKg).toBeCloseTo(65.9734457254, 8);
  });

  it('is pi/4 of the square piece with the same side and length', () => {
    const round = cylindricalTimber({ diameter: mm(120), length: m(2.5), quantity: 1 });
    const square = rectangularTimber({ length: m(2.5), width: mm(120), height: mm(120), quantity: 1 });
    expect(round.volumePerPieceM3 / square.volumePerPieceM3).toBeCloseTo(Math.PI / 4, 10);
  });

  it('reports invalid input and flags unusual sizes', () => {
    expect(codes(cylindricalTimber({ diameter: mm(0), length: m(3), quantity: 1 }))).toEqual(['diameter:NOT_POSITIVE']);
    expect(codes(cylindricalTimber({}))).toEqual(['diameter:REQUIRED', 'length:REQUIRED', 'quantity:REQUIRED']);
    expect(cylindricalTimber({ diameter: m(4), length: m(3), quantity: 1 }).warnings[0].params).toMatchObject({ field: 'diameter', tooSmall: false });
    expect(cylindricalTimber({ diameter: mm(200), length: m(3), quantity: 1 }).limitations).toEqual(['CYLINDER', 'MOISTURE']);
  });
});

describe('irregularTimber', () => {
  const round = (stations, extra = {}) => ({ shape: 'round', segmentMethod: 'taper', positionUnit: 'm', sizeUnit: 'mm', stations, quantity: 1, ...extra });

  it('a straight taper from 200 mm to 400 mm over 6 m is a cone frustum: 0.14 pi m³ (0.439823)', () => {
    const result = irregularTimber(round([{ position: 0, diameter: 200 }, { position: 6, diameter: 400 }]));
    expect(result.ok).toBe(true);
    expect(result.volumePerPieceM3).toBeCloseTo(0.14 * Math.PI, 10);
    expect(result.measuredLengthM).toBe(6);
    expect(result.segments).toHaveLength(1);
    expect(result.method).toBe('irregularTaper');
  });

  it('the Smalian option reads the same taper high: 0.15 pi m³ (0.471239), 7.1 % more', () => {
    const result = irregularTimber(round([{ position: 0, diameter: 200 }, { position: 6, diameter: 400 }], { segmentMethod: 'smalian' }));
    expect(result.volumePerPieceM3).toBeCloseTo(0.15 * Math.PI, 10);
    expect(result.method).toBe('irregularSmalian');
  });

  it('three stations of one diameter are a cylinder, by either method', () => {
    const stations = [{ position: 0, diameter: 300 }, { position: 1, diameter: 300 }, { position: 3, diameter: 300 }];
    const expected = (Math.PI / 4) * 0.09 * 3;
    expect(irregularTimber(round(stations)).volumePerPieceM3).toBeCloseTo(expected, 12);
    expect(irregularTimber(round(stations, { segmentMethod: 'smalian' })).volumePerPieceM3).toBeCloseTo(expected, 12);
  });

  it('adds up the segments and reports each one', () => {
    const result = irregularTimber(round([{ position: 0, diameter: 200 }, { position: 2, diameter: 300 }, { position: 5, diameter: 300 }, { position: 6, diameter: 250 }]));
    expect(result.segments).toHaveLength(3);
    expect(result.segments.map((segment) => segment.length)).toEqual([2, 3, 1]);
    expect(result.segments.reduce((sum, segment) => sum + segment.volumeM3, 0)).toBeCloseTo(result.volumePerPieceM3, 10);
    expect(result.segments.reduce((sum, segment) => sum + segment.length, 0)).toBeCloseTo(result.measuredLengthM, 12);
    expect(result.segments[1]).toMatchObject({ index: 2, from: 2, to: 5 });
    expect(result.stationsM[1]).toEqual({ row: 2, position: 2, diameter: 0.3 });
  });

  it('a rectangular piece that widens from 100 to 200 mm over 2 m (50 mm thick) is 0.015 m³', () => {
    const result = irregularTimber({
      shape: 'rectangular', segmentMethod: 'taper', positionUnit: 'm', sizeUnit: 'mm', quantity: 1,
      stations: [{ position: 0, width: 100, height: 50 }, { position: 2, width: 200, height: 50 }],
    });
    expect(result.volumePerPieceM3).toBeCloseTo(0.015, 12);
  });

  it('when width and thickness both double over 2 m the exact answer is 0.0233333 m³ (Smalian says 0.025)', () => {
    const stations = [{ position: 0, width: 100, height: 50 }, { position: 2, width: 200, height: 100 }];
    const base = { shape: 'rectangular', positionUnit: 'm', sizeUnit: 'mm', quantity: 1, stations };
    expect(irregularTimber({ ...base, segmentMethod: 'taper' }).volumePerPieceM3).toBeCloseTo(0.0233333333, 9);
    expect(irregularTimber({ ...base, segmentMethod: 'smalian' }).volumePerPieceM3).toBeCloseTo(0.025, 12);
  });

  it('uses the stated unit for positions and for sizes separately', () => {
    const inFeet = irregularTimber({ shape: 'round', segmentMethod: 'taper', positionUnit: 'ft', sizeUnit: 'in', quantity: 1, stations: [{ position: 0, diameter: 8 }, { position: 10, diameter: 8 }] });
    // a cylinder 8 in across and 10 ft long
    expect(inFeet.volumePerPieceM3).toBeCloseTo((Math.PI / 4) * 0.2032 ** 2 * 3.048, 12);
  });

  it('multiplies by the quantity and weighs it with a density', () => {
    const result = irregularTimber(round([{ position: 0, diameter: 200 }, { position: 6, diameter: 400 }], { quantity: 3, density: { value: 600, unit: 'kgm3' } }));
    expect(result.totalVolumeM3).toBeCloseTo(3 * 0.14 * Math.PI, 10);
    expect(result.totalMassKg).toBeCloseTo(3 * 0.14 * Math.PI * 600, 8);
    expect(result.details.at(-1).id).toBe('massTotal');
  });

  it('writes the sum out for a few segments and leaves it to the table for many', () => {
    const few = irregularTimber(round([{ position: 0, diameter: 200 }, { position: 1, diameter: 210 }, { position: 2, diameter: 220 }]));
    expect(few.details[0].expression.filter((item) => item === '+')).toHaveLength(1);
    const stations = Array.from({ length: 12 }, (_, i) => ({ position: i, diameter: 200 + i }));
    expect(irregularTimber(round(stations)).details[0].expression).toEqual([]);
  });

  it('needs at least two stations and at most the limit', () => {
    expect(codes(irregularTimber(round([{ position: 0, diameter: 200 }])))).toEqual(['stations:TOO_FEW_STATIONS']);
    expect(codes(irregularTimber(round([])))).toEqual(['stations:TOO_FEW_STATIONS']);
    expect(codes(irregularTimber(round(undefined)))).toEqual(['stations:REQUIRED']);
    const many = Array.from({ length: LIMITS.maxStations + 1 }, (_, i) => ({ position: i, diameter: 100 }));
    expect(codes(irregularTimber(round(many)))).toEqual(['stations:TOO_MANY_STATIONS']);
    expect(irregularTimber(round(many.slice(0, LIMITS.maxStations))).ok).toBe(true);
  });

  it('refuses positions that do not increase, naming the row', () => {
    expect(codes(irregularTimber(round([{ position: 0, diameter: 200 }, { position: 2, diameter: 200 }, { position: 2, diameter: 200 }])))).toEqual(['stations.2.position:POSITION_ORDER']);
    expect(codes(irregularTimber(round([{ position: 3, diameter: 200 }, { position: 1, diameter: 200 }])))).toEqual(['stations.1.position:POSITION_ORDER']);
  });

  it('names the cell when a size is missing, zero or text', () => {
    const result = irregularTimber(round([{ position: 0, diameter: 200 }, { position: 2, diameter: undefined }, { position: 4, diameter: 0 }, { position: 5, diameter: 'x' }]));
    expect(codes(result)).toEqual(['stations.1.diameter:REQUIRED', 'stations.2.diameter:NOT_POSITIVE', 'stations.3.diameter:NOT_A_NUMBER']);
    expect(codes(irregularTimber(round([{ position: -1, diameter: 200 }, { position: 2, diameter: 200 }])))).toEqual(['stations.0.position:NEGATIVE']);
  });

  it('checks the options and the units, and does not guess a default', () => {
    const stations = [{ position: 0, diameter: 200 }, { position: 6, diameter: 400 }];
    expect(codes(irregularTimber(round(stations, { shape: 'oval' })))).toContain('shape:OPTION');
    expect(codes(irregularTimber(round(stations, { segmentMethod: undefined })))).toEqual(['segmentMethod:OPTION']);
    expect(codes(irregularTimber(round(stations, { positionUnit: undefined })))).toEqual(['positionUnit:UNIT']);
    expect(codes(irregularTimber(round(stations, { sizeUnit: 'kg' })))).toEqual(['sizeUnit:UNIT']);
  });

  it('warns when the stations start away from zero, because only the measured length is counted', () => {
    const result = irregularTimber(round([{ position: 0.5, diameter: 200 }, { position: 2.5, diameter: 200 }]));
    expect(result.warnings).toContainEqual({ code: 'RANGE_ONLY', params: { from: 0.5, to: 2.5 } });
    expect(result.measuredLengthM).toBe(2);
  });

  it('flags unusual sizes once per kind of size, with the row', () => {
    const result = irregularTimber(round([{ position: 0, diameter: 200 }, { position: 2, diameter: 4000 }, { position: 4, diameter: 5000 }]));
    const unusual = result.warnings.filter((warning) => warning.code === 'UNUSUAL_SIZE');
    expect(unusual).toHaveLength(1);
    expect(unusual[0].params).toMatchObject({ field: 'diameter', row: 2, tooSmall: false });
  });

  it('states what the figure cannot know', () => {
    expect(irregularTimber(round([{ position: 0, diameter: 200 }, { position: 6, diameter: 400 }])).limitations).toEqual(['STATIONS', 'SECTION_ROUND', 'MEASUREMENT', 'MOISTURE']);
    const rect = irregularTimber({ shape: 'rectangular', segmentMethod: 'taper', positionUnit: 'm', sizeUnit: 'mm', quantity: 1, stations: [{ position: 0, width: 100, height: 50 }, { position: 2, width: 100, height: 50 }] });
    expect(rect.limitations).toContain('SECTION_RECTANGLE');
  });
});
