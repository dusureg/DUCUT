import { EDGE_SIDES, grainOf, quantityOf } from './parts.js';

/**
 * Part identification. A part line may have a quantity of several, but every physical piece needs its own code
 * so that it can be tracked through the workshop. A piece code is the part's id, a hyphen and the piece's number
 * counted from 1, padded with zeros to at least two digits (wide enough for the part's quantity):
 *
 *   part KIT-003, quantity 4   ->  KIT-003-01  KIT-003-02  KIT-003-03  KIT-003-04
 *   part KIT-003, quantity 120 ->  KIT-003-001 ... KIT-003-120
 *
 * The piece code is the text that goes into the QR code and the Code 128 barcode on the label.
 * Because the number is always the last hyphen-separated segment, a piece code can only come from one part, so two
 * pieces never share a code as long as part ids are unique (they are database keys).
 */
export const MIN_NUMBER_WIDTH = 2;

export const numberWidth = (quantity) => Math.max(MIN_NUMBER_WIDTH, String(quantity).length);

export function pieceCode(partId, instance, quantity) {
  return `${partId}-${String(instance).padStart(numberWidth(quantity), '0')}`;
}

/** Every piece of the given parts: { code, partId, instance, of, part }, ordered by part id then piece number. */
export function expandPieces(parts) {
  const sorted = [...parts].sort((a, b) => String(a.id).localeCompare(String(b.id), 'en', { numeric: true }));
  const pieces = [];
  for (const part of sorted) {
    const quantity = quantityOf(part);
    for (let instance = 1; instance <= quantity; instance += 1) {
      pieces.push({ code: pieceCode(part.id, instance, quantity), partId: part.id, instance, of: quantity, part });
    }
  }
  return pieces;
}

/**
 * Finds the piece a scanned or typed code stands for.
 * Leading and trailing spaces and line breaks (scanners add them) are ignored. A code must match exactly; the only
 * leniency is letter case, and only when exactly one part matches.
 * @returns {{ok: true, part: object, instance: number, of: number, code: string} | {ok: false, reason: 'EMPTY'|'NOT_FOUND'|'NO_SUCH_PIECE'}}
 */
export function lookupPiece(text, parts) {
  const code = String(text ?? '').replace(/[\r\n\t]/g, ' ').trim();
  if (code === '') return { ok: false, reason: 'EMPTY' };
  const match = /^(.+)-(\d+)$/.exec(code);
  if (!match) return { ok: false, reason: 'NOT_FOUND' };
  const [, partId, digits] = match;

  let candidates = parts.filter((part) => part.id === partId);
  if (candidates.length === 0) candidates = parts.filter((part) => String(part.id).toLocaleLowerCase() === partId.toLocaleLowerCase());
  if (candidates.length !== 1) return { ok: false, reason: 'NOT_FOUND' };
  const part = candidates[0];

  const quantity = quantityOf(part);
  const instance = Number(digits);
  const canonical = pieceCode(part.id, instance, quantity);
  if (!Number.isInteger(instance) || instance < 1 || instance > quantity || canonical.toLocaleLowerCase() !== `${part.id}-${digits}`.toLocaleLowerCase()) {
    return { ok: false, reason: 'NO_SUCH_PIECE' };
  }
  return { ok: true, part, instance, of: quantity, code: canonical };
}

/**
 * The edges of a part grouped by product, for the label: [{ sides: ['N','S'], bandId }] in N, S, E, W order of first use.
 */
export function edgeGroups(part) {
  const groups = new Map();
  for (const side of EDGE_SIDES) {
    const bandId = part[side.key];
    if (!bandId) continue;
    if (!groups.has(bandId)) groups.set(bandId, { sides: [], bandId });
    groups.get(bandId).sides.push(side.letter);
  }
  return [...groups.values()];
}

/**
 * The facts a label shows, as plain values (the label drawing turns them into text in the chosen language).
 * @param {{code: string, instance: number, of: number, part: object}} piece
 * @param {{ projectCode?: string|null, materialName?: string|null, bandName?: (id: string) => string }} context
 */
export function labelData(piece, { projectCode = null, materialName = null, bandName = (id) => id } = {}) {
  const { part } = piece;
  return {
    code: piece.code,
    partId: part.id,
    instance: piece.instance,
    of: piece.of,
    projectCode,
    name: part.name,
    length: part.length,
    width: part.width,
    thickness: part.thickness,
    material: materialName,
    color: part.color ?? null,
    grain: grainOf(part),
    surface: part.surface ?? 'any',
    edges: edgeGroups(part).map((group) => ({ sides: group.sides, name: bandName(group.bandId) })),
    notes: part.notes ?? null,
  };
}
