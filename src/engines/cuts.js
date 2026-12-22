/**
 * Cuts and leftovers of a finished sheet layout.
 *
 * A panel saw can only make cuts that run from one edge of the piece in front of it to the other (a guillotine cut).
 * This module takes the parts placed on one sheet and works out how a saw would separate them:
 *
 *  1. If an edge offset (`margin`) is set, the four edges are trimmed first.
 *  2. Then the sheet is cut in stages. In each stage every cut that runs edge to edge is made in one direction, and each
 *     piece that results is cut in the other direction, and so on until every part is free.
 *
 * A cut line is named after the direction it runs in, like the cutting methods: a cut "along the length" is parallel to the
 * long side of the sheet (it separates strips that lie one above the other), and a cut "along the width" is parallel to the
 * short side (it separates strips that lie side by side). "By length" starts with cuts along the length, "by width" with
 * cuts along the width.
 *
 * What it reports for a sheet:
 *  - the number of saw cuts and their total length, edge trims included. The length is counted the way SketchCut counts it:
 *    each cut is measured along the edges of the pieces it separates, so the blade width is not part of it. That is
 *    (perimeters of all parts and leftover pieces - outline of the trimmed sheet) / 2, plus the four edge trims. On the
 *    SketchCut example job (50 parts of 500 x 500, blade 3, offset 10) it gives 105.735 m, the figure SketchCut shows;
 *  - the free rectangles that remain once every part is cut out (the saw kerf is not part of them), each marked reusable
 *    when its shorter side is at least `minRemnant`;
 *  - `edgeToEdge: false` when the parts cannot be separated this way (a pinwheel arrangement from a free-form layout).
 *    Then there is no cut list and no leftover list, and the app says so instead of guessing.
 *
 * Units are millimetres, the origin is the top-left corner of the sheet, x runs along the sheet length.
 */

const EPS = 1e-6;

/** How a cut of each direction is described: which coordinate it fixes and which rectangle sides it looks at. */
const LINES = {
  // runs along the width (parallel to the short side): a line x = const, separates things that lie side by side
  width: { pos: 'x', size: 'w', lo: 'x0', hi: 'x1', crossLo: 'y0', crossHi: 'y1' },
  // runs along the length (parallel to the long side): a line y = const, separates things that lie one above the other
  length: { pos: 'y', size: 'h', lo: 'y0', hi: 'y1', crossLo: 'x0', crossHi: 'x1' },
};
const OTHER = { width: 'length', length: 'width' };

/**
 * The cuts that can be made in one direction through a piece, all at once.
 * Parts whose projections are closer together than the kerf cannot be told apart by a cut in this direction.
 * Returns null when there is nothing to cut in this direction.
 */
function stage(region, rects, line, kerf) {
  const axis = LINES[line];
  const lo = region[axis.lo];
  const hi = region[axis.hi];
  const crossLength = region[axis.crossHi] - region[axis.crossLo];

  const sorted = [...rects].sort((a, b) => a[axis.pos] - b[axis.pos] || a[axis.pos] + a[axis.size] - (b[axis.pos] + b[axis.size]));
  const groups = [];
  for (const rect of sorted) {
    const start = rect[axis.pos];
    const end = start + rect[axis.size];
    const last = groups[groups.length - 1];
    if (last && start < last.end + kerf - EPS) {
      last.end = Math.max(last.end, end);
      last.rects.push(rect);
    } else {
      groups.push({ start, end, rects: [rect] });
    }
  }

  const leading = groups[0].start - lo > EPS;
  const trailing = hi - groups[groups.length - 1].end > EPS;
  if (groups.length === 1 && !leading && !trailing) return null;

  let count = 0;
  const gaps = []; // part-free strips between the cuts, as [from, to] along this axis
  if (leading) {
    count += 1; // the saw runs against the first part
    if (groups[0].start - kerf - lo > EPS) gaps.push([lo, groups[0].start - kerf]);
  }
  for (let i = 0; i + 1 < groups.length; i += 1) {
    const gap = groups[i + 1].start - groups[i].end;
    count += 1; // against the part before the gap
    if (gap - kerf > EPS) {
      count += 1; // and a second one against the part after it, to take the strip in between out
      if (gap - 2 * kerf > EPS) gaps.push([groups[i].end + kerf, groups[i + 1].start - kerf]);
    }
  }
  if (trailing) {
    count += 1;
    if (hi - (groups[groups.length - 1].end + kerf) > EPS) gaps.push([groups[groups.length - 1].end + kerf, hi]);
  }

  const free = gaps.map(([from, to]) =>
    line === 'width'
      ? { x: from, y: region.y0, w: to - from, h: crossLength }
      : { x: region.x0, y: from, w: crossLength, h: to - from },
  );
  const pieces = groups.map((group) => ({ region: { ...region, [axis.lo]: group.start, [axis.hi]: group.end }, rects: group.rects }));
  return { count, crossLength, free, pieces };
}

function cutPiece(region, rects, first, state) {
  for (const line of [first, OTHER[first]]) {
    const step = stage(region, rects, line, state.kerf);
    if (!step) continue;
    state.count += step.count;
    state.remnants.push(...step.free);
    // After a stage the next cuts run the other way. Cuts that stay possible in a piece are always valid whatever the
    // order, because a part of a layout that can be cut edge to edge can itself be cut edge to edge.
    return step.pieces.every((piece) => cutPiece(piece.region, piece.rects, OTHER[line], state));
  }
  return rects.length === 1; // nothing left to cut: the one part must fill the piece
}

/** The four edge trims: two across the whole sheet, then two across what is left. Both orders give the same total. */
function trims({ length, width, margin }, first) {
  if (!(margin > EPS)) return { count: 0, length: 0 };
  const along = first === 'length' ? length : width;
  const across = first === 'length' ? width : length;
  return { count: 4, length: 2 * along + 2 * (across - 2 * margin) };
}

const round = (value) => Math.round(value * 1e6) / 1e6;

/**
 * @param {{x:number,y:number,w:number,h:number}[]} rects  the parts on the sheet, in sheet coordinates
 * @param {{length:number, width:number, margin:number, kerf:number, minRemnant:number, first?:'length'|'width'|'auto'}} sheet
 * @returns {{edgeToEdge: boolean, count: number|null, length: number|null, first: 'length'|'width'|null, remnants: object[]|null}}
 */
export function analyseSheet(rects, { length, width, margin, kerf, minRemnant, first = 'auto' }) {
  const usable = { x0: margin, y0: margin, x1: length - margin, y1: width - margin };
  const attempt = (start) => {
    const state = { kerf, count: 0, remnants: [] };
    if (rects.length > 0 && !cutPiece(usable, rects, start, state)) return null;
    const edge = trims({ length, width, margin }, start);
    // Every cut separates two pieces, so it shows up as an edge of each. Counting every piece's outline and taking away
    // the outline of the trimmed sheet leaves each cut twice.
    const outline = (rect) => 2 * (rect.w + rect.h);
    const cutting = rects.length === 0 ? 0 : ([...rects, ...state.remnants].reduce((sum, rect) => sum + outline(rect), 0) - 2 * (usable.x1 - usable.x0 + usable.y1 - usable.y0)) / 2;
    return { first: start, count: state.count + edge.count, length: cutting + edge.length, remnants: state.remnants };
  };

  const starts = first === 'auto' ? ['length', 'width'] : [first];
  let best = null;
  for (const start of starts) {
    const found = attempt(start);
    if (found && (best === null || found.length < best.length - EPS)) best = found;
  }
  if (best === null) return { edgeToEdge: false, count: null, length: null, first: null, remnants: null };

  const remnants = best.remnants
    .map((rect) => ({ x: round(rect.x), y: round(rect.y), w: round(rect.w), h: round(rect.h) }))
    .map((rect) => ({ ...rect, area: round(rect.w * rect.h), reusable: Math.min(rect.w, rect.h) >= minRemnant - EPS }))
    .sort((a, b) => a.y - b.y || a.x - b.x);
  return { edgeToEdge: true, count: best.count, length: round(best.length), first: best.first, remnants };
}
