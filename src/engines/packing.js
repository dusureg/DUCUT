/**
 * Cutting-layout engine: places rectangular parts on stock sheets.
 *
 * Units: millimetres. Coordinates: origin at the top-left corner of the sheet, x along the sheet
 * length, y along the sheet width. A part's `length` runs along x and its `width` along y unless it is rotated.
 *
 * Kerf and trim:
 *  - `margin` is trimmed from all four sides of the sheet and is never used.
 *  - `kerf` is the saw blade thickness. Every part needs `kerf` of free space to its right and below it.
 *    The engine packs parts that are `kerf` larger into a usable area that is `kerf` larger, so the last
 *    part against an edge does not waste a kerf. Placements are stored with the real part size.
 *
 * The three cutting methods a person chooses between:
 *  - by-length : strip cutting. The sheet is cut into strips that run along its length and lie one above the other;
 *                each strip is then cut across into parts. The first cuts run along the length.
 *  - by-width  : the same turned a quarter: strips run along the width and lie side by side. The first cuts run along the width.
 *  - optimal   : every layout a panel saw can cut (both strip directions and both guillotine rules, each with several
 *                part orders and strip choices) is built, and the one that needs the fewest sheets is kept. It is the best
 *                of everything tried, not a proof that no better layout exists; `stats.lowerBoundSheets` shows how far
 *                it is from the area limit.
 *
 * Other algorithms (all deterministic, no randomness):
 *  - maxrects-bssf / maxrects-baf : MaxRects with Best Short Side Fit or Best Area Fit (free-form layouts, for a CNC router;
 *    a panel saw may not be able to cut them).
 *  - guillotine-sas / guillotine-las : guillotine packing, every cut runs edge to edge, so a panel saw can make it.
 *  - auto : everything above, including the free-form layouts, and keeps the best result.
 *
 * "Best" means: fewest unplaced pieces, then fewest sheets, then the least-used last sheet (which leaves the largest
 * reusable remainder), then a layout a panel saw can cut, then the shortest total cut length.
 *
 * Every result also says how it is cut: see cuts.js for the number and length of cuts and the leftover rectangles.
 */

import { analyseSheet } from './cuts.js';

export const ALGORITHMS = Object.freeze(['optimal', 'by-length', 'by-width', 'auto', 'maxrects-bssf', 'maxrects-baf', 'guillotine-sas', 'guillotine-las']);
export const SORT_ORDERS = Object.freeze(['area', 'long-side', 'short-side', 'perimeter']);
/** The part orders strip cutting tries. `across` puts the parts that make the thickest strips first. */
export const STRIP_SORT_ORDERS = Object.freeze(['across', 'area', 'long-side', 'perimeter']);
/** The corner the first part goes in. The layout is the same pattern mirrored, so the numbers do not change. */
export const START_CORNERS = Object.freeze(['top-left', 'top-right', 'bottom-left', 'bottom-right']);
/** A leftover rectangle whose shorter side is at least this long (mm) is listed as reusable. */
export const DEFAULT_MIN_REMNANT_MM = 100;

export const MAX_PIECES = 5000;
export const MAX_QUANTITY = 10000;
export const MAX_DIMENSION_MM = 100000;

const EPS = 1e-6;

export class PackingError extends Error {
  constructor(message, code = 'PACKING_ERROR', details = []) {
    super(message);
    this.name = 'PackingError';
    this.code = code;
    this.details = details;
  }
}

const isPositive = (value) => typeof value === 'number' && Number.isFinite(value) && value > 0;

/**
 * Checks and normalises a packing request.
 * @returns {{valid: boolean, errors: {path: string, code: string}[], value: object|null}}
 */
export function validateInput(input) {
  const errors = [];
  const fail = (path, code) => errors.push({ path, code });

  if (input === null || typeof input !== 'object') {
    return { valid: false, errors: [{ path: '', code: 'NOT_AN_OBJECT' }], value: null };
  }

  const sheet = input.sheet ?? {};
  if (!isPositive(sheet.length) || sheet.length > MAX_DIMENSION_MM) fail('sheet.length', 'POSITIVE_NUMBER');
  if (!isPositive(sheet.width) || sheet.width > MAX_DIMENSION_MM) fail('sheet.width', 'POSITIVE_NUMBER');

  const kerf = input.kerf ?? 0;
  const margin = input.margin ?? 0;
  if (typeof kerf !== 'number' || !Number.isFinite(kerf) || kerf < 0 || kerf > 100) fail('kerf', 'NON_NEGATIVE_NUMBER');
  if (typeof margin !== 'number' || !Number.isFinite(margin) || margin < 0) fail('margin', 'NON_NEGATIVE_NUMBER');
  if (isPositive(sheet.length) && isPositive(sheet.width) && margin >= 0) {
    if (sheet.length - 2 * margin <= 0 || sheet.width - 2 * margin <= 0) fail('margin', 'MARGIN_TOO_LARGE');
  }

  const algorithm = input.algorithm ?? 'auto';
  if (!ALGORITHMS.includes(algorithm)) fail('algorithm', 'UNKNOWN_ALGORITHM');

  const maxSheets = input.maxSheets ?? null;
  if (maxSheets !== null && (!Number.isInteger(maxSheets) || maxSheets < 1)) fail('maxSheets', 'POSITIVE_INTEGER');

  const allowRotation = input.allowRotation ?? true;
  if (typeof allowRotation !== 'boolean') fail('allowRotation', 'BOOLEAN');

  const startCorner = input.startCorner ?? 'top-left';
  if (!START_CORNERS.includes(startCorner)) fail('startCorner', 'UNKNOWN_START_CORNER');

  const minRemnant = input.minRemnant ?? DEFAULT_MIN_REMNANT_MM;
  if (typeof minRemnant !== 'number' || !Number.isFinite(minRemnant) || minRemnant < 0) fail('minRemnant', 'NON_NEGATIVE_NUMBER');

  const parts = [];
  if (!Array.isArray(input.parts) || input.parts.length === 0) {
    fail('parts', 'NO_PARTS');
  } else {
    let pieces = 0;
    input.parts.forEach((part, index) => {
      const at = `parts[${index}]`;
      if (part === null || typeof part !== 'object') {
        fail(at, 'NOT_AN_OBJECT');
        return;
      }
      if (!isPositive(part.length) || part.length > MAX_DIMENSION_MM) fail(`${at}.length`, 'POSITIVE_NUMBER');
      if (!isPositive(part.width) || part.width > MAX_DIMENSION_MM) fail(`${at}.width`, 'POSITIVE_NUMBER');
      const quantity = part.quantity ?? 1;
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) fail(`${at}.quantity`, 'POSITIVE_INTEGER');
      else pieces += quantity;
      const rotate = part.rotate ?? true;
      if (typeof rotate !== 'boolean') fail(`${at}.rotate`, 'BOOLEAN');
      parts.push({
        id: typeof part.id === 'string' && part.id !== '' ? part.id : `P${index + 1}`,
        label: typeof part.label === 'string' && part.label.trim() !== '' ? part.label.trim() : `P${index + 1}`,
        length: part.length,
        width: part.width,
        quantity,
        rotate,
      });
    });
    if (pieces > MAX_PIECES) fail('parts', 'TOO_MANY_PIECES');
    const ids = new Set();
    for (const part of parts) {
      if (ids.has(part.id)) fail('parts', 'DUPLICATE_ID');
      ids.add(part.id);
    }
  }

  if (errors.length > 0) return { valid: false, errors, value: null };
  return {
    valid: true,
    errors: [],
    value: {
      sheet: { length: sheet.length, width: sheet.width },
      kerf,
      margin,
      algorithm,
      allowRotation,
      maxSheets,
      startCorner,
      minRemnant,
      parts,
    },
  };
}

/* ---------- free-rectangle bins ---------- */

const intersects = (a, b) => a.x < b.x + b.w - EPS && a.x + a.w > b.x + EPS && a.y < b.y + b.h - EPS && a.y + a.h > b.y + EPS;
const contains = (outer, inner) =>
  inner.x >= outer.x - EPS &&
  inner.y >= outer.y - EPS &&
  inner.x + inner.w <= outer.x + outer.w + EPS &&
  inner.y + inner.h <= outer.y + outer.h + EPS;

function orientations(item) {
  return item.canRotate && Math.abs(item.w2 - item.h2) > EPS
    ? [
        { rotated: false, w: item.w2, h: item.h2 },
        { rotated: true, w: item.h2, h: item.w2 },
      ]
    : [{ rotated: false, w: item.w2, h: item.h2 }];
}

class MaxRectsBin {
  constructor(width, height, heuristic) {
    this.free = [{ x: 0, y: 0, w: width, h: height }];
    this.heuristic = heuristic;
  }

  tryPlace(item) {
    let best = null;
    for (const free of this.free) {
      for (const orientation of orientations(item)) {
        if (orientation.w > free.w + EPS || orientation.h > free.h + EPS) continue;
        const leftoverW = free.w - orientation.w;
        const leftoverH = free.h - orientation.h;
        const shortSide = Math.min(leftoverW, leftoverH);
        const longSide = Math.max(leftoverW, leftoverH);
        const primary = this.heuristic === 'baf' ? free.w * free.h - orientation.w * orientation.h : shortSide;
        const secondary = this.heuristic === 'baf' ? shortSide : longSide;
        if (
          best === null ||
          primary < best.primary - EPS ||
          (Math.abs(primary - best.primary) <= EPS && secondary < best.secondary - EPS)
        ) {
          best = { free, orientation, primary, secondary };
        }
      }
    }
    if (best === null) return null;
    const rect = { x: best.free.x, y: best.free.y, w: best.orientation.w, h: best.orientation.h };
    this.#split(rect);
    return { x: rect.x, y: rect.y, rotated: best.orientation.rotated };
  }

  #split(used) {
    const next = [];
    for (const free of this.free) {
      if (!intersects(free, used)) {
        next.push(free);
        continue;
      }
      if (used.x < free.x + free.w - EPS && used.x + used.w > free.x + EPS) {
        if (used.y > free.y + EPS && used.y < free.y + free.h - EPS) {
          next.push({ x: free.x, y: free.y, w: free.w, h: used.y - free.y });
        }
        if (used.y + used.h < free.y + free.h - EPS) {
          next.push({ x: free.x, y: used.y + used.h, w: free.w, h: free.y + free.h - (used.y + used.h) });
        }
      }
      if (used.y < free.y + free.h - EPS && used.y + used.h > free.y + EPS) {
        if (used.x > free.x + EPS && used.x < free.x + free.w - EPS) {
          next.push({ x: free.x, y: free.y, w: used.x - free.x, h: free.h });
        }
        if (used.x + used.w < free.x + free.w - EPS) {
          next.push({ x: used.x + used.w, y: free.y, w: free.x + free.w - (used.x + used.w), h: free.h });
        }
      }
    }
    this.free = prune(next);
  }
}

function prune(rects) {
  const kept = [];
  for (let i = 0; i < rects.length; i += 1) {
    let redundant = false;
    for (let j = 0; j < rects.length && !redundant; j += 1) {
      if (i === j) continue;
      if (contains(rects[j], rects[i]) && (!contains(rects[i], rects[j]) || j < i)) redundant = true;
    }
    if (!redundant) kept.push(rects[i]);
  }
  return kept;
}

class GuillotineBin {
  constructor(width, height, rule) {
    this.free = [{ x: 0, y: 0, w: width, h: height }];
    this.rule = rule; // 'sas' = split along the shorter leftover axis, 'las' = longer
  }

  tryPlace(item) {
    let best = null;
    this.free.forEach((free, index) => {
      for (const orientation of orientations(item)) {
        if (orientation.w > free.w + EPS || orientation.h > free.h + EPS) continue;
        const leftoverW = free.w - orientation.w;
        const leftoverH = free.h - orientation.h;
        const primary = Math.min(leftoverW, leftoverH);
        const secondary = Math.max(leftoverW, leftoverH);
        if (
          best === null ||
          primary < best.primary - EPS ||
          (Math.abs(primary - best.primary) <= EPS && secondary < best.secondary - EPS)
        ) {
          best = { index, free, orientation, primary, secondary };
        }
      }
    });
    if (best === null) return null;

    const { free, orientation } = best;
    const leftoverW = free.w - orientation.w;
    const leftoverH = free.h - orientation.h;
    const splitHorizontally = this.rule === 'sas' ? leftoverW < leftoverH : leftoverW >= leftoverH;
    const pieces = splitHorizontally
      ? [
          { x: free.x, y: free.y + orientation.h, w: free.w, h: leftoverH },
          { x: free.x + orientation.w, y: free.y, w: leftoverW, h: orientation.h },
        ]
      : [
          { x: free.x + orientation.w, y: free.y, w: leftoverW, h: free.h },
          { x: free.x, y: free.y + orientation.h, w: orientation.w, h: leftoverH },
        ];
    this.free.splice(best.index, 1);
    for (const piece of pieces) {
      if (piece.w > EPS && piece.h > EPS) this.free.push(piece);
    }
    return { x: free.x, y: free.y, rotated: orientation.rotated };
  }
}

/* ---------- strip cutting ---------- */

/** The direction the first cuts run in, for the two strip methods. */
const STRIP_DIRECTION = Object.freeze({ 'by-length': 'length', 'by-width': 'width' });

/**
 * One sheet cut in strips.
 *  - by-length: strips run along the sheet length and lie one above the other, so the first cuts run along the length.
 *  - by-width: strips run along the sheet width and lie side by side, so the first cuts run along the width.
 * A strip is as thick as the first part put into it. A later part may share the strip when it is not thicker, which is why
 * parts of the same width end up together with no waste beside them. Every part is then cut out of its strip by cuts that
 * run edge to edge, so the layout can be made on a panel saw.
 *
 * Two choices change the result, and the packer tries both of each and keeps the best layout:
 *  - fit 'first' puts a part into the first strip that has room, 'best' into the strip where it wastes the least beside it;
 *  - turn 'short' lays a turnable part with its shorter side across the strip (thin strips), 'long' with its longer side.
 */
class StripBin {
  constructor(width, height, direction, variant) {
    this.lengthwise = direction === 'length'; // strips run along x
    this.alongSize = this.lengthwise ? width : height;
    this.acrossSize = this.lengthwise ? height : width;
    this.variant = variant;
    this.strips = []; // { offset, across, used }
    this.usedAcross = 0;
    this.openAlong = 0; // the most room left along any strip, to turn parts away quickly once the sheet is full
  }

  tryPlace(item) {
    const options = orientations(item).map((o) => ({ rotated: o.rotated, along: this.lengthwise ? o.w : o.h, across: this.lengthwise ? o.h : o.w }));
    const freeAcross = this.acrossSize - this.usedAcross;
    const canOpenStrip = options.some((o) => o.across <= freeAcross + EPS && o.along <= this.alongSize + EPS);
    if (!canOpenStrip && !options.some((o) => o.along <= this.openAlong + EPS)) return null;

    let best = null;
    this.strips.forEach((strip, index) => {
      for (const o of options) {
        if (o.across > strip.across + EPS || o.along > this.alongSize - strip.used + EPS) continue;
        const wasteBeside = strip.across - o.across;
        const roomLeft = this.alongSize - strip.used - o.along;
        const rank = this.variant.fit === 'first' ? [index, wasteBeside, roomLeft] : [wasteBeside, roomLeft, index];
        if (best === null || lexicographicallyLess(rank, best.rank)) best = { strip, o, rank };
      }
    });
    if (best !== null) return this.#put(best.strip, best.o);

    const candidates = options.filter((o) => o.across <= freeAcross + EPS && o.along <= this.alongSize + EPS);
    if (candidates.length === 0) return null;
    candidates.sort((a, b) => (this.variant.turn === 'long' ? b.across - a.across : a.across - b.across) || b.along - a.along);
    const o = candidates[0];
    const strip = { offset: this.usedAcross, across: o.across, used: 0 };
    this.strips.push(strip);
    this.usedAcross += o.across;
    return this.#put(strip, o);
  }

  #put(strip, o) {
    const at = strip.used;
    strip.used += o.along;
    this.openAlong = this.strips.reduce((most, entry) => Math.max(most, this.alongSize - entry.used), 0);
    return this.lengthwise ? { x: at, y: strip.offset, rotated: o.rotated } : { x: strip.offset, y: at, rotated: o.rotated };
  }
}

function lexicographicallyLess(a, b) {
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] < b[i] - EPS) return true;
    if (a[i] > b[i] + EPS) return false;
  }
  return false;
}

/* ---------- the packer ---------- */

const SORTERS = {
  area: (a, b) => b.w2 * b.h2 - a.w2 * a.h2,
  'long-side': (a, b) => Math.max(b.w2, b.h2) - Math.max(a.w2, a.h2),
  'short-side': (a, b) => Math.min(b.w2, b.h2) - Math.min(a.w2, a.h2),
  perimeter: (a, b) => b.w2 + b.h2 - (a.w2 + a.h2),
};

/** Thickest strip first. A part that cannot be turned has one fixed thickness; a turnable one has its short or its long side. */
function stripSorter(direction, turn) {
  const lengthwise = direction === 'length';
  const dimensions = (item) => {
    if (!item.canRotate || Math.abs(item.w2 - item.h2) <= EPS) return lengthwise ? { across: item.h2, along: item.w2 } : { across: item.w2, along: item.h2 };
    const short = Math.min(item.w2, item.h2);
    const long = Math.max(item.w2, item.h2);
    return turn === 'long' ? { across: long, along: short } : { across: short, along: long };
  };
  return (a, b) => {
    const first = dimensions(a);
    const second = dimensions(b);
    return second.across - first.across || second.along - first.along;
  };
}

const BIN_FACTORIES = {
  'maxrects-bssf': (w, h) => new MaxRectsBin(w, h, 'bssf'),
  'maxrects-baf': (w, h) => new MaxRectsBin(w, h, 'baf'),
  'guillotine-sas': (w, h) => new GuillotineBin(w, h, 'sas'),
  'guillotine-las': (w, h) => new GuillotineBin(w, h, 'las'),
  'by-length': (w, h, variant) => new StripBin(w, h, 'length', variant),
  'by-width': (w, h, variant) => new StripBin(w, h, 'width', variant),
};

/**
 * Which concrete algorithms a request runs. `optimal` is every layout a panel saw can cut; `auto` adds the free-form ones.
 * The order matters only for ties: the first layout found wins, so the free-form ones come first in `auto` as they always did.
 */
const ALGORITHM_GROUPS = {
  optimal: ['guillotine-sas', 'guillotine-las', 'by-length', 'by-width'],
  auto: ['maxrects-bssf', 'maxrects-baf', 'guillotine-sas', 'guillotine-las', 'by-length', 'by-width'],
};

/**
 * Every way one algorithm is run. A single free-form or guillotine algorithm picked on its own runs once, in area order,
 * as it always has. The strip methods and the groups try every part order, and a strip method also tries every choice
 * of strip, because "cut by length" should mean the best strip layout, not the first one found.
 */
function configurationsFor(algorithm, items, thorough) {
  if (STRIP_DIRECTION[algorithm]) {
    const canTurn = items.some((item) => item.canRotate && Math.abs(item.w2 - item.h2) > EPS);
    const configurations = [];
    for (const sortOrder of STRIP_SORT_ORDERS) {
      for (const turn of canTurn ? ['short', 'long'] : ['short']) {
        for (const fit of ['first', 'best']) configurations.push({ algorithm, sortOrder, variant: { turn, fit } });
      }
    }
    return configurations;
  }
  return (thorough ? SORT_ORDERS : ['area']).map((sortOrder) => ({ algorithm, sortOrder, variant: null }));
}

function expandItems(request) {
  const items = [];
  request.parts.forEach((part, partIndex) => {
    for (let instance = 1; instance <= part.quantity; instance += 1) {
      items.push({
        order: items.length,
        partIndex,
        part,
        instance,
        canRotate: request.allowRotation && part.rotate,
        w2: part.length + request.kerf,
        h2: part.width + request.kerf,
      });
    }
  });
  return items;
}

function runConfiguration(request, items, configuration, binWidth, binHeight) {
  const { algorithm, sortOrder, variant } = configuration;
  const comparator = STRIP_DIRECTION[algorithm] && sortOrder === 'across' ? stripSorter(STRIP_DIRECTION[algorithm], variant.turn) : SORTERS[sortOrder];
  const sorted = [...items].sort((a, b) => comparator(a, b) || a.order - b.order);
  const bins = [];
  const placed = [];
  const unplaced = [];

  for (const item of sorted) {
    let position = null;
    let sheetIndex = -1;
    for (let i = 0; i < bins.length && position === null; i += 1) {
      position = bins[i].tryPlace(item);
      if (position) sheetIndex = i;
    }
    if (position === null) {
      if (request.maxSheets !== null && bins.length >= request.maxSheets) {
        unplaced.push({ item, reason: 'NO_SHEETS_LEFT' });
        continue;
      }
      const bin = BIN_FACTORIES[algorithm](binWidth, binHeight, variant);
      position = bin.tryPlace(item);
      if (position === null) {
        // Cannot happen after the fit check; kept as a guard so a bug cannot silently drop a part.
        unplaced.push({ item, reason: 'NO_FIT' });
        continue;
      }
      bins.push(bin);
      sheetIndex = bins.length - 1;
    }
    placed.push({ item, sheetIndex, position });
  }
  return { algorithm, sortOrder, variant, sheetCount: bins.length, placed, unplaced };
}

/** The sheets with their parts at their final places: inside the trimmed edge, mirrored when the first part starts in another corner. */
function layoutSheets(request, run) {
  const { sheet, margin, startCorner } = request;
  const sheetArea = sheet.length * sheet.width;
  const sheets = Array.from({ length: run.sheetCount }, (_, index) => ({
    index: index + 1,
    length: sheet.length,
    width: sheet.width,
    placements: [],
    usedArea: 0,
    utilization: 0,
  }));
  const mirrorX = startCorner.endsWith('right');
  const mirrorY = startCorner.startsWith('bottom');

  const placements = run.placed.map(({ item, sheetIndex, position }) => {
    const { part } = item;
    const w = position.rotated ? part.width : part.length;
    const h = position.rotated ? part.length : part.width;
    let x = margin + position.x;
    let y = margin + position.y;
    if (mirrorX) x = sheet.length - x - w;
    if (mirrorY) y = sheet.width - y - h;
    return { sheetIndex, order: item.order, placement: { partId: part.id, label: part.label, instance: item.instance, x, y, w, h, rotated: position.rotated } };
  });
  placements.sort((a, b) => a.sheetIndex - b.sheetIndex || a.placement.y - b.placement.y || a.placement.x - b.placement.x || a.order - b.order);
  for (const { sheetIndex, placement } of placements) {
    sheets[sheetIndex].placements.push(placement);
    sheets[sheetIndex].usedArea += placement.w * placement.h;
  }
  for (const entry of sheets) entry.utilization = entry.usedArea / sheetArea;
  return sheets;
}

/** Which way the first cuts run when the method fixes it; otherwise the way with the shorter total cut is used. */
const firstCutOf = (algorithm) => STRIP_DIRECTION[algorithm] ?? 'auto';

function analyseSheets(request, algorithm, sheets) {
  return sheets.map((entry) =>
    analyseSheet(entry.placements, {
      length: request.sheet.length,
      width: request.sheet.width,
      margin: request.margin,
      kerf: request.kerf,
      minRemnant: request.minRemnant,
      first: firstCutOf(algorithm),
    }),
  );
}

const sheetWithCuts = (entry, analysis) => ({
  ...entry,
  cuts: { edgeToEdge: analysis.edgeToEdge, count: analysis.count, length: analysis.length, first: analysis.first },
  remnants: analysis.remnants,
});

/** Totals over all sheets. Without a cut list (a free-form layout) the cut and leftover figures are null, never guessed. */
function cutStats(request, sheets) {
  const edgeToEdge = sheets.every((entry) => entry.cuts.edgeToEdge);
  if (!edgeToEdge) return { edgeToEdge: false, cutCount: null, cutLength: null, remnantCount: null, remnantArea: null, scrapArea: null };
  let cutCount = 0;
  let cutLength = 0;
  let remnantCount = 0;
  let remnantArea = 0;
  let placedArea = 0;
  for (const entry of sheets) {
    cutCount += entry.cuts.count;
    cutLength += entry.cuts.length;
    placedArea += entry.usedArea;
    for (const remnant of entry.remnants) {
      if (!remnant.reusable) continue;
      remnantCount += 1;
      remnantArea += remnant.area;
    }
  }
  const totalSheetArea = sheets.length * request.sheet.length * request.sheet.width;
  return {
    edgeToEdge: true,
    cutCount,
    cutLength: Math.round(cutLength * 1e6) / 1e6,
    remnantCount,
    remnantArea,
    scrapArea: Math.max(0, totalSheetArea - placedArea - remnantArea),
  };
}

/** The layout of a run with its cut analysis, worked out once. */
function layoutOf(request, run) {
  if (!run.layout) {
    const sheets = layoutSheets(request, run);
    const analyses = analyseSheets(request, run.algorithm, sheets);
    run.layout = sheets.map((entry, index) => sheetWithCuts(entry, analyses[index]));
  }
  return run.layout;
}

function buildResult(request, run, configurationsTried) {
  const { sheet, margin } = request;
  const sheets = layoutOf(request, run);

  const unplaced = run.unplaced
    .map(({ item, reason }) => ({
      partId: item.part.id,
      label: item.part.label,
      instance: item.instance,
      length: item.part.length,
      width: item.part.width,
      reason,
    }))
    .sort((a, b) => (a.partId < b.partId ? -1 : a.partId > b.partId ? 1 : a.instance - b.instance));

  const placedArea = sheets.reduce((sum, entry) => sum + entry.usedArea, 0);
  const requestedArea = request.parts.reduce((sum, part) => sum + part.length * part.width * part.quantity, 0);
  const usableArea = (sheet.length - 2 * margin) * (sheet.width - 2 * margin);
  const totalSheetArea = sheets.length * sheet.length * sheet.width;
  return {
    algorithm: run.algorithm,
    requestedAlgorithm: request.algorithm,
    sortOrder: run.sortOrder,
    variant: run.variant,
    configurationsTried,
    sheets,
    unplaced,
    stats: {
      sheetCount: sheets.length,
      pieceCount: run.placed.length + run.unplaced.length,
      placedCount: run.placed.length,
      unplacedCount: run.unplaced.length,
      placedArea,
      requestedArea,
      totalSheetArea,
      // Everything the parts do not cover, leftover pieces included. `remnantArea` and `scrapArea` split it.
      wasteArea: totalSheetArea - placedArea,
      utilization: totalSheetArea > 0 ? placedArea / totalSheetArea : 0,
      // Even a perfect packing cannot use fewer sheets than this (ignores kerf and shape).
      lowerBoundSheets: Math.ceil(requestedArea / usableArea - 1e-9),
      ...cutStats(request, sheets),
    },
  };
}

/** Cut analysis for a result that was saved before cuts were worked out. The parts stay exactly where they are. */
export function withCutAnalysis(input, result) {
  const checked = validateInput(input);
  if (!checked.valid) throw new PackingError('The packing request is invalid.', 'INVALID_INPUT', checked.errors);
  const request = checked.value;
  const analyses = analyseSheets(request, result.algorithm, result.sheets);
  const sheets = result.sheets.map((entry, index) => sheetWithCuts(entry, analyses[index]));
  return { ...result, sheets, stats: { ...result.stats, ...cutStats(request, sheets) } };
}

/** Whether a panel saw can cut the layout, and how long its cuts are: the last tie-breakers between layouts that use equal sheets. */
function cutMetric(request, run) {
  const sheets = layoutOf(request, run);
  const cuttable = sheets.every((entry) => entry.cuts.edgeToEdge);
  return { cuttable, length: cuttable ? sheets.reduce((sum, entry) => sum + entry.cuts.length, 0) : Infinity };
}

/**
 * Orders two layouts, best first: fewer unplaced pieces, then fewer sheets, then a less-used last sheet (which leaves the
 * bigger leftover), then a layout a panel saw can cut, then the shorter total cut. `cut()` gives `{cuttable, length}` and
 * is only called when everything before it ties, because working out the cuts is the costly part.
 * @returns a negative number when `a` is the better layout, a positive one when `b` is, 0 for a tie
 */
export function compareLayouts(a, b) {
  if (a.unplaced !== b.unplaced) return a.unplaced - b.unplaced;
  if (a.sheets !== b.sheets) return a.sheets - b.sheets;
  if (Math.abs(a.lastUsed - b.lastUsed) > EPS) return a.lastUsed - b.lastUsed;
  const first = a.cut();
  const second = b.cut();
  if (first.cuttable !== second.cuttable) return first.cuttable ? -1 : 1;
  if (!first.cuttable) return 0;
  return Math.abs(first.length - second.length) > EPS ? first.length - second.length : 0;
}

function summaryOf(request, run) {
  let lastUsed = 0;
  for (const { item, sheetIndex } of run.placed) {
    if (sheetIndex === run.sheetCount - 1) lastUsed += item.part.length * item.part.width;
  }
  return { unplaced: run.unplaced.length, sheets: run.sheetCount, lastUsed, cut: () => cutMetric(request, run) };
}

/**
 * Computes a cutting layout.
 * @throws {PackingError} with code INVALID_INPUT and a `details` list when the request is invalid.
 */
export function packSheets(input) {
  const checked = validateInput(input);
  if (!checked.valid) {
    throw new PackingError('The packing request is invalid.', 'INVALID_INPUT', checked.errors);
  }
  const request = checked.value;
  const binWidth = request.sheet.length - 2 * request.margin + request.kerf;
  const binHeight = request.sheet.width - 2 * request.margin + request.kerf;

  const all = expandItems(request);
  const items = [];
  const rejected = [];
  for (const item of all) {
    const fitsUnrotated = item.w2 <= binWidth + EPS && item.h2 <= binHeight + EPS;
    const fitsRotated = item.canRotate && item.h2 <= binWidth + EPS && item.w2 <= binHeight + EPS;
    if (fitsUnrotated || fitsRotated) {
      items.push(item);
    } else {
      const fitsIfRotated = item.h2 <= binWidth + EPS && item.w2 <= binHeight + EPS;
      rejected.push({ item, reason: fitsIfRotated ? 'NEEDS_ROTATION' : 'TOO_LARGE' });
    }
  }

  const group = ALGORITHM_GROUPS[request.algorithm];
  const algorithms = group ?? [request.algorithm];

  let best = null;
  let tried = 0;
  for (const algorithm of algorithms) {
    for (const configuration of configurationsFor(algorithm, items, group !== undefined)) {
      const run = runConfiguration(request, items, configuration, binWidth, binHeight);
      run.unplaced.push(...rejected);
      tried += 1;
      if (best === null || compareLayouts(summaryOf(request, run), summaryOf(request, best)) < 0) best = run;
    }
  }
  return buildResult(request, best, tried);
}

/**
 * The checks on the leftover rectangles of one sheet: each inside the usable area, none on a part or on another leftover,
 * the area equal to width times height, and "reusable" meaning exactly that the smaller side reaches the limit. The leftovers
 * are drawn and counted as new material, so a wrong one must never reach the page.
 */
function checkRemnants(entry, request, problems) {
  const { sheet, margin, minRemnant } = request;
  const overlap = (a, b) => a.x < b.x + b.w - EPS && b.x < a.x + a.w - EPS && a.y < b.y + b.h - EPS && b.y < a.y + a.h - EPS;
  entry.remnants.forEach((remnant, index) => {
    const where = { sheet: entry.index, remnant: index };
    if (remnant.x < margin - EPS || remnant.y < margin - EPS || remnant.x + remnant.w > sheet.length - margin + EPS || remnant.y + remnant.h > sheet.width - margin + EPS) {
      problems.push({ code: 'REMNANT_OUT_OF_BOUNDS', ...where });
    }
    if (entry.placements.some((placement) => overlap(remnant, placement))) problems.push({ code: 'REMNANT_ON_PART', ...where });
    for (let other = index + 1; other < entry.remnants.length; other += 1) {
      if (overlap(remnant, entry.remnants[other])) problems.push({ code: 'REMNANT_OVERLAP', ...where, other });
    }
    if (Math.abs(remnant.area - remnant.w * remnant.h) > 1e-6 * Math.max(1, remnant.area)) problems.push({ code: 'REMNANT_AREA', ...where });
    if (remnant.reusable !== Math.min(remnant.w, remnant.h) >= minRemnant - EPS) problems.push({ code: 'REMNANT_FLAG', ...where });
  });
}

/**
 * Independent check of a result against its request. Returns a list of problems; an empty list means the
 * layout is valid: every piece is accounted for, inside the usable area, and separated by at least the kerf.
 * When the result carries its cut analysis, the leftovers and the totals built from them are checked too.
 */
export function validateLayout(input, result) {
  const checked = validateInput(input);
  if (!checked.valid) return [{ code: 'INVALID_INPUT' }];
  const request = checked.value;
  const problems = [];
  const { sheet, margin, kerf } = request;

  const expected = new Map(request.parts.map((part) => [part.id, part.quantity]));
  const seen = new Map();
  const seenInstances = new Set();
  const countPiece = (partId, instance, where) => {
    const key = `${partId}#${instance}`;
    if (seenInstances.has(key)) problems.push({ code: 'DUPLICATE_PIECE', partId, instance, where });
    seenInstances.add(key);
    seen.set(partId, (seen.get(partId) ?? 0) + 1);
  };

  for (const entry of result.sheets) {
    const rects = entry.placements;
    for (const placement of rects) {
      countPiece(placement.partId, placement.instance, `sheet ${entry.index}`);
      const part = request.parts.find((candidate) => candidate.id === placement.partId);
      if (!part) {
        problems.push({ code: 'UNKNOWN_PART', partId: placement.partId });
        continue;
      }
      const expectedW = placement.rotated ? part.width : part.length;
      const expectedH = placement.rotated ? part.length : part.width;
      if (Math.abs(placement.w - expectedW) > EPS || Math.abs(placement.h - expectedH) > EPS) {
        problems.push({ code: 'WRONG_SIZE', partId: placement.partId, instance: placement.instance });
      }
      if (placement.rotated && !(request.allowRotation && part.rotate)) {
        problems.push({ code: 'ROTATION_NOT_ALLOWED', partId: placement.partId, instance: placement.instance });
      }
      if (
        placement.x < margin - EPS ||
        placement.y < margin - EPS ||
        placement.x + placement.w > sheet.length - margin + EPS ||
        placement.y + placement.h > sheet.width - margin + EPS
      ) {
        problems.push({ code: 'OUT_OF_BOUNDS', partId: placement.partId, instance: placement.instance, sheet: entry.index });
      }
    }
    for (let i = 0; i < rects.length; i += 1) {
      for (let j = i + 1; j < rects.length; j += 1) {
        const a = rects[i];
        const b = rects[j];
        const separated =
          a.x + a.w + kerf <= b.x + EPS ||
          b.x + b.w + kerf <= a.x + EPS ||
          a.y + a.h + kerf <= b.y + EPS ||
          b.y + b.h + kerf <= a.y + EPS;
        if (!separated) problems.push({ code: 'OVERLAP_OR_KERF', sheet: entry.index, a: `${a.partId}#${a.instance}`, b: `${b.partId}#${b.instance}` });
      }
    }
  }
  for (const piece of result.unplaced) countPiece(piece.partId, piece.instance, 'unplaced');

  for (const [partId, quantity] of expected) {
    if ((seen.get(partId) ?? 0) !== quantity) {
      problems.push({ code: 'QUANTITY_MISMATCH', partId, expected: quantity, actual: seen.get(partId) ?? 0 });
    }
  }
  if (result.sheets.length > 0 && result.sheets.some((entry) => entry.placements.length === 0)) {
    problems.push({ code: 'EMPTY_SHEET' });
  }
  if (request.maxSheets !== null && result.sheets.length > request.maxSheets) {
    problems.push({ code: 'TOO_MANY_SHEETS' });
  }

  for (const entry of result.sheets) {
    if (Array.isArray(entry.remnants)) checkRemnants(entry, request, problems);
  }
  if (result.stats?.edgeToEdge === true) {
    const complete = result.sheets.every((entry) => entry.cuts?.edgeToEdge === true && Array.isArray(entry.remnants));
    if (!complete) {
      problems.push({ code: 'CUTS_MISSING' });
    } else {
      const reusable = result.sheets.flatMap((entry) => entry.remnants.filter((remnant) => remnant.reusable));
      const remnantArea = reusable.reduce((sum, remnant) => sum + remnant.area, 0);
      const cutLength = result.sheets.reduce((sum, entry) => sum + entry.cuts.length, 0);
      const cutCount = result.sheets.reduce((sum, entry) => sum + entry.cuts.count, 0);
      const placedArea = result.sheets.reduce((sum, entry) => sum + entry.usedArea, 0);
      const totalSheetArea = result.sheets.length * sheet.length * sheet.width;
      const { stats } = result;
      const differs = (a, b) => !(Math.abs(a - b) <= 1e-3);
      if (
        differs(stats.remnantArea, remnantArea) ||
        stats.remnantCount !== reusable.length ||
        differs(stats.cutLength, cutLength) ||
        stats.cutCount !== cutCount ||
        differs(stats.scrapArea, Math.max(0, totalSheetArea - placedArea - remnantArea))
      ) {
        problems.push({ code: 'STATS_MISMATCH' });
      }
    }
  }
  return problems;
}
