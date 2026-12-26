import { describe, it, expect } from 'vitest';
import { calculations, CALC_TOOLS } from '../src/data/entities.js';
import { validateRecord } from '../src/core/entity.js';
import { packState, unpackState, packSummary, unpackSummary } from '../src/services/calculations.js';
import { FORMS, TOOLS, INPUT_UNITS, OUTPUT_UNITS, INCOMPLETE_CODES, readText, isBlankRow, defaultState, restoreState, calculate, splitNotes, figuresOf, summaryOf, summaryItems, SUMMARY_KINDS } from '../src/services/calc-forms.js';
import { UNITS } from '../src/engines/units.js';

const withValues = (tool, values, rows) => {
  const start = defaultState(tool);
  return { values: { ...start.values, ...values }, rows: rows ?? start.rows };
};
const circle = (d) => (Math.PI * d * d) / 4;
const unpackSummaryOf = (summary) => unpackSummary({ summary });
const fields = (list) => list.map((entry) => `${entry.field}:${entry.code ?? ''}`).sort();

describe('readText', () => {
  it('tells blank, a number and not-a-number apart', () => {
    expect(readText(undefined)).toBe('');
    expect(readText(null)).toBe('');
    expect(readText('')).toBe('');
    expect(readText('   ')).toBe('');
    expect(readText('2400')).toBe(2400);
    expect(readText(' 3.5 ')).toBe(3.5);
    expect(readText('abc')).toBeNaN();
    expect(readText('12abc')).toBeNaN();
    expect(readText('--3')).toBeNaN();
  });

  it('reads Arabic digits, the Arabic decimal mark and a decimal comma', () => {
    expect(readText('٢٤٠٠')).toBe(2400);
    expect(readText('٢٫٤')).toBe(2.4);
    expect(readText('2,4')).toBe(2.4);
    expect(readText('1,500')).toBe(1500);
    expect(readText('۱۲')).toBe(12);
  });
});

describe('every calculator', () => {
  it('is the same list as the one a saved calculation may name', () => {
    expect([...TOOLS].sort()).toEqual([...CALC_TOOLS].sort());
  });

  it.each(TOOLS)('%s: the starting state is text and fits a saved record', (tool) => {
    const state = defaultState(tool);
    for (const value of Object.values(state.values)) expect(typeof value).toBe('string');
    const packed = packState(state);
    expect(packed.values.length).toBeLessThanOrEqual(60);
    for (const item of packed.values) expect(item.key).toMatch(/^[A-Za-z][A-Za-z0-9]*$/);
    expect(validateRecord(calculations, { name: 'start', tool, ...packed, summary: [] }).valid).toBe(true);
  });

  it.each(TOOLS)('%s: every unit in the starting state exists and the units match what the lists offer', (tool) => {
    for (const [key, value] of Object.entries(defaultState(tool).values)) {
      if (key.endsWith('Unit') && key !== 'priceUnit') expect(Object.hasOwn(UNITS, value), `${key}=${value}`).toBe(true);
    }
    for (const [category, list] of Object.entries(INPUT_UNITS)) for (const unit of list) expect(UNITS[unit].category).toBe(category);
    for (const [category, list] of Object.entries(OUTPUT_UNITS)) for (const unit of list) expect(UNITS[unit].category).toBe(category);
  });

  it.each(TOOLS)('%s: with nothing typed it asks for the missing values and reports no problem', (tool) => {
    const outcome = calculate(tool, defaultState(tool));
    expect(outcome.ok).toBe(false);
    expect(outcome.problems).toEqual([]);
    expect(outcome.missing.length).toBeGreaterThan(0);
  });

  it('refuses an unknown calculator instead of guessing', () => {
    expect(() => calculate('nope', defaultState('rectangular'))).toThrow(RangeError);
    expect(() => defaultState('constructor')).toThrow(RangeError);
    expect(() => summaryOf('nope', {})).toThrow(RangeError);
  });
});

describe('rectangular timber from typed text', () => {
  const typed = { length: '2400', width: '100', height: '50', quantity: '10', density: '600' };

  it('works out volume and weight (2.4 x 0.1 x 0.05 = 0.012 m³ a piece)', () => {
    const outcome = calculate('rectangular', withValues('rectangular', typed));
    expect(outcome.ok).toBe(true);
    expect(outcome.result.volumePerPieceM3).toBeCloseTo(0.012, 12);
    expect(outcome.result.totalVolumeM3).toBeCloseTo(0.12, 12);
    expect(outcome.result.massPerPieceKg).toBeCloseTo(7.2, 10);
    expect(outcome.result.totalMassKg).toBeCloseTo(72, 10);
  });

  it('gives the same answer for Arabic digits and a decimal comma, and for the same size in other units', () => {
    const western = calculate('rectangular', withValues('rectangular', typed)).result.totalVolumeM3;
    const arabic = calculate('rectangular', withValues('rectangular', { length: '٢٤٠٠', width: '١٠٠', height: '٥٠', quantity: '١٠', density: '٦٠٠' })).result.totalVolumeM3;
    const metres = calculate('rectangular', withValues('rectangular', { ...typed, length: '2,4', lengthUnit: 'm', width: '10', widthUnit: 'cm', height: '0.05', heightUnit: 'm' })).result.totalVolumeM3;
    expect(arabic).toBe(western);
    expect(metres).toBeCloseTo(western, 12);
  });

  it('mixes units: 2.4 m x 4 in x 2 in = 2.4 x 0.1016 x 0.0508 m³', () => {
    const outcome = calculate('rectangular', withValues('rectangular', { length: '2.4', lengthUnit: 'm', width: '4', widthUnit: 'in', height: '2', heightUnit: 'in', quantity: '1' }));
    expect(outcome.result.volumePerPieceM3).toBeCloseTo(2.4 * 0.1016 * 0.0508, 12);
  });

  it('makes no weight when the density is left blank, and says nothing is wrong', () => {
    const outcome = calculate('rectangular', withValues('rectangular', { ...typed, density: '' }));
    expect(outcome.ok).toBe(true);
    expect(outcome.result.totalMassKg).toBeNull();
  });

  it('asks for what is not typed yet, and does not call that a mistake', () => {
    const outcome = calculate('rectangular', withValues('rectangular', { length: '2400' }));
    expect(outcome.ok).toBe(false);
    expect(fields(outcome.missing)).toEqual(['height:REQUIRED', 'width:REQUIRED']);
    expect(outcome.problems).toEqual([]);
  });

  it('marks what is typed and wrong, and still lists what is missing separately', () => {
    const outcome = calculate('rectangular', withValues('rectangular', { length: '2400', width: 'abc', height: '', quantity: '2.5', density: '5000' }));
    expect(fields(outcome.problems)).toEqual(['density:DENSITY_RANGE', 'quantity:NOT_INTEGER', 'width:NOT_A_NUMBER']);
    expect(fields(outcome.missing)).toEqual(['height:REQUIRED']);
  });

  it('refuses zero, negative and enormous sizes', () => {
    expect(calculate('rectangular', withValues('rectangular', { ...typed, width: '0' })).problems[0]).toMatchObject({ field: 'width', code: 'NOT_POSITIVE' });
    expect(calculate('rectangular', withValues('rectangular', { ...typed, width: '-5' })).problems[0]).toMatchObject({ field: 'width', code: 'NOT_POSITIVE' });
    expect(calculate('rectangular', withValues('rectangular', { ...typed, length: '2000', lengthUnit: 'm' })).problems[0]).toMatchObject({ field: 'length', code: 'TOO_LARGE' });
  });

  it('flags a size that is probably in the wrong unit but still calculates', () => {
    const tooSmall = calculate('rectangular', withValues('rectangular', { ...typed, width: '0.5' })); // 0.5 mm: under the 1 mm a cross-section usually is
    expect(tooSmall.ok).toBe(true);
    expect(tooSmall.result.warnings).toEqual([{ code: 'UNUSUAL_SIZE', params: { field: 'width', value: 0.5, unit: 'mm', tooSmall: true } }]);
    const tooBig = calculate('rectangular', withValues('rectangular', { ...typed, width: '3000' })); // 3 m wide: over the 2 m a cross-section usually is
    expect(tooBig.result.warnings).toEqual([{ code: 'UNUSUAL_SIZE', params: { field: 'width', value: 3000, unit: 'mm', tooSmall: false } }]);
    expect(calculate('rectangular', withValues('rectangular', typed)).result.warnings).toEqual([]);
  });
});

describe('round timber from typed text', () => {
  it('V = pi d² / 4 x L', () => {
    const outcome = calculate('cylindrical', withValues('cylindrical', { diameter: '100', length: '1', lengthUnit: 'm', quantity: '1' }));
    expect(outcome.result.volumePerPieceM3).toBeCloseTo(circle(0.1) * 1, 12);
  });

  it('reports the field that is missing by the name the page uses', () => {
    expect(fields(calculate('cylindrical', withValues('cylindrical', { length: '1' })).missing)).toEqual(['diameter:REQUIRED']);
  });
});

describe('irregular timber from typed text', () => {
  const round = (rows, values = {}) => withValues('irregular', { shape: 'round', segmentMethod: 'taper', positionUnit: 'm', sizeUnit: 'cm', quantity: '1', ...values }, rows);

  it('a straight round piece measured at its ends is a cylinder: pi/4 x 0.2² x 2 m', () => {
    const outcome = calculate('irregular', round([{ position: '0', size1: '20', size2: '' }, { position: '2', size1: '20', size2: '' }]));
    expect(outcome.result.volumePerPieceM3).toBeCloseTo(circle(0.2) * 2, 12);
  });

  it('leaves out rows with nothing typed, so a spare row does not block the result', () => {
    const rows = [{ position: '0', size1: '20', size2: '' }, { position: '', size1: '', size2: '' }, { position: '2', size1: '20', size2: '' }, { position: '', size1: '', size2: '' }];
    expect(calculate('irregular', round(rows)).ok).toBe(true);
  });

  it('points a mistake at the row on screen, not at the row the engine counted', () => {
    const rows = [{ position: '0', size1: '20', size2: '' }, { position: '', size1: '', size2: '' }, { position: '2', size1: 'abc', size2: '' }];
    const outcome = calculate('irregular', round(rows));
    expect(fields(outcome.problems)).toEqual(['rows.2.size1:NOT_A_NUMBER']);
  });

  it('refuses positions that do not increase, naming the row on screen', () => {
    const rows = [{ position: '0', size1: '20', size2: '' }, { position: '2', size1: '20', size2: '' }, { position: '', size1: '', size2: '' }, { position: '1', size1: '20', size2: '' }];
    expect(fields(calculate('irregular', round(rows)).problems)).toEqual(['rows.3.position:POSITION_ORDER']);
  });

  it('needs two stations, and asking for them is not a mistake', () => {
    for (const rows of [[{ position: '0', size1: '20', size2: '' }], []]) {
      const outcome = calculate('irregular', round(rows));
      expect(fields(outcome.missing)).toEqual(['stations:TOO_FEW_STATIONS']);
      expect(outcome.problems).toEqual([]);
    }
  });

  it('too many stations is a mistake', () => {
    const rows = Array.from({ length: 201 }, (_, index) => ({ position: String(index), size1: '20', size2: '' }));
    expect(fields(calculate('irregular', round(rows)).problems)).toEqual(['stations:TOO_MANY_STATIONS']);
  });

  it('reads width and height for rectangular sections', () => {
    const rows = [{ position: '0', size1: '10', size2: '5' }, { position: '2', size1: '10', size2: '5' }];
    const outcome = calculate('irregular', round(rows, { shape: 'rectangular', sizeUnit: 'cm' }));
    expect(outcome.result.volumePerPieceM3).toBeCloseTo(0.1 * 0.05 * 2, 12);
    const missingHeight = calculate('irregular', round([{ position: '0', size1: '10', size2: '' }, { position: '2', size1: '10', size2: '5' }], { shape: 'rectangular' }));
    expect(fields(missingHeight.missing)).toEqual(['rows.0.size2:REQUIRED']);
  });

  it('names the rows as they are on screen in warnings and in the stations used, spare rows included', () => {
    const rows = [{ position: '0', size1: '20', size2: '' }, { position: '', size1: '', size2: '' }, { position: '2', size1: '0.05', size2: '' }]; // 0.05 cm is half a millimetre
    const outcome = calculate('irregular', round(rows));
    expect(outcome.ok).toBe(true);
    expect(outcome.result.warnings).toEqual([{ code: 'UNUSUAL_SIZE', params: { field: 'diameter', value: 0.05, unit: 'cm', tooSmall: true, row: 3 } }]);
    expect(outcome.result.stationsM.map((station) => station.row)).toEqual([1, 3]);
  });

  it('warns that only part of the piece is measured when the first station is not at the end', () => {
    const rows = [{ position: '0.5', size1: '20', size2: '' }, { position: '2', size1: '20', size2: '' }];
    const outcome = calculate('irregular', round(rows));
    expect(outcome.result.warnings).toEqual([{ code: 'RANGE_ONLY', params: { from: 0.5, to: 2 } }]);
    expect(outcome.result.volumePerPieceM3).toBeCloseTo(circle(0.2) * 1.5, 12);
  });

  it('a row that is only half typed is not blank', () => {
    expect(isBlankRow({ position: '', size1: '', size2: '' })).toBe(true);
    expect(isBlankRow({ position: '  ', size1: '', size2: undefined })).toBe(true);
    expect(isBlankRow({ position: '1', size1: '', size2: '' })).toBe(false);
    expect(isBlankRow({ position: '', size1: 'x', size2: '' })).toBe(false);
    expect(isBlankRow(undefined)).toBe(true);
  });
});

describe('log volume from typed text', () => {
  const typed = { length: '4', smallEnd: '20', largeEnd: '30', middle: '25', quantity: '1' };
  const A = { small: circle(0.2), large: circle(0.3), middle: circle(0.25) };

  it('gives all four formulas for a log measured at both ends and the middle', () => {
    const { result } = calculate('log', withValues('log', typed));
    const by = Object.fromEntries(result.methods.map((method) => [method.id, method.volumePerLogM3]));
    expect(by.smalian).toBeCloseTo(((A.small + A.large) / 2) * 4, 10);
    expect(by.huber).toBeCloseTo(A.middle * 4, 10);
    expect(by.newton).toBeCloseTo(((A.small + 4 * A.middle + A.large) / 6) * 4, 10);
    expect(by.hoppus).toBeCloseTo(((Math.PI * 0.25) / 4) ** 2 * 4, 10);
  });

  it('takes the middle as a girth too: the girth of a 25 cm diameter is pi x 25 cm', () => {
    const asDiameter = calculate('log', withValues('log', typed)).result.methods.find((m) => m.id === 'huber').volumePerLogM3;
    const asGirth = calculate('log', withValues('log', { ...typed, middle: String(Math.PI * 25), middleKind: 'girth' })).result.methods.find((m) => m.id === 'huber').volumePerLogM3;
    expect(asGirth).toBeCloseTo(asDiameter, 8);
  });

  it('with only the middle measured, only Huber and Hoppus are available and the others say what they lack', () => {
    const { result } = calculate('log', withValues('log', { length: '4', middle: '25' }));
    expect(result.methods.filter((m) => m.available).map((m) => m.id)).toEqual(['huber', 'hoppus']);
    expect(result.methods.find((m) => m.id === 'smalian').missing).toEqual(['smallEnd', 'largeEnd']);
  });

  it('takes bark off every diameter twice', () => {
    const { result } = calculate('log', withValues('log', { ...typed, bark: '1' }));
    expect(result.barkDeductionM).toBeCloseTo(0.02, 12);
    expect(result.diametersM.middle).toBeCloseTo(0.23, 12);
  });

  it('refuses bark as thick as the log', () => {
    expect(calculate('log', withValues('log', { ...typed, bark: '15' })).problems[0]).toMatchObject({ field: 'bark', code: 'BARK_TOO_THICK' });
  });

  it('a log with no usable measurement yet is asked for one, not marked wrong', () => {
    const outcome = calculate('log', withValues('log', { length: '4', smallEnd: '20' }));
    expect(fields(outcome.missing)).toEqual(['measurements:NO_METHOD']);
    expect(outcome.problems).toEqual([]);
  });

  it('warns when the ends look swapped or the middle is outside them, and still calculates', () => {
    const swapped = calculate('log', withValues('log', { length: '4', smallEnd: '30', largeEnd: '20', middle: '25' }));
    expect(swapped.ok).toBe(true);
    expect(swapped.result.warnings.map((warning) => warning.code)).toContain('ENDS_SWAPPED');
    const outside = calculate('log', withValues('log', { length: '4', smallEnd: '20', largeEnd: '30', middle: '40' }));
    expect(outside.result.warnings.map((warning) => warning.code)).toContain('MIDDLE_OUTSIDE_ENDS');
  });

  it('a blank bark is no bark, and a blank end is an end that was not measured, not a mistake', () => {
    const outcome = calculate('log', withValues('log', { length: '4', middle: '25', smallEnd: '', largeEnd: '', bark: '' }));
    expect(outcome.ok).toBe(true);
    expect(outcome.result.barkDeductionM).toBe(0);
  });

  it('only length is always needed', () => {
    expect(fields(calculate('log', withValues('log', { middle: '25' })).missing)).toEqual(['length:REQUIRED']);
  });
});

describe('timber to buy from typed text', () => {
  it('1 m³ with 10 % waste, 600 kg/m³ and 450 per m³ is 1.1 m³, 660 kg and 495', () => {
    const outcome = calculate('material-timber', withValues('material-timber', { volume: '1', wastePercent: '10', density: '600', price: '450', currency: 'egp' }));
    expect(outcome.result.buyVolumeM3).toBeCloseTo(1.1, 12);
    expect(outcome.result.buyMassKg).toBeCloseTo(660, 10);
    expect(outcome.result.cost).toEqual({ amount: 495, currency: 'EGP' });
  });

  it('prices by the unit chosen: 12 per board foot', () => {
    const outcome = calculate('material-timber', withValues('material-timber', { volume: '1', volumeUnit: 'bf', wastePercent: '0', price: '12', priceUnit: 'bf', currency: 'USD' }));
    expect(outcome.result.cost.amount).toBeCloseTo(12, 10);
  });

  it('leaves the cost out when there is no price, and asks for a currency when there is one', () => {
    const noPrice = calculate('material-timber', withValues('material-timber', { volume: '1', wastePercent: '5' }));
    expect(noPrice.ok).toBe(true);
    expect(noPrice.result.cost).toBeNull();
    const noCurrency = calculate('material-timber', withValues('material-timber', { volume: '1', wastePercent: '5', price: '10' }));
    expect(fields(noCurrency.problems)).toEqual(['currency:CURRENCY']);
  });

  it('the waste allowance is asked for, not assumed', () => {
    expect(fields(calculate('material-timber', withValues('material-timber', { volume: '1' })).missing)).toEqual(['wastePercent:REQUIRED']);
  });
});

describe('sheet material from typed text', () => {
  const sheet = { length: '2440', width: '1220', thickness: '18' };

  it('10 m² plus 10 % of 2440 x 1220 sheets is 4 sheets (11 / 2.9768 = 3.7, rounded up)', () => {
    const outcome = calculate('material-sheet', withValues('material-sheet', { ...sheet, demand: 'area', requiredArea: '10', wastePercent: '10', weightBasis: 'density', density: '650', priceBasis: 'perSheet', pricePerSheet: '1200', currency: 'EGP' }));
    const result = outcome.result;
    expect(result.sheets).toBe(4);
    expect(result.areaPerSheetM2).toBeCloseTo(2.44 * 1.22, 12);
    expect(result.totalAreaM2).toBeCloseTo(4 * 2.44 * 1.22, 10);
    expect(result.weightPerSheetKg).toBeCloseTo(2.44 * 1.22 * 0.018 * 650, 10);
    expect(result.totalCost).toEqual({ amount: 4800, currency: 'EGP' });
  });

  it('a number of sheets is taken as it is', () => {
    const outcome = calculate('material-sheet', withValues('material-sheet', { ...sheet, demand: 'sheets', sheets: '5' }));
    expect(outcome.result.sheets).toBe(5);
    expect(outcome.result.totalWeightKg).toBeNull();
    expect(outcome.result.totalCost).toBeNull();
  });

  it('uses the weight per square metre or the density, whichever is chosen, and ignores the other', () => {
    const perM2 = calculate('material-sheet', withValues('material-sheet', { ...sheet, sheets: '1', weightBasis: 'perM2', weightPerM2: '12', density: '9999' }));
    expect(perM2.result.weightPerSheetKg).toBeCloseTo(2.44 * 1.22 * 12, 10);
    const none = calculate('material-sheet', withValues('material-sheet', { ...sheet, sheets: '1', weightBasis: 'none', weightPerM2: '12', density: '650' }));
    expect(none.result.weightPerSheetKg).toBeNull();
  });

  it('prices by area or by sheet, and ignores a price typed for the other basis', () => {
    const byArea = calculate('material-sheet', withValues('material-sheet', { ...sheet, sheets: '2', priceBasis: 'perM2', pricePerM2: '100', pricePerSheet: '1', currency: 'EGP' }));
    expect(byArea.result.totalCost.amount).toBeCloseTo(2 * 2.44 * 1.22 * 100, 8);
  });

  it('asks only for what the chosen way needs, by the name of the field on the page', () => {
    const asked = (values) => calculate('material-sheet', withValues('material-sheet', { ...sheet, ...values }));
    expect(fields(asked({ demand: 'sheets' }).missing)).toEqual(['sheets:REQUIRED']);
    expect(fields(asked({ demand: 'area' }).missing)).toEqual(['requiredArea:REQUIRED', 'wastePercent:REQUIRED']);
    expect(fields(asked({ demand: 'area', requiredArea: '10' }).missing)).toEqual(['wastePercent:REQUIRED']);
    expect(fields(asked({ demand: 'area', wastePercent: '5' }).missing)).toEqual(['requiredArea:REQUIRED']);
    expect(asked({ demand: 'area' }).problems).toEqual([]);
    expect(fields(calculate('material-sheet', withValues('material-sheet', { demand: 'sheets' })).missing)).toEqual(['length:REQUIRED', 'sheets:REQUIRED', 'thickness:REQUIRED', 'width:REQUIRED']);
  });

  it('a weight or price that is chosen but not typed yet only leaves its plate out, with a hint', () => {
    const outcome = calculate('material-sheet', withValues('material-sheet', { ...sheet, sheets: '1', weightBasis: 'perM2', priceBasis: 'perSheet' }));
    expect(outcome.ok).toBe(true);
    expect(outcome.result.totalWeightKg).toBeNull();
    expect(outcome.result.totalCost).toBeNull();
    const notes = splitNotes(outcome.result);
    expect(notes.warnings).toEqual([]);
    expect(notes.hints.map((hint) => hint.code).sort()).toEqual(['PRICE_MISSING', 'WEIGHT_MISSING']);
  });

  it('a weight typed for the basis not chosen cannot make "both" an error', () => {
    const outcome = calculate('material-sheet', withValues('material-sheet', { ...sheet, sheets: '1', weightBasis: 'density', density: '650', weightPerM2: '12', priceBasis: 'perM2', pricePerM2: '10', pricePerSheet: '99', currency: 'EGP' }));
    expect(outcome.ok).toBe(true);
    expect(outcome.result.weightPerSheetKg).toBeCloseTo(2.44 * 1.22 * 0.018 * 650, 10);
    expect(outcome.result.totalCost.amount).toBeCloseTo(2.44 * 1.22 * 10, 10);
  });

  it('an option that is not one of the choices is refused against that choice, never read as one of them', () => {
    const outcome = calculate('material-sheet', withValues('material-sheet', { ...sheet, sheets: '1', demand: 'both', weightBasis: 'heavy' }));
    expect(fields(outcome.problems)).toEqual(['demand:OPTION', 'weightBasis:OPTION']);
    expect(outcome.missing).toEqual([]);
  });

  it('marks a typed mistake in the chosen field, and a sheet count that is not whole', () => {
    expect(fields(calculate('material-sheet', withValues('material-sheet', { ...sheet, sheets: '2.5' })).problems)).toEqual(['sheets:NOT_INTEGER']);
    expect(fields(calculate('material-sheet', withValues('material-sheet', { ...sheet, demand: 'area', requiredArea: 'x', wastePercent: '5' })).problems)).toEqual(['requiredArea:NOT_A_NUMBER']);
    expect(fields(calculate('material-sheet', withValues('material-sheet', { ...sheet, demand: 'area', requiredArea: '10', wastePercent: '150' })).problems)).toEqual(['wastePercent:RANGE']);
  });
});

describe('what counts as not typed yet', () => {
  it('is only the codes that ask for more, never one that says something is wrong', () => {
    expect([...INCOMPLETE_CODES].sort()).toEqual(['NO_METHOD', 'REQUIRED', 'TOO_FEW_STATIONS']);
  });

  it('separates a hint (an optional figure left out) from a warning (something looks wrong)', () => {
    const outcome = calculate('material-timber', withValues('material-timber', { volume: '1', wastePercent: '0', width: '0' }));
    const notes = splitNotes(outcome.result);
    expect(notes.warnings).toEqual([]);
    expect(notes.hints.map((hint) => hint.code).sort()).toEqual(['DENSITY_MISSING', 'PRICE_MISSING']);
    const rect = calculate('rectangular', withValues('rectangular', { length: '2400', width: '0.5', height: '50' }));
    expect(splitNotes(rect.result).warnings.map((warning) => warning.code)).toEqual(['UNUSUAL_SIZE']);
    expect(splitNotes(rect.result).hints).toEqual([]);
    expect(splitNotes(undefined)).toEqual({ warnings: [], hints: [] });
  });
});

describe('headline figures', () => {
  const rect = (values) => calculate('rectangular', withValues('rectangular', { length: '2400', width: '100', height: '50', ...values })).result;

  it('one piece: a volume and, with a density, a weight', () => {
    expect(figuresOf('rectangular', rect({ quantity: '1', density: '600' })).map((f) => f.id)).toEqual(['volume', 'mass']);
    expect(figuresOf('rectangular', rect({ quantity: '1' })).map((f) => f.id)).toEqual(['volume']);
  });

  it('several pieces: one piece and the total', () => {
    expect(figuresOf('rectangular', rect({ quantity: '4', density: '600' })).map((f) => f.id)).toEqual(['volumePiece', 'volumeTotal', 'massPiece', 'massTotal']);
    expect(figuresOf('rectangular', rect({ quantity: '4' })).map((f) => f.id)).toEqual(['volumePiece', 'volumeTotal']);
  });

  it('a figure that cannot be worked out has no plate, instead of a plate showing zero', () => {
    const noCost = calculate('material-timber', withValues('material-timber', { volume: '1', wastePercent: '0' })).result;
    expect(figuresOf('material-timber', noCost).map((f) => f.id)).toEqual(['volumeBuy']);
    const full = calculate('material-timber', withValues('material-timber', { volume: '1', wastePercent: '0', density: '600', price: '10', currency: 'EGP' })).result;
    expect(figuresOf('material-timber', full)).toEqual([
      { id: 'volumeBuy', kind: 'volume', base: 1 },
      { id: 'massBuy', kind: 'mass', base: 600 },
      { id: 'cost', kind: 'money', base: 10, currency: 'EGP' },
    ]);
  });

  it('sheets: a count, an area, and a weight and a cost when they can be worked out', () => {
    const result = calculate('material-sheet', withValues('material-sheet', { length: '2440', width: '1220', thickness: '18', sheets: '2' })).result;
    expect(figuresOf('material-sheet', result).map((f) => f.id)).toEqual(['sheets', 'areaTotal']);
  });

  it('the log calculator has a plate for each formula that could be used, and none for one that could not', () => {
    const { result } = calculate('log', withValues('log', { length: '4', middle: '25' }));
    expect(figuresOf('log', result).map((figure) => figure.id)).toEqual(['huber', 'hoppus']);
    const all = calculate('log', withValues('log', { length: '4', smallEnd: '20', largeEnd: '30', middle: '25', quantity: '3' })).result;
    const plates = figuresOf('log', all);
    expect(plates.map((figure) => figure.id)).toEqual(['smalian', 'huber', 'newton', 'hoppus']);
    expect(plates.every((figure) => figure.kind === 'volume')).toBe(true);
    expect(plates[2].base).toBeCloseTo(3 * ((circle(0.2) + 4 * circle(0.25) + circle(0.3)) / 6) * 4, 10); // Newton, three logs
  });
});

describe('what is kept with a saved calculation', () => {
  it('a summary holds only figures that exist, and every key has a known kind', () => {
    const rect = calculate('rectangular', withValues('rectangular', { length: '2400', width: '100', height: '50', quantity: '10' })).result;
    const summary = packSummary(summaryOf('rectangular', rect));
    expect(summary.map((item) => item.key)).toEqual(['quantity', 'totalVolumeM3']); // no weight, so no totalMassKg
    const sheet = calculate('material-sheet', withValues('material-sheet', { length: '2440', width: '1220', thickness: '18', sheets: '2', weightBasis: 'density', density: '650', priceBasis: 'perSheet', pricePerSheet: '100', currency: 'EGP' })).result;
    const keys = Object.keys(summaryOf('material-sheet', sheet));
    for (const key of keys) expect(Object.hasOwn(SUMMARY_KINDS, key), key).toBe(true);
    expect(packSummary(summaryOf('material-sheet', sheet)).find((item) => item.key === 'currency').value).toBe('EGP');
  });

  it('a log summary has the volume of each formula that could be used, and no zero for the others', () => {
    const { result } = calculate('log', withValues('log', { length: '4', middle: '25' }));
    expect(packSummary(summaryOf('log', result)).map((item) => item.key)).toEqual(['quantity', 'huberM3', 'hoppusM3']);
  });

  it('turns a saved summary back into figures to show: a fixed order, only what exists, the currency with the cost', () => {
    const sheet = calculate('material-sheet', withValues('material-sheet', { length: '2440', width: '1220', thickness: '18', sheets: '2', weightBasis: 'density', density: '650', priceBasis: 'perSheet', pricePerSheet: '100', currency: 'EGP' })).result;
    const items = summaryItems(unpackSummaryOf(packSummary(summaryOf('material-sheet', sheet))));
    expect(items.map((item) => item.key)).toEqual(['sheets', 'totalAreaM2', 'totalWeightKg', 'costAmount']);
    expect(items.at(-1)).toEqual({ key: 'costAmount', kind: 'money', value: 200, currency: 'EGP' });
    expect(items[0]).toEqual({ key: 'sheets', kind: 'count', value: 2 });
    expect(summaryItems({ totalVolumeM3: 0.5, totalMassKg: null, junk: 3, currency: 'EGP' })).toEqual([{ key: 'totalVolumeM3', kind: 'volume', value: 0.5 }]);
    expect(summaryItems(undefined)).toEqual([]);
    expect(summaryItems({ totalVolumeM3: NaN, quantity: '3' })).toEqual([]);
  });

  it('keeps the same state through packing and unpacking: the same figures come out again', () => {
    const state = withValues('rectangular', { length: '٢٫٤', lengthUnit: 'm', width: '10', widthUnit: 'cm', height: '50', quantity: '3', density: '600' });
    const again = restoreState('rectangular', unpackState(packState(state)));
    expect(calculate('rectangular', again).result.totalVolumeM3).toBe(calculate('rectangular', state).result.totalVolumeM3);
    expect(again.values.length).toBe('٢٫٤'); // as typed
  });

  it('a saved irregular piece comes back with its rows', () => {
    const state = withValues('irregular', { shape: 'round' }, [{ position: '0', size1: '20', size2: '' }, { position: '2', size1: '18', size2: '' }]);
    const again = restoreState('irregular', unpackState(packState(state)));
    expect(again.rows).toEqual(state.rows);
    expect(calculate('irregular', again).result.totalVolumeM3).toBe(calculate('irregular', state).result.totalVolumeM3);
  });

  it('an option that is not one of the choices gets its default back, so the page is never in a state nobody chose', () => {
    const restored = restoreState('material-sheet', { values: { demand: 'both', weightBasis: 'heavy', priceBasis: 'perM2', lengthUnit: 'cm' }, rows: [] });
    expect(restored.values).toMatchObject({ demand: 'sheets', weightBasis: 'none', priceBasis: 'perM2', lengthUnit: 'cm' });
    expect(restoreState('irregular', { values: { shape: 'oval', segmentMethod: 'smalian' }, rows: [{ position: '1', size1: '2' }, null] }).values).toMatchObject({ shape: 'round', segmentMethod: 'smalian' });
    expect(restoreState('irregular', { values: {}, rows: [{ position: '1', size1: '2' }, null] }).rows).toEqual([{ position: '1', size1: '2', size2: '' }, { position: '', size1: '', size2: '' }]);
    expect(restoreState('log', { values: { middleKind: 'radius' }, rows: [] }).values.middleKind).toBe('diameter');
  });

  it('a unit that does not exist is not hidden: the engine says UNIT and the field is marked', () => {
    const state = restoreState('rectangular', { values: { length: '2400', width: '100', height: '50', widthUnit: 'furlong' }, rows: [] });
    expect(fields(calculate('rectangular', state).problems)).toEqual(['width:UNIT']);
  });

  it('what a saved state does not mention keeps its default, so a record saved before an option existed still opens', () => {
    const restored = restoreState('log', { values: { length: '4', middle: '25' }, rows: [] });
    expect(restored.values).toMatchObject({ length: '4', middle: '25', lengthUnit: 'm', middleKind: 'diameter', quantity: '1', volumeOut: 'm3' });
    expect(restoreState('irregular', { values: {}, rows: [] }).rows).toHaveLength(2);
    expect(restoreState('rectangular', undefined)).toEqual(defaultState('rectangular'));
  });
});

describe('the forms table', () => {
  it('has a runner for each calculator and nothing frozen is changed by using it', () => {
    for (const tool of TOOLS) {
      expect(typeof FORMS[tool].run).toBe('function');
      const first = defaultState(tool);
      first.values.quantity = 'changed';
      expect(defaultState(tool).values.quantity).not.toBe('changed');
    }
  });
});

describe('starting every length box in a chosen unit', () => {
  const LENGTH = ['mm', 'cm', 'm', 'in', 'ft'];
  const lengthBoxes = (state) => Object.entries(state.values).filter(([key, value]) => key.endsWith('Unit') && LENGTH.includes(value));

  it("'auto' and no choice are the same, and change nothing", () => {
    for (const tool of TOOLS) {
      expect(defaultState(tool, 'auto')).toEqual(defaultState(tool));
      expect(defaultState(tool, undefined)).toEqual(defaultState(tool));
    }
  });

  it.each(LENGTH)('%s becomes the unit of every length box, in every calculator', (unit) => {
    for (const tool of TOOLS) {
      const usual = defaultState(tool);
      const chosen = defaultState(tool, unit);
      const boxes = lengthBoxes(usual).map(([key]) => key);
      // The calculator of solid timber by volume has no length box: it is given a volume.
      if (tool !== 'material-timber') expect(boxes.length, tool).toBeGreaterThan(0);
      for (const key of boxes) expect(chosen.values[key], `${tool}.${key}`).toBe(unit);
    }
    expect(lengthBoxes(defaultState('material-timber'))).toEqual([]);
  });

  it('nothing else changes: not the other units, not the numbers, not the rows', () => {
    for (const tool of TOOLS) {
      const usual = defaultState(tool);
      const chosen = defaultState(tool, 'in');
      const boxes = new Set(lengthBoxes(usual).map(([key]) => key));
      for (const [key, value] of Object.entries(usual.values)) if (!boxes.has(key)) expect(chosen.values[key], `${tool}.${key}`).toEqual(value);
      expect(chosen.rows).toEqual(usual.rows);
      expect(Object.keys(chosen.values)).toEqual(Object.keys(usual.values));
    }
  });

  it('a choice that is not a length unit is ignored', () => {
    for (const bad of ['yd', 'm3', 'kg', '', null, 7]) expect(defaultState('rectangular', bad)).toEqual(defaultState('rectangular'));
  });

  it('gives a new state every time, so one calculator cannot change another', () => {
    const a = defaultState('rectangular', 'in');
    a.values.length = '5';
    expect(defaultState('rectangular', 'in').values.length).toBeUndefined();
  });

  it('a calculator that starts in inches reads what is typed as inches: 96 x 4 x 2 inches is the volume of the same board in millimetres', () => {
    const typed = { length: '96', width: '4', height: '2', quantity: '1' };
    const inches = calculate('rectangular', { values: { ...defaultState('rectangular', 'in').values, ...typed }, rows: [] });
    const metric = calculate('rectangular', { values: { ...defaultState('rectangular').values, length: '2438.4', width: '101.6', height: '50.8', quantity: '1' }, rows: [] });
    expect(inches.ok).toBe(true);
    expect(metric.ok).toBe(true);
    expect(inches.result.totalVolumeM3).toBeCloseTo(metric.result.totalVolumeM3, 12);
    expect(inches.result.totalVolumeM3).toBeCloseTo(768 * 1.6387064e-5, 12); // 768 cubic inches
  });

  it('a saved state lays over the start state of the chosen unit: what it mentions keeps its unit, the rest follows the choice', () => {
    const restored = restoreState('rectangular', { values: { length: '2.4', lengthUnit: 'm' }, rows: [] }, 'in');
    expect(restored.values).toMatchObject({ length: '2.4', lengthUnit: 'm', widthUnit: 'in', heightUnit: 'in' });
    expect(restoreState('rectangular', { values: { length: '2.4', lengthUnit: 'm' }, rows: [] })).toEqual(restoreState('rectangular', { values: { length: '2.4', lengthUnit: 'm' }, rows: [] }, 'auto'));
  });
});
