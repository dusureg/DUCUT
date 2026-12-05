import { roundTo } from '../utils/number.js';
import { toCsv } from '../utils/csv.js';
import { EDGE_SIDES, quantityOf } from './parts.js';

/**
 * Edge-banding calculator. Pure: takes part records and the edge-band products (records of the materials
 * store with category "edge-banding") and returns lengths, waste allowance and cost.
 *
 * - Each part has four independent edges. North and south are as long as the part's length, east and west as long
 *   as its width. Allowances are not included: the band is applied to the finished size.
 * - Waste allowance is a percentage added to the net length. Each product may carry its own `wastePercent`;
 *   products without one use `defaultWastePercent`.
 * - Cost is required length (net plus waste) times the unit price. The unit price is per metre, so a product
 *   whose unit is not a metre gets no cost. A product without a price gets no cost either, and the total is
 *   then marked incomplete. Currencies are never added together.
 */
export const DEFAULT_WASTE_PERCENT = 10;
export const METRE_UNITS = Object.freeze(['m', 'mt', 'mtr', 'metre', 'meter', 'metres', 'meters', 'متر']);

const toMetres = (mm) => mm / 1000;
const isMetreUnit = (unit) => METRE_UNITS.includes(String(unit ?? '').trim().toLocaleLowerCase());

function groupBy(products, keyOf) {
  const groups = new Map();
  for (const product of products) {
    const key = keyOf(product);
    const norm = key === null ? null : typeof key === 'string' ? key.trim().toLocaleLowerCase() : key;
    if (!groups.has(norm)) groups.set(norm, { key, netMm: 0, requiredMm: 0 });
    const group = groups.get(norm);
    group.netMm += product.netMm;
    group.requiredMm += product.requiredMm;
  }
  return [...groups.values()];
}

const finishGroup = (group) => ({ key: group.key, netM: roundTo(toMetres(group.netMm), 4), requiredM: roundTo(toMetres(group.requiredMm), 4) });

const byKey = (a, b) => {
  if (a.key === null) return 1;
  if (b.key === null) return -1;
  return typeof a.key === 'number' ? a.key - b.key : String(a.key).localeCompare(String(b.key), 'en');
};

/**
 * @param {object[]} parts   part records
 * @param {Map<string, object>|((id: string) => object|undefined)} bands  edge-band products by id
 * @param {{ defaultWastePercent?: number }} [options]
 */
export function analyzeEdgeBanding(parts, bands, { defaultWastePercent = DEFAULT_WASTE_PERCENT } = {}) {
  const find = typeof bands === 'function' ? bands : (id) => bands.get(id);
  const used = new Map(); // bandId -> { netMm }
  const perPart = [];
  const missing = new Set();
  const notBands = new Set();
  let bandedEdges = 0;
  let bandedPieces = 0;

  for (const part of parts) {
    const quantity = quantityOf(part);
    const edges = {};
    let partMm = 0;
    let any = false;
    for (const side of EDGE_SIDES) {
      const bandId = part[side.key];
      if (!bandId) {
        edges[side.key] = null;
        continue;
      }
      any = true;
      const lengthMm = part[side.dimension];
      edges[side.key] = { bandId, lengthMm };
      bandedEdges += quantity;
      partMm += lengthMm * quantity;
      const record = find(bandId);
      if (!record) missing.add(bandId);
      else if (record.category !== 'edge-banding') notBands.add(bandId);
      if (!used.has(bandId)) used.set(bandId, { netMm: 0 });
      used.get(bandId).netMm += lengthMm * quantity;
    }
    if (any) bandedPieces += quantity;
    perPart.push({ partId: part.id, name: part.name, quantity, edges, netM: roundTo(toMetres(partMm), 4) });
  }

  const warnings = [];
  const products = [...used.entries()].map(([id, { netMm }]) => {
    const record = find(id) ?? null;
    const wastePercent = record?.wastePercent ?? defaultWastePercent;
    const requiredMm = netMm * (1 + wastePercent / 100);
    const unitOk = record ? isMetreUnit(record.unit) : false;
    const priced = record && typeof record.unitPrice === 'number';
    let cost = null;
    if (record && !priced) warnings.push({ code: 'NO_PRICE', bandId: id });
    else if (record && !unitOk) warnings.push({ code: 'UNIT_NOT_METRE', bandId: id, unit: record.unit });
    else if (record) cost = toMetres(requiredMm) * record.unitPrice;
    return {
      id,
      found: record !== null,
      name: record?.name ?? null,
      productCode: record?.productCode ?? null,
      bandMaterial: record?.bandMaterial ?? null,
      color: record?.color ?? null,
      thickness: record?.bandThickness ?? null,
      wastePercent,
      unitPrice: priced ? record.unitPrice : null,
      currency: record?.currency ?? null,
      netMm,
      requiredMm,
      netM: roundTo(toMetres(netMm), 4),
      requiredM: roundTo(toMetres(requiredMm), 4),
      wasteM: roundTo(toMetres(requiredMm - netMm), 4),
      cost: cost === null ? null : roundTo(cost, 2),
      rawCost: cost,
    };
  });
  for (const id of missing) warnings.push({ code: 'PRODUCT_MISSING', bandId: id });
  for (const id of notBands) warnings.push({ code: 'NOT_EDGE_BAND', bandId: id });

  products.sort((a, b) => String(a.name ?? a.id).localeCompare(String(b.name ?? b.id), 'en'));

  const costs = new Map(); // currency -> { total, products }
  for (const product of products) {
    if (product.rawCost === null) continue;
    const key = product.currency ?? null;
    if (!costs.has(key)) costs.set(key, { currency: key, total: 0, products: 0 });
    const entry = costs.get(key);
    entry.total += product.rawCost;
    entry.products += 1;
  }

  const netMm = products.reduce((sum, product) => sum + product.netMm, 0);
  const requiredMm = products.reduce((sum, product) => sum + product.requiredMm, 0);
  const unpriced = products.filter((product) => product.cost === null).length;

  return {
    netM: roundTo(toMetres(netMm), 4),
    requiredM: roundTo(toMetres(requiredMm), 4),
    wasteM: roundTo(toMetres(requiredMm - netMm), 4),
    bandedPieces,
    bandedEdges,
    products: products.map(({ netMm: _a, requiredMm: _b, rawCost: _c, ...product }) => product),
    byMaterial: groupBy(products, (p) => p.bandMaterial).map(finishGroup).sort(byKey),
    byThickness: groupBy(products, (p) => p.thickness).map(finishGroup).sort(byKey),
    byColor: groupBy(products, (p) => p.color).map(finishGroup).sort(byKey),
    costs: [...costs.values()].map((entry) => ({ currency: entry.currency, total: roundTo(entry.total, 2), products: entry.products })).sort((a, b) => String(a.currency).localeCompare(String(b.currency))),
    complete: unpriced === 0,
    unpricedProducts: unpriced,
    perPart,
    warnings,
  };
}

export const PRODUCT_COLUMNS = Object.freeze(['product', 'productCode', 'bandMaterial', 'color', 'thickness', 'wastePercent', 'netM', 'wasteM', 'requiredM', 'unitPrice', 'currency', 'cost']);

/** The products of an analysis as CSV with fixed English column names. A product that has no price or cost has empty cells, never zero. */
export function edgeBandingCsv(analysis) {
  const cell = (value) => (value === null || value === undefined ? '' : value);
  const rows = [PRODUCT_COLUMNS];
  for (const p of analysis.products) {
    rows.push([p.name ?? p.id, cell(p.productCode), cell(p.bandMaterial), cell(p.color), cell(p.thickness), p.wastePercent, p.netM, p.wasteM, p.requiredM, cell(p.unitPrice), cell(p.currency), cell(p.cost)]);
  }
  return toCsv(rows);
}
