import { IRREGULAR_SHAPES, SEGMENT_METHODS, MIDDLE_KINDS, PRICE_UNITS, WEIGHT_BASES, PRICE_BASES, DEMANDS, TOOLS } from './calc-forms.js';

/**
 * What each calculator page asks for, as data: sections of fields, in the order they are shown. The page draws these
 * (src/ui/calc-kit.js) and the tests read them, so the page cannot show a field the calculator does not read, and a
 * mistake the calculator reports always has a field on the page to be marked at.
 *
 * A field is one of
 *   measure   typed number + a unit list of a category         key, `${key}Unit`
 *   count     a whole number of pieces or sheets               key
 *   plain     a number with no unit of its own (a percentage)  key, suffix
 *   price     a price + "per m³ / ft³ / bf" + a currency       key, `${key}Unit`, currency
 *   currency  the 3-letter currency code                       currency
 *   choice    one of a few options, drawn as a switch          key
 *   unit      a unit list on its own                           key
 *   stations  the table of stations of an irregular piece      rows
 * `when(values)` hides the field while it does not apply. `structural` marks a choice that changes which fields are
 * shown. Labels are translation keys: calc.f.<key> for fields, calc.sec.<id> for sections, calc.opt.<key>.<option> for choices.
 */

const length = (key, extra = {}) => ({ type: 'measure', key, category: 'length', ...extra });
const quantity = { type: 'count', key: 'quantity' };
const density = { type: 'measure', key: 'density', category: 'density', optional: true, species: true };
const choice = (key, options, extra = {}) => ({ type: 'choice', key, options, structural: true, ...extra });
const is = (key, value) => (values) => values[key] === value;

export const LAYOUTS = Object.freeze({
  rectangular: Object.freeze([
    { id: 'size', fields: [length('length'), length('width'), length('height'), quantity] },
    { id: 'weight', fields: [density] },
  ]),
  cylindrical: Object.freeze([
    { id: 'size', fields: [length('diameter'), length('length'), quantity] },
    { id: 'weight', fields: [density] },
  ]),
  irregular: Object.freeze([
    { id: 'piece', fields: [choice('shape', IRREGULAR_SHAPES), choice('segmentMethod', SEGMENT_METHODS), quantity] },
    { id: 'stations', fields: [{ type: 'unit', key: 'positionUnit', category: 'length' }, { type: 'unit', key: 'sizeUnit', category: 'length' }, { type: 'stations' }] },
    { id: 'weight', fields: [density] },
  ]),
  log: Object.freeze([
    { id: 'log', fields: [length('length'), length('smallEnd'), length('largeEnd'), choice('middleKind', MIDDLE_KINDS), length('middle'), length('bark', { optional: true }), quantity] },
  ]),
  'material-timber': Object.freeze([
    { id: 'need', fields: [{ type: 'measure', key: 'volume', category: 'volume', fromCalculator: true }, { type: 'plain', key: 'wastePercent', suffix: 'percent' }] },
    { id: 'weight', fields: [density] },
    { id: 'price', fields: [{ type: 'price', key: 'price', unitKey: 'priceUnit', units: PRICE_UNITS, currencyKey: 'currency', optional: true }] },
  ]),
  'material-sheet': Object.freeze([
    { id: 'sheet', fields: [length('length'), length('width'), length('thickness')] },
    {
      id: 'need',
      fields: [
        choice('demand', DEMANDS),
        { type: 'count', key: 'sheets', when: is('demand', 'sheets') },
        { type: 'measure', key: 'requiredArea', category: 'area', when: is('demand', 'area') },
        { type: 'plain', key: 'wastePercent', suffix: 'percent', when: is('demand', 'area') },
      ],
    },
    {
      id: 'weight',
      fields: [
        choice('weightBasis', WEIGHT_BASES),
        { type: 'measure', key: 'density', category: 'density', when: is('weightBasis', 'density') },
        { type: 'plain', key: 'weightPerM2', suffix: 'kgm2', when: is('weightBasis', 'perM2') },
      ],
    },
    {
      id: 'price',
      fields: [
        choice('priceBasis', PRICE_BASES),
        { type: 'plain', key: 'pricePerSheet', when: is('priceBasis', 'perSheet') },
        { type: 'plain', key: 'pricePerM2', when: is('priceBasis', 'perM2') },
        { type: 'currency', key: 'currency', when: (values) => values.priceBasis !== 'none' },
      ],
    },
  ]),
});

/** The sections of a calculator with the fields that apply to the current values. */
export function visibleSections(tool, values) {
  if (!Object.hasOwn(LAYOUTS, tool)) throw new RangeError(`Unknown calculator: ${String(tool)}`);
  return LAYOUTS[tool]
    .map((section) => ({ ...section, fields: section.fields.filter((field) => field.when === undefined || field.when(values)) }))
    .filter((section) => section.fields.length > 0);
}

/**
 * Every name a mistake or a missing value can be reported against on the page, for the current values:
 * the fields, their unit lists, the currency and, for stations, `rows.<n>.<column>` (matched with a prefix).
 */
export function controlNames(tool, values) {
  const names = new Set();
  for (const section of visibleSections(tool, values)) {
    for (const field of section.fields) {
      if (field.key !== undefined) names.add(field.key);
      if (field.type === 'measure' || field.type === 'unit') names.add(field.type === 'unit' ? field.key : `${field.key}Unit`);
      if (field.type === 'price') {
        names.add(field.unitKey);
        names.add(field.currencyKey);
      }
    }
  }
  return names;
}

/** True when the page has a control for the field a calculator named in an error. */
export function hasControl(tool, values, field) {
  if (field.startsWith('rows.')) return visibleSections(tool, values).some((section) => section.fields.some((item) => item.type === 'stations'));
  return controlNames(tool, values).has(field);
}

/** Every value key any layout can show, for the translation check: each needs a label calc.f.<key>. */
export function allFieldKeys() {
  const keys = new Set();
  for (const tool of TOOLS) {
    for (const section of LAYOUTS[tool]) {
      for (const field of section.fields) {
        if (field.key !== undefined) keys.add(field.key);
        if (field.type === 'price') keys.add(field.currencyKey);
      }
    }
  }
  return [...keys];
}

/** Every [choice key, option] pair, for the translation check: each option needs calc.opt.<key>.<option>. */
export function allChoices() {
  const pairs = [];
  for (const tool of TOOLS) {
    for (const section of LAYOUTS[tool]) {
      for (const field of section.fields) {
        if (field.type === 'choice') for (const option of field.options) pairs.push([field.key, option]);
      }
    }
  }
  return [...new Map(pairs.map((pair) => [pair.join('.'), pair])).values()];
}
