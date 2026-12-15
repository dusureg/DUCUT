import { MODULES } from '../config/modules.js';

/**
 * Pages with real implementations are lazy-loaded. Every other module uses the
 * planned-page view, which states the phase and does not offer any functions.
 */
export const IMPLEMENTED = Object.freeze({
  dashboard: () => import('../modules/dashboard/index.js'),
  settings: () => import('../modules/settings/index.js'),
  'cutting-optimization': () => import('../modules/cutting-optimization/index.js'),
  plywood: () => import('../modules/plywood/index.js'),
  'industrial-panels': () => import('../modules/industrial-panels/index.js'),
  'layered-materials': () => import('../modules/layered-materials/index.js'),
  'sheet-management': () => import('../modules/sheet-management/index.js'),
  timber: () => import('../modules/timber/index.js'),
  'log-calculator': () => import('../modules/log-calculator/index.js'),
  costing: () => import('../modules/costing/index.js'),
  projects: () => import('../modules/projects/index.js'),
  'parts-management': () => import('../modules/parts-management/index.js'),
  'cut-list': () => import('../modules/cut-list/index.js'),
  identification: () => import('../modules/identification/index.js'),
  barcode: () => import('../modules/code-tools/index.js'),
  qr: () => import('../modules/code-tools/index.js'),
  'edge-banding': () => import('../modules/edge-banding/index.js'),
});

const planned = () => import('../modules/planned/index.js');

export const ROUTES = Object.freeze(
  MODULES.map((module) =>
    Object.freeze({
      path: module.path,
      moduleId: module.id,
      load: IMPLEMENTED[module.id] ?? planned,
    }),
  ),
);
