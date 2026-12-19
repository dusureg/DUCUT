/**
 * The logo mark, as data.
 *
 * The mark is a piece of timber seen from the side: the nested pointed arches of flat-sawn grain, cut across by one
 * saw line. The lower part of the board has been slid sideways, so the grain no longer lines up across the cut and the
 * legs of the arches read like the bars of a barcode: timber on one side of the kerf, a labelled part on the other.
 * It sits on the chamfered tile that the whole interface uses for plates and buttons.
 *
 * Everything is drawn on a 64 x 64 grid with plain paths (no clip paths, masks or ids), so the same shapes can be
 * built as DOM elements for the interface (which colours them with the theme tokens) and written out as SVG files for
 * the favicon and the app icons (build/make-icons.cjs). tests/brand-mark.test.js checks that the shapes stay inside
 * the tile and that the files in public/ are the ones this module produces.
 *
 * Two drawings share the idea: "full" (three arches, for 40 px and up) and "small" (two heavier arches, so the favicon
 * still reads at 16 px).
 */

export const GRID = 64;

/** Brand colours. The interface uses the matching tokens (--amber, --on-amber); files need fixed values. */
export const BRAND_COLORS = Object.freeze({ amber: '#ffb02e', ink: '#1b1200', night: '#121820' });

/** The chamfered tile: square corners top-left and bottom-right, cut corners top-right and bottom-left. */
export const TILE_PATH = 'M0 0H52L64 12V64H12L0 52Z';
const CHAMFER = 12;

const CX = GRID / 2;

const VARIANTS = Object.freeze({
  full: Object.freeze({ arches: 3, outerHalf: 24, stepX: 8, apex: 6.5, stepY: 9, shoulder: 17, stroke: 4.2, kerfTop: 43, kerfHeight: 3.6, slide: 3.2 }),
  small: Object.freeze({ arches: 2, outerHalf: 23.5, stepX: 11, apex: 6, stepY: 11, shoulder: 17, stroke: 5.2, kerfTop: 41, kerfHeight: 4.4, slide: 3.4 }),
});

export const MARK_VARIANTS = Object.freeze(Object.keys(VARIANTS));

const round = (value) => Number(value.toFixed(3));

/** One arch of grain: straight legs up to the shoulders, then a pointed curve to the apex. It starts and ends on the kerf. */
function archPath({ half, apex, shoulder, kerfTop }) {
  const left = round(CX - half);
  const right = round(CX + half);
  const lift = round(shoulder - 11);
  const lean = round(half * 0.3);
  return [
    `M${left} ${kerfTop}V${shoulder}`,
    `C${left} ${lift} ${round(CX - lean)} ${round(apex + 3)} ${CX} ${apex}`,
    `C${round(CX + lean)} ${round(apex + 3)} ${right} ${lift} ${right} ${shoulder}`,
    `V${kerfTop}`,
  ].join('');
}

/**
 * One leg below the kerf, as a filled shape that stops exactly at the edge of the tile. A leg that reaches the cut corner
 * at the bottom left is cut along it.
 */
function legPath({ from, to, top }) {
  const slope = GRID - CHAMFER; // on the cut corner, y = x + slope
  const left = round(from);
  const right = round(to);
  if (to <= CHAMFER) return `M${left} ${top}H${right}V${round(to + slope)}L${left} ${round(from + slope)}Z`;
  if (from < CHAMFER) return `M${left} ${top}H${right}V${GRID}H${CHAMFER}L${left} ${round(from + slope)}Z`;
  return `M${left} ${top}H${right}V${GRID}H${left}Z`;
}

/**
 * The shapes of the mark on the 64 grid.
 * @param {'full'|'small'} variant
 * @returns {{ variant: string, size: number, tile: string, strokeWidth: number, arches: string[], legs: string[], kerf: { top: number, bottom: number }, slide: number }}
 */
export function markGeometry(variant = 'full') {
  const spec = VARIANTS[variant];
  if (!spec) throw new RangeError(`Unknown mark variant "${variant}"`);
  const arches = [];
  const legs = [];
  const kerfBottom = round(spec.kerfTop + spec.kerfHeight);
  for (let i = 0; i < spec.arches; i += 1) {
    const half = round(spec.outerHalf - i * spec.stepX);
    const apex = round(spec.apex + i * spec.stepY);
    arches.push(archPath({ half, apex, shoulder: round(apex + spec.shoulder), kerfTop: spec.kerfTop }));
  }
  // The legs are the same lines as the arches' sides, continued below the kerf and slid sideways.
  const centres = [];
  for (let i = 0; i < spec.arches; i += 1) {
    const half = spec.outerHalf - i * spec.stepX;
    centres.push(CX - half, CX + half);
  }
  centres.sort((a, b) => a - b);
  for (const centre of centres) {
    const middle = centre + spec.slide;
    legs.push(legPath({ from: middle - spec.stroke / 2, to: middle + spec.stroke / 2, top: kerfBottom }));
  }
  return { variant, size: GRID, tile: TILE_PATH, strokeWidth: spec.stroke, arches, legs, kerf: { top: spec.kerfTop, bottom: kerfBottom }, slide: spec.slide };
}

/**
 * The mark as an SVG document.
 *
 * @param {object} [options]
 * @param {'full'|'small'} [options.variant]
 * @param {string|null} [options.background] colour of a full-bleed square behind the tile (app icons); null leaves the corners transparent
 * @param {number} [options.scale] size of the tile relative to the canvas when there is a background (1 = fills it)
 * @param {{ amber?: string, ink?: string }} [options.colors]
 */
export function markSvg({ variant = 'full', background = null, scale = 1, colors = BRAND_COLORS } = {}) {
  const shape = markGeometry(variant);
  const offset = round((GRID - GRID * scale) / 2);
  const transform = scale === 1 ? '' : ` transform="translate(${offset} ${offset}) scale(${round(scale)})"`;
  const grain = [
    `<g fill="none" stroke="${colors.ink}" stroke-width="${shape.strokeWidth}" stroke-linejoin="round">${shape.arches.map((d) => `<path d="${d}"/>`).join('')}</g>`,
    `<g fill="${colors.ink}">${shape.legs.map((d) => `<path d="${d}"/>`).join('')}</g>`,
  ].join('');
  const backdrop = background ? `<rect width="${GRID}" height="${GRID}" fill="${background}"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${GRID} ${GRID}" width="${GRID}" height="${GRID}">${backdrop}<g${transform}><path d="${shape.tile}" fill="${colors.amber}"/>${grain}</g></svg>\n`;
}
