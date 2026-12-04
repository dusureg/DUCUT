import { t } from '../i18n/index.js';
import { ENTITIES } from '../data/entities.js';
import { renderEntityPage } from './entity-page.js';

/** Builds the page function for a module that is one entity's list and form. */
export function entityModule(entityId, moduleId) {
  return (outlet, ctx) => renderEntityPage(outlet, ctx, ENTITIES[entityId], { title: t(`module.${moduleId}`), level: 1 });
}
