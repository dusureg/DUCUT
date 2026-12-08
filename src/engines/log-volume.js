import { clean } from './units.js';
import { LIMITS, readMeasure, readQuantity, sizeWarning, step, usedValues } from './measure.js';

/**
 * Log volume by the four classical formulas.
 *
 * With cross-section areas A = pi d² / 4 at the small end (A1), the middle (Am) and the large end (A2), length L:
 *   Smalian  V = (A1 + A2) / 2 x L                 needs both end diameters
 *   Huber    V = Am x L                            needs the middle diameter (or girth)
 *   Newton   V = (A1 + 4 Am + A2) / 6 x L          needs both ends and the middle
 *   Hoppus   V = (G / 4)² x L, G = girth at the middle     needs the middle diameter (or girth)
 *
 * Smalian and Huber are both exact for a cylinder and for a paraboloid; for a straight cone they are off in
 * opposite directions (Smalian too high, Huber too low). Newton is exact for the cylinder, the paraboloid, the
 * cone and the neiloid. None of them knows the real shape of a real log.
 * HOPPUS IS NOT A TRUE VOLUME. It is pi/4 (about 78.5 %) of the cylinder with the middle girth, which the
 * timber trade treats as an allowance for bark and for the waste of sawing. Figures in Hoppus measure can be
 * compared only with other Hoppus figures.
 *
 * input: {
 *   length: { value, unit },
 *   smallEnd?, largeEnd?: { value, unit }              diameters at the ends
 *   middle?: { value, unit, kind: 'diameter' | 'girth' }
 *   bark?: { value, unit }                             thickness on ONE side; taken off every diameter twice
 *   quantity
 * }
 * At least one formula must have all the measurements it needs. The rest are reported as not available, with
 * the measurements they lack, never as zero.
 *
 * Returns { ok: false, errors } or { ok: true, tool: 'log', quantity, inputsUsed, barkDeductionM, diametersM,
 *   methods: [{ id, available, missing, volumePerLogM3, totalVolumeM3, differenceFromNewtonPct, details }],
 *   comparedWith, warnings, limitations }.
 */
export const LOG_METHODS = Object.freeze(['smalian', 'huber', 'newton', 'hoppus']);
export const LOG_METHOD_NEEDS = Object.freeze({
  smalian: Object.freeze(['smallEnd', 'largeEnd']),
  huber: Object.freeze(['middle']),
  newton: Object.freeze(['smallEnd', 'largeEnd', 'middle']),
  hoppus: Object.freeze(['middle']),
});
export const MIDDLE_KINDS = Object.freeze(['diameter', 'girth']);

const PI = Math.PI;
const EPSILON = 1e-9; // metres: tolerance when comparing diameters
const circle = (diameter) => (PI * diameter * diameter) / 4;
const maxBase = LIMITS.maxLengthM;
const isBlankValue = (input) => input === undefined || input === null || input.value === undefined || input.value === null || (typeof input.value === 'string' && input.value.trim() === '');

/** An optional measurement: absent or blank gives null with no error; anything else is checked in full. */
function readOptional(input, field, errors, options) {
  return isBlankValue(input) ? null : readMeasure(input, field, 'length', errors, options);
}

export function logVolume(input) {
  const source = input ?? {};
  const errors = [];
  const length = readMeasure(source.length, 'length', 'length', errors, { maxBase });
  const smallEnd = readOptional(source.smallEnd, 'smallEnd', errors, { maxBase });
  const largeEnd = readOptional(source.largeEnd, 'largeEnd', errors, { maxBase });
  const middle = readOptional(source.middle, 'middle', errors, { maxBase });
  if (middle !== null && !MIDDLE_KINDS.includes(source.middle.kind)) errors.push({ field: 'middle', code: 'OPTION' });
  const bark = readOptional(source.bark, 'bark', errors, { positive: false, maxBase });
  const quantity = readQuantity(source.quantity, errors);
  if (errors.length > 0) return { ok: false, errors };

  const present = { smallEnd: smallEnd !== null, largeEnd: largeEnd !== null, middle: middle !== null };
  const missingFor = (id) => LOG_METHOD_NEEDS[id].filter((key) => !present[key]);
  if (LOG_METHODS.every((id) => missingFor(id).length > 0)) return { ok: false, errors: [{ field: 'measurements', code: 'NO_METHOD' }] };

  // Diameters over bark in metres (a girth is a circumference: d = G / pi), then the bark taken off twice.
  const barkM = bark === null ? 0 : bark.base;
  const middleIsGirth = middle !== null && source.middle.kind === 'girth';
  const over = { smallEnd: smallEnd?.base ?? null, largeEnd: largeEnd?.base ?? null, middle: middle === null ? null : middleIsGirth ? middle.base / PI : middle.base };
  const diameter = { smallEnd: null, largeEnd: null, middle: null };
  let barkTooThick = false;
  for (const key of Object.keys(diameter)) {
    if (over[key] === null) continue;
    diameter[key] = over[key] - 2 * barkM;
    if (diameter[key] <= 0) barkTooThick = true;
  }
  if (barkTooThick) return { ok: false, errors: [{ field: 'bark', code: 'BARK_TOO_THICK' }] };

  const L = length.base;
  const A1 = diameter.smallEnd === null ? null : circle(diameter.smallEnd);
  const A2 = diameter.largeEnd === null ? null : circle(diameter.largeEnd);
  const Am = diameter.middle === null ? null : circle(diameter.middle);
  const piD = (d) => ['π', '×', d, '×', d, '÷', 4];

  /** The steps and the volume of one log by one formula (all measurements it needs are present). */
  function calculate(id) {
    if (id === 'smalian') {
      const volume = ((A1 + A2) / 2) * L;
      return {
        volume,
        details: [
          step('area1', 'A₁ = π × d₁² ÷ 4', piD(diameter.smallEnd), A1, 'm2'),
          step('area2', 'A₂ = π × d₂² ÷ 4', piD(diameter.largeEnd), A2, 'm2'),
          step('volumeLog', 'V = (A₁ + A₂) ÷ 2 × L', ['(', A1, '+', A2, ')', '÷', 2, '×', L], volume, 'm3'),
        ],
      };
    }
    if (id === 'huber') {
      const volume = Am * L;
      return {
        volume,
        details: [step('areaMiddle', 'Aₘ = π × dₘ² ÷ 4', piD(diameter.middle), Am, 'm2'), step('volumeLog', 'V = Aₘ × L', [Am, '×', L], volume, 'm3')],
      };
    }
    if (id === 'newton') {
      const volume = ((A1 + 4 * Am + A2) / 6) * L;
      return {
        volume,
        details: [
          step('area1', 'A₁ = π × d₁² ÷ 4', piD(diameter.smallEnd), A1, 'm2'),
          step('areaMiddle', 'Aₘ = π × dₘ² ÷ 4', piD(diameter.middle), Am, 'm2'),
          step('area2', 'A₂ = π × d₂² ÷ 4', piD(diameter.largeEnd), A2, 'm2'),
          step('volumeLog', 'V = (A₁ + 4 × Aₘ + A₂) ÷ 6 × L', ['(', A1, '+', 4, '×', Am, '+', A2, ')', '÷', 6, '×', L], volume, 'm3'),
        ],
      };
    }
    const girth = PI * diameter.middle;
    const quarter = girth / 4;
    const volume = quarter * quarter * L;
    return {
      volume,
      details: [
        step('girth', 'G = π × dₘ', ['π', '×', diameter.middle], girth, 'm'),
        step('quarterGirth', 'q = G ÷ 4', [girth, '÷', 4], quarter, 'm'),
        step('volumeLog', 'V = q² × L', [quarter, '×', quarter, '×', L], volume, 'm3'),
      ],
    };
  }

  const volumes = {};
  const methods = LOG_METHODS.map((id) => {
    const missing = missingFor(id);
    if (missing.length > 0) return { id, available: false, missing, volumePerLogM3: null, totalVolumeM3: null, differenceFromNewtonPct: null, details: [] };
    const { volume, details } = calculate(id);
    volumes[id] = volume;
    details.push(step('volumeTotal', 'V × n', [volume, '×', quantity], volume * quantity, 'm3'));
    return { id, available: true, missing: [], volumePerLogM3: clean(volume), totalVolumeM3: clean(volume * quantity), differenceFromNewtonPct: null, details };
  });
  if (volumes.newton !== undefined) {
    for (const method of methods) {
      if (method.available && method.id !== 'newton') method.differenceFromNewtonPct = clean(((volumes[method.id] - volumes.newton) / volumes.newton) * 100);
    }
  }

  const warnings = [];
  const lengthWarning = sizeWarning('length', length, 'length');
  if (lengthWarning) warnings.push(lengthWarning);
  for (const [key, measure] of [['smallEnd', smallEnd], ['largeEnd', largeEnd], ['middle', middle]]) {
    if (measure === null) continue;
    const warning = sizeWarning(key, { ...measure, base: over[key] }, 'cross');
    if (warning) warnings.push(warning);
  }
  if (diameter.smallEnd !== null && diameter.largeEnd !== null && diameter.largeEnd < diameter.smallEnd - EPSILON) warnings.push({ code: 'ENDS_SWAPPED', params: {} });
  if (diameter.smallEnd !== null && diameter.largeEnd !== null && diameter.middle !== null) {
    const low = Math.min(diameter.smallEnd, diameter.largeEnd);
    const high = Math.max(diameter.smallEnd, diameter.largeEnd);
    if (diameter.middle < low - EPSILON || diameter.middle > high + EPSILON) warnings.push({ code: 'MIDDLE_OUTSIDE_ENDS', params: {} });
  }

  const used = [['length', length]];
  if (smallEnd !== null) used.push(['smallEnd', smallEnd]);
  if (largeEnd !== null) used.push(['largeEnd', largeEnd]);
  if (middle !== null) used.push(['middle', middle]);
  if (bark !== null) used.push(['bark', bark]);
  const inputsUsed = usedValues(used).map((entry) => (entry.key === 'middle' ? { ...entry, kind: source.middle.kind } : entry));
  const rounded = (value) => (value === null ? null : clean(value));

  return {
    ok: true,
    tool: 'log',
    quantity,
    inputsUsed,
    barkDeductionM: clean(2 * barkM),
    // The diameters as the formulas used them: in metres, after the bark deduction.
    diametersM: { smallEnd: rounded(diameter.smallEnd), largeEnd: rounded(diameter.largeEnd), middle: rounded(diameter.middle) },
    methods,
    comparedWith: volumes.newton === undefined ? null : 'newton',
    warnings,
    limitations: ['MEASUREMENT', 'DEFECTS', barkM > 0 ? 'BARK_DEDUCTED' : 'BARK_NONE'],
  };
}
