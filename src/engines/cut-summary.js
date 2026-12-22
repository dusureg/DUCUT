/**
 * The figures of the Results page, worked out from a cutting request and its result.
 *
 * Areas are in square metres and lengths in metres, cut off after the third decimal, not rounded. SketchCut does the same,
 * so the same job shows the same figures in both programs (an area of 2.9768 m² reads 2.976 in both).
 *
 * The figures a free-form layout cannot have, the saw cuts and the leftovers, are null and never zero: a page that shows
 * "0 m" of cuts for a layout nobody can cut would be wrong.
 */

/**
 * Cuts a number off after `decimals` decimals. The small allowance keeps a value that is exactly 7.663 in decimal
 * (but 7662.999999999999 once multiplied in binary) from falling to 7.662.
 */
export function truncateTo(value, decimals = 3) {
  const factor = 10 ** decimals;
  return Math.floor(value * factor + 1e-6) / factor;
}

const squareMetres = (squareMillimetres) => truncateTo(squareMillimetres / 1e6);

/**
 * @param {object} input   the request the result was drawn from
 * @param {object} result  the result of packSheets, with its cut analysis
 */
export function summarise(input, result) {
  const { stats } = result;
  const edgeToEdge = stats.edgeToEdge === true;
  return {
    sheetLength: input.sheet.length,
    sheetWidth: input.sheet.width,
    sheetCount: stats.sheetCount,
    sheetArea: squareMetres(input.sheet.length * input.sheet.width),
    allSheetsArea: squareMetres(stats.totalSheetArea),
    partCount: stats.placedCount,
    unplacedCount: stats.unplacedCount,
    partsArea: squareMetres(stats.placedArea),
    utilization: stats.utilization,
    edgeToEdge,
    cutCount: edgeToEdge ? stats.cutCount : null,
    cutLength: edgeToEdge ? truncateTo(stats.cutLength / 1000) : null,
    remainsCount: edgeToEdge ? stats.remnantCount : null,
    remainsArea: edgeToEdge ? squareMetres(stats.remnantArea) : null,
    wasteArea: edgeToEdge ? squareMetres(stats.scrapArea) : null,
  };
}
