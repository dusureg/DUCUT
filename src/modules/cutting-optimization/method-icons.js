import { node, toDom } from '../../engines/svg.js';

/**
 * The three cutting methods drawn as the pattern of cuts each makes on a small sheet.
 *
 * The lines the saw makes first are amber (class `mi-first`): by length they run along the long side of the sheet, by width
 * across it. Optimal has no fixed first cut, so it shows a mixed pattern and a small star. The colours come from the
 * stylesheet, so the drawing follows the light and dark themes.
 */

const SHEET = { x: 3, y: 3, width: 66, height: 46 };

const cut = (x1, y1, x2, y2, kind = 'mi-cut') => node('line', { x1, y1, x2, y2, class: kind });

const star = (cx, cy, r) => {
  const k = r * 0.28;
  const points = [
    [cx, cy - r], [cx + k, cy - k], [cx + r, cy], [cx + k, cy + k],
    [cx, cy + r], [cx - k, cy + k], [cx - r, cy], [cx - k, cy - k],
  ];
  return node('polygon', { points: points.map((point) => point.join(',')).join(' '), class: 'mi-star' });
};

const PATTERNS = {
  // Strips along the length: two cuts the full length of the sheet first, then every strip is cut across.
  'by-length': () => [
    cut(3, 18, 69, 18, 'mi-first'),
    cut(3, 34, 69, 34, 'mi-first'),
    cut(25, 3, 25, 18),
    cut(47, 3, 47, 18),
    cut(36, 18, 36, 34),
    cut(19, 34, 19, 49),
    cut(53, 34, 53, 49),
  ],
  // Strips along the width: two cuts the full width of the sheet first, then every strip is cut into parts.
  'by-width': () => [
    cut(25, 3, 25, 49, 'mi-first'),
    cut(47, 3, 47, 49, 'mi-first'),
    cut(3, 28, 25, 28),
    cut(25, 14, 47, 14),
    cut(25, 36, 47, 36),
    cut(47, 22, 69, 22),
  ],
  // Everything tried and the best kept: strips in both directions side by side.
  optimal: () => [
    cut(31, 3, 31, 49),
    cut(3, 17, 31, 17),
    cut(3, 33, 31, 33),
    cut(17, 33, 17, 49),
    cut(31, 26, 69, 26),
    cut(52, 26, 52, 49),
    cut(60, 3, 60, 26),
    star(45, 14, 6.5),
  ],
};

/** The pattern icon of a method as an SVG tree (so it can be checked without a browser). */
export function methodIconTree(method) {
  const draw = PATTERNS[method];
  if (!draw) throw new RangeError(`No icon for the cutting method: ${method}`);
  return node(
    'svg',
    { viewBox: '0 0 72 52', class: 'method-icon', 'aria-hidden': 'true', focusable: 'false' },
    node('rect', { x: SHEET.x, y: SHEET.y, width: SHEET.width, height: SHEET.height, class: 'mi-sheet' }),
    ...draw(),
  );
}

/** The pattern icon of a method, as an SVG element for the page. */
export const methodIcon = (method) => toDom(methodIconTree(method));

export const METHOD_ICON_NAMES = Object.freeze(Object.keys(PATTERNS));
