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
    { key: 'client', type: 'text', label: 'f.client' },
    { key: 'clientId', type: 'text', label: 'f.clientId', maxLength: 64, pattern: '^[A-Za-z0-9-]{3,64}$' },
    { key: 'status', type: 'select', label: 'f.status', required: true, options: opts('project', ['planned', 'active', 'completed', 'cancelled']), default: 'planned' },
    { key: 'startDate', type: 'date', label: 'f.startDate' },
    { key: 'dueDate', type: 'date', label: 'f.dueDate' },
    notes,
  ],
  columns: ['name', 'client', 'clientId', 'status', 'dueDate'],
  unique: ['name'],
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

export const ENTITY_LIST = Object.freeze([timberSpecies, plywood, industrialPanels, layeredMaterials, sheetInventory, suppliers, materials, projects]);
export const ENTITIES = Object.freeze(Object.fromEntries(ENTITY_LIST.map((entity) => [entity.id, entity])));
export const ENTITY_BY_STORE = ENTITIES; // entity id equals store name
