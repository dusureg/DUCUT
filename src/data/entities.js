import { defineEntity } from '../core/entity.js';
import { analyzeLayers } from '../engines/layered.js';
import { TIMBER_REFERENCE } from './timber-reference.js';

/**
 * All record types. The entity id equals its store name, so a reference to a store is a reference to an entity.
 * Labels are translation keys (see src/i18n). All lengths are in mm.
 */
const opts = (prefix, values) => values.map((value) => ({ value, label: `opt.${prefix}.${value}` }));

const currency = { key: 'currency', type: 'text', label: 'f.currency', maxLength: 3, pattern: '^[A-Z]{3}$', default: 'EGP' };
const supplier = { key: 'supplierId', type: 'ref', label: 'f.supplier', to: 'suppliers' };
const notes = { key: 'notes', type: 'textarea', label: 'f.notes' };
const sheetSize = [
  { key: 'length', type: 'number', label: 'f.length', required: true, min: 0, minExclusive: true, max: 100000, default: '2440' },
  { key: 'width', type: 'number', label: 'f.width', required: true, min: 0, minExclusive: true, max: 100000, default: '1220' },
];

export const suppliers = defineEntity({
  id: 'suppliers',
  store: 'suppliers',
  idPrefix: 'SUP',
  fields: [
    { key: 'name', type: 'text', label: 'f.name', required: true },
    { key: 'contact', type: 'text', label: 'f.contact' },
    { key: 'phone', type: 'text', label: 'f.phone', maxLength: 40 },
    { key: 'email', type: 'text', label: 'f.email', maxLength: 120 },
    { key: 'address', type: 'text', label: 'f.address' },
    notes,
  ],
  columns: ['name', 'contact', 'phone', 'email'],
  unique: ['name'],
});

export const materials = defineEntity({
  id: 'materials',
  store: 'materials',
  idPrefix: 'MAT',
  fields: [
    { key: 'name', type: 'text', label: 'f.name', required: true },
    { key: 'category', type: 'select', label: 'f.category', required: true, options: opts('material', ['hardware', 'edge-banding', 'adhesive', 'finish', 'fasteners', 'packaging', 'other']) },
    { key: 'unit', type: 'text', label: 'f.unit', required: true, maxLength: 20 },
    { key: 'unitPrice', type: 'number', label: 'f.unitPrice', min: 0 },
    currency,
    supplier,
    // The next four describe an edge-banding product (category "edge banding"). Its unit must be "m" and the unit price is per metre.
    { key: 'productCode', type: 'text', label: 'f.productCode', maxLength: 60 },
    { key: 'bandMaterial', type: 'select', label: 'f.bandMaterial', options: opts('band', ['pvc', 'abs', 'melamine', 'veneer', 'solid-wood', 'aluminium', 'other']) },
    { key: 'color', type: 'text', label: 'f.color', maxLength: 60 },
    { key: 'bandThickness', type: 'number', label: 'f.bandThickness', min: 0, minExclusive: true, max: 20 },
    { key: 'wastePercent', type: 'number', label: 'f.wastePercent', min: 0, max: 100 },
    notes,
  ],
  columns: ['name', 'category', 'unit', 'unitPrice', 'currency', 'supplierId'],
  unique: ['name'],
});

export const projects = defineEntity({
  id: 'projects',
  store: 'projects',
  idPrefix: 'PRJ',
  fields: [
    { key: 'name', type: 'text', label: 'f.name', required: true },
    // Short code that starts every part code of the project (for example KIT gives KIT-001). Needed to number parts.
    { key: 'code', type: 'text', label: 'f.projectCode', maxLength: 10, pattern: '^[A-Z0-9]{2,10}$' },
    { key: 'client', type: 'text', label: 'f.client' },
    { key: 'clientId', type: 'text', label: 'f.clientId', maxLength: 64, pattern: '^[A-Za-z0-9-]{3,64}$' },
    { key: 'status', type: 'select', label: 'f.status', required: true, options: opts('project', ['planned', 'active', 'completed', 'cancelled']), default: 'planned' },
    { key: 'startDate', type: 'date', label: 'f.startDate' },
    { key: 'dueDate', type: 'date', label: 'f.dueDate' },
    notes,
    // The last part code issued under the current project code. A part code is never issued twice, even after the part is deleted.
    { key: 'lastPartCode', type: 'text', label: 'f.lastPartCode', internal: true, maxLength: 20, pattern: '^[A-Z0-9]{2,10}-[0-9]+$' },
  ],
  columns: ['name', 'code', 'client', 'clientId', 'status', 'dueDate'],
  unique: ['name', 'code'],
});

export const timberSpecies = defineEntity({
  id: 'timberSpecies',
  store: 'timberSpecies',
  idPrefix: 'TS',
  displayKey: 'commonName',
  fields: [
    { key: 'commonName', type: 'text', label: 'f.name', required: true },
    { key: 'commonNameAr', type: 'text', label: 'f.nameAr' },
    { key: 'scientificName', type: 'text', label: 'f.scientificName' },
    { key: 'type', type: 'select', label: 'f.type', required: true, options: opts('timber', ['hardwood', 'softwood']) },
    { key: 'density', type: 'number', label: 'f.density', required: true, min: 50, max: 1500 },
    { key: 'densityMin', type: 'number', label: 'f.densityMin', min: 50, max: 1500 },
    { key: 'densityMax', type: 'number', label: 'f.densityMax', min: 50, max: 1500 },
    { key: 'janka', type: 'number', label: 'f.janka', min: 0, max: 10000 },
    { key: 'origin', type: 'text', label: 'f.origin' },
    { key: 'pricePerM3', type: 'number', label: 'f.pricePerM3', min: 0 },
    currency,
    { key: 'notes', type: 'textarea', label: 'f.notes' },
  ],
  columns: ['commonName', 'commonNameAr', 'type', 'density', 'janka', 'origin'],
  searchKeys: ['commonName', 'commonNameAr', 'scientificName', 'origin'],
  unique: ['commonName'],
  seed: TIMBER_REFERENCE,
  bannerKey: 'banner.timberReference',
});

export const plywood = defineEntity({
  id: 'plywood',
  store: 'plywood',
  idPrefix: 'PLY',
  fields: [
    { key: 'name', type: 'text', label: 'f.name', required: true },
    { key: 'manufacturer', type: 'text', label: 'f.manufacturer' },
    { key: 'country', type: 'text', label: 'f.country' },
    { key: 'faceVeneer', type: 'text', label: 'f.faceVeneer' },
    { key: 'grade', type: 'text', label: 'f.grade', maxLength: 20 },
    { key: 'glue', type: 'select', label: 'f.glue', options: opts('glue', ['interior', 'moisture-resistant', 'exterior']) },
    { key: 'thickness', type: 'number', label: 'f.thickness', required: true, min: 0, minExclusive: true, max: 200 },
    ...sheetSize,
    { key: 'plies', type: 'integer', label: 'f.plies', min: 1, max: 99 },
    { key: 'density', type: 'number', label: 'f.panelDensity', min: 50, max: 1500 },
    { key: 'pricePerSheet', type: 'number', label: 'f.pricePerSheet', min: 0 },
    currency,
    supplier,
    notes,
  ],
  columns: ['name', 'manufacturer', 'thickness', 'length', 'width', 'pricePerSheet', 'currency'],
  searchKeys: ['name', 'manufacturer', 'country', 'faceVeneer', 'grade'],
  unique: ['name'],
});

export const industrialPanels = defineEntity({
  id: 'industrialPanels',
  store: 'industrialPanels',
  idPrefix: 'PAN',
  fields: [
    { key: 'name', type: 'text', label: 'f.name', required: true },
    { key: 'category', type: 'select', label: 'f.category', required: true, options: opts('panel', ['mdf', 'hdf', 'particleboard', 'osb', 'melamine', 'hpl', 'blockboard', 'other']) },
    { key: 'manufacturer', type: 'text', label: 'f.manufacturer' },
    { key: 'finish', type: 'text', label: 'f.finish' },
    { key: 'thickness', type: 'number', label: 'f.thickness', required: true, min: 0, minExclusive: true, max: 200 },
    ...sheetSize,
    { key: 'density', type: 'number', label: 'f.panelDensity', min: 50, max: 2000 },
    { key: 'pricePerSheet', type: 'number', label: 'f.pricePerSheet', min: 0 },
    currency,
    supplier,
    notes,
  ],
  columns: ['name', 'category', 'thickness', 'length', 'width', 'pricePerSheet', 'currency'],
  searchKeys: ['name', 'manufacturer', 'finish'],
  unique: ['name'],
});

const layerFields = [
  { key: 'name', type: 'text', label: 'f.layerName', required: true, maxLength: 80 },
  { key: 'thickness', type: 'number', label: 'f.thickness', required: true, min: 0, minExclusive: true, max: 200 },
  { key: 'density', type: 'number', label: 'f.panelDensity', min: 1, max: 3000 },
  { key: 'pricePerM2', type: 'number', label: 'f.pricePerM2', min: 0 },
  { key: 'grain', type: 'select', label: 'f.grain', options: opts('grain', ['none', 'along', 'across']) },
];

export const layeredMaterials = defineEntity({
  id: 'layeredMaterials',
  store: 'layeredMaterials',
  idPrefix: 'LAY',
  fields: [
    { key: 'name', type: 'text', label: 'f.name', required: true },
    { key: 'layers', type: 'list', label: 'f.layers', required: true, itemFields: layerFields, maxItems: 40 },
    currency,
    notes,
  ],
  computed: [
    { key: 'totalThickness', label: 'c.totalThickness', compute: (record) => analyzeLayers(record.layers).totalThickness },
    { key: 'weightPerM2', label: 'c.weightPerM2', compute: (record) => analyzeLayers(record.layers).weightPerM2 },
    { key: 'costPerM2', label: 'c.costPerM2', compute: (record) => analyzeLayers(record.layers).costPerM2 },
    { key: 'balanced', label: 'c.balanced', compute: (record) => analyzeLayers(record.layers).balanced },
  ],
  columns: ['name', 'totalThickness', 'weightPerM2', 'costPerM2', 'currency', 'balanced'],
  unique: ['name'],
});

export const sheetInventory = defineEntity({
  id: 'sheetInventory',
  store: 'sheetInventory',
  idPrefix: 'SHT',
  fields: [
    { key: 'materialId', type: 'ref', label: 'f.material', required: true, to: ['plywood', 'industrialPanels', 'layeredMaterials'] },
    ...sheetSize,
    { key: 'quantity', type: 'integer', label: 'f.quantity', required: true, min: 0, max: 100000 },
    { key: 'status', type: 'select', label: 'f.status', required: true, options: opts('sheet', ['available', 'reserved', 'used']), default: 'available' },
    { key: 'location', type: 'text', label: 'f.location' },
    { key: 'costPerSheet', type: 'number', label: 'f.costPerSheet', min: 0 },
    currency,
    notes,
  ],
  columns: ['materialId', 'length', 'width', 'quantity', 'status', 'location'],
  searchKeys: ['location'],
});

/** The four edges of a part. Length runs west to east: north and south are the long edges, east and west the short ones. */
export const EDGE_KEYS = Object.freeze(['edgeNorth', 'edgeSouth', 'edgeEast', 'edgeWest']);
export const PART_MATERIAL_STORES = Object.freeze(['plywood', 'industrialPanels', 'layeredMaterials', 'timberSpecies']);

export const cutLists = defineEntity({
  id: 'cutLists',
  store: 'cutLists',
  idPrefix: 'CUT',
  fields: [
    { key: 'name', type: 'text', label: 'f.name', required: true },
    { key: 'projectId', type: 'ref', label: 'f.project', required: true, to: 'projects' },
    { key: 'status', type: 'select', label: 'f.status', required: true, options: opts('cutlist', ['draft', 'approved', 'in-production', 'done']), default: 'draft' },
    notes,
  ],
  columns: ['name', 'projectId', 'status'],
  rules: [
    // A cut list name is unique inside its project, not across the whole system.
    (value, { existing }) =>
      existing.some((other) => other.projectId === value.projectId && String(other.name).trim().toLocaleLowerCase() === value.name.toLocaleLowerCase())
        ? [{ field: 'name', code: 'DUPLICATE' }]
        : [],
  ],
});

export const parts = defineEntity({
  id: 'parts',
  store: 'parts',
  idPrefix: 'PRT',
  fields: [
    { key: 'name', type: 'text', label: 'f.name', required: true },
    { key: 'projectId', type: 'ref', label: 'f.project', required: true, to: 'projects' },
    { key: 'cutListId', type: 'ref', label: 'f.cutList', to: 'cutLists' },
    { key: 'materialId', type: 'ref', label: 'f.material', required: true, to: PART_MATERIAL_STORES },
    { key: 'length', type: 'number', label: 'f.length', required: true, min: 0, minExclusive: true, max: 100000 },
    { key: 'width', type: 'number', label: 'f.width', required: true, min: 0, minExclusive: true, max: 100000 },
    { key: 'thickness', type: 'number', label: 'f.thickness', required: true, min: 0, minExclusive: true, max: 500 },
    { key: 'quantity', type: 'integer', label: 'f.quantity', required: true, min: 1, max: 10000, default: '1' },
    { key: 'grain', type: 'select', label: 'f.grain', options: opts('grain', ['none', 'along', 'across']), default: 'none' },
    { key: 'surface', type: 'select', label: 'f.surface', options: opts('surface', ['any', 'top', 'bottom', 'both']), default: 'any' },
    { key: 'color', type: 'text', label: 'f.color', maxLength: 60 },
    ...EDGE_KEYS.map((key) => ({ key, type: 'ref', label: `f.${key}`, to: 'materials' })),
    { key: 'cuttingAllowance', type: 'number', label: 'f.cuttingAllowance', min: 0, max: 100, default: '0' },
    { key: 'machiningAllowance', type: 'number', label: 'f.machiningAllowance', min: 0, max: 100, default: '0' },
    notes,
  ],
  columns: ['id', 'name', 'cutListId', 'materialId', 'length', 'width', 'thickness', 'quantity', 'grain'],
  searchKeys: ['id', 'name', 'color'],
  bulkFields: ['materialId', 'cutListId', 'thickness', 'quantity', 'grain', 'surface', 'color', ...EDGE_KEYS, 'cuttingAllowance', 'machiningAllowance'],
  rules: [
    (value, { related }) => {
      const errors = [];
      const list = value.cutListId === undefined ? null : related.cutLists.get(value.cutListId);
      if (list && list.projectId !== value.projectId) errors.push({ field: 'cutListId', code: 'CUTLIST_PROJECT' });
      for (const key of EDGE_KEYS) {
        if (value[key] !== undefined && related.materials.get(value[key])?.category !== 'edge-banding') errors.push({ field: key, code: 'EDGE_CATEGORY' });
      }
      return errors;
    },
  ],
});

/** The calculators whose inputs can be saved (the ids are also the translation keys opt.calc.<id>). */
export const CALC_TOOLS = Object.freeze(['rectangular', 'cylindrical', 'irregular', 'log', 'material-timber', 'material-sheet']);

// A calculator's state is text the person typed plus the unit and option they chose, so it is saved as it was
// typed: a list of key/value pairs, and a list of rows for the stations of an irregular piece. The figures are
// worked out again when a saved calculation is opened; `summary` keeps the headline figures as they were when it was saved.
const pair = [
  { key: 'key', type: 'text', label: 'f.key', required: true, maxLength: 40, pattern: '^[A-Za-z][A-Za-z0-9]*$' },
  { key: 'value', type: 'text', label: 'f.value', maxLength: 60 },
];
const stationRow = [
  { key: 'position', type: 'text', label: 'f.position', maxLength: 30 },
  { key: 'size1', type: 'text', label: 'f.size1', maxLength: 30 },
  { key: 'size2', type: 'text', label: 'f.size2', maxLength: 30 },
];
const duplicateKeys = (field, value) => {
  const keys = (value[field] ?? []).map((item) => item.key);
  return new Set(keys).size === keys.length ? [] : [{ field, code: 'DUPLICATE' }];
};

export const calculations = defineEntity({
  id: 'calculations',
  store: 'calculations',
  idPrefix: 'CAL',
  fields: [
    { key: 'name', type: 'text', label: 'f.name', required: true, maxLength: 120 },
    { key: 'tool', type: 'select', label: 'f.tool', required: true, options: opts('calc', CALC_TOOLS) },
    { key: 'projectId', type: 'ref', label: 'f.project', to: 'projects' },
    { key: 'values', type: 'list', label: 'f.values', itemFields: pair, maxItems: 60 },
    { key: 'rows', type: 'list', label: 'f.rows', itemFields: stationRow, maxItems: 200 },
    { key: 'summary', type: 'list', label: 'f.summary', itemFields: pair, maxItems: 20 },
    notes,
  ],
  columns: ['name', 'tool', 'projectId'],
  searchKeys: ['name'],
  rules: [(value) => [...duplicateKeys('values', value), ...duplicateKeys('summary', value)]],
});

export const ENTITY_LIST = Object.freeze([timberSpecies, plywood, industrialPanels, layeredMaterials, sheetInventory, suppliers, materials, projects, cutLists, parts, calculations]);
export const ENTITIES = Object.freeze(Object.fromEntries(ENTITY_LIST.map((entity) => [entity.id, entity])));
export const ENTITY_BY_STORE = ENTITIES; // entity id equals store name
