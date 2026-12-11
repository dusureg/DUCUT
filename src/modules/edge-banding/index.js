import { h } from '../../utils/dom.js';
import { t } from '../../i18n/index.js';
import { parseNumber } from '../../utils/number.js';
import { productionPage, projectPicker, selectedParts, selectedProject, selection, formatterFor, dataTable, statRow, link } from '../../ui/production.js';
import { analyzeEdgeBanding, edgeBandingCsv, DEFAULT_WASTE_PERCENT } from '../../engines/edge-banding.js';
import { EDGE_SIDES } from '../../engines/parts.js';
import { downloadText, safeFileName } from '../../utils/download.js';

/** Edge-banding: how much band a project or cut list needs, by product, with the waste allowance and the cost. */
const state = { waste: String(DEFAULT_WASTE_PERCENT) };

export function render(outlet, ctx) {
  productionPage(outlet, ctx, { title: t('module.edge-banding'), note: t('eb.note') }, (data, body, reload) => {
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
    const results = h('div', { class: 'stack' });

    const wasteInput = h('input', { id: 'eb-waste', type: 'text', inputmode: 'decimal', value: state.waste, autocomplete: 'off', dir: 'ltr' });
    wasteInput.addEventListener('input', () => {
      state.waste = wasteInput.value;
      draw();
    });
    body.append(
      h(
        'section',
        { class: 'card stack no-print' },
        h('div', { class: 'field' }, h('label', { for: 'eb-waste' }, h('span', {}, t('eb.waste'))), wasteInput),
        h('p', { class: 'muted flush' }, t('eb.wasteHelp', { default: fmt(DEFAULT_WASTE_PERCENT, 0) })),
      ),
      results,
    );

    function draw() {
      const waste = parseNumber(state.waste);
      if (Number.isNaN(waste) || waste < 0 || waste > 100) {
        results.replaceChildren(h('p', { class: 'form-message error', role: 'alert' }, t('eb.wasteInvalid')));
        return;
      }
      if (parts.length === 0) {
        results.replaceChildren(h('section', { class: 'card' }, h('p', {}, t('cl.empty'), ' ', link('#/parts-management', t('cl.goParts')))));
        return;
      }
      const analysis = analyzeEdgeBanding(parts, data.bands, { defaultWastePercent: waste });
      results.replaceChildren(...cards(analysis));
    }

    function cards(analysis) {
      if (analysis.products.length === 0) {
        return [h('section', { class: 'card' }, h('p', {}, t('eb.none')))];
      }
      const m = (value) => `${fmt(value, 2)} ${t('unit.m')}`;
      const list = data.cutLists.find((candidate) => candidate.id === selection.cutListId);
      const fileName = `edge-banding-${safeFileName([project.code ?? project.name, list?.name].filter(Boolean).join('-'), 'project')}.csv`;

      const warnings = analysis.warnings.map((warning) => {
        const record = data.bands.get(warning.bandId);
        return h('li', {}, t(`eb.warn.${warning.code}`, { name: record?.name ?? warning.bandId, unit: warning.unit ?? '' }));
      });

      const costItems = analysis.costs.map((entry) => `${fmt(entry.total, 2)} ${entry.currency ?? t('eb.noCurrency')}`);
      return [
        h(
          'section',
          { class: 'card stack' },
          h('h2', {}, t('eb.totals')),
          statRow([
            [t('eb.net'), m(analysis.netM)],
            [t('eb.wasteLength'), m(analysis.wasteM)],
            [t('eb.required'), m(analysis.requiredM)],
            [t('eb.pieces'), fmt(analysis.bandedPieces, 0)],
            [t('eb.edges'), fmt(analysis.bandedEdges, 0)],
          ]),
          h(
            'p',
            { class: 'flush', id: 'eb-cost' },
            h('strong', {}, `${t('eb.cost')}: `),
            costItems.length > 0 ? costItems.join(' + ') : t('eb.noCost'),
            analysis.complete ? '' : ` ${t('eb.incomplete', { count: fmt(analysis.unpricedProducts, 0) })}`,
          ),
          analysis.costs.length > 1 ? h('p', { class: 'muted flush' }, t('eb.currenciesNote')) : null,
          warnings.length > 0 ? h('ul', { class: 'link-list warning', role: 'status' }, warnings) : null,
          h('div', { class: 'button-row no-print' }, h('button', { type: 'button', id: 'eb-csv', onclick: () => downloadText(fileName, `﻿${edgeBandingCsv(analysis)}`, 'text/csv;charset=utf-8') }, t('cl.downloadCsv')), h('button', { type: 'button', onclick: () => globalThis.print() }, t('cl.print'))),
        ),
        h(
          'section',
          { class: 'card stack' },
          h('h2', {}, t('eb.products')),
          dataTable(
            [t('eb.product'), t('f.productCode'), t('eb.material'), t('f.color'), t('eb.thickness'), t('eb.wastePct'), t('eb.net'), t('eb.required'), t('f.unitPrice'), t('eb.cost')],
            analysis.products.map((p) => [
              p.found ? p.name : `? ${p.id}`,
              p.productCode ?? '',
              p.bandMaterial ?? '',
              p.color ?? '',
              p.thickness === null ? '' : fmt(p.thickness, 2),
              fmt(p.wastePercent, 2),
              m(p.netM),
              m(p.requiredM),
              p.unitPrice === null ? '—' : `${fmt(p.unitPrice, 2)} ${p.currency ?? ''}`.trim(),
              p.cost === null ? '—' : `${fmt(p.cost, 2)} ${p.currency ?? ''}`.trim(),
            ]),
            { numeric: [4, 5, 6, 7, 8, 9], codes: [1] },
          ),
        ),
        h(
          'section',
          { class: 'card stack' },
          h('h2', {}, t('eb.groups')),
          groupTable(t('eb.material'), analysis.byMaterial, (key) => key ?? t('eb.unspecified')),
          groupTable(t('eb.thickness'), analysis.byThickness, (key) => (key === null ? t('eb.unspecified') : fmt(key, 2))),
          groupTable(t('f.color'), analysis.byColor, (key) => key ?? t('eb.unspecified')),
        ),
        h(
          'section',
          { class: 'card stack' },
          h('h2', {}, t('eb.perPart')),
          dataTable(
            [t('f.code'), t('f.name'), t('f.quantity'), ...EDGE_SIDES.map((side) => t(`f.${side.key}`)), t('eb.net')],
            analysis.perPart
              .filter((row) => row.netM > 0)
              .map((row) => [row.partId, row.name, fmt(row.quantity, 0), ...EDGE_SIDES.map((side) => bandLabel(row.edges[side.key])), m(row.netM)]),
            { numeric: [2, 7], codes: [0] },
          ),
        ),
      ];
    }

    function bandLabel(edge) {
      if (!edge) return '—';
      return data.bands.get(edge.bandId)?.name ?? `? ${edge.bandId}`;
    }
    function groupTable(title, groups, label) {
      return dataTable([title, t('eb.net'), t('eb.required')], groups.map((g) => [label(g.key), `${fmt(g.netM, 2)} ${t('unit.m')}`, `${fmt(g.requiredM, 2)} ${t('unit.m')}`]), { numeric: [1, 2] });
    }

    draw();
  });
}
