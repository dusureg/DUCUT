/**
 * Module registry. Single source of truth for navigation, routing and status.
 *
 * status:
 *   'foundation' - implemented in Phase 1 (interface exists, persistence works)
 *   'available'  - implemented in a later phase and usable now
 *   'partial'    - some of the module works; the rest is still planned (the page says which)
 *   'planned'    - declared in the specification, not implemented yet
 */
const DEFINITIONS = Object.freeze([
  { id: 'dashboard', path: '/', phase: 1, status: 'foundation' },
  { id: 'settings', phase: 1, status: 'foundation' },
  { id: 'plywood', phase: 2, status: 'available' },
  { id: 'industrial-panels', phase: 2, status: 'available' },
  { id: 'layered-materials', phase: 2, status: 'available' },
  { id: 'sheet-management', phase: 2, status: 'available' },
  { id: 'timber', phase: 3, status: 'partial' },
  { id: 'log-calculator', phase: 3 },
  { id: 'cut-list', phase: 4, status: 'available' },
  { id: 'parts-management', phase: 4, status: 'available' },
  { id: 'identification', phase: 4, status: 'available' },
  { id: 'barcode', phase: 4, status: 'available' },
  { id: 'qr', phase: 4, status: 'available' },
  { id: 'edge-banding', phase: 4, status: 'available' },
  { id: 'cutting-optimization', phase: 5, status: 'available' },
  { id: 'offcuts', phase: 5 },
  { id: 'costing', phase: 6, status: 'partial' },
  { id: 'projects', phase: 6, status: 'partial' },
  { id: 'reports', phase: 6 },
]);

export const MODULE_STATUSES = Object.freeze(['foundation', 'available', 'partial', 'planned']);

export const MODULES = Object.freeze(
  DEFINITIONS.map((definition) =>
    Object.freeze({
      id: definition.id,
      phase: definition.phase,
      status: definition.status ?? 'planned',
      path: definition.path ?? `/${definition.id}`,
    }),
  ),
);

export function getModule(id) {
  return MODULES.find((module) => module.id === id);
}
