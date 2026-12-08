import { describe, it, expect } from 'vitest';
import { solidTimberMaterial, sheetMaterial, PRICE_UNITS } from '../src/engines/material-calc.js';

const m3 = (value) => ({ value, unit: 'm3' });
const mm = (value) => ({ value, unit: 'mm' });
const codes = (result) => result.errors.map((error) => `${error.field}:${error.code}`);

describe('solidTimberMaterial: worked by hand', () => {
  // 0.15 m³ net, 10 % waste, 510 kg/m³, 1200 EGP per m³:
  //   to buy 0.15 x 1.10 = 0.165 m³; weight 0.15 x 510 = 76.5 kg net, 0.165 x 510 = 84.15 kg bought; cost 0.165 x 1200 = 198 EGP
  const input = { volume: m3(0.15), wastePercent: 10, density: { value: 510, unit: 'kgm3' }, price: 1200, priceUnit: 'm3', currency: 'EGP' };

  it('adds the waste allowance on top of the net volume', () => {
    const result = solidTimberMaterial(input);
    expect(result.ok).toBe(true);
    expect(result.netVolumeM3).toBe(0.15);
    expect(result.buyVolumeM3).toBe(0.165);
    expect(result.wastePercent).toBe(10);
  });

  it('weighs the net volume and the volume to buy', () => {
    const result = solidTimberMaterial(input);
    expect(result.netMassKg).toBe(76.5);
    expect(result.buyMassKg).toBe(84.15);
  });

  it('prices the volume to buy, in the currency given', () => {
    const result = solidTimberMaterial(input);
    expect(result.pricePerM3).toBe(1200);
    expect(result.cost).toEqual({ amount: 198, currency: 'EGP' });
    expect(result.warnings).toEqual([]);
  });

  it('converts a price per cubic foot: 40 per ft³ is 1412.59 per m³', () => {
    const result = solidTimberMaterial({ ...input, price: 40, priceUnit: 'ft3' });
    expect(result.pricePerM3).toBeCloseTo(1412.5866688595, 8);
    expect(result.cost.amount).toBeCloseTo(0.165 * 1412.5866688595, 6);
  });

  it('converts a price per board foot', () => {
    const result = solidTimberMaterial({ ...input, volume: m3(1), wastePercent: 0, price: 5, priceUnit: 'bf' });
    // 1 m³ = 423.776 board feet, so 1 m³ costs 5 x 423.776
    expect(result.cost.amount).toBeCloseTo(5 / 0.002359737216, 6);
  });

  it('takes the volume in any volume unit: 10 ft³ is 0.283168 m³', () => {
    const result = solidTimberMaterial({ ...input, volume: { value: 10, unit: 'ft3' }, wastePercent: 0 });
    expect(result.netVolumeM3).toBeCloseTo(0.28316846592, 11);
  });

  it('shows the steps', () => {
    const result = solidTimberMaterial(input);
    expect(result.details.map((step) => step.id)).toEqual(['volumeBuy', 'massNet', 'massBuy', 'cost']);
    expect(result.details.at(-1)).toMatchObject({ id: 'cost', unit: 'EGP', result: 198 });
    expect(result.limitations).toEqual(['WASTE', 'MOISTURE_WEIGHT', 'PRICE_BASIS']);
  });
});

describe('solidTimberMaterial: nothing missing is silently zero', () => {
  const base = { volume: m3(0.15), wastePercent: 0 };

  it('with no price there is no cost, and a warning says so', () => {
    const result = solidTimberMaterial({ ...base, density: { value: 510, unit: 'kgm3' } });
    expect(result.cost).toBeNull();
    expect(result.pricePerM3).toBeNull();
    expect(result.warnings).toEqual([{ code: 'PRICE_MISSING', params: {} }]);
  });

  it('with no density there is no weight, and a warning says so', () => {
    const result = solidTimberMaterial({ ...base, price: 1200, priceUnit: 'm3', currency: 'EGP' });
    expect(result.netMassKg).toBeNull();
    expect(result.buyMassKg).toBeNull();
    expect(result.densityKgM3).toBeNull();
    expect(result.warnings).toEqual([{ code: 'DENSITY_MISSING', params: {} }]);
  });

  it('a price that is entered as 0 is a price of 0, and costs 0', () => {
    const result = solidTimberMaterial({ ...base, price: 0, priceUnit: 'm3', currency: 'EGP' });
    expect(result.cost).toEqual({ amount: 0, currency: 'EGP' });
    expect(result.warnings.map((warning) => warning.code)).not.toContain('PRICE_MISSING');
  });

  it('a blank price is "no price", not 0', () => {
    for (const price of [undefined, null, '']) {
      expect(solidTimberMaterial({ ...base, price }).cost).toBeNull();
    }
  });
});

describe('solidTimberMaterial: invalid input', () => {
  const good = { volume: m3(0.15), wastePercent: 10 };

  it('needs a volume and a waste percentage', () => {
    expect(codes(solidTimberMaterial({}))).toEqual(['volume:REQUIRED', 'wastePercent:REQUIRED']);
    expect(codes(solidTimberMaterial(undefined))).toEqual(['volume:REQUIRED', 'wastePercent:REQUIRED']);
  });

  it('keeps the waste between 0 and 100 per cent', () => {
    expect(codes(solidTimberMaterial({ ...good, wastePercent: -1 }))).toEqual(['wastePercent:NEGATIVE']);
    expect(solidTimberMaterial({ ...good, wastePercent: 101 }).errors[0]).toEqual({ field: 'wastePercent', code: 'RANGE', params: { min: 0, max: 100 } });
    expect(solidTimberMaterial({ ...good, wastePercent: 0 }).ok).toBe(true);
    expect(solidTimberMaterial({ ...good, wastePercent: 100 }).buyVolumeM3).toBe(0.3);
  });

  it('refuses a volume in the wrong kind of unit, zero, or text', () => {
    expect(codes(solidTimberMaterial({ ...good, volume: { value: 1, unit: 'm' } }))).toEqual(['volume:UNIT']);
    expect(codes(solidTimberMaterial({ ...good, volume: m3(0) }))).toEqual(['volume:NOT_POSITIVE']);
    expect(codes(solidTimberMaterial({ ...good, volume: { value: 'abc', unit: 'm3' } }))).toEqual(['volume:NOT_A_NUMBER']);
  });

  it('needs a valid currency and a price unit when there is a price', () => {
    expect(codes(solidTimberMaterial({ ...good, price: 100, priceUnit: 'm3' }))).toEqual(['currency:CURRENCY']);
    expect(codes(solidTimberMaterial({ ...good, price: 100, priceUnit: 'm3', currency: 'egp' }))).toEqual(['currency:CURRENCY']);
    expect(codes(solidTimberMaterial({ ...good, price: 100, currency: 'EGP' }))).toEqual(['priceUnit:UNIT']);
    expect(codes(solidTimberMaterial({ ...good, price: 100, priceUnit: 'kg', currency: 'EGP' }))).toEqual(['priceUnit:UNIT']);
    expect(PRICE_UNITS).toEqual(['m3', 'ft3', 'bf']);
  });

  it('refuses a negative price and a density outside the range', () => {
    expect(codes(solidTimberMaterial({ ...good, price: -5, priceUnit: 'm3', currency: 'EGP' }))).toEqual(['price:NEGATIVE']);
    expect(codes(solidTimberMaterial({ ...good, density: { value: 10, unit: 'kgm3' } }))).toEqual(['density:DENSITY_RANGE']);
  });
});

describe('sheetMaterial: a 2440 x 1220 x 18 mm birch plywood sheet, worked by hand', () => {
  // area 2.9768 m²; volume 0.0535824 m³; at 680 kg/m³ that is 36.436032 kg; at 1500 per sheet that is 503.8968 per m²
  const sheet = { length: mm(2440), width: mm(1220), thickness: mm(18), density: { value: 680, unit: 'kgm3' }, pricePerSheet: 1500, currency: 'EGP' };

  it('gives the figures of one sheet', () => {
    const result = sheetMaterial({ ...sheet, sheets: 1 });
    expect(result.ok).toBe(true);
    expect(result.areaPerSheetM2).toBe(2.9768);
    expect(result.volumePerSheetM3).toBe(0.0535824);
    expect(result.weightPerSheetKg).toBe(36.436032);
    expect(result.pricePerSheet).toBe(1500);
    expect(result.pricePerM2).toBeCloseTo(503.8968019, 6);
  });

  it('multiplies by a number of sheets: 5 sheets are 14.884 m², 182.18016 kg and 7500', () => {
    const result = sheetMaterial({ ...sheet, sheets: 5 });
    expect(result.mode).toBe('sheets');
    expect(result.sheets).toBe(5);
    expect(result.totalAreaM2).toBe(14.884);
    expect(result.totalVolumeM3).toBeCloseTo(0.267912, 10);
    expect(result.totalWeightKg).toBe(182.18016);
    expect(result.totalCost).toEqual({ amount: 7500, currency: 'EGP' });
    expect(result.requiredAreaM2).toBeNull();
    expect(result.spareAreaM2).toBeNull();
    expect(result.limitations).toEqual(['SHEET_SIZE', 'MOISTURE_WEIGHT']);
  });

  describe('from a required area, rounding the sheets up', () => {
    const area = (value, wastePercent = 0) => ({ ...sheet, requiredArea: { value, unit: 'm2' }, wastePercent });

    it('10 m² needs 4 sheets (3.36 sheets of area) and leaves 1.9072 m² over', () => {
      const result = sheetMaterial(area(10));
      expect(result.mode).toBe('area');
      expect(result.sheets).toBe(4);
      expect(result.totalAreaM2).toBe(11.9072);
      expect(result.spareAreaM2).toBeCloseTo(1.9072, 10);
      expect(result.totalCost.amount).toBe(6000);
      expect(result.limitations[0]).toBe('LOWER_BOUND');
    });

    it('the waste allowance is added to the area before rounding: 10 % still 4 sheets, 20 % makes 5', () => {
      expect(sheetMaterial(area(10, 10)).sheets).toBe(4); // 11 m² / 2.9768 = 3.70
      expect(sheetMaterial(area(10, 20)).sheets).toBe(5); // 12 m² / 2.9768 = 4.03
      expect(sheetMaterial(area(10, 10)).buyAreaM2).toBeCloseTo(11, 12);
    });

    it('an area that is exactly whole sheets needs no extra sheet, whatever the floating-point noise', () => {
      expect(sheetMaterial(area(8.9304)).sheets).toBe(3); // 8.9304 / 2.9768 = 3.0000000000000004 in floating point
      expect(sheetMaterial(area(2.9768)).sheets).toBe(1);
      expect(sheetMaterial(area(2.9769)).sheets).toBe(2);
    });

    it('takes the area in other units: 100 ft² is 9.290304 m²', () => {
      const result = sheetMaterial({ ...sheet, requiredArea: { value: 100, unit: 'ft2' }, wastePercent: 0 });
      expect(result.requiredAreaM2).toBeCloseTo(9.290304, 10);
      expect(result.sheets).toBe(4);
    });
  });

  it('a layered board is weighed from its weight per m² instead of a density: 12 kg/m² gives 35.7216 kg a sheet', () => {
    const { density, ...rest } = sheet;
    const result = sheetMaterial({ ...rest, weightPerM2: 12, sheets: 1 });
    expect(result.weightPerSheetKg).toBeCloseTo(35.7216, 10);
    expect(result.details.find((step) => step.id === 'weightSheet').formula).toBe('L × W × q');
  });

  it('a price per m² gives the price of a sheet: 600 per m² is 1786.08 a sheet', () => {
    const { pricePerSheet, ...rest } = sheet;
    const result = sheetMaterial({ ...rest, pricePerM2: 600, sheets: 2 });
    expect(result.pricePerSheet).toBeCloseTo(1786.08, 10);
    expect(result.pricePerM2).toBe(600);
    expect(result.totalCost.amount).toBeCloseTo(3572.16, 8);
  });

  it('works in imperial units: a 4 x 8 ft sheet is 2.97289 m²', () => {
    const result = sheetMaterial({ length: { value: 8, unit: 'ft' }, width: { value: 4, unit: 'ft' }, thickness: { value: 0.75, unit: 'in' }, sheets: 1 });
    expect(result.areaPerSheetM2).toBeCloseTo(32 * 0.09290304, 10);
    expect(result.volumePerSheetM3).toBeCloseTo(32 * 0.09290304 * 0.01905, 10);
  });

  it('without a price or a weight there is no cost or weight, and warnings say so', () => {
    const result = sheetMaterial({ length: mm(2440), width: mm(1220), thickness: mm(18), sheets: 3 });
    expect(result.ok).toBe(true);
    expect(result.totalCost).toBeNull();
    expect(result.pricePerSheet).toBeNull();
    expect(result.pricePerM2).toBeNull();
    expect(result.weightPerSheetKg).toBeNull();
    expect(result.totalWeightKg).toBeNull();
    expect(result.warnings.map((warning) => warning.code)).toEqual(['PRICE_MISSING', 'WEIGHT_MISSING']);
    expect(result.totalAreaM2).toBeCloseTo(8.9304, 10); // the area figures do not depend on either
  });
});

describe('sheetMaterial: invalid input', () => {
  const sheet = { length: mm(2440), width: mm(1220), thickness: mm(18) };

  it('needs the size and the thickness, and an amount', () => {
    expect(codes(sheetMaterial({}))).toEqual(['length:REQUIRED', 'width:REQUIRED', 'thickness:REQUIRED', 'demand:DEMAND']);
    expect(codes(sheetMaterial(null))).toEqual(['length:REQUIRED', 'width:REQUIRED', 'thickness:REQUIRED', 'demand:DEMAND']);
  });

  it('wants exactly one of a number of sheets and a required area', () => {
    expect(codes(sheetMaterial(sheet))).toEqual(['demand:DEMAND']);
    expect(codes(sheetMaterial({ ...sheet, sheets: 2, requiredArea: { value: 5, unit: 'm2' }, wastePercent: 0 }))).toEqual(['demand:DEMAND']);
  });

  it('checks the number of sheets and the area', () => {
    expect(codes(sheetMaterial({ ...sheet, sheets: 0 }))).toEqual(['sheets:NOT_POSITIVE']);
    expect(codes(sheetMaterial({ ...sheet, sheets: 1.5 }))).toEqual(['sheets:NOT_INTEGER']);
    expect(codes(sheetMaterial({ ...sheet, requiredArea: { value: -1, unit: 'm2' }, wastePercent: 0 }))).toEqual(['requiredArea:NOT_POSITIVE']);
    expect(codes(sheetMaterial({ ...sheet, requiredArea: { value: 5, unit: 'm' }, wastePercent: 0 }))).toEqual(['requiredArea:UNIT']);
    expect(codes(sheetMaterial({ ...sheet, requiredArea: { value: 5, unit: 'm2' } }))).toEqual(['wastePercent:REQUIRED']);
    expect(codes(sheetMaterial({ ...sheet, requiredArea: { value: 5, unit: 'm2' }, wastePercent: 150 }))).toEqual(['wastePercent:RANGE']);
  });

  it('refuses a request for more than a million sheets', () => {
    const result = sheetMaterial({ ...sheet, requiredArea: { value: 5_000_000, unit: 'm2' }, wastePercent: 0 });
    expect(codes(result)).toEqual(['requiredArea:TOO_LARGE']);
  });

  it('refuses two weights or two prices at once, because it cannot tell which is meant', () => {
    expect(codes(sheetMaterial({ ...sheet, sheets: 1, density: { value: 680, unit: 'kgm3' }, weightPerM2: 12 }))).toEqual(['weightPerM2:WEIGHT_BOTH']);
    expect(codes(sheetMaterial({ ...sheet, sheets: 1, pricePerSheet: 100, pricePerM2: 30, currency: 'EGP' }))).toEqual(['pricePerM2:PRICE_BOTH']);
  });

  it('needs a currency for a price, and a density that panels can have', () => {
    expect(codes(sheetMaterial({ ...sheet, sheets: 1, pricePerSheet: 100 }))).toEqual(['currency:CURRENCY']);
    expect(codes(sheetMaterial({ ...sheet, sheets: 1, density: { value: 10, unit: 'kgm3' } }))).toEqual(['density:DENSITY_RANGE']);
    expect(sheetMaterial({ ...sheet, sheets: 1, density: { value: 1400, unit: 'kgm3' } }).ok).toBe(true); // HPL and compact laminate
    expect(codes(sheetMaterial({ ...sheet, sheets: 1, weightPerM2: 0 }))).toEqual(['weightPerM2:NOT_POSITIVE']);
  });

  it('refuses a sheet thickness above one metre', () => {
    expect(codes(sheetMaterial({ ...sheet, thickness: { value: 2, unit: 'm' }, sheets: 1 }))).toEqual(['thickness:TOO_LARGE']);
  });
});
