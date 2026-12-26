import { describe, it, expect } from 'vitest';
import { SIZE_PRESETS, defaultDraft, draftToInput, emptyPart, emptyPartLike, inputToDraft, jobToDraft, parsePartsText, partTotals, recordToDraft } from '../src/engines/job.js';
import { packSheets, validateLayout } from '../src/engines/packing.js';
import { DIMENSION_UNITS } from '../src/engines/dimension.js';

const part = (length, lengthUnit, width, widthUnit, quantity = '1', label = '') => ({ label, length, lengthUnit, width, widthUnit, quantity, rotate: true });

describe('draftToInput with units', () => {
  it('a draft without any unit (saved before units existed) is in millimetres', () => {
    const draft = defaultDraft();
    for (const key of ['kerfUnit', 'marginUnit', 'minRemnantUnit']) delete draft[key];
    delete draft.sheet.lengthUnit;
    delete draft.sheet.widthUnit;
    draft.parts = [{ label: 'A', length: '720', width: '560', quantity: '2', rotate: true }];
    const { ok, input } = draftToInput(draft);
    expect(ok).toBe(true);
    expect(input.sheet).toEqual({ length: 2440, width: 1220 });
    expect(input.kerf).toBe(3);
    expect(input.parts[0]).toMatchObject({ length: 720, width: 560, quantity: 2 });
  });

  it('every size is converted from its own unit, so units can be mixed', () => {
    const draft = defaultDraft();
    draft.sheet = { length: '8', lengthUnit: 'ft', width: '122', widthUnit: 'cm' };
    draft.kerf = '1/8';
    draft.kerfUnit = 'in';
    draft.margin = '1';
    draft.marginUnit = 'cm';
    draft.minRemnant = '0.1';
    draft.minRemnantUnit = 'm';
    draft.parts = [part('3/4', 'in', '720', 'mm', '4', 'Shelf'), part('0.9', 'm', '30', 'cm', '2', 'Door')];
    const { ok, input, errors } = draftToInput(draft);
    expect(errors).toEqual([]);
    expect(ok).toBe(true);
    expect(input.sheet).toEqual({ length: 2438.4, width: 1220 });
    expect(input.kerf).toBe(3.175);
    expect(input.margin).toBe(10);
    expect(input.minRemnant).toBe(100);
    expect(input.parts[0]).toMatchObject({ label: 'Shelf', length: 19.05, width: 720, quantity: 4 });
    expect(input.parts[1]).toMatchObject({ label: 'Door', length: 900, width: 300, quantity: 2 });
  });

  it('a unit typed after the number wins over the list, and feet and inches can be typed together', () => {
    const draft = defaultDraft();
    draft.parts = [part('90cm', 'mm', "5'3\"", 'mm', '1', 'A')];
    const { input } = draftToInput(draft);
    expect(input.parts[0]).toMatchObject({ length: 900, width: 1600.2 });
  });

  it('the same job gives the same millimetres whatever unit it was typed in', () => {
    const millimetres = defaultDraft('mm');
    millimetres.sheet = { length: '2438.4', lengthUnit: 'mm', width: '1219.2', widthUnit: 'mm' };
    millimetres.parts = [part('609.6', 'mm', '304.8', 'mm', '3')];
    const feet = defaultDraft('mm');
    feet.sheet = { length: '8', lengthUnit: 'ft', width: '4', widthUnit: 'ft' };
    feet.parts = [part('2', 'ft', '1', 'ft', '3')];
    const inches = defaultDraft('mm');
    inches.sheet = { length: '96', lengthUnit: 'in', width: '48', widthUnit: 'in' };
    inches.parts = [part('24', 'in', '12', 'in', '3')];
    const reference = draftToInput(millimetres).input;
    expect(draftToInput(feet).input.sheet).toEqual(reference.sheet);
    expect(draftToInput(feet).input.parts[0]).toMatchObject({ length: reference.parts[0].length, width: reference.parts[0].width });
    expect(draftToInput(inches).input.sheet).toEqual(reference.sheet);
    expect(draftToInput(inches).input.parts[0]).toMatchObject({ length: reference.parts[0].length, width: reference.parts[0].width });
  });

  it('reports a size that cannot be read, a unit that does not exist, a negative size and one that is surely a wrong unit', () => {
    const draft = defaultDraft();
    draft.kerf = 'abc';
    draft.sheet.lengthUnit = 'yd';
    draft.margin = '-1';
    draft.parts = [part('2440', 'ft', '10', 'mm', '1', 'Huge'), part('1/0', 'in', '10', 'mm', '1', 'Zero')];
    const { ok, errors } = draftToInput(draft);
    expect(ok).toBe(false);
    expect(errors).toContainEqual({ field: 'kerf', row: undefined, code: 'NUMBER' });
    expect(errors).toContainEqual({ field: 'sheetLength', row: undefined, code: 'UNIT' });
    expect(errors).toContainEqual({ field: 'margin', row: undefined, code: 'NON_NEGATIVE' });
    expect(errors).toContainEqual({ field: 'partLength', row: 1, code: 'TOO_LARGE' });
    expect(errors).toContainEqual({ field: 'partLength', row: 2, code: 'NUMBER' });
  });

  it('refuses a size above 100 m but accepts 100 m', () => {
    const draft = defaultDraft();
    draft.parts = [part('100', 'm', '1', 'm', '1', 'Long')];
    expect(draftToInput(draft).errors.map((e) => e.code)).not.toContain('TOO_LARGE');
    draft.parts = [part('100.001', 'm', '1', 'm', '1', 'Long')];
    expect(draftToInput(draft).errors.map((e) => e.code)).toContain('TOO_LARGE');
  });

  it('zero is refused for a part and a sheet but allowed for the blade and the trim', () => {
    const draft = defaultDraft();
    draft.kerf = '0';
    draft.margin = '0';
    draft.minRemnant = '0';
    draft.parts = [part('0', 'cm', '10', 'cm')];
    const { errors } = draftToInput(draft);
    expect(errors).toEqual([{ field: 'partLength', row: 1, code: 'POSITIVE' }]);
  });
});

describe('defaultDraft', () => {
  it('has a usable sheet, blade and trim for every unit, and the parts start in that unit', () => {
    for (const unit of DIMENSION_UNITS) {
      const draft = defaultDraft(unit);
      expect(draft.parts[0].lengthUnit).toBe(unit);
      expect(draft.parts[0].widthUnit).toBe(unit);
      draft.parts[0].length = '10';
      draft.parts[0].width = '5';
      const { ok, input, errors } = draftToInput(draft);
      expect(errors, unit).toEqual([]);
      expect(ok).toBe(true);
      // a sheet of the usual size, whichever unit it is written in
      expect(input.sheet.length).toBeGreaterThan(2400);
      expect(input.sheet.length).toBeLessThan(2450);
      expect(input.sheet.width).toBeGreaterThan(1200);
      expect(input.sheet.width).toBeLessThan(1230);
      expect(input.kerf).toBeGreaterThan(0);
      expect(input.kerf).toBeLessThan(5);
      expect(input.margin).toBeGreaterThan(0);
      expect(input.margin).toBeLessThan(15);
    }
    expect(Object.keys(SIZE_PRESETS)).toEqual(DIMENSION_UNITS);
  });

  it('the inch and foot sheets are exactly 8 x 4 feet', () => {
    expect(draftToInput({ ...defaultDraft('in'), parts: [part('1', 'in', '1', 'in')] }).input.sheet).toEqual({ length: 2438.4, width: 1219.2 });
    expect(draftToInput({ ...defaultDraft('ft'), parts: [part('1', 'ft', '1', 'ft')] }).input.sheet).toEqual({ length: 2438.4, width: 1219.2 });
  });

  it('an unknown unit gives the millimetre draft', () => {
    expect(defaultDraft('yd').sheet.length).toBe('2440');
    expect(emptyPart('yd').lengthUnit).toBe('mm');
    expect(emptyPart('cm').widthUnit).toBe('cm');
  });
});

describe('partTotals with units', () => {
  it('counts the area in square millimetres whatever the units', () => {
    const draft = defaultDraft();
    draft.parts = [part('100', 'cm', '50', 'cm', '2'), part('1', 'm', '500', 'mm', '1'), part('24', 'in', '12', 'in', '1')];
    const totals = partTotals(draft);
    expect(totals.count).toBe(4);
    expect(totals.area).toBeCloseTo(1000 * 500 * 2 + 1000 * 500 + 609.6 * 304.8, 6);
    expect(totals.skipped).toBe(0);
  });

  it('skips a row whose size cannot be read, as before', () => {
    const draft = defaultDraft();
    draft.parts = [part('10', 'cm', 'x', 'cm', '1'), part('10', 'cm', '10', 'cm', '1')];
    expect(partTotals(draft)).toMatchObject({ count: 1, skipped: 1 });
  });
});

describe('pasted lists with units', () => {
  it('reads a unit in a cell and uses the default unit for the others', () => {
    const { parts, errors } = parsePartsText('Door,2 m,80 cm,2\nShelf,3/4",600,1\nPost,5\'3",90,1', 'mm');
    expect(errors).toEqual([]);
    expect(parts.map((p) => [p.length, p.lengthUnit, p.width, p.widthUnit])).toEqual([
      ['2', 'm', '80', 'cm'],
      ['3/4', 'in', '600', 'mm'],
      ['63', 'in', '90', 'mm'],
    ]);
  });

  it('a list typed in centimetres stays in centimetres', () => {
    const { parts } = parsePartsText('A,72,56,2\nB,80,56', 'cm');
    expect(parts.map((p) => [p.lengthUnit, p.widthUnit])).toEqual([['cm', 'cm'], ['cm', 'cm']]);
  });

  it('is not fooled by fractions or units in the first line into skipping it as a header', () => {
    expect(parsePartsText('A,3/4,6,1', 'in').parts).toHaveLength(1);
    expect(parsePartsText('A,720 mm,560 mm,1', 'mm').parts).toHaveLength(1);
    expect(parsePartsText('name,length,width\nA,720,560', 'mm').parts).toHaveLength(1);
  });
});

describe('opening older and outside drafts', () => {
  it('inputToDraft and jobToDraft write millimetres explicitly', () => {
    const input = draftToInput({ ...defaultDraft(), parts: [part('720', 'mm', '560', 'mm', '2', 'A')] }).input;
    const draft = inputToDraft(input, 'Saved');
    expect(draft.sheet).toMatchObject({ lengthUnit: 'mm', widthUnit: 'mm' });
    expect([draft.kerfUnit, draft.marginUnit, draft.minRemnantUnit]).toEqual(['mm', 'mm', 'mm']);
    expect(draft.parts[0]).toMatchObject({ lengthUnit: 'mm', widthUnit: 'mm' });
    expect(draftToInput(draft).input).toEqual(input);
    const job = jobToDraft({ name: 'Job', sheet: { length: 2800, width: 2070 }, rows: [{ label: 'X', length: 500, width: 300, quantity: 4, rotate: true }] });
    expect(job.sheet).toMatchObject({ length: '2800', lengthUnit: 'mm', width: '2070', widthUnit: 'mm' });
    expect(job.parts[0]).toMatchObject({ lengthUnit: 'mm', widthUnit: 'mm' });
    expect(draftToInput(job).input.sheet).toEqual({ length: 2800, width: 2070 });
  });
});

describe('packing a job typed in inches and feet', () => {
  const run = (draft, algorithm = 'optimal') => {
    const { ok, input, errors } = draftToInput({ ...draft, algorithm });
    expect(errors).toEqual([]);
    expect(ok).toBe(true);
    const result = packSheets(input);
    expect(validateLayout(input, result)).toEqual([]);
    return result;
  };

  it('exact fits stay exact: 16 pieces of 24 x 12 in fill a 96 x 48 in sheet with no trim and no blade', () => {
    const draft = defaultDraft('in');
    draft.kerf = '0';
    draft.margin = '0';
    draft.parts = [part('24', 'in', '12', 'in', '16')];
    for (const algorithm of ['optimal', 'by-length', 'by-width', 'guillotine-las', 'maxrects-bssf', 'maxrects-baf']) {
      const result = run(draft, algorithm);
      expect(result.stats.unplacedCount, algorithm).toBe(0);
      expect(result.stats.sheetCount, algorithm).toBe(1);
    }
  });

  it('a job in inches gives the same number of sheets as the same job in whole millimetres, for every method', () => {
    // 2400 x 1200 mm sheet, 600 x 300 mm parts: the same proportions, in numbers that are exact in binary arithmetic
    const metric = defaultDraft('mm');
    metric.sheet = { length: '2400', lengthUnit: 'mm', width: '1200', widthUnit: 'mm' };
    metric.kerf = '0';
    metric.margin = '0';
    metric.parts = [part('600', 'mm', '300', 'mm', '16')];
    const inches = defaultDraft('in');
    inches.kerf = '0';
    inches.margin = '0';
    inches.parts = [part('24', 'in', '12', 'in', '16')];
    for (const algorithm of ['optimal', 'by-length', 'by-width', 'guillotine-sas', 'guillotine-las', 'maxrects-bssf', 'maxrects-baf']) {
      const a = run(metric, algorithm);
      const b = run(inches, algorithm);
      expect(b.stats.sheetCount, algorithm).toBe(a.stats.sheetCount);
      expect(b.stats.unplacedCount, algorithm).toBe(a.stats.unplacedCount);
    }
  });

  it('a kitchen cut list typed in inches, feet and centimetres is placed and valid', () => {
    const draft = defaultDraft('in');
    draft.parts = [part('30', 'in', '23 3/4', 'in', '6', 'Side'), part('72', 'cm', '56', 'cm', '4', 'Door'), part('2', 'ft', '1 1/2', 'in', '10', 'Rail')];
    const result = run(draft);
    expect(result.stats.unplacedCount).toBe(0);
    expect(result.stats.placedCount).toBe(20);
  });
});

describe('a new row starts in the units of the row above it', () => {
  it('copies the units and nothing else', () => {
    const above = { label: 'Side', length: '30', lengthUnit: 'in', width: '23 3/4', widthUnit: 'cm', quantity: '6', rotate: false };
    expect(emptyPartLike(above)).toEqual({ label: '', length: '', lengthUnit: 'in', width: '', widthUnit: 'cm', quantity: '1', rotate: true });
  });

  it('falls back to millimetres when there is no row, or its unit is missing or not one of the five', () => {
    expect(emptyPartLike(undefined)).toEqual(emptyPart());
    expect(emptyPartLike({ length: '1', width: '2' })).toEqual(emptyPart());
    expect(emptyPartLike({ lengthUnit: 'yd', widthUnit: 'furlong' })).toEqual(emptyPart());
  });
});

describe('jobToDraft keeps the unit of the job and uses the preference only for what the job lacks', () => {
  const job = { name: 'Kitchen', sheet: { length: 2440, width: 1220 }, rows: [{ label: 'Door', length: 720, width: 396, quantity: 4, rotate: true }] };

  it('the sizes of the job stay in millimetres whatever the preference is', () => {
    const draft = jobToDraft(job, 'in');
    expect(draft.sheet).toEqual({ length: '2440', lengthUnit: 'mm', width: '1220', widthUnit: 'mm' });
    expect(draft.parts[0]).toMatchObject({ length: '720', lengthUnit: 'mm', width: '396', widthUnit: 'mm' });
  });

  it('the blade, the offset and the smallest leftover follow the preference', () => {
    const draft = jobToDraft(job, 'in');
    expect([draft.kerf, draft.kerfUnit, draft.margin, draft.marginUnit, draft.minRemnant, draft.minRemnantUnit]).toEqual(['1/8', 'in', '3/8', 'in', '4', 'in']);
    expect(draftToInput(draft).ok).toBe(true);
  });

  it('is the same as before when no preference is given', () => {
    expect(jobToDraft(job)).toEqual(jobToDraft(job, 'mm'));
  });
});

describe('recordToDraft: opening a saved layout', () => {
  const typed = () => {
    const draft = defaultDraft('in');
    draft.parts = [part('30', 'in', '60', 'cm', '2', 'Side')];
    return draft;
  };
  const record = (draft = typed()) => {
    const built = draftToInput(draft);
    expect(built.ok).toBe(true);
    const saved = structuredClone(draft);
    return { id: 'x', name: 'Kitchen', input: built.input, result: null, draft: saved };
  };

  it('opens in the units it was typed in', () => {
    const draft = recordToDraft(record());
    expect(draft.name).toBe('Kitchen');
    expect(draft.sheet).toEqual({ length: '96', lengthUnit: 'in', width: '48', widthUnit: 'in' });
    expect(draft.kerf).toBe('1/8');
    expect(draft.parts[0]).toMatchObject({ length: '30', lengthUnit: 'in', width: '60', widthUnit: 'cm' });
  });

  it('what it opens with gives back the saved request exactly', () => {
    const saved = record();
    expect(draftToInput(recordToDraft(saved)).input).toEqual(saved.input);
  });

  it('a layout saved before units existed (no draft) opens in millimetres', () => {
    const saved = record();
    delete saved.draft;
    const draft = recordToDraft(saved);
    expect(draft.sheet).toEqual({ length: '2438.4', lengthUnit: 'mm', width: '1219.2', widthUnit: 'mm' });
    expect(draft.parts[0]).toMatchObject({ length: '762', lengthUnit: 'mm', width: '600', widthUnit: 'mm' });
    expect(draft.name).toBe('Kitchen');
  });

  it('a draft that no longer matches the saved request is not trusted', () => {
    const saved = record();
    saved.draft.parts[0].length = '31';
    const draft = recordToDraft(saved);
    expect(draft.parts[0]).toMatchObject({ length: '762', lengthUnit: 'mm' });
  });

  it.each([['a string', 'oops'], ['a number', 7], ['an array', []], ['an empty object', {}], ['a draft without parts', { sheet: {}, parts: null }]])('a damaged draft (%s) is ignored', (_, damaged) => {
    const saved = { ...record(), draft: damaged };
    expect(recordToDraft(saved).parts[0]).toMatchObject({ length: '762', lengthUnit: 'mm' });
  });

  it('the draft kept with the record is not changed by opening it', () => {
    const saved = record();
    const before = JSON.stringify(saved.draft);
    const opened = recordToDraft(saved);
    opened.parts[0].length = '1';
    expect(JSON.stringify(saved.draft)).toBe(before);
  });

  it('does not depend on the order the keys were stored in', () => {
    const reversed = (value) => (Array.isArray(value) ? value.map(reversed) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).reverse().map((key) => [key, reversed(value[key])])) : value);
    const saved = record();
    saved.input = reversed(saved.input);
    expect(Object.keys(saved.input)).not.toEqual(Object.keys(record().input));
    expect(recordToDraft(saved).parts[0]).toMatchObject({ length: '30', lengthUnit: 'in' });
  });
});
