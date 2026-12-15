/**
 * Module registry. Single source of truth for navigation, routing and status.
 *
 * status:
 *   'foundation' - implemented in Phase 1 (interface exists, persistence works)
 *   'available'  - implemented in a later phase and usable now
 *   'partial'    - some of the module works; the rest is still planned (the page says which)
 *   'planned'    - declared in the specification, not implemented yet
 *
 * The order here is the order of the menu and of the dashboard: the groups follow the working flow, and inside a group
 * the modules follow the order in which a piece of work usually passes through them.
 */
const DEFINITIONS = Object.freeze([
  { id: 'dashboard', path: '/', phase: 1, status: 'foundation', group: 'overview' },
  { id: 'plywood', phase: 2, status: 'available', group: 'materials' },
  { id: 'industrial-panels', phase: 2, status: 'available', group: 'materials' },
  { id: 'layered-materials', phase: 2, status: 'available', group: 'materials' },
  { id: 'sheet-management', phase: 2, status: 'available', group: 'materials' },
  { id: 'timber', phase: 3, status: 'available', group: 'timber' },
  { id: 'log-calculator', phase: 3, status: 'available', group: 'timber' },
  { id: 'parts-management', phase: 4, status: 'available', group: 'production' },
  { id: 'cut-list', phase: 4, status: 'available', group: 'production' },
  { id: 'cutting-optimization', phase: 5, status: 'available', group: 'production' },
  { id: 'edge-banding', phase: 4, status: 'available', group: 'production' },
  { id: 'offcuts', phase: 5, group: 'production' },
  { id: 'identification', phase: 4, status: 'available', group: 'codes' },
  { id: 'barcode', phase: 4, status: 'available', group: 'codes' },
  { id: 'qr', phase: 4, status: 'available', group: 'codes' },
  { id: 'costing', phase: 6, status: 'partial', group: 'business' },
  { id: 'projects', phase: 6, status: 'partial', group: 'business' },
  { id: 'reports', phase: 6, group: 'business' },
  { id: 'settings', phase: 1, status: 'foundation', group: 'system' },
]);

/** The menu groups in the order they appear. Each module belongs to exactly one. */
export const GROUPS = Object.freeze(['overview', 'materials', 'timber', 'production', 'codes', 'business', 'system']);

export const MODULE_STATUSES = Object.freeze(['foundation', 'available', 'partial', 'planned']);

export const MODULES = Object.freeze(
  DEFINITIONS.map((definition) =>
    Object.freeze({
      id: definition.id,
      phase: definition.phase,
      status: definition.status ?? 'planned',
      group: definition.group,
      path: definition.path ?? `/${definition.id}`,
    }),
  ),
);

export function getModule(id) {
  return MODULES.find((module) => module.id === id);
}
