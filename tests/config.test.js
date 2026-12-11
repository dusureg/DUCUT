import { describe, it, expect } from 'vitest';
import { MODULES, GROUPS, getModule, MODULE_STATUSES } from '../src/config/modules.js';
import { ROUTES, IMPLEMENTED } from '../src/app/routes.js';
import { validateRoutes } from '../src/core/router.js';
import { navModel, locate } from '../src/app/nav.js';
import en from '../src/i18n/en.js';
import ar from '../src/i18n/ar.js';

// Every module named in the specification's architecture section.
const SPECIFIED_MODULES = [
  'dashboard', 'timber', 'log-calculator', 'plywood', 'industrial-panels', 'layered-materials',
  'sheet-management', 'cutting-optimization', 'cut-list', 'parts-management', 'identification',
  'barcode', 'qr', 'edge-banding', 'offcuts', 'costing', 'projects', 'reports', 'settings',
];

describe('module registry', () => {
  it('contains every module named in the specification', () => {
    const ids = MODULES.map((module) => module.id);
    for (const id of SPECIFIED_MODULES) {
      expect(ids, id).toContain(id);
    }
    expect(ids.length).toBe(SPECIFIED_MODULES.length);
  });

  it('has unique ids and unique paths', () => {
    expect(new Set(MODULES.map((m) => m.id)).size).toBe(MODULES.length);
    expect(new Set(MODULES.map((m) => m.path)).size).toBe(MODULES.length);
  });

  it('gives every module a valid phase and status', () => {
    for (const module of MODULES) {
      expect(Number.isInteger(module.phase) && module.phase >= 1 && module.phase <= 7, module.id).toBe(true);
      expect(MODULE_STATUSES).toContain(module.status);
    }
  });

  it('marks a module as implemented exactly when it has a real page', () => {
    const marked = MODULES.filter((m) => m.status !== 'planned').map((m) => m.id).sort();
    expect(marked).toEqual(Object.keys(IMPLEMENTED).sort());
  });

  it('has the Phase 1 modules implemented, and the cutting sketch available ahead of its phase', () => {
    expect(getModule('dashboard').status).toBe('foundation');
    expect(getModule('settings').status).toBe('foundation');
    expect(getModule('cutting-optimization').status).toBe('available');
  });

  it('is frozen so modules cannot be altered at runtime', () => {
    expect(Object.isFrozen(MODULES)).toBe(true);
    expect(Object.isFrozen(MODULES[0])).toBe(true);
  });

  it('looks modules up by id', () => {
    expect(getModule('timber').phase).toBe(3);
    expect(getModule('nope')).toBeUndefined();
  });
});

describe('application routes', () => {
  it('builds a valid route table from the registry', () => {
    expect(validateRoutes(ROUTES)).toBe(true);
    expect(ROUTES.length).toBe(MODULES.length);
  });

  it('maps every module to its own path', () => {
    for (const module of MODULES) {
      const route = ROUTES.find((r) => r.moduleId === module.id);
      expect(route.path).toBe(module.path);
    }
  });
});

describe('menu groups', () => {
  it('puts every module in exactly one known group', () => {
    for (const module of MODULES) expect(GROUPS, module.id).toContain(module.group);
    const listed = navModel().flatMap((entry) => entry.items.map((module) => module.id));
    expect(listed.sort()).toEqual(MODULES.map((module) => module.id).sort());
  });

  it('has no empty group and no repeated group', () => {
    expect(new Set(GROUPS).size).toBe(GROUPS.length);
    for (const group of GROUPS) expect(MODULES.some((module) => module.group === group), group).toBe(true);
  });

  it('lists the groups in the order of GROUPS and keeps the order of the modules inside each', () => {
    const model = navModel();
    expect(model.map((entry) => entry.group)).toEqual(GROUPS);
    for (const entry of model) {
      const expected = MODULES.filter((module) => module.group === entry.group).map((module) => module.id);
      expect(entry.items.map((module) => module.id)).toEqual(expected);
    }
  });

  it('leaves out a group that has no modules, such as one filtered away', () => {
    const withoutDashboard = navModel(MODULES.filter((module) => module.id !== 'dashboard'));
    expect(withoutDashboard.map((entry) => entry.group)).not.toContain('overview');
  });

  it('is named in English and in Arabic', () => {
    for (const group of GROUPS) {
      expect(en[`nav.group.${group}`], `en ${group}`).toBeTruthy();
      expect(ar[`nav.group.${group}`], `ar ${group}`).toBeTruthy();
    }
  });

  it('finds the module of a page and the size of its group, or nothing for an unknown page', () => {
    expect(locate('/plywood')).toMatchObject({ module: { id: 'plywood' }, groupSize: 4 });
    expect(locate('/')).toMatchObject({ module: { id: 'dashboard' }, groupSize: 1 });
    expect(locate('/settings').groupSize).toBe(1);
    expect(locate('/nope')).toBeNull();
  });
});
