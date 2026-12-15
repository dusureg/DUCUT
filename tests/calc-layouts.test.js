import { describe, it, expect } from 'vitest';
import { calculations } from '../src/data/entities.js';
import { validateRecord } from '../src/core/entity.js';
import { packState, packSummary } from '../src/services/calculations.js';
import {
  TOOLS, INPUT_UNITS, ERROR_CODES, WARNING_CODES, HINT_CODES, LIMIT_CODES, STEP_IDS, FIGURE_IDS, SUMMARY_KINDS, PRICE_UNITS, defaultState, calculate, figuresOf, summaryOf, restoreState,
} from '../src/services/calc-forms.js';
import { LAYOUTS, visibleSections, controlNames, hasControl, allFieldKeys, allChoices } from '../src/services/calc-layouts.js';
import { UNITS, unitsOf } from '../src/engines/units.js';

/** A complete, valid state for each calculator (typed text, as the page keeps it). */
const GOOD = {
  rectangular: { values: { length: '2400', width: '100', height: '50', quantity: '4', density: '600' } },
  cylindrical: { values: { diameter: '100', length: '1', lengthUnit: 'm', quantity: '2', density: '700' } },
  irregular: { values: { shape: 'round', segmentMethod: 'taper', quantity: '1', density: '600' }, rows: [{ position: '0', size1: '30', size2: '' }, { position: '1.5', size1: '26', size2: '' }, { position: '3', size1: '20', size2: '' }] },
  log: { values: { length: '4', smallEnd: '20', largeEnd: '30', middle: '25', bark: '1', quantity: '2' } },
  'material-timber': { values: { volume: '1', wastePercent: '10', density: '600', price: '450', currency: 'EGP' } },
  'material-sheet': { values: { length: '2440', width: '1220', thickness: '18', demand: 'area', requiredArea: '10', wastePercent: '10', weightBasis: 'density', density: '650', priceBasis: 'perSheet', pricePerSheet: '1200', currency: 'EGP' } },
};
const stateOf = (tool, overrides = {}) => {
  const start = defaultState(tool);
  return { values: { ...start.values, ...GOOD[tool].values, ...overrides }, rows: GOOD[tool].rows ?? start.rows };
};

describe('layouts', () => {
  it('there is one for every calculator and no other', () => {
    expect(Object.keys(LAYOUTS).sort()).toEqual([...TOOLS].sort());
  });

  it.each(TOOLS)('%s: the good state calculates, so the other tests start from something that works', (tool) => {
    expect(calculate(tool, stateOf(tool)).ok).toBe(true);
  });

  it.each(TOOLS)('%s: no two fields share a key and every measure has a list of units to choose from', (tool) => {
    const state = stateOf(tool);
    const keys = [];
    for (const section of visibleSections(tool, state.values)) {
      for (const field of section.fields) {
        if (field.key !== undefined) keys.push(field.key);
        if (field.type === 'measure' || field.type === 'unit') expect(INPUT_UNITS[field.category], `${field.key}`).toBeDefined();
        if (field.type === 'choice') expect(field.options.length).toBeGreaterThan(1);
        if (field.type === 'choice') expect(field.options).toContain(state.values[field.key]);
      }
    }
    expect(new Set(keys).size).toBe(keys.length);
  });

  it.each(TOOLS)('%s: typing text that is not a number in any number field is reported against that field', (tool) => {
    const state = stateOf(tool);
    for (const section of visibleSections(tool, state.values)) {
      for (const field of section.fields) {
        if (!['measure', 'count', 'plain', 'price'].includes(field.type)) continue;
        const broken = { ...state, values: { ...state.values, [field.key]: 'abc' } };
        const outcome = calculate(tool, broken);
        expect(outcome.ok, field.key).toBe(false);
        expect(outcome.problems.map((problem) => `${problem.field}:${problem.code}`), field.key).toContain(`${field.key}:NOT_A_NUMBER`);
      }
    }
  });

  it.each(TOOLS)('%s: a unit that does not exist is reported against its unit list', (tool) => {
    const state = stateOf(tool);
    for (const section of visibleSections(tool, state.values)) {
      for (const field of section.fields) {
        const unitKey = field.type === 'measure' ? `${field.key}Unit` : field.type === 'unit' ? field.key : field.type === 'price' ? field.unitKey : null;
        if (unitKey === null) continue;
        const outcome = calculate(tool, { ...state, values: { ...state.values, [unitKey]: 'furlong' } });
        expect(outcome.problems.map((problem) => `${problem.field}:${problem.code}`), unitKey).toContain(`${field.type === 'measure' ? field.key : unitKey}:UNIT`);
      }
    }
  });

  it('a station table is shown only for the irregular calculator, and its cells are reported as rows.<n>.<column>', () => {
    for (const tool of TOOLS) {
      const has = visibleSections(tool, stateOf(tool).values).some((section) => section.fields.some((field) => field.type === 'stations'));
      expect(has).toBe(tool === 'irregular');
    }
    expect(hasControl('irregular', stateOf('irregular').values, 'rows.2.size1')).toBe(true);
    expect(hasControl('rectangular', stateOf('rectangular').values, 'rows.0.size1')).toBe(false);
  });

  it('fields appear and go away with the options of the sheet calculator', () => {
    const names = (values) => controlNames('material-sheet', { ...defaultState('material-sheet').values, ...values });
    expect(names({ demand: 'sheets' }).has('sheets')).toBe(true);
    expect(names({ demand: 'sheets' }).has('requiredArea')).toBe(false);
    expect(names({ demand: 'area' }).has('requiredArea')).toBe(true);
    expect(names({ demand: 'area' }).has('wastePercent')).toBe(true);
    expect(names({ demand: 'area' }).has('sheets')).toBe(false);
    expect(names({ weightBasis: 'none' }).has('density')).toBe(false);
    expect(names({ weightBasis: 'density' }).has('density')).toBe(true);
    expect(names({ weightBasis: 'perM2' }).has('weightPerM2')).toBe(true);
    expect(names({ priceBasis: 'none' }).has('currency')).toBe(false);
    expect(names({ priceBasis: 'perSheet' }).has('pricePerSheet')).toBe(true);
    expect(names({ priceBasis: 'perM2' }).has('pricePerM2')).toBe(true);
    expect(names({ priceBasis: 'perM2' }).has('currency')).toBe(true);
  });

  it('the irregular calculator offers the sizes of the shape it is on, and the log calculator both ways of giving the middle', () => {
    expect(allChoices().map((pair) => pair.join('.')).sort()).toEqual(
      ['demand.area', 'demand.sheets', 'middleKind.diameter', 'middleKind.girth', 'priceBasis.none', 'priceBasis.perM2', 'priceBasis.perSheet', 'segmentMethod.smalian', 'segmentMethod.taper', 'shape.rectangular', 'shape.round', 'weightBasis.density', 'weightBasis.none', 'weightBasis.perM2'].sort(),
    );
    expect(allFieldKeys()).toEqual(expect.arrayContaining(['length', 'width', 'height', 'diameter', 'quantity', 'density', 'smallEnd', 'largeEnd', 'middle', 'bark', 'volume', 'wastePercent', 'price', 'currency', 'thickness', 'requiredArea', 'sheets', 'weightPerM2', 'pricePerSheet', 'pricePerM2']));
  });

  it('rejects a calculator that does not exist', () => {
    expect(() => visibleSections('nope', {})).toThrow(RangeError);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Random typing. The calculators are fed thousands of states, valid and not, and everything that comes back has to be
// something the page has text for and a control for. A new code or step in an engine fails here until the page knows it.
// ---------------------------------------------------------------------------------------------------------------------

/** A small deterministic random generator, so a failure can be repeated. */
function generator(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const GOOD_TEXT = ['1', '2', '5', '10', '20', '25', '30', '50', '100', '150', '600', '2400', '0.5', '1.5', '2,5', '٢٠', '٠٫٥', '1,000'];
const ANY_TEXT = [...GOOD_TEXT, '', '', '', ' ', '0', '-1', '-0.5', 'abc', '1e3', '--1', '.5', '5.', '1000000', '99999999999', '0.0001', '3000', '12abc', '٣٫٥٫٦'];
const pick = (random, list) => list[Math.floor(random() * list.length)];

const UNIT_LISTS = {
  length: unitsOf('length'),
  area: unitsOf('area'),
  volume: unitsOf('volume'),
  density: unitsOf('density'),
};

function randomState(tool, random) {
  const state = defaultState(tool);
  const text = () => (random() < 0.55 ? pick(random, GOOD_TEXT) : pick(random, ANY_TEXT));
  const fresh = random() < 0.5; // half of the states are mostly good, so the success path is exercised thoroughly
  for (const section of LAYOUTS[tool]) {
    for (const field of section.fields) {
      if (field.type === 'choice') state.values[field.key] = random() < 0.95 ? pick(random, field.options) : 'zzz';
      if (['measure', 'count', 'plain', 'price'].includes(field.type)) {
        if (field.optional && random() < 0.4) continue;
        state.values[field.key] = fresh && random() < 0.9 ? pick(random, GOOD_TEXT) : text();
      }
      if (field.type === 'currency' || field.type === 'price') state.values.currency = random() < 0.6 ? 'EGP' : pick(random, ['', 'eg', 'euro', 'usd', ' sar ']);
      if (field.type === 'measure') state.values[`${field.key}Unit`] = random() < 0.95 ? pick(random, UNIT_LISTS[field.category]) : 'furlong';
      if (field.type === 'unit') state.values[field.key] = random() < 0.95 ? pick(random, UNIT_LISTS[field.category]) : 'furlong';
      if (field.type === 'price') state.values[field.unitKey] = random() < 0.95 ? pick(random, PRICE_UNITS) : 'furlong';
    }
  }
  if (tool === 'irregular') {
    const count = Math.floor(random() * 7);
    let position = 0;
    state.rows = Array.from({ length: count }, () => {
      position += random() < 0.9 ? 0.5 + Math.floor(random() * 4) : -1;
      const sized = random() < 0.9 ? pick(random, GOOD_TEXT) : text();
      return random() < 0.1 ? { position: '', size1: '', size2: '' } : { position: random() < 0.95 ? String(position) : text(), size1: sized, size2: random() < 0.8 ? pick(random, GOOD_TEXT) : text() };
    });
  }
  return state;
}

describe('the calculators fed random typing', () => {
  const unitIds = new Set(Object.keys(UNITS));
  const stepOk = (step) => STEP_IDS.includes(step.id) && Number.isFinite(step.result) && (step.unit === '' || unitIds.has(step.unit) || /^[A-Z]{3}$/.test(step.unit)) && step.expression.every((part) => typeof part === 'string' || Number.isFinite(part));

  it.each(TOOLS)('%s: 3000 random states: never an exception, and every answer has text and a control on the page', (tool) => {
    const random = generator(2026 + TOOLS.indexOf(tool));
    const seen = { ok: 0, notOk: 0, codes: new Set() };
    for (let i = 0; i < 3000; i += 1) {
      const state = randomState(tool, random);
      const outcome = calculate(tool, state);
      const context = `${tool} #${i} ${JSON.stringify(state)}`;
      expect(calculate(tool, state), context).toEqual(outcome); // the same typing gives the same answer

      if (!outcome.ok) {
        seen.notOk += 1;
        expect(outcome.missing.length + outcome.problems.length, context).toBeGreaterThan(0);
        for (const entry of [...outcome.missing, ...outcome.problems]) {
          expect(ERROR_CODES, context).toContain(entry.code);
          seen.codes.add(entry.code);
          if (!['stations', 'measurements'].includes(entry.field)) expect(hasControl(tool, state.values, entry.field), `${context} -> ${entry.field}:${entry.code}`).toBe(true);
        }
        continue;
      }

      seen.ok += 1;
      const { result } = outcome;
      for (const warning of result.warnings) expect([...WARNING_CODES, ...HINT_CODES], context).toContain(warning.code);
      for (const code of result.limitations) expect(LIMIT_CODES, context).toContain(code);
      const steps = [...(result.details ?? []), ...(result.methods ?? []).flatMap((method) => method.details ?? [])];
      for (const step of steps) expect(stepOk(step), `${context} ${JSON.stringify(step)}`).toBe(true);
      const figures = figuresOf(tool, result);
      expect(figures.length, context).toBeGreaterThan(0);
      for (const figure of figures) {
        expect(FIGURE_IDS, context).toContain(figure.id);
        expect(Number.isFinite(figure.base), `${context} ${JSON.stringify(figure)}`).toBe(true);
      }
      const summary = summaryOf(tool, result);
      for (const key of Object.keys(summary)) expect(Object.hasOwn(SUMMARY_KINDS, key), `${context} ${key}`).toBe(true);
      const record = { name: 'fuzz', tool, ...packState(state), summary: packSummary(summary) };
      expect(validateRecord(calculations, record).valid, `${context} ${JSON.stringify(validateRecord(calculations, record).errors)}`).toBe(true);
      // what was typed comes back and gives the same figures
      const again = restoreState(tool, { values: Object.fromEntries(packState(state).values.map((item) => [item.key, item.value])), rows: packState(state).rows });
      expect(figuresOf(tool, calculate(tool, again).result), context).toEqual(figures);
    }
    expect(seen.ok, `${tool} ok states`).toBeGreaterThan(150);
    expect(seen.notOk, `${tool} refused states`).toBeGreaterThan(150);
    expect(seen.codes.size, `${tool} distinct error codes seen`).toBeGreaterThanOrEqual(2);
  });

  it('between them the random states reach most of the error codes, so the text check above is not hollow', () => {
    const seen = new Set();
    for (const tool of TOOLS) {
      const random = generator(77 + TOOLS.indexOf(tool));
      for (let i = 0; i < 2000; i += 1) {
        const outcome = calculate(tool, randomState(tool, random));
        if (!outcome.ok) for (const entry of [...outcome.missing, ...outcome.problems]) seen.add(entry.code);
      }
    }
    for (const code of ['REQUIRED', 'NOT_A_NUMBER', 'UNIT', 'NOT_POSITIVE', 'NEGATIVE', 'TOO_LARGE', 'NOT_INTEGER', 'DENSITY_RANGE', 'OPTION', 'TOO_FEW_STATIONS', 'POSITION_ORDER', 'NO_METHOD', 'RANGE', 'CURRENCY']) {
      expect(seen.has(code), code).toBe(true);
    }
  });

  it('the unit lists the page offers are all units the engines know, in the right category', () => {
    for (const [category, list] of Object.entries(INPUT_UNITS)) for (const unit of list) expect(UNITS[unit].category).toBe(category);
  });
});
