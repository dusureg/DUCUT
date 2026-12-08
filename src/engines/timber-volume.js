import { isUnit, clean } from './units.js';
import { LIMITS, readMeasure, readQuantity, readDensity, sizeWarning, step, usedValues, massFigures } from './measure.js';

/**
 * Timber volume and weight: rectangular pieces, round pieces and pieces measured at several stations.
 *
 * Every function takes an object of measurements `{ value, unit }` (see measure.js) and returns either
 *   { ok: false, errors: [{ field, code, params? }] }
 * or
 *   { ok: true, tool, method, quantity, inputsUsed, volumePerPieceM3, totalVolumeM3,
 *     densityKgM3, massPerPieceKg, totalMassKg,          (the three weight figures are null without a density)
 *     details: [step], warnings: [{ code, params }], limitations: [code] }
 * Volumes are in cubic metres and weights in kilograms. All calculation is done in SI units; the page shows
 * the figures in other units by converting them (units.js).
 *
 * `limitations` are codes for texts that tell the user how far to trust the figure (translation keys
 * `calc.limit.<code>`). They are part of the result so a result can never be shown without them.
 */

const PI = Math.PI;

function finish(base, input, { volumePerPiece, totalVolume, quantity, density, details, warnings, limitations, extra = {} }) {
  return {
    ok: true,
    ...base,
    quantity,
    inputsUsed: usedValues(input),
    volumePerPieceM3: clean(volumePerPiece),
    totalVolumeM3: clean(totalVolume),
    ...massFigures(volumePerPiece, totalVolume, density),
    details,
    warnings,
    limitations: [...limitations, ...(density === null ? [] : ['DENSITY'])],
    ...extra,
  };
}

const maxBase = LIMITS.maxLengthM;

/** Pieces of rectangular section: length x width x height, times a quantity. */
export function rectangularTimber(input) {
  const source = input ?? {};
  const errors = [];
  const length = readMeasure(source.length, 'length', 'length', errors, { maxBase });
  const width = readMeasure(source.width, 'width', 'length', errors, { maxBase });
  const height = readMeasure(source.height, 'height', 'length', errors, { maxBase });
  const quantity = readQuantity(source.quantity, errors);
  const density = readDensity(source.density, errors);
  if (errors.length > 0) return { ok: false, errors };

  const volumePerPiece = length.base * width.base * height.base;
  const totalVolume = volumePerPiece * quantity;
  const details = [
    step('volumePiece', 'L × W × H', [length.base, '×', width.base, '×', height.base], volumePerPiece, 'm3'),
    step('volumeTotal', 'V × n', [volumePerPiece, '×', quantity], totalVolume, 'm3'),
  ];
  if (density !== null) {
    details.push(step('massPiece', 'V × ρ', [volumePerPiece, '×', density.base], volumePerPiece * density.base, 'kg'));
    details.push(step('massTotal', 'V × n × ρ', [totalVolume, '×', density.base], totalVolume * density.base, 'kg'));
  }
  const warnings = [sizeWarning('length', length, 'length'), sizeWarning('width', width, 'cross'), sizeWarning('height', height, 'cross')].filter(Boolean);
  return finish({ tool: 'rectangular', method: 'rectangular' }, [['length', length], ['width', width], ['height', height]], {
    volumePerPiece,
    totalVolume,
    quantity,
    density,
    details,
    warnings,
    limitations: ['NOMINAL', 'MOISTURE'],
  });
}

/** Round pieces of constant diameter (a dowel, a pole, a turned blank): V = pi x d² / 4 x L. */
export function cylindricalTimber(input) {
  const source = input ?? {};
  const errors = [];
  const diameter = readMeasure(source.diameter, 'diameter', 'length', errors, { maxBase });
  const length = readMeasure(source.length, 'length', 'length', errors, { maxBase });
  const quantity = readQuantity(source.quantity, errors);
  const density = readDensity(source.density, errors);
  if (errors.length > 0) return { ok: false, errors };

  const area = (PI * diameter.base * diameter.base) / 4;
  const volumePerPiece = area * length.base;
  const totalVolume = volumePerPiece * quantity;
  const details = [
    step('area', 'π × d² ÷ 4', ['π', '×', diameter.base, '×', diameter.base, '÷', 4], area, 'm2'),
    step('volumePiece', 'A × L', [area, '×', length.base], volumePerPiece, 'm3'),
    step('volumeTotal', 'V × n', [volumePerPiece, '×', quantity], totalVolume, 'm3'),
  ];
  if (density !== null) {
    details.push(step('massPiece', 'V × ρ', [volumePerPiece, '×', density.base], volumePerPiece * density.base, 'kg'));
    details.push(step('massTotal', 'V × n × ρ', [totalVolume, '×', density.base], totalVolume * density.base, 'kg'));
  }
  const warnings = [sizeWarning('diameter', diameter, 'cross'), sizeWarning('length', length, 'length')].filter(Boolean);
  return finish({ tool: 'cylindrical', method: 'cylindrical' }, [['diameter', diameter], ['length', length]], {
    volumePerPiece,
    totalVolume,
    quantity,
    density,
    details,
    warnings,
    limitations: ['CYLINDER', 'MOISTURE'],
  });
}

export const IRREGULAR_SHAPES = Object.freeze(['round', 'rectangular']);
/**
 * How the volume between two stations is worked out.
 *   taper    the size changes in a straight line between the two stations (a cone frustum for round sections,
 *            a prismoid for rectangles). The prismoidal rule V = h/6 x (A1 + 4Am + A2) is exact for that shape.
 *   smalian  the average of the two end areas times the distance. Simple, but it reads high for a tapering piece.
 */
export const SEGMENT_METHODS = Object.freeze(['taper', 'smalian']);

/** Areas (m²) at both stations and half way between them, for a segment. Sizes are in metres. */
function segmentAreas(shape, a, b) {
  if (shape === 'round') {
    const circle = (d) => (PI * d * d) / 4;
    return { start: circle(a.diameter), end: circle(b.diameter), middle: circle((a.diameter + b.diameter) / 2) };
  }
  return { start: a.width * a.height, end: b.width * b.height, middle: ((a.width + b.width) / 2) * ((a.height + b.height) / 2) };
}

/**
 * A piece measured at several stations along its length: a tapering pole, a log, a live-edge slab.
 * input: {
 *   shape: 'round' | 'rectangular', segmentMethod: 'taper' | 'smalian',
 *   positionUnit, sizeUnit,                         explicit length units (one for positions, one for sizes)
 *   stations: [{ position, diameter } | { position, width, height }],   plain numbers in those units
 *   quantity, density?
 * }
 * Positions are distances from one end, must increase from station to station, and the volume covers only the
 * length from the first station to the last.
 */
export function irregularTimber(input) {
  const source = input ?? {};
  const errors = [];
  const shape = source.shape;
  const method = source.segmentMethod;
  if (!IRREGULAR_SHAPES.includes(shape)) errors.push({ field: 'shape', code: 'OPTION' });
  if (!SEGMENT_METHODS.includes(method)) errors.push({ field: 'segmentMethod', code: 'OPTION' });
  const positionUnitOk = isUnit(source.positionUnit, 'length');
  const sizeUnitOk = isUnit(source.sizeUnit, 'length');
  if (!positionUnitOk) errors.push({ field: 'positionUnit', code: 'UNIT' });
  if (!sizeUnitOk) errors.push({ field: 'sizeUnit', code: 'UNIT' });

  const rows = Array.isArray(source.stations) ? source.stations : null;
  if (rows === null) errors.push({ field: 'stations', code: 'REQUIRED' });
  else if (rows.length < 2) errors.push({ field: 'stations', code: 'TOO_FEW_STATIONS' });
  else if (rows.length > LIMITS.maxStations) errors.push({ field: 'stations', code: 'TOO_MANY_STATIONS', params: { limit: LIMITS.maxStations } });

  const quantity = readQuantity(source.quantity, errors);
  const density = readDensity(source.density, errors);

  const usable = rows !== null && rows.length >= 2 && rows.length <= LIMITS.maxStations && positionUnitOk && sizeUnitOk && IRREGULAR_SHAPES.includes(shape);
  const stations = [];
  if (usable) {
    const sizeKeys = shape === 'round' ? ['diameter'] : ['width', 'height'];
    rows.forEach((row, index) => {
      const at = (key) => `stations.${index}.${key}`;
      const station = { index };
      const position = readMeasure({ value: row?.position, unit: source.positionUnit }, at('position'), 'length', errors, { positive: false, maxBase });
      station.position = position;
      for (const key of sizeKeys) station[key] = readMeasure({ value: row?.[key], unit: source.sizeUnit }, at(key), 'length', errors, { maxBase });
      stations.push(station);
    });
    stations.forEach((station, index) => {
      if (index === 0 || station.position === null || stations[index - 1].position === null) return;
      if (station.position.base <= stations[index - 1].position.base) errors.push({ field: `stations.${index}.position`, code: 'POSITION_ORDER' });
    });
  }
  if (errors.length > 0) return { ok: false, errors };

  const points = stations.map((station) => ({
    x: station.position.base,
    diameter: station.diameter?.base,
    width: station.width?.base,
    height: station.height?.base,
  }));
  const segments = [];
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i];
    const b = points[i + 1];
    const distance = b.x - a.x;
    const area = segmentAreas(shape, a, b);
    const volume = method === 'taper' ? (distance / 6) * (area.start + 4 * area.middle + area.end) : (distance / 2) * (area.start + area.end);
    segments.push({
      index: i + 1,
      from: clean(a.x),
      to: clean(b.x),
      length: clean(distance),
      startAreaM2: clean(area.start),
      endAreaM2: clean(area.end),
      volumeM3: clean(volume),
      volume,
    });
  }
  const volumePerPiece = segments.reduce((sum, segment) => sum + segment.volume, 0);
  const totalVolume = volumePerPiece * quantity;
  const measuredLength = points.at(-1).x - points[0].x;

  // The sum is written out in full for a few segments; for many the table of segments shows every term.
  const sumExpression = segments.length <= 8 ? segments.flatMap((segment, i) => (i === 0 ? [segment.volume] : ['+', segment.volume])) : [];
  const details = [
    step('segmentSum', 'ΣVᵢ', sumExpression, volumePerPiece, 'm3'),
    step('volumeTotal', 'V × n', [volumePerPiece, '×', quantity], totalVolume, 'm3'),
  ];
  if (density !== null) {
    details.push(step('massPiece', 'V × ρ', [volumePerPiece, '×', density.base], volumePerPiece * density.base, 'kg'));
    details.push(step('massTotal', 'V × n × ρ', [totalVolume, '×', density.base], totalVolume * density.base, 'kg'));
  }

  const warnings = [];
  const lengthWarning = sizeWarning('length', { base: measuredLength, value: clean(measuredLength), unit: 'm' }, 'length');
  if (lengthWarning) warnings.push(lengthWarning);
  const sizeKeys = shape === 'round' ? ['diameter'] : ['width', 'height'];
  for (const key of sizeKeys) {
    for (const station of stations) {
      const warning = sizeWarning(key, station[key], 'cross');
      if (warning) {
        warnings.push({ ...warning, params: { ...warning.params, row: station.index + 1 } });
        break; // one warning per kind of size is enough
      }
    }
  }
  if (points[0].x > 0) warnings.push({ code: 'RANGE_ONLY', params: { from: clean(points[0].x), to: clean(points.at(-1).x) } });

  const base = { tool: 'irregular', method: method === 'taper' ? 'irregularTaper' : 'irregularSmalian', shape, segmentMethod: method };
  return finish(base, [], {
    volumePerPiece,
    totalVolume,
    quantity,
    density,
    details,
    warnings,
    limitations: ['STATIONS', shape === 'round' ? 'SECTION_ROUND' : 'SECTION_RECTANGLE', 'MEASUREMENT', 'MOISTURE'],
    extra: {
      measuredLengthM: clean(measuredLength),
      // The stations as used, in metres, so the page can show what was calculated.
      stationsM: stations.map((station) => ({
        row: station.index + 1,
        position: clean(station.position.base),
        ...Object.fromEntries(sizeKeys.map((key) => [key, clean(station[key].base)])),
      })),
      segments: segments.map(({ volume, ...rest }) => rest),
    },
  });
}
