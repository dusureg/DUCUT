import { parseNumber } from '../utils/number.js';
import { rectangularTimber, cylindricalTimber, irregularTimber, IRREGULAR_SHAPES, SEGMENT_METHODS } from '../engines/timber-volume.js';
import { logVolume, LOG_METHODS, MIDDLE_KINDS } from '../engines/log-volume.js';
import { solidTimberMaterial, sheetMaterial, PRICE_UNITS } from '../engines/material-calc.js';
import { unitsOf } from '../engines/units.js';
import { AUTO_UNIT } from '../engines/dimension.js';

/**
 * The step between a calculator page and its engine: typed text in, engine result out.
 *
 * A page keeps its state as the text the person typed plus the unit and option they chose (the same shape that is
 * saved with a saved calculation, see calculations.js):
 *   { values: { length: '2.4', lengthUnit: 'm', ... }, rows: [{ position, size1, size2 }] }
 * `calculate(tool, state)` reads that text (Western or Arabic digits, decimal point or comma), asks the engine, and
 * sorts what comes back into three kinds:
 *   ok         the figures
 *   missing    values that are simply not typed yet (REQUIRED). The page asks for them calmly, in one line
 *   problems   values that are typed and wrong (not a number, not positive, too large...). The page marks the field
 * Nothing here touches the page, so all of it is tested without a browser.
 */

/** Units offered in the lists. The engines accept every unit of the category; these are the ones worth choosing from. */
export const OUTPUT_UNITS = Object.freeze({
  volume: Object.freeze(['m3', 'ft3', 'bf', 'l', 'cm3']),
  mass: Object.freeze(['kg', 'lb', 't', 'g']),
});
export const INPUT_UNITS = Object.freeze({
  length: Object.freeze(unitsOf('length')),
  density: Object.freeze(unitsOf('density')),
  area: Object.freeze(unitsOf('area')),
  volume: OUTPUT_UNITS.volume,
});

export { IRREGULAR_SHAPES, SEGMENT_METHODS, MIDDLE_KINDS, PRICE_UNITS, LOG_METHODS };
export const WEIGHT_BASES = Object.freeze(['none', 'density', 'perM2']);
export const PRICE_BASES = Object.freeze(['none', 'perSheet', 'perM2']);
export const DEMANDS = Object.freeze(['sheets', 'area']);

/** Typed text: '' when blank, a finite number, or NaN when something was typed that is not a number. */
export function readText(text) {
  if (text === undefined || text === null) return '';
  const raw = String(text).trim();
  return raw === '' ? '' : parseNumber(raw);
}

const measure = (values, key) => ({ value: readText(values[key]), unit: values[`${key}Unit`] });
const currencyOf = (values) => String(values.currency ?? '').trim().toUpperCase();

/** A row of station inputs with nothing typed in it. Such rows are ignored, so a spare row never blocks a result. */
export const isBlankRow = (row) => [row?.position, row?.size1, row?.size2].every((cell) => readText(cell) === '');

// ---------------------------------------------------------------------------------------------------------------------
// One entry per calculator: its starting state, how typed text becomes engine input, and the figures to show.
// ---------------------------------------------------------------------------------------------------------------------

const densityDefaults = { densityUnit: 'kgm3' };
const outputDefaults = { volumeOut: 'm3', massOut: 'kg' };

function runIrregular(values, rows) {
  const used = rows.map((row, index) => ({ row, index })).filter(({ row }) => !isBlankRow(row));
  const round = values.shape === 'round';
  const result = irregularTimber({
    shape: values.shape,
    segmentMethod: values.segmentMethod,
    positionUnit: values.positionUnit,
    sizeUnit: values.sizeUnit,
    stations: used.map(({ row }) =>
      round ? { position: readText(row.position), diameter: readText(row.size1) } : { position: readText(row.position), width: readText(row.size1), height: readText(row.size2) },
    ),
    quantity: readText(values.quantity),
    density: measure(values, 'density'),
  });
  // The engine counts the rows it was given; the page counts the rows on screen (blank spare rows included).
  const screenRow = (engineRow) => used[engineRow - 1].index + 1;
  if (result.ok) {
    return {
      ...result,
      warnings: result.warnings.map((warning) => (warning.params?.row === undefined ? warning : { ...warning, params: { ...warning.params, row: screenRow(warning.params.row) } })),
      stationsM: result.stationsM.map((station) => ({ ...station, row: screenRow(station.row) })),
    };
  }
  const column = { position: 'position', diameter: 'size1', width: 'size1', height: 'size2' };
  return {
    ok: false,
    errors: result.errors.map((error) => {
      const match = /^stations\.(\d+)\.(\w+)$/.exec(error.field);
      return match ? { ...error, field: `rows.${used[Number(match[1])].index}.${column[match[2]]}` } : error;
    }),
  };
}

export const FORMS = Object.freeze({
  rectangular: {
    defaults: () => ({ values: { lengthUnit: 'mm', widthUnit: 'mm', heightUnit: 'mm', quantity: '1', ...densityDefaults, ...outputDefaults }, rows: [] }),
    run: (values) =>
      rectangularTimber({ length: measure(values, 'length'), width: measure(values, 'width'), height: measure(values, 'height'), quantity: readText(values.quantity), density: measure(values, 'density') }),
  },
  cylindrical: {
    defaults: () => ({ values: { diameterUnit: 'mm', lengthUnit: 'mm', quantity: '1', ...densityDefaults, ...outputDefaults }, rows: [] }),
    run: (values) => cylindricalTimber({ diameter: measure(values, 'diameter'), length: measure(values, 'length'), quantity: readText(values.quantity), density: measure(values, 'density') }),
  },
  irregular: {
    defaults: () => ({
      values: { shape: 'round', segmentMethod: 'taper', positionUnit: 'm', sizeUnit: 'cm', quantity: '1', ...densityDefaults, ...outputDefaults },
      rows: [
        { position: '', size1: '', size2: '' },
        { position: '', size1: '', size2: '' },
      ],
    }),
    run: (values, rows) => runIrregular(values, rows),
  },
  log: {
    defaults: () => ({ values: { lengthUnit: 'm', smallEndUnit: 'cm', largeEndUnit: 'cm', middleUnit: 'cm', middleKind: 'diameter', barkUnit: 'cm', quantity: '1', ...outputDefaults }, rows: [] }),
    run: (values) =>
      logVolume({
        length: measure(values, 'length'),
        smallEnd: measure(values, 'smallEnd'),
        largeEnd: measure(values, 'largeEnd'),
        middle: { ...measure(values, 'middle'), kind: values.middleKind },
        bark: measure(values, 'bark'),
        quantity: readText(values.quantity),
      }),
  },
  'material-timber': {
    defaults: () => ({ values: { volumeUnit: 'm3', ...densityDefaults, priceUnit: 'm3', currency: '', ...outputDefaults }, rows: [] }),
    run: (values) =>
      solidTimberMaterial({
        volume: measure(values, 'volume'),
        wastePercent: readText(values.wastePercent),
        density: measure(values, 'density'),
        price: readText(values.price),
        priceUnit: values.priceUnit,
        currency: currencyOf(values),
      }),
  },
  'material-sheet': {
    defaults: () => ({
      values: { lengthUnit: 'mm', widthUnit: 'mm', thicknessUnit: 'mm', demand: 'sheets', requiredAreaUnit: 'm2', weightBasis: 'none', ...densityDefaults, priceBasis: 'none', currency: '', ...outputDefaults },
      rows: [],
    }),
    run: (values) => {
      // These three are chosen from a short list. Anything else is refused outright, never read as one of the choices.
      const wrongOptions = [['demand', DEMANDS], ['weightBasis', WEIGHT_BASES], ['priceBasis', PRICE_BASES]].filter(([key, list]) => !list.includes(values[key]));
      if (wrongOptions.length > 0) return { ok: false, errors: wrongOptions.map(([key]) => ({ field: key, code: 'OPTION' })) };
      const input = { length: measure(values, 'length'), width: measure(values, 'width'), thickness: measure(values, 'thickness'), currency: currencyOf(values) };
      if (values.weightBasis === 'density') input.density = measure(values, 'density');
      if (values.weightBasis === 'perM2') input.weightPerM2 = readText(values.weightPerM2);
      if (values.priceBasis === 'perSheet') input.pricePerSheet = readText(values.pricePerSheet);
      if (values.priceBasis === 'perM2') input.pricePerM2 = readText(values.pricePerM2);
      const byArea = values.demand === 'area';
      if (byArea) {
        input.requiredArea = measure(values, 'requiredArea');
        input.wastePercent = readText(values.wastePercent);
      } else {
        input.sheets = readText(values.sheets);
      }
      const outcome = sheetMaterial(input);
      if (outcome.ok || !outcome.errors.some((error) => error.code === 'DEMAND')) return outcome;
      // The engine says "give exactly one of sheets / area". The page has already chosen one, so what is missing is that one
      // (and, for an area, the waste allowance the engine only asks for once the area is there).
      const errors = outcome.errors.filter((error) => error.code !== 'DEMAND');
      for (const field of byArea ? ['requiredArea', 'wastePercent'] : ['sheets']) {
        if (readText(values[field]) === '' && !errors.some((error) => error.field === field)) errors.push({ field, code: 'REQUIRED' });
      }
      return { ok: false, errors };
    },
  },
});

/**
 * The options that are chosen from a fixed list, per calculator. A saved state with anything else in them (a record
 * edited by hand, or written by another version) gets the default back instead of a page in a state nobody chose.
 * (Units are not listed: the engines check them and say UNIT.)
 */
const OPTIONS = Object.freeze({
  irregular: Object.freeze({ shape: IRREGULAR_SHAPES, segmentMethod: SEGMENT_METHODS }),
  log: Object.freeze({ middleKind: MIDDLE_KINDS }),
  'material-sheet': Object.freeze({ demand: DEMANDS, weightBasis: WEIGHT_BASES, priceBasis: PRICE_BASES }),
});

export const TOOLS = Object.freeze(Object.keys(FORMS));

/**
 * A fresh state for a calculator. `unit` is the person's choice of starting unit (Settings): every length box starts in it.
 * With 'auto', or with anything that is not a length unit, each box keeps the usual unit of its calculator (the log
 * calculator measures in metres and centimetres, a sheet in millimetres). Boxes that are not lengths (volume, density,
 * area, price) are never touched.
 */
export function defaultState(tool, unit = AUTO_UNIT) {
  if (!Object.hasOwn(FORMS, tool)) throw new RangeError(`Unknown calculator: ${String(tool)}`);
  const state = FORMS[tool].defaults();
  if (unit === AUTO_UNIT || !INPUT_UNITS.length.includes(unit)) return state;
  const values = Object.fromEntries(Object.entries(state.values).map(([key, value]) => [key, key.endsWith('Unit') && INPUT_UNITS.length.includes(value) ? unit : value]));
  return { ...state, values };
}

/**
 * A saved state laid over the defaults. A saved calculation keeps only what was typed (blank fields are not stored), so
 * what it does not mention keeps its default: units and options come back as chosen, a blank field stays blank.
 */
export function restoreState(tool, saved, unit = AUTO_UNIT) {
  const start = defaultState(tool, unit);
  const rows = Array.isArray(saved?.rows) && saved.rows.length > 0 ? saved.rows.map((row) => ({ position: row?.position ?? '', size1: row?.size1 ?? '', size2: row?.size2 ?? '' })) : start.rows;
  const values = { ...start.values, ...(saved?.values ?? {}) };
  for (const [key, allowed] of Object.entries(OPTIONS[tool] ?? {})) {
    if (!allowed.includes(values[key])) values[key] = start.values[key];
  }
  return { values, rows };
}

/**
 * Codes that mean "not enough typed yet" rather than "typed wrong": a value that is blank, fewer than two stations, a log
 * with no usable measurement. The page asks for these in one calm line and marks no field red.
 */
export const INCOMPLETE_CODES = Object.freeze(['REQUIRED', 'TOO_FEW_STATIONS', 'NO_METHOD']);

/**
 * Works the calculator out from the page state.
 * @returns {{ ok: true, result: object } | { ok: false, missing: {field: string, code: string}[], problems: {field: string, code: string, params?: object}[] }}
 */
export function calculate(tool, state) {
  if (!Object.hasOwn(FORMS, tool)) throw new RangeError(`Unknown calculator: ${String(tool)}`);
  const outcome = FORMS[tool].run(state?.values ?? {}, state?.rows ?? []);
  if (outcome.ok) return { ok: true, result: outcome };
  const missing = outcome.errors.filter((error) => INCOMPLETE_CODES.includes(error.code));
  const problems = outcome.errors.filter((error) => !INCOMPLETE_CODES.includes(error.code));
  return { ok: false, missing, problems };
}

/**
 * A result's warnings in two lists. The engines also warn that an optional figure was left out ("no price entered", code
 * ending in _MISSING). That is not something wrong with the inputs, only the reason a plate is not there, so it is a hint
 * and the page shows it quietly; everything else stays a warning.
 */
export function splitNotes(result) {
  const all = result?.warnings ?? [];
  return { warnings: all.filter((warning) => !warning.code.endsWith('_MISSING')), hints: all.filter((warning) => warning.code.endsWith('_MISSING')) };
}

// ---------------------------------------------------------------------------------------------------------------------
// What a result shows, as data: the page only has to draw it.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * The headline figures of a result for the readout plates. `base` is in the SI unit of the kind (m³, kg, m², a plain
 * count, or an amount of money with its currency). A figure that cannot be worked out is not in the list: there is no
 * plate with a zero or a dash standing in for it.
 * @returns {{ id: string, kind: 'volume' | 'mass' | 'area' | 'count' | 'money', base: number, currency?: string }[]}
 */
export function figuresOf(tool, result) {
  const figures = [];
  const add = (id, kind, base, extra = {}) => {
    if (base !== null && base !== undefined) figures.push({ id, kind, base, ...extra });
  };
  if (tool === 'rectangular' || tool === 'cylindrical' || tool === 'irregular') {
    if (result.quantity === 1) {
      add('volume', 'volume', result.totalVolumeM3);
      add('mass', 'mass', result.totalMassKg);
    } else {
      add('volumePiece', 'volume', result.volumePerPieceM3);
      add('volumeTotal', 'volume', result.totalVolumeM3);
      add('massPiece', 'mass', result.massPerPieceKg);
      add('massTotal', 'mass', result.totalMassKg);
    }
  } else if (tool === 'log') {
    // One plate for each formula that could be used, in the volume of all the logs (the table gives each log and the differences).
    for (const method of result.methods) if (method.available) add(method.id, 'volume', method.totalVolumeM3);
  } else if (tool === 'material-timber') {
    add('volumeBuy', 'volume', result.buyVolumeM3);
    add('massBuy', 'mass', result.buyMassKg);
    if (result.cost !== null) add('cost', 'money', result.cost.amount, { currency: result.cost.currency });
  } else if (tool === 'material-sheet') {
    add('sheets', 'count', result.sheets);
    add('areaTotal', 'area', result.totalAreaM2);
    add('weightTotal', 'mass', result.totalWeightKg);
    if (result.totalCost !== null) add('cost', 'money', result.totalCost.amount, { currency: result.totalCost.currency });
  }
  return figures;
}

/**
 * Every code the calculators can answer with, so the page has text for each of them (a test feeds the calculators
 * thousands of typed inputs and fails if a code or step shows up that is not listed here).
 * ERROR_CODES go with a field, or with a group of fields (stations, measurements); INCOMPLETE_CODES are the ones among
 * them that only mean "not typed yet". HINT_CODES are the warnings that only say an optional figure was left out.
 */
export const ERROR_CODES = Object.freeze([
  'REQUIRED', 'NOT_A_NUMBER', 'UNIT', 'NOT_POSITIVE', 'NEGATIVE', 'TOO_LARGE', 'NOT_INTEGER', 'DENSITY_RANGE', 'OPTION', 'TOO_FEW_STATIONS',
  'TOO_MANY_STATIONS', 'POSITION_ORDER', 'NO_METHOD', 'BARK_TOO_THICK', 'RANGE', 'CURRENCY', 'WEIGHT_BOTH', 'PRICE_BOTH',
]);
export const WARNING_CODES = Object.freeze(['UNUSUAL_SIZE', 'RANGE_ONLY', 'ENDS_SWAPPED', 'MIDDLE_OUTSIDE_ENDS']);
export const HINT_CODES = Object.freeze(['PRICE_MISSING', 'DENSITY_MISSING', 'WEIGHT_MISSING']);
export const LIMIT_CODES = Object.freeze([
  'NOMINAL', 'MOISTURE', 'DENSITY', 'CYLINDER', 'STATIONS', 'SECTION_ROUND', 'SECTION_RECTANGLE', 'MEASUREMENT', 'DEFECTS', 'BARK_DEDUCTED', 'BARK_NONE',
  'WASTE', 'MOISTURE_WEIGHT', 'PRICE_BASIS', 'LOWER_BOUND', 'SHEET_SIZE',
]);
export const STEP_IDS = Object.freeze([
  'volumePiece', 'volumeTotal', 'massPiece', 'massTotal', 'area', 'segmentSum', 'volumeLog', 'area1', 'area2', 'areaMiddle', 'girth', 'quarterGirth',
  'volumeBuy', 'massNet', 'massBuy', 'cost', 'areaSheet', 'volumeSheet', 'weightSheet', 'priceSheet', 'priceArea', 'areaBuy', 'sheetsNeeded', 'areaTotal',
  'weightTotal', 'costTotal',
]);
/** The ids of the plates (see figuresOf). */
export const FIGURE_IDS = Object.freeze(['volume', 'mass', 'volumePiece', 'volumeTotal', 'massPiece', 'massTotal', 'smalian', 'huber', 'newton', 'hoppus', 'volumeBuy', 'massBuy', 'cost', 'sheets', 'areaTotal', 'weightTotal']);

/** The kind of every figure a saved summary can hold, so the list can format it. */
export const SUMMARY_KINDS = Object.freeze({
  quantity: 'count',
  totalVolumeM3: 'volume',
  totalMassKg: 'mass',
  smalianM3: 'volume',
  huberM3: 'volume',
  newtonM3: 'volume',
  hoppusM3: 'volume',
  buyVolumeM3: 'volume',
  buyMassKg: 'mass',
  sheets: 'count',
  totalAreaM2: 'area',
  totalWeightKg: 'mass',
  costAmount: 'money',
  currency: 'text',
});

/** Headline figures to keep with a saved calculation (numbers and text only; a missing figure is left out, never 0). */
export function summaryOf(tool, result) {
  if (tool === 'rectangular' || tool === 'cylindrical' || tool === 'irregular') {
    return { quantity: result.quantity, totalVolumeM3: result.totalVolumeM3, totalMassKg: result.totalMassKg ?? undefined };
  }
  if (tool === 'log') {
    const total = (id) => result.methods.find((method) => method.id === id)?.totalVolumeM3 ?? undefined;
    return { quantity: result.quantity, smalianM3: total('smalian'), huberM3: total('huber'), newtonM3: total('newton'), hoppusM3: total('hoppus') };
  }
  if (tool === 'material-timber') {
    return { buyVolumeM3: result.buyVolumeM3, buyMassKg: result.buyMassKg ?? undefined, costAmount: result.cost?.amount, currency: result.cost?.currency };
  }
  if (tool === 'material-sheet') {
    return { sheets: result.sheets, totalAreaM2: result.totalAreaM2, totalWeightKg: result.totalWeightKg ?? undefined, costAmount: result.totalCost?.amount, currency: result.totalCost?.currency };
  }
  throw new RangeError(`Unknown calculator: ${String(tool)}`);
}

/**
 * The figures kept in a saved calculation's summary, ready to show in the list: in a fixed order, only the ones that exist
 * (a figure that was never worked out is not there, not zero), with the currency joined to the cost.
 * @param {Record<string, number | string | null>} summary as returned by unpackSummary()
 * @returns {{ key: string, kind: 'count' | 'volume' | 'mass' | 'area' | 'money', value: number, currency?: string }[]}
 */
export function summaryItems(summary) {
  const items = [];
  for (const [key, kind] of Object.entries(SUMMARY_KINDS)) {
    const value = summary?.[key];
    if (kind === 'text' || typeof value !== 'number' || !Number.isFinite(value)) continue;
    items.push(kind === 'money' ? { key, kind, value, currency: typeof summary.currency === 'string' ? summary.currency : '' } : { key, kind, value });
  }
  return items;
}
