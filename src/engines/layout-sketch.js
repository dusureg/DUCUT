import { node } from './svg.js';

/**
 * Draws one sheet of a cutting layout as an SVG tree (units: millimetres, 1 user unit = 1 mm).
 * Colours are fixed on purpose: the drawing is printed and exported, so it must look the same in any theme.
 */
export const PALETTE = Object.freeze([
  '#cfe3f3', '#f5d9b8', '#d4ecd0', '#f1cde0', '#e5dcf5',
  '#fbf0b5', '#c9ece8', '#f6cfc9', '#dfe6c4', '#d9d9d9',
]);

const INK = '#1c1c1c';
const SHEET_FILL = '#faf7f0';
const TRIM_LINE = '#9a8f7a';
const LEFTOVER_LINE = '#555555';
const LEFTOVER_HATCH = '#8c8c8c';
const SMALL_LEFTOVER_HATCH = '#c4c4c4';
const LEFTOVER_SIZE = '#c0201a';

const round = (value) => Math.round(value * 100) / 100;
const defaultFormat = (value) => String(Math.round(value * 10) / 10);

/**
 * Diagonal lines ("/" direction, `spacing` apart) clipped to a rectangle, as the commands of one path. Drawn by hand instead
 * of with a pattern fill, so the hatching needs no ids and looks the same in a browser, in a print and in an exported file.
 */
export function hatchPath(x, y, w, h, spacing) {
  if (!(w > 0) || !(h > 0) || !(spacing > 0)) return '';
  const segments = [];
  for (let c = x + y + spacing; c < x + w + y + h; c += spacing) {
    const x1 = Math.max(x, c - (y + h));
    const x2 = Math.min(x + w, c - y);
    segments.push(`M${round(x1)} ${round(c - x1)}L${round(x2)} ${round(c - x2)}`);
  }
  return segments.join('');
}

/** Largest font size (in mm) at which `lines` lines of `chars` characters fit a box. */
function fit(boxW, boxH, chars, lines) {
  const byWidth = (boxW * 0.9) / (0.62 * Math.max(1, chars));
  const byHeight = (boxH * 0.9) / (1.25 * lines);
  return Math.min(byWidth, byHeight);
}

/**
 * Decides how to write the label inside a part: horizontal or turned 90 degrees for tall narrow parts,
 * two lines (name and size) or one line (name only). Returns null when the part is too small for text.
 */
export function planPartText(part, { minFont, maxFont, format }) {
  const nameChars = [...part.label].length;
  const sizeText = `${format(part.w)}×${format(part.h)}`;
  const options = [];
  for (const vertical of [false, true]) {
    const boxW = vertical ? part.h : part.w;
    const boxH = vertical ? part.w : part.h;
    options.push({ vertical, lines: 2, size: Math.min(maxFont, fit(boxW, boxH, Math.max(nameChars, sizeText.length), 2)) });
    options.push({ vertical, lines: 1, size: Math.min(maxFont, fit(boxW, boxH, nameChars, 1)) });
  }
  const usable = options.filter((option) => option.size >= minFont);
  if (usable.length === 0) return null;
  // Show the size under the name whenever that stays readable; otherwise show the name alone.
  const twoLines = usable.filter((option) => option.lines === 2 && option.size >= minFont * 1.5);
  const pool = twoLines.length > 0 ? twoLines : usable;
  // Use the biggest font, but among options within 15% of it prefer horizontal text.
  const biggest = Math.max(...pool.map((option) => option.size));
  const close = pool.filter((option) => option.size >= biggest * 0.85);
  close.sort((a, b) => Number(a.vertical) - Number(b.vertical) || b.size - a.size);
  const choice = close[0];
  return { ...choice, sizeText };
}

/**
 * @param {object} sheet     one entry of result.sheets. When it has `remnants` (a layout that can be cut edge to edge) the
 *                           leftover rectangles are drawn hatched with their sizes in red, as SketchCut draws them.
 * @param {object} options   { title, margin, partOrder, format, turnedLabel, turnedTitle, leftoverTitle, reusableTitle, grainLabel }
 */
export function buildSheetSketch(sheet, options = {}) {
  const {
    title = '',
    margin = 0,
    partOrder = [],
    format = defaultFormat,
    turnedTitle = 'turned 90°',
    leftoverTitle = 'leftover',
    reusableTitle = 'reusable',
    grainLabel = '',
  } = options;
  const { length, width } = sheet;
  const unit = Math.max(length, width) / 100;
  const gutter = unit * 3.4;
  const header = title ? unit * 3.8 : 0;
  const minFont = Math.max(unit * 0.5, 6);
  const maxFont = unit * 1.7;
  const dimFont = unit * 1.5;

  const colorOf = (partId) => {
    const index = partOrder.indexOf(partId);
    return PALETTE[(index >= 0 ? index : 0) % PALETTE.length];
  };

  const children = [];
  if (title) {
    children.push(
      node('text', { x: round(length / 2), y: round(-gutter - header + unit * 2.5), 'text-anchor': 'middle', 'font-size': round(unit * 1.9), 'font-weight': 600, fill: INK }, title),
    );
  }
  children.push(
    node('text', { x: round(length / 2), y: round(-gutter * 0.3), 'text-anchor': 'middle', 'font-size': round(dimFont), fill: INK }, `${format(length)}`),
    node(
      'text',
      { x: round(-gutter * 0.3), y: round(width / 2), 'text-anchor': 'middle', 'font-size': round(dimFont), fill: INK, transform: `rotate(-90 ${round(-gutter * 0.3)} ${round(width / 2)})` },
      `${format(width)}`,
    ),
    node('rect', { x: 0, y: 0, width: round(length), height: round(width), fill: SHEET_FILL, stroke: INK, 'stroke-width': round(unit * 0.25) }),
  );
  if (margin > 0) {
    children.push(
      node('rect', {
        x: round(margin),
        y: round(margin),
        width: round(length - 2 * margin),
        height: round(width - 2 * margin),
        fill: 'none',
        stroke: TRIM_LINE,
        'stroke-width': round(unit * 0.15),
        'stroke-dasharray': `${round(unit * 1.2)} ${round(unit * 0.8)}`,
      }),
    );
  }

  /* Leftovers first, under the parts: hatched, with the width on top and the height at the side in red. */
  const sizeFont = dimFont * 0.85;
  const room = (text, along, across) => along >= [...text].length * sizeFont * 0.62 + sizeFont && across >= sizeFont * 2.2;
  for (const remnant of sheet.remnants ?? []) {
    const { x, y, w, h } = remnant;
    const group = [
      node('title', {}, `${leftoverTitle} — ${format(w)}×${format(h)}${remnant.reusable ? ` (${reusableTitle})` : ''}`),
      node('path', { d: `M${round(x)} ${round(y)}h${round(w)}v${round(h)}h${round(-w)}z`, fill: '#ffffff', stroke: LEFTOVER_LINE, 'stroke-width': round(unit * 0.15) }),
      node('path', { d: hatchPath(x, y, w, h, unit * 1.1), fill: 'none', stroke: remnant.reusable ? LEFTOVER_HATCH : SMALL_LEFTOVER_HATCH, 'stroke-width': round(unit * 0.1) }),
    ];
    if (remnant.reusable) {
      const halo = { 'paint-order': 'stroke', stroke: '#ffffff', 'stroke-width': round(unit * 0.5), 'stroke-linejoin': 'round' };
      const textAttrs = { 'font-size': round(sizeFont), fill: LEFTOVER_SIZE, 'text-anchor': 'middle', ...halo };
      if (room(format(w), w, h)) group.push(node('text', { ...textAttrs, x: round(x + w / 2), y: round(y + sizeFont * 1.2) }, format(w)));
      if (room(format(h), h, w)) {
        const tx = round(x + sizeFont * 1.2);
        const ty = round(y + h / 2);
        group.push(node('text', { ...textAttrs, x: tx, y: ty, transform: `rotate(-90 ${tx} ${ty})` }, format(h)));
      }
    }
    children.push(node('g', {}, group));
  }

  for (const placement of sheet.placements) {
    const { x, y, w, h } = placement;
    const hover = `${placement.label} #${placement.instance} — ${format(w)}×${format(h)}${placement.rotated ? ` (${turnedTitle})` : ''}`;
    const group = [
      node('title', {}, hover),
      node('rect', { x: round(x), y: round(y), width: round(w), height: round(h), fill: colorOf(placement.partId), stroke: INK, 'stroke-width': round(unit * 0.18) }),
    ];
    const plan = planPartText(placement, { minFont, maxFont, format });
    if (plan) {
      const cx = round(x + w / 2);
      const cy = round(y + h / 2);
      const lineGap = plan.size * 1.15;
      const textAttrs = { 'text-anchor': 'middle', 'font-size': round(plan.size), fill: INK };
      const lines = plan.lines === 2
        ? [
            node('text', { ...textAttrs, x: cx, y: round(cy - lineGap * 0.1), 'font-weight': 600 }, placement.label),
            node('text', { ...textAttrs, x: cx, y: round(cy + lineGap * 0.9) }, plan.sizeText),
          ]
        : [node('text', { ...textAttrs, x: cx, y: round(cy + plan.size * 0.35), 'font-weight': 600 }, placement.label)];
      group.push(plan.vertical ? node('g', { transform: `rotate(-90 ${cx} ${cy})` }, lines) : node('g', {}, lines));
    }
    const badge = Math.max(minFont * 1.3, unit * 1.2);
    if (placement.rotated && Math.min(w, h) > badge * 3) {
      group.push(node('text', { x: round(x + badge * 0.5), y: round(y + badge * 1.15), 'font-size': round(badge), 'font-weight': 700, fill: '#8a2b2b' }, 'R'));
    }
    children.push(node('g', {}, group));
  }

  if (grainLabel) {
    children.push(
      node('text', { x: round(length), y: round(width + gutter * 0.8), 'text-anchor': 'end', 'font-size': round(dimFont * 0.8), fill: '#555' }, grainLabel),
    );
  }

  const viewBox = [round(-gutter), round(-gutter - header), round(length + 2 * gutter), round(width + 2 * gutter + header)].join(' ');
  return node(
    'svg',
    {
      xmlns: 'http://www.w3.org/2000/svg',
      viewBox,
      role: 'img',
      'aria-label': title || `${format(length)}×${format(width)}`,
      'font-family': 'Tajawal, Arial, sans-serif',
      preserveAspectRatio: 'xMidYMid meet',
    },
    node('rect', { x: round(-gutter), y: round(-gutter - header), width: round(length + 2 * gutter), height: round(width + 2 * gutter + header), fill: '#ffffff' }),
    children,
  );
}

/** Distinct part ids in order of first appearance across all sheets, used to give each part type one colour. */
export function partOrderOf(result) {
  const order = [];
  for (const sheet of result.sheets) {
    for (const placement of sheet.placements) {
      if (!order.includes(placement.partId)) order.push(placement.partId);
    }
  }
  return order;
}
