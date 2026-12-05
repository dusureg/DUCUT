import { toCsv } from '../utils/csv.js';
import { cutSize, grainOf } from './parts.js';
import { EDGE_SIDES } from './parts.js';

/**
 * Cut list files. The CSV has fixed English column names so that other software can read it whatever language the
 * app is shown in. Material and edge-band columns hold names (people read these), not ids.
 */
export const CUTLIST_COLUMNS = Object.freeze([
  'code', 'name', 'material', 'thickness', 'length', 'width', 'cutLength', 'cutWidth', 'quantity',
  'grain', 'surface', 'color', 'edgeNorth', 'edgeSouth', 'edgeEast', 'edgeWest', 'cutList', 'notes',
]);

/**
 * @param {object[]} parts
 * @param {{ materialName: (id: string) => string, bandName: (id: string) => string, cutListName?: (id: string) => string }} names
 */
export function cutListCsv(parts, { materialName, bandName, cutListName = () => '' }) {
  const rows = [CUTLIST_COLUMNS];
  for (const part of sortParts(parts)) {
    const cut = cutSize(part);
    rows.push([
      part.id, part.name, materialName(part.materialId), part.thickness, part.length, part.width, cut.length, cut.width, part.quantity ?? 1,
      grainOf(part), part.surface ?? 'any', part.color ?? '',
      ...EDGE_SIDES.map((side) => (part[side.key] ? bandName(part[side.key]) : '')),
      part.cutListId ? cutListName(part.cutListId) : '', part.notes ?? '',
    ]);
  }
  return toCsv(rows);
}

/** The cut list as JSON text: project, cut list, parts exactly as stored, and the names of the materials they use. */
export function cutListJson(parts, { project, cutList = null, materialName, bandName, now = new Date() }) {
  const materials = {};
  const edgeBands = {};
  for (const part of parts) {
    materials[part.materialId] = materialName(part.materialId);
    for (const side of EDGE_SIDES) if (part[side.key]) edgeBands[part[side.key]] = bandName(part[side.key]);
  }
  return JSON.stringify(
    {
      format: 'ducut-cutlist',
      version: 1,
      exportedAt: now.toISOString(),
      project: { id: project.id, code: project.code ?? null, name: project.name },
      cutList: cutList ? { id: cutList.id, name: cutList.name } : null,
      materials,
      edgeBands,
      parts: sortParts(parts),
    },
    null,
    2,
  );
}

export function sortParts(parts) {
  return [...parts].sort((a, b) => String(a.id).localeCompare(String(b.id), 'en', { numeric: true }));
}

/** Parts grouped by material and thickness, each group with its pieces and finished area (m2). Groups ordered by material name then thickness. */
export function groupForReport(parts, materialName) {
  const groups = new Map();
  for (const part of parts) {
    const key = `${part.materialId}|${part.thickness}`;
    if (!groups.has(key)) groups.set(key, { materialId: part.materialId, materialName: materialName(part.materialId), thickness: part.thickness, parts: [], pieces: 0, area: 0 });
    const group = groups.get(key);
    group.parts.push(part);
    group.pieces += part.quantity ?? 1;
    group.area += ((part.length * part.width) / 1e6) * (part.quantity ?? 1);
  }
  return [...groups.values()]
    .map((group) => ({ ...group, parts: sortParts(group.parts), area: Math.round(group.area * 1e6) / 1e6 }))
    .sort((a, b) => a.materialName.localeCompare(b.materialName, 'en') || a.thickness - b.thickness);
}

export const PIECE_COLUMNS = Object.freeze(['code', 'part', 'piece', 'of', 'project', 'name', 'material', 'thickness', 'length', 'width']);

/** One row per physical piece, with its code. `pieces` come from identification.expandPieces(). */
export function pieceCsv(pieces, { projectCode = '', materialName }) {
  const rows = [PIECE_COLUMNS];
  for (const piece of pieces) {
    const { part } = piece;
    rows.push([piece.code, piece.partId, piece.instance, piece.of, projectCode ?? '', part.name, materialName(part.materialId), part.thickness, part.length, part.width]);
  }
  return toCsv(rows);
}
