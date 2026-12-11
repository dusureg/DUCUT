import { h } from '../../utils/dom.js';
import { t } from '../../i18n/index.js';
import { ENTITIES } from '../../data/entities.js';
import { renderEntityPage } from '../../ui/entity-page.js';
import { renderTabs } from '../../ui/tabs.js';
import { productionBody, projectPicker, selectedParts, selectedProject, selection, formatterFor, dataTable, statRow, link } from '../../ui/production.js';
import { groupForReport, cutListCsv, cutListJson } from '../../engines/cutlist-export.js';
import { partsToCuttingJobs, summarizeParts, grainOf } from '../../engines/parts.js';
import { edgeGroups } from '../../engines/identification.js';
import { setCuttingHandoff } from '../../services/handoff.js';
import { downloadText, safeFileName } from '../../utils/download.js';

/** Cut lists: the lists themselves, and a printable report of the parts of a project or cut list grouped by material. */
export function render(outlet, ctx) {
  renderTabs(outlet, ctx, {
    id: 'cut-list',
    title: t('module.cut-list'),
    note: t('cl.note'),
    tabs: [
      { id: 'report', title: t('cl.report'), render: (el) => productionBody(el, ctx, (data, body, reload) => report(ctx, data, body, reload)) },
      { id: 'lists', title: t('entity.cutLists'), render: (el) => renderEntityPage(el, ctx, ENTITIES.cutLists, { level: 2 }) },
    ],
  });
}

const surfaceText = (value) => (value && value !== 'any' ? t(`opt.surface.${value}`) : '');
const grainText = (value) => (value === 'none' ? '' : t(`opt.grain.${value}`));

function report(ctx, data, body, reload) {
  const fmt = formatterFor(ctx);
  const project = selectedProject(data);
  body.append(projectPicker(data, { withCutList: true, onChange: reload }));
  if (data.projects.length === 0) {
    body.append(h('section', { class: 'card' }, h('p', {}, t('pt.noProjects'), ' ', link('#/projects', t('pt.goProjects')))));
    return;
  }
  if (!project) {
    body.append(h('p', { class: 'muted' }, t('pt.chooseProject')));
    return;
  }
  const parts = selectedParts(data);
  if (parts.length === 0) {
    body.append(h('section', { class: 'card' }, h('p', {}, t('cl.empty'), ' ', link('#/parts-management', t('cl.goParts')))));
    return;
  }
  const materialName = (id) => data.lookup(id)?.name ?? `? ${id}`;
  const bandName = (id) => data.bands.get(id)?.name ?? `? ${id}`;
  const list = data.cutLists.find((candidate) => candidate.id === selection.cutListId) ?? null;
  const cutListName = (id) => data.cutLists.find((candidate) => candidate.id === id)?.name ?? '';
  const total = summarizeParts(parts);
  const baseName = safeFileName([project.code ?? project.name, list?.name].filter(Boolean).join('-'), 'cutlist');

  const download = (kind) => {
    if (kind === 'csv') downloadText(`${baseName}.csv`, `﻿${cutListCsv(parts, { materialName, bandName, cutListName })}`, 'text/csv;charset=utf-8');
    else downloadText(`${baseName}.json`, cutListJson(parts, { project, cutList: list, materialName, bandName }), 'application/json;charset=utf-8');
  };

  body.append(
    h(
      'section',
      { class: 'card stack' },
      h('h2', {}, list ? `${project.name} — ${list.name}` : project.name),
      statRow([
        [t('pt.lines'), fmt(total.lines, 0)],
        [t('pt.pieces'), fmt(total.pieces, 0)],
        [t('pt.area'), `${fmt(total.area, 3)} ${t('unit.m2')}`],
      ]),
      h(
        'div',
        { class: 'button-row no-print' },
        h('button', { type: 'button', id: 'cl-csv', onclick: () => download('csv') }, t('cl.downloadCsv')),
        h('button', { type: 'button', id: 'cl-json', onclick: () => download('json') }, t('cl.downloadJson')),
        h('button', { type: 'button', id: 'cl-print', onclick: () => globalThis.print() }, t('cl.print')),
      ),
    ),
  );

  const jobs = partsToCuttingJobs(parts, data.lookup);
  for (const group of groupForReport(parts, materialName)) {
    const job = jobs.find((candidate) => candidate.materialId === group.materialId && candidate.thickness === group.thickness);
    body.append(
      h(
        'section',
        { class: 'card stack report-group' },
        h('h2', {}, `${group.materialName} — ${fmt(group.thickness, 2)} ${t('unit.mm')}`),
        h('p', { class: 'muted flush' }, t('cl.groupTotal', { lines: fmt(group.parts.length, 0), pieces: fmt(group.pieces, 0), area: fmt(group.area, 3) })),
        dataTable(
          [t('f.code'), t('f.name'), t('f.length'), t('f.width'), t('f.quantity'), t('f.grain'), t('f.surface'), t('cl.edges'), t('f.notes')],
          group.parts.map((part) => [
            part.id,
            part.name,
            fmt(part.length, 2),
            fmt(part.width, 2),
            fmt(part.quantity ?? 1, 0),
            grainText(grainOf(part)),
            surfaceText(part.surface),
            edgeGroups(part)
              .map((g) => `${g.sides.join('+')} ${bandName(g.bandId)}`)
              .join(' · '),
            part.notes ?? '',
          ]),
          { numeric: [2, 3, 4], codes: [0] },
        ),
        job
          ? h(
              'div',
              { class: 'button-row no-print' },
              h(
                'button',
                {
                  type: 'button',
                  class: 'open-sketch',
                  onclick: () => {
                    setCuttingHandoff({ ...job, name: `${project.name} – ${job.materialName}, ${job.thickness} ${t('unit.mm')}`, project: project.name });
                    globalThis.location.hash = '#/cutting-optimization';
                  },
                },
                t('pt.openSketch'),
              ),
            )
          : null,
      ),
    );
  }
}
