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
 * Algorithms (all deterministic, no randomness):
 *  - maxrects-bssf / maxrects-baf : MaxRects with Best Short Side Fit or Best Area Fit (free-form layouts).
 *  - guillotine-sas / guillotine-las : guillotine packing, every cut runs edge to edge, so a panel saw can make it.
 *  - auto : runs every algorithm with every sort order and keeps the best result.
 *
 * "Best" means: fewest unplaced pieces, then fewest sheets, then the least-used last sheet
 * (which leaves the largest reusable remainder).
 */

export const ALGORITHMS = Object.freeze(['auto', 'maxrects-bssf', 'maxrects-baf', 'guillotine-sas', 'guillotine-las']);
export const SORT_ORDERS = Object.freeze(['area', 'long-side', 'short-side', 'perimeter']);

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

/* ---------- the packer ---------- */

const SORTERS = {
  area: (a, b) => b.w2 * b.h2 - a.w2 * a.h2,
  'long-side': (a, b) => Math.max(b.w2, b.h2) - Math.max(a.w2, a.h2),
  'short-side': (a, b) => Math.min(b.w2, b.h2) - Math.min(a.w2, a.h2),
  perimeter: (a, b) => b.w2 + b.h2 - (a.w2 + a.h2),
};

const BIN_FACTORIES = {
  'maxrects-bssf': (w, h) => new MaxRectsBin(w, h, 'bssf'),
  'maxrects-baf': (w, h) => new MaxRectsBin(w, h, 'baf'),
  'guillotine-sas': (w, h) => new GuillotineBin(w, h, 'sas'),
  'guillotine-las': (w, h) => new GuillotineBin(w, h, 'las'),
};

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

function runConfiguration(request, items, algorithm, sortOrder, binWidth, binHeight) {
  const sorted = [...items].sort((a, b) => SORTERS[sortOrder](a, b) || a.order - b.order);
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
      const bin = BIN_FACTORIES[algorithm](binWidth, binHeight);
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
  return { algorithm, sortOrder, sheetCount: bins.length, placed, unplaced };
}

function buildResult(request, run, configurationsTried) {
  const { sheet, margin } = request;
  const sheetArea = sheet.length * sheet.width;
  const sheets = Array.from({ length: run.sheetCount }, (_, index) => ({
    index: index + 1,
    length: sheet.length,
    width: sheet.width,
    placements: [],
    usedArea: 0,
    utilization: 0,
  }));

  const ordered = [...run.placed].sort(
    (a, b) =>
      a.sheetIndex - b.sheetIndex ||
      a.position.y - b.position.y ||
      a.position.x - b.position.x ||
      a.item.order - b.item.order,
  );
  for (const { item, sheetIndex, position } of ordered) {
    const { part } = item;
    const w = position.rotated ? part.width : part.length;
    const h = position.rotated ? part.length : part.width;
    sheets[sheetIndex].placements.push({
      partId: part.id,
      label: part.label,
      instance: item.instance,
      x: margin + position.x,
      y: margin + position.y,
      w,
      h,
      rotated: position.rotated,
    });
    sheets[sheetIndex].usedArea += w * h;
  }
  for (const entry of sheets) entry.utilization = entry.usedArea / sheetArea;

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
  const totalSheetArea = sheets.length * sheetArea;
  return {
    algorithm: run.algorithm,
    sortOrder: run.sortOrder,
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
      wasteArea: totalSheetArea - placedArea,
      utilization: totalSheetArea > 0 ? placedArea / totalSheetArea : 0,
      // Even a perfect packing cannot use fewer sheets than this (ignores kerf and shape).
      lowerBoundSheets: Math.ceil(requestedArea / usableArea - 1e-9),
    },
  };
}

function compareRuns(a, b) {
  if (a.unplaced.length !== b.unplaced.length) return a.unplaced.length - b.unplaced.length;
  if (a.sheetCount !== b.sheetCount) return a.sheetCount - b.sheetCount;
  const lastUsed = (run) => {
    if (run.sheetCount === 0) return 0;
    let area = 0;
    for (const { item, sheetIndex } of run.placed) {
      if (sheetIndex === run.sheetCount - 1) area += item.part.length * item.part.width;
    }
    return area;
  };
  return lastUsed(a) - lastUsed(b);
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

  const algorithms = request.algorithm === 'auto' ? Object.keys(BIN_FACTORIES) : [request.algorithm];
  const sortOrders = request.algorithm === 'auto' ? SORT_ORDERS : ['area'];

  let best = null;
  let tried = 0;
  for (const algorithm of algorithms) {
    for (const sortOrder of sortOrders) {
      const run = runConfiguration(request, items, algorithm, sortOrder, binWidth, binHeight);
      run.unplaced.push(...rejected);
      tried += 1;
      if (best === null || compareRuns(run, best) < 0) best = run;
    }
  }
  return buildResult(request, best, tried);
}

/**
 * Independent check of a result against its request. Returns a list of problems; an empty list means the
 * layout is valid: every piece is accounted for, inside the usable area, and separated by at least the kerf.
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
  return problems;
}
