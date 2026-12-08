import { UNITS, clean } from './units.js';
import { LIMITS, readMeasure, readQuantity, readDensity, step } from './measure.js';

/**
 * Material calculations: how much solid timber or sheet material to buy, what it weighs and what it costs.
 *
 * Conventions (the same as the edge-banding calculation):
 *  - A waste allowance is a percentage ADDED to the net quantity: quantity to buy = net x (1 + waste / 100).
 *  - A missing price or density never becomes zero. The figure that needs it is left out (null) and a warning
 *    says so. A price that is entered as 0 is taken as 0.
 *  - Volumes are in m³, areas in m², weights in kg, prices per the unit named in the result.
 * Both functions return { ok: false, errors: [{ field, code, params? }] } or { ok: true, ... }.
 */

export const PRICE_UNITS = Object.freeze(['m3', 'ft3', 'bf']);
const CURRENCY = /^[A-Z]{3}$/;
const isBlank = (value) => value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
const maxBase = LIMITS.maxLengthM;

/** A plain number (not a measurement with a unit): a price, a percentage, a weight per square metre. */
function readPlain(value, field, errors, { optional = false, min = 0, max = Infinity, minExclusive = false } = {}) {
  if (isBlank(value)) {
    if (!optional) errors.push({ field, code: 'REQUIRED' });
    return null;
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    errors.push({ field, code: 'NOT_A_NUMBER' });
    return null;
  }
  if (minExclusive ? value <= min : value < min) {
    errors.push({ field, code: minExclusive ? 'NOT_POSITIVE' : 'NEGATIVE' });
    return null;
  }
  if (value > max) {
    errors.push({ field, code: 'RANGE', params: { min, max } });
    return null;
  }
  return value;
}

function readCurrency(value, errors, needed) {
  if (!needed) return null;
  if (typeof value !== 'string' || !CURRENCY.test(value)) {
    errors.push({ field: 'currency', code: 'CURRENCY' });
    return null;
  }
  return value;
}

/**
 * Solid timber: a volume (from the timber calculator or typed in), an optional density and an optional price.
 * input: { volume: {value, unit: volume unit}, wastePercent, density?: {value, unit}, price?: number, priceUnit?: 'm3'|'ft3'|'bf', currency? }
 */
export function solidTimberMaterial(input) {
  const source = input ?? {};
  const errors = [];
  const volume = readMeasure(source.volume, 'volume', 'volume', errors);
  const waste = readPlain(source.wastePercent, 'wastePercent', errors, { max: 100 });
  const density = readDensity(source.density, errors);
  const price = readPlain(source.price, 'price', errors, { optional: true });
  if (price !== null && !PRICE_UNITS.includes(source.priceUnit)) errors.push({ field: 'priceUnit', code: 'UNIT' });
  const currency = readCurrency(source.currency, errors, price !== null);
  if (errors.length > 0) return { ok: false, errors };

  const net = volume.base;
  const buy = net * (1 + waste / 100);
  const pricePerM3 = price === null ? null : price / UNITS[source.priceUnit].factor;
  const details = [step('volumeBuy', 'V × (1 + w ÷ 100)', [net, '×', '(', 1, '+', waste, '÷', 100, ')'], buy, 'm3')];
  if (density !== null) {
    details.push(step('massNet', 'V × ρ', [net, '×', density.base], net * density.base, 'kg'));
    details.push(step('massBuy', 'V × (1 + w ÷ 100) × ρ', [buy, '×', density.base], buy * density.base, 'kg'));
  }
  if (pricePerM3 !== null) details.push(step('cost', 'V × (1 + w ÷ 100) × p', [buy, '×', pricePerM3], buy * pricePerM3, currency));

  const warnings = [];
  if (price === null) warnings.push({ code: 'PRICE_MISSING', params: {} });
  if (density === null) warnings.push({ code: 'DENSITY_MISSING', params: {} });
  return {
    ok: true,
    tool: 'material-timber',
    netVolumeM3: clean(net),
    wastePercent: waste,
    buyVolumeM3: clean(buy),
    densityKgM3: density === null ? null : clean(density.base),
    netMassKg: density === null ? null : clean(net * density.base),
    buyMassKg: density === null ? null : clean(buy * density.base),
    pricePerM3: pricePerM3 === null ? null : clean(pricePerM3),
    cost: pricePerM3 === null ? null : { amount: clean(buy * pricePerM3), currency },
    details,
    warnings,
    limitations: ['WASTE', 'MOISTURE_WEIGHT', ...(pricePerM3 === null ? [] : ['PRICE_BASIS'])],
  };
}

/**
 * Sheet material (plywood, panels, layered boards): the size and thickness of a sheet, an optional weight and an
 * optional price, and how much is needed: a number of sheets OR an area (with a waste allowance).
 * input: {
 *   length, width, thickness: {value, unit},
 *   density?: {value, unit} | weightPerM2?: number (kg/m², for layered boards)     at most one of the two
 *   pricePerSheet?: number | pricePerM2?: number, currency?                         at most one of the two
 *   sheets?: integer | requiredArea?: {value, unit: area unit}, wastePercent?       exactly one of sheets / requiredArea
 * }
 * With an area, the number of sheets is the area divided by the sheet area, rounded up. That is a LOWER BOUND:
 * it ignores the saw kerf, the grain and the shapes of the parts. The cutting optimization gives a real count.
 */
export function sheetMaterial(input) {
  const source = input ?? {};
  const errors = [];
  const length = readMeasure(source.length, 'length', 'length', errors, { maxBase });
  const width = readMeasure(source.width, 'width', 'length', errors, { maxBase });
  const thickness = readMeasure(source.thickness, 'thickness', 'length', errors, { maxBase: 1 });
  const density = readDensity(source.density, errors, LIMITS.panelDensity);
  const weightPerM2 = readPlain(source.weightPerM2, 'weightPerM2', errors, { optional: true, minExclusive: true });
  if (density !== null && weightPerM2 !== null) errors.push({ field: 'weightPerM2', code: 'WEIGHT_BOTH' });
  const pricePerSheet = readPlain(source.pricePerSheet, 'pricePerSheet', errors, { optional: true });
  const pricePerM2 = readPlain(source.pricePerM2, 'pricePerM2', errors, { optional: true });
  if (pricePerSheet !== null && pricePerM2 !== null) errors.push({ field: 'pricePerM2', code: 'PRICE_BOTH' });
  const currency = readCurrency(source.currency, errors, pricePerSheet !== null || pricePerM2 !== null);

  const hasSheets = !isBlank(source.sheets);
  const hasArea = !isBlank(source.requiredArea?.value);
  let sheets = null;
  let area = null;
  let waste = null;
  if (hasSheets === hasArea) {
    errors.push({ field: 'demand', code: 'DEMAND' });
  } else if (hasSheets) {
    sheets = readQuantity(source.sheets, errors, 'sheets');
  } else {
    area = readMeasure(source.requiredArea, 'requiredArea', 'area', errors);
    waste = readPlain(source.wastePercent, 'wastePercent', errors, { max: 100 });
  }
  if (errors.length > 0) return { ok: false, errors };

  const areaPerSheet = length.base * width.base;
  const volumePerSheet = areaPerSheet * thickness.base;
  let weightPerSheet = null;
  if (density !== null) weightPerSheet = volumePerSheet * density.base;
  else if (weightPerM2 !== null) weightPerSheet = areaPerSheet * weightPerM2;
  const sheetPrice = pricePerSheet !== null ? pricePerSheet : pricePerM2 !== null ? pricePerM2 * areaPerSheet : null;
  const priceByArea = pricePerM2 !== null ? pricePerM2 : pricePerSheet !== null ? pricePerSheet / areaPerSheet : null;

  const details = [step('areaSheet', 'L × W', [length.base, '×', width.base], areaPerSheet, 'm2'), step('volumeSheet', 'L × W × T', [length.base, '×', width.base, '×', thickness.base], volumePerSheet, 'm3')];
  if (weightPerSheet !== null) {
    details.push(
      density !== null ? step('weightSheet', 'L × W × T × ρ', [volumePerSheet, '×', density.base], weightPerSheet, 'kg') : step('weightSheet', 'L × W × q', [areaPerSheet, '×', weightPerM2], weightPerSheet, 'kg'),
    );
  }
  if (pricePerSheet === null && pricePerM2 !== null) details.push(step('priceSheet', 'L × W × p', [areaPerSheet, '×', pricePerM2], sheetPrice, currency));
  if (pricePerM2 === null && pricePerSheet !== null) details.push(step('priceArea', 'P ÷ (L × W)', [pricePerSheet, '÷', areaPerSheet], priceByArea, currency));

  let buyArea = null;
  if (sheets === null) {
    buyArea = area.base * (1 + waste / 100);
    sheets = Math.ceil(clean(buyArea / areaPerSheet));
    if (sheets > LIMITS.maxQuantity) return { ok: false, errors: [{ field: 'requiredArea', code: 'TOO_LARGE', params: { limit: LIMITS.maxQuantity, unit: '' } }] };
    details.push(step('areaBuy', 'A × (1 + w ÷ 100)', [area.base, '×', '(', 1, '+', waste, '÷', 100, ')'], buyArea, 'm2'));
    details.push(step('sheetsNeeded', '⌈A × (1 + w ÷ 100) ÷ (L × W)⌉', [buyArea, '÷', areaPerSheet], sheets, ''));
  }
  const totalArea = sheets * areaPerSheet;
  const totalWeight = weightPerSheet === null ? null : sheets * weightPerSheet;
  const totalCost = sheetPrice === null ? null : sheets * sheetPrice;
  details.push(step('areaTotal', 'n × L × W', [sheets, '×', areaPerSheet], totalArea, 'm2'));
  if (totalWeight !== null) details.push(step('weightTotal', 'n × W₁', [sheets, '×', weightPerSheet], totalWeight, 'kg'));
  if (totalCost !== null) details.push(step('costTotal', 'n × P', [sheets, '×', sheetPrice], totalCost, currency));

  const warnings = [];
  if (sheetPrice === null) warnings.push({ code: 'PRICE_MISSING', params: {} });
  if (weightPerSheet === null) warnings.push({ code: 'WEIGHT_MISSING', params: {} });
  return {
    ok: true,
    tool: 'material-sheet',
    mode: area === null ? 'sheets' : 'area',
    areaPerSheetM2: clean(areaPerSheet),
    volumePerSheetM3: clean(volumePerSheet),
    weightPerSheetKg: weightPerSheet === null ? null : clean(weightPerSheet),
    pricePerSheet: sheetPrice === null ? null : clean(sheetPrice),
    pricePerM2: priceByArea === null ? null : clean(priceByArea),
    currency,
    sheets,
    wastePercent: waste,
    requiredAreaM2: area === null ? null : clean(area.base),
    buyAreaM2: buyArea === null ? null : clean(buyArea),
    totalAreaM2: clean(totalArea),
    spareAreaM2: area === null ? null : clean(totalArea - area.base),
    totalVolumeM3: clean(sheets * volumePerSheet),
    totalWeightKg: totalWeight === null ? null : clean(totalWeight),
    totalCost: totalCost === null ? null : { amount: clean(totalCost), currency },
    details,
    warnings,
    limitations: [...(area === null ? [] : ['LOWER_BOUND']), 'SHEET_SIZE', ...(weightPerSheet === null ? [] : ['MOISTURE_WEIGHT'])],
  };
}
