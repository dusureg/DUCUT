import { roundTo } from '../utils/number.js';

/**
 * Part maths. Pure functions over plain part records (see the `parts` entity); no database, no DOM.
 *
 * Conventions used everywhere in the app:
 * - Sizes are in millimetres. A part's length runs west to east, its width south to north.
 * - Finished size is what the part measures when it is done. Cut size adds the cutting and machining
 *   allowance once to each dimension (the total, not per edge).
 * - Grain: 'none', 'along' (the grain runs along the part's length) or 'across' (along its width).
 *   A part saved without a grain has none.
 * - Sheet grain is taken to run along the sheet's length.
 */
export const GRAINS = Object.freeze(['none', 'along', 'across']);
export const EDGE_SIDES = Object.freeze([
  { key: 'edgeNorth', letter: 'N', dimension: 'length' },
  { key: 'edgeSouth', letter: 'S', dimension: 'length' },
  { key: 'edgeEast', letter: 'E', dimension: 'width' },
  { key: 'edgeWest', letter: 'W', dimension: 'width' },
]);

const TOLERANCE = 0.01; // mm; below this two sizes are the same

export const grainOf = (part) => part.grain ?? 'none';
export const quantityOf = (part) => part.quantity ?? 1;

/** Cut size of one piece: finished size plus the cutting and machining allowance on each dimension. */
export function cutSize(part) {
  const extra = (part.cuttingAllowance ?? 0) + (part.machiningAllowance ?? 0);
  return { length: roundTo(part.length + extra, 4), width: roundTo(part.width + extra, 4) };
}

/** Finished area of one piece in m². */
export const areaM2 = (part) => (part.length * part.width) / 1e6;

/** Finished volume of one piece in m³. */
export const volumeM3 = (part) => (part.length * part.width * part.thickness) / 1e9;

/** The sides of a part that have an edge band, as [{ key, letter, bandId, lengthMm }]. */
export function bandedEdges(part) {
  return EDGE_SIDES.filter((side) => part[side.key]).map((side) => ({ key: side.key, letter: side.letter, bandId: part[side.key], lengthMm: part[side.dimension] }));
}

const sortNumber = (a, b) => a - b;

function addTo(map, key, make) {
  if (!map.has(key)) map.set(key, make());
  return map.get(key);
}

/**
 * Totals for a list of parts (one cut list, one project, or any selection).
 * Area and volume are finished sizes times quantity.
 */
export function summarizeParts(parts) {
  const byMaterial = new Map();
  const byThickness = new Map();
  const byDimensions = new Map();
  const total = { lines: 0, pieces: 0, area: 0, volume: 0 };
  const edge = { bandedPieces: 0, bandedEdges: 0, unbandedPieces: 0 };
  const edgesBySide = Object.fromEntries(EDGE_SIDES.map((side) => [side.letter, 0]));

  const bump = (entry, part) => {
    const quantity = quantityOf(part);
    entry.lines += 1;
    entry.pieces += quantity;
    entry.area += areaM2(part) * quantity;
    entry.volume += volumeM3(part) * quantity;
  };

  for (const part of parts) {
    const quantity = quantityOf(part);
    bump(total, part);
    bump(addTo(byMaterial, part.materialId, () => ({ materialId: part.materialId, lines: 0, pieces: 0, area: 0, volume: 0 })), part);
    bump(addTo(byThickness, part.thickness, () => ({ thickness: part.thickness, lines: 0, pieces: 0, area: 0, volume: 0 })), part);
    bump(
      addTo(byDimensions, `${part.length}x${part.width}x${part.thickness}`, () => ({ length: part.length, width: part.width, thickness: part.thickness, lines: 0, pieces: 0, area: 0, volume: 0 })),
      part,
    );
    const banded = bandedEdges(part);
    if (banded.length > 0) {
      edge.bandedPieces += quantity;
      edge.bandedEdges += banded.length * quantity;
      for (const side of banded) edgesBySide[side.letter] += quantity;
    } else edge.unbandedPieces += quantity;
  }

  const finish = (entry) => ({ ...entry, area: roundTo(entry.area, 6), volume: roundTo(entry.volume, 9) });
  return {
    ...finish(total),
    byMaterial: [...byMaterial.values()].map(finish).sort((a, b) => String(a.materialId).localeCompare(String(b.materialId))),
    byThickness: [...byThickness.values()].map(finish).sort((a, b) => sortNumber(a.thickness, b.thickness)),
    byDimensions: [...byDimensions.values()]
      .map(finish)
      .sort((a, b) => a.thickness - b.thickness || b.length - a.length || b.width - a.width),
    edgeBanding: { ...edge, edgesBySide },
  };
}

/* ---------- duplicates ---------- */

const norm = (text) => String(text ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase();

/** The facts that make two part lines "the same part". Quantity, notes and cut list are left out on purpose. */
function sameness(part) {
  return JSON.stringify([
    part.projectId,
    norm(part.name),
    part.length,
    part.width,
    part.thickness,
    part.materialId,
    grainOf(part),
    part.surface ?? 'any',
    norm(part.color),
    ...EDGE_SIDES.map((side) => part[side.key] ?? null),
    part.cuttingAllowance ?? 0,
    part.machiningAllowance ?? 0,
  ]);
}

/**
 * Part lines that look like the same part entered twice: same project, name, size, material, grain, colour,
 * edges and allowances. Merge them by adding their quantities. Only groups of two or more are returned.
 * @returns {{ parts: object[], totalQuantity: number }[]}  groups ordered by their first part id
 */
export function findDuplicateParts(parts) {
  const groups = new Map();
  for (const part of parts) addTo(groups, sameness(part), () => []).push(part);
  return [...groups.values()]
    .filter((group) => group.length > 1)
    .map((group) => {
      const sorted = [...group].sort((a, b) => String(a.id).localeCompare(String(b.id), 'en', { numeric: true }));
      return { parts: sorted, totalQuantity: sorted.reduce((sum, part) => sum + quantityOf(part), 0) };
    })
    .sort((a, b) => String(a.parts[0].id).localeCompare(String(b.parts[0].id), 'en', { numeric: true }));
}

/* ---------- checks against the material ---------- */

/**
 * Data-quality warnings. They never block saving: a part may be on purpose thinner than its sheet (it is planed)
 * or larger (it is joined). `lookup(materialId)` returns { name, thickness|null, sheet: {length, width}|null } or null.
 * @returns {{ partId: string, code: 'MATERIAL_MISSING'|'THICKNESS_MISMATCH'|'EXCEEDS_SHEET', params: object }[]}
 */
export function checkParts(parts, lookup) {
  const warnings = [];
  for (const part of parts) {
    const material = lookup(part.materialId);
    if (!material) {
      warnings.push({ partId: part.id, code: 'MATERIAL_MISSING', params: { material: part.materialId } });
      continue;
    }
    if (material.thickness !== null && material.thickness !== undefined && Math.abs(material.thickness - part.thickness) > TOLERANCE) {
      warnings.push({ partId: part.id, code: 'THICKNESS_MISMATCH', params: { material: material.name, partThickness: part.thickness, materialThickness: material.thickness } });
    }
    if (material.sheet && !fitsSheet(part, material.sheet)) {
      const size = cutSize(part);
      warnings.push({ partId: part.id, code: 'EXCEEDS_SHEET', params: { material: material.name, length: size.length, width: size.width, sheetLength: material.sheet.length, sheetWidth: material.sheet.width } });
    }
  }
  return warnings;
}

/** Can the part's cut size lie on an empty sheet? A part with a grain direction may not be turned. */
export function fitsSheet(part, sheet) {
  const size = cutSize(part);
  const [l, w] = orientationOnSheet(part, size);
  if (l <= sheet.length && w <= sheet.width) return true;
  return grainOf(part) === 'none' && w <= sheet.length && l <= sheet.width;
}

/** The part's (along-the-sheet, across-the-sheet) extent. Grain 'across' puts the part's width along the sheet grain. */
function orientationOnSheet(part, size) {
  return grainOf(part) === 'across' ? [size.width, size.length] : [size.length, size.width];
}

/* ---------- hand-off to the cutting sketch ---------- */

/**
 * Splits parts into cutting jobs: one per material and thickness, because one sheet has one of each.
 * Each part line becomes one row of the cutting sketch (cut size, quantity, may turn only if it has no grain).
 * A part with grain 'across' is given with its width as the length, so the sheet grain runs the right way.
 * @param {object[]} parts
 * @param {(id: string) => ({name: string, sheet: {length: number, width: number}|null}|null)} lookup
 * @returns {{ materialId: string, materialName: string, thickness: number, sheet: {length: number, width: number}|null,
 *            rows: {label: string, length: number, width: number, quantity: number, rotate: boolean}[], pieces: number }[]}
 */
export function partsToCuttingJobs(parts, lookup) {
  const jobs = new Map();
  for (const part of parts) {
    const material = lookup(part.materialId);
    const key = `${part.materialId}|${part.thickness}`;
    const job = addTo(jobs, key, () => ({
      materialId: part.materialId,
      materialName: material?.name ?? part.materialId,
      thickness: part.thickness,
      sheet: material?.sheet ?? null,
      rows: [],
      pieces: 0,
    }));
    const size = cutSize(part);
    const [length, width] = orientationOnSheet(part, size);
    job.rows.push({ label: `${part.id} ${part.name}`, length, width, quantity: quantityOf(part), rotate: grainOf(part) === 'none' });
    job.pieces += quantityOf(part);
  }
  return [...jobs.values()]
    .map((job) => ({ ...job, rows: job.rows.sort((a, b) => a.label.localeCompare(b.label, 'en', { numeric: true })) }))
    .sort((a, b) => a.materialName.localeCompare(b.materialName, 'en') || a.thickness - b.thickness);
}
