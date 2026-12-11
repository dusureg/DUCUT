import { MODULES, GROUPS } from '../config/modules.js';

/** The menu as data: the groups in order, each with its modules. Empty groups are left out. */
export function navModel(modules = MODULES, groups = GROUPS) {
  return groups
    .map((group) => ({ group, items: modules.filter((module) => module.group === group) }))
    .filter((entry) => entry.items.length > 0);
}

/** The module whose page is at `path`, with the number of modules in its group (a lone module needs no group name). */
export function locate(path, modules = MODULES) {
  const module = modules.find((candidate) => candidate.path === path);
  if (!module) return null;
  return { module, groupSize: modules.filter((candidate) => candidate.group === module.group).length };
}
