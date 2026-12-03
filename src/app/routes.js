import { MODULES } from '../config/modules.js';

/**
 * Pages with real implementations are lazy-loaded. Every other module uses the
 * planned-page view, which states the phase and does not offer any functions.
 */
export const IMPLEMENTED = Object.freeze({
  dashboard: () => import('../modules/dashboard/index.js'),
  settings: () => import('../modules/settings/index.js'),
  'cutting-optimization': () => import('../modules/cutting-optimization/index.js'),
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
