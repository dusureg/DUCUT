import { A4, tileLabels } from './labels.js';

/**
 * How labels go onto paper.
 *
 *  - 'roll'  one label per page, the page being exactly the size of the label. This is what label printers (thermal
 *            or roll) expect: choose "no margins" and "actual size" in the print dialog.
 *  - 'sheet' labels in a grid on A4 portrait paper, centred, with a small gap. For plain paper that is cut afterwards.
 *
 * Sticker sheets with their own pre-cut grid are not supported: their positions differ from product to product.
 */
export const PRINT_MODES = Object.freeze(['roll', 'sheet']);

/**
 * @param {'roll'|'sheet'} mode
 * @param {{ width: number, height: number }} label  mm
 * @returns {{ ok: true, mode, labelWidth, labelHeight, pageWidth, pageHeight, columns, rows, perPage, gap, offsetX, offsetY }
 *          | { ok: false, code: 'MODE'|'TOO_BIG' }}
 */
export function printLayout(mode, label, { gap = 2, margin = 8 } = {}) {
  if (!PRINT_MODES.includes(mode)) return { ok: false, code: 'MODE' };
  const base = { ok: true, mode, labelWidth: label.width, labelHeight: label.height };
  if (mode === 'roll') {
    return { ...base, pageWidth: label.width, pageHeight: label.height, columns: 1, rows: 1, perPage: 1, gap: 0, offsetX: 0, offsetY: 0 };
  }
  const grid = tileLabels(label.width, label.height, { page: A4, margin, gap });
  if (grid.perPage < 1) return { ok: false, code: 'TOO_BIG' };
  const usedW = grid.columns * label.width + (grid.columns - 1) * gap;
  const usedH = grid.rows * label.height + (grid.rows - 1) * gap;
  return {
    ...base,
    pageWidth: A4.width,
    pageHeight: A4.height,
    columns: grid.columns,
    rows: grid.rows,
    perPage: grid.perPage,
    gap,
    offsetX: round((A4.width - usedW) / 2),
    offsetY: round((A4.height - usedH) / 2),
  };
}

const round = (value) => Math.round(value * 100) / 100;

export const pageCount = (total, layout) => (total <= 0 ? 0 : Math.ceil(total / layout.perPage));

/** Items split into pages of `layout.perPage`. */
export function labelPages(items, layout) {
  const pages = [];
  for (let i = 0; i < items.length; i += layout.perPage) pages.push(items.slice(i, i + layout.perPage));
  return pages;
}

/** The style rules that make the browser's printed page the size of `layout`. Numbers only, so nothing can be injected. */
export function printCss(layout) {
  const mm = (value) => `${Number(value)}mm`;
  return [
    `@page { size: ${mm(layout.pageWidth)} ${mm(layout.pageHeight)}; margin: 0; }`,
    `#label-print .label-page { box-sizing: border-box; width: ${mm(layout.pageWidth)}; height: ${mm(layout.pageHeight)}; overflow: hidden; break-after: page; page-break-after: always; display: grid; grid-template-columns: repeat(${Number(layout.columns)}, ${mm(layout.labelWidth)}); grid-auto-rows: ${mm(layout.labelHeight)}; gap: ${mm(layout.gap)}; justify-content: start; align-content: start; padding: ${mm(layout.offsetY)} 0 0 ${mm(layout.offsetX)}; }`,
    `#label-print .label-page:last-child { break-after: auto; page-break-after: auto; }`,
    `#label-print svg { display: block; width: ${mm(layout.labelWidth)}; height: ${mm(layout.labelHeight)}; }`,
  ].join('\n');
}
