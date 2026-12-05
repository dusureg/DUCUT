import { h } from '../../utils/dom.js';
import { t } from '../../i18n/index.js';
import { ENTITIES, EDGE_KEYS } from '../../data/entities.js';
import { renderEntityPage } from '../../ui/entity-page.js';
import { productionPage, projectPicker, selection, selectedProject, formatterFor, dataTable, statRow, link } from '../../ui/production.js';
import { savePart, importParts, mergeParts, loadProduction } from '../../services/parts.js';
import { summarizeParts, findDuplicateParts, checkParts, partsToCuttingJobs } from '../../engines/parts.js';
import { setCuttingHandoff } from '../../services/handoff.js';
import { importPartsFile } from './import-file.js';

/** Parts of one project: list and form, bulk edit, totals, data checks, duplicate merging, hand-off to the cutting sketch. */
export function render(outlet, ctx) {
  productionPage(outlet, ctx, { title: t('module.parts-management'), note: t('pt.partsNote') }, (data, body, reload) => {
    const project = selectedProject(data);
    body.append(projectPicker(data, { withCutList: false, onChange: reload }));

    if (data.projects.length === 0) {
      body.append(h('section', { class: 'card' }, h('p', {}, t('pt.noProjects'), ' ', link('#/projects', t('pt.goProjects')))));
      return;
    }
    if (!project) {
      body.append(h('p', { class: 'muted' }, t('pt.chooseProject')));
      return;
    }
    if (!project.code) {
      body.append(h('p', { class: 'warning card', role: 'alert' }, t('err.PROJECT_NO_CODE'), ' ', link('#/projects', t('pt.goProjects'))));
    }

    const host = h('div');
    const panels = h('div', { class: 'panels' });
    body.append(host, fileImport(ctx, project, data, reload), panels);

    let drawing = Promise.resolve();
    renderEntityPage(host, ctx, ENTITIES.parts, {
      title: t('entity.parts'),
      level: 2,
      scope: { key: 'projectId', value: project.id },
      save: (values, { id }) => savePart(ctx.db, values, { id }),
      importer: (text) => importParts(ctx.db, text, { projectId: project.id }),
      exportName: `parts-${project.code ?? project.id}`,
      refFilter: (key, record) => (key === 'cutListId' ? record.projectId === project.id : EDGE_KEYS.includes(key) ? record.category === 'edge-banding' : true),
      onLoaded: () => {
        // Refresh the panels from the database as it is now (they also need cut lists and materials).
        drawing = drawing.then(async () => {
          if (!outlet.isConnected) return;
          const fresh = await loadProduction(ctx.db);
          if (outlet.isConnected) drawPanels(panels, ctx, fresh, project, reload);
        });
      },
    });
  });
}

// The page is drawn again after an import so that the list and the totals show the new parts. The confirmation is kept
// here for that moment and shown once by the next drawing.
let afterReload = null;

const noticeFor = (outcome) =>
  h(
    'div',
    { class: `notice ${outcome.ok ? 'success' : 'error'}`, role: outcome.ok ? 'status' : 'alert' },
    h('p', { class: 'flush' }, outcome.text),
    outcome.details.length > 0 ? h('ul', { class: 'link-list' }, outcome.details.map((line) => h('li', {}, line))) : null,
  );

/** Import from an Excel or JSON file. CSV is imported with the list's own button. */
function fileImport(ctx, project, data, reload) {
  const message = h('div', { role: 'status', 'aria-live': 'polite' });
  if (afterReload) {
    message.append(noticeFor(afterReload));
    afterReload = null;
  }
  const materialSelect = h(
    'select',
    { id: 'parts-default-material' },
    h('option', { value: '' }, t('pt.noDefault')),
    data.materialChoices.map((material) => h('option', { value: material.id }, material.name)),
  );
  const bandSelect = h(
    'select',
    { id: 'parts-default-band' },
    h('option', { value: '' }, t('pt.noDefault')),
    [...data.bands.values()].filter((record) => record.category === 'edge-banding').map((band) => h('option', { value: band.id }, band.name)),
  );
  const input = h('input', { type: 'file', accept: '.xlsx,.json,application/json', hidden: true, id: 'parts-file' });
  input.addEventListener('change', async () => {
    const chosen = input.files?.[0];
    input.value = '';
    if (!chosen) return;
    message.replaceChildren(h('p', { class: 'muted' }, t('app.loading')));
    const outcome = await importPartsFile(ctx.db, chosen, { projectId: project.id, fmt: formatterFor(ctx), defaultMaterialId: materialSelect.value, defaultBandId: bandSelect.value });
    message.replaceChildren(noticeFor(outcome));
    if (outcome.ok) afterReload = outcome;
    if (outcome.ok) reload();
  });
  return h(
    'section',
    { class: 'card stack no-print' },
    h('h2', {}, t('pt.importTitle')),
    h('p', { class: 'muted flush' }, t('pt.importHelp')),
    h(
      'div',
      { class: 'form-grid' },
      h('div', { class: 'field' }, h('label', { for: 'parts-default-material' }, h('span', {}, t('pt.defaultMaterial'))), materialSelect),
      h('div', { class: 'field' }, h('label', { for: 'parts-default-band' }, h('span', {}, t('pt.defaultBand'))), bandSelect),
    ),
    h('div', { class: 'button-row' }, h('button', { type: 'button', onclick: () => input.click() }, t('pt.importFile')), input),
    message,
  );
}

function drawPanels(container, ctx, data, project, reload) {
  const fmt = formatterFor(ctx);
  const parts = data.parts.filter((part) => part.projectId === project.id).sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
  if (parts.length === 0) {
    container.replaceChildren();
    return;
  }
  const materialName = (id) => data.lookup(id)?.name ?? `? ${id}`;
  const summary = summarizeParts(parts);

  const summaryCard = h(
    'section',
    { class: 'card stack', 'aria-label': t('pt.summary') },
    h('h2', {}, t('pt.summary')),
    statRow([
      [t('pt.lines'), fmt(summary.lines, 0)],
      [t('pt.pieces'), fmt(summary.pieces, 0)],
      [t('pt.area'), `${fmt(summary.area, 3)} ${t('unit.m2')}`],
      [t('pt.volume'), `${fmt(summary.volume, 4)} ${t('unit.m3')}`],
    ]),
    h('h3', {}, t('pt.byMaterial')),
    dataTable([t('f.material'), t('pt.lines'), t('pt.pieces'), t('pt.area')], summary.byMaterial.map((m) => [materialName(m.materialId), fmt(m.lines, 0), fmt(m.pieces, 0), fmt(m.area, 3)]), { numeric: [1, 2, 3] }),
    h('h3', {}, t('pt.byThickness')),
    dataTable([t('f.thickness'), t('pt.pieces'), t('pt.area')], summary.byThickness.map((m) => [fmt(m.thickness, 2), fmt(m.pieces, 0), fmt(m.area, 3)]), { numeric: [0, 1, 2] }),
    h('h3', {}, t('pt.byDimensions')),
    dataTable(
      [t('f.thickness'), t('f.length'), t('f.width'), t('pt.lines'), t('pt.pieces')],
      summary.byDimensions.map((m) => [fmt(m.thickness, 2), fmt(m.length, 2), fmt(m.width, 2), fmt(m.lines, 0), fmt(m.pieces, 0)]),
      { numeric: [0, 1, 2, 3, 4] },
    ),
    h('p', { class: 'muted flush' }, t('pt.edgeSummary', { banded: fmt(summary.edgeBanding.bandedPieces, 0), edges: fmt(summary.edgeBanding.bandedEdges, 0), plain: fmt(summary.edgeBanding.unbandedPieces, 0) })),
  );

  const warnings = checkParts(parts, data.lookup);
  const checksCard = warnings.length === 0 ? null : h(
    'section',
    { class: 'card stack', 'aria-label': t('pt.checks') },
    h('h2', {}, t('pt.checks')),
    h('p', { class: 'muted flush' }, t('pt.checksHelp')),
    h('ul', { class: 'link-list' }, warnings.map((w) => h('li', {}, `${w.partId}: `, t(`pt.check.${w.code}`, formatParams(w.params, fmt))))),
  );

  const groups = findDuplicateParts(parts);
  const duplicatesCard = groups.length === 0 ? null : h(
    'section',
    { class: 'card stack', 'aria-label': t('pt.duplicates') },
    h('h2', {}, t('pt.duplicates')),
    h('p', { class: 'muted flush' }, t('pt.duplicatesHelp')),
    groups.map((group) => {
      const status = h('span', { role: 'status' });
      const button = h('button', { type: 'button' }, t('pt.merge', { count: fmt(group.parts.length, 0), quantity: fmt(group.totalQuantity, 0) }));
      button.addEventListener('click', async () => {
        if (!globalThis.confirm(t('pt.mergeConfirm', { codes: group.parts.map((p) => p.id).join(', '), kept: group.parts[0].id }))) return;
        button.disabled = true;
        const result = await mergeParts(ctx.db, group.parts.map((p) => p.id));
        if (result.ok) reload();
        else {
          status.textContent = t(`pt.mergeFailed.${result.code}`);
          button.disabled = false;
        }
      });
      return h('div', { class: 'button-row' }, h('strong', {}, group.parts[0].name), ` — ${group.parts.map((p) => p.id).join(', ')} `, button, status);
    }),
  );

  const jobs = partsToCuttingJobs(parts, data.lookup);
  const cuttingCard = h(
    'section',
    { class: 'card stack', 'aria-label': t('pt.cutting') },
    h('h2', {}, t('pt.cutting')),
    h('p', { class: 'muted flush' }, t('pt.cuttingHelp')),
    dataTable(
      [t('f.material'), t('f.thickness'), t('pt.pieces'), t('pt.sheet'), ''],
      jobs.map((job) => [
        job.materialName,
        fmt(job.thickness, 2),
        fmt(job.pieces, 0),
        job.sheet ? `${fmt(job.sheet.length, 0)} × ${fmt(job.sheet.width, 0)}` : t('pt.noSheet'),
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
      ]),
      { numeric: [1, 2] },
    ),
  );

  container.replaceChildren(...[summaryCard, checksCard, duplicatesCard, cuttingCard].filter(Boolean));
}

/** Numbers in warning parameters follow the numerals preference; text stays as it is. */
function formatParams(params, fmt) {
  return Object.fromEntries(Object.entries(params).map(([key, value]) => [key, typeof value === 'number' ? fmt(value, 2) : value]));
}
