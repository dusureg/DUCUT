import { h } from '../../utils/dom.js';
import { t } from '../../i18n/index.js';
import { parseNumber } from '../../utils/number.js';
import { productionPage, projectPicker, selectedParts, selectedProject, selection, formatterFor, dataTable, statRow, link } from '../../ui/production.js';
import { expandPieces, labelData, lookupPiece, numberWidth } from '../../engines/identification.js';
import { LABEL_TEMPLATES, CODE_MODES, LIMITS, buildLabel } from '../../engines/labels.js';
import { QR_LEVELS } from '../../engines/codes.js';
import { printLayout, pageCount, PRINT_MODES } from '../../engines/label-print.js';
import { pieceCsv } from '../../engines/cutlist-export.js';
import { toDom, toSvgFile } from '../../engines/svg.js';
import { downloadText, safeFileName } from '../../utils/download.js';
import { printTrees } from './print.js';

/**
 * Part identification: a label with a QR code and a Code 128 barcode for every physical piece of the chosen parts.
 * The code is the piece code (see engines/identification.js). Page choices survive language changes; nothing is saved.
 */
export const MAX_PRINT_LABELS = 3000;
const PREVIEW_COUNT = 6;

const state = { template: 'standard', width: '100', height: '60', codes: 'both', level: 'M', mode: 'roll', excluded: new Set(), scopeKey: '', lookup: '' };

export function render(outlet, ctx) {
  productionPage(outlet, ctx, { title: t('module.identification'), note: t('id.note') }, (data, body, reload) => {
    const fmt = formatterFor(ctx);
    const project = selectedProject(data);
    body.append(projectPicker(data, { withCutList: true, onChange: () => ((state.excluded = new Set()), reload()) }));
    if (data.projects.length === 0) {
      body.append(h('section', { class: 'card' }, h('p', {}, t('pt.noProjects'), ' ', link('#/projects', t('pt.goProjects')))));
      return;
    }
    if (!project) {
      body.append(h('p', { class: 'muted' }, t('pt.chooseProject')));
      return;
    }
    const scopeKey = `${selection.projectId}|${selection.cutListId}`;
    if (state.scopeKey !== scopeKey) {
      state.scopeKey = scopeKey;
      state.excluded = new Set();
    }
    const allParts = selectedParts(data);
    if (allParts.length === 0) {
      body.append(h('section', { class: 'card' }, h('p', {}, t('cl.empty'), ' ', link('#/parts-management', t('cl.goParts')))));
      return;
    }
    if (!project.code) body.append(h('p', { class: 'warning card', role: 'alert' }, t('err.PROJECT_NO_CODE'), ' ', link('#/projects', t('pt.goProjects'))));

    const materialName = (id) => data.lookup(id)?.name ?? null;
    const bandName = (id) => data.bands.get(id)?.name ?? id;
    const captions = captionsFor(fmt);
    const makeData = (piece) => labelData(piece, { projectCode: project.code ?? null, materialName: materialName(piece.part.materialId), bandName });

    const optionsHost = h('div', { class: 'stack' });
    const partsHost = h('div', { class: 'stack' });
    const previewHost = h('div', { class: 'stack' });
    const message = h('div', { role: 'status', 'aria-live': 'polite' });
    const lookupHost = h('div', { class: 'stack', 'aria-live': 'polite' });

    const chosenParts = () => allParts.filter((part) => !state.excluded.has(part.id));
    const chosenPieces = () => expandPieces(chosenParts());

    /* ---- label size and layout ---- */
    function size() {
      if (state.template !== 'custom') {
        const template = LABEL_TEMPLATES.find((candidate) => candidate.id === state.template);
        return { ok: true, width: template.width, height: template.height };
      }
      const width = parseNumber(state.width);
      const height = parseNumber(state.height);
      if (!(width >= LIMITS.minWidth && width <= LIMITS.maxWidth && height >= LIMITS.minHeight && height <= LIMITS.maxHeight)) return { ok: false };
      return { ok: true, width, height };
    }
    const buildOne = (piece, dimensions) => buildLabel(makeData(piece), { width: dimensions.width, height: dimensions.height, codes: state.codes, qrLevel: state.level }, captions);

    /* ---- the pieces to print ---- */
    function drawOptions() {
      const templateSelect = h(
        'select',
        { id: 'lbl-template' },
        LABEL_TEMPLATES.map((template) => h('option', { value: template.id, selected: template.id === state.template }, `${t(`lbl.template.${template.id}`)} (${template.width} × ${template.height} ${t('unit.mm')})`)),
        h('option', { value: 'custom', selected: state.template === 'custom' }, t('lbl.template.custom')),
      );
      templateSelect.addEventListener('change', () => {
        state.template = templateSelect.value;
        const template = LABEL_TEMPLATES.find((candidate) => candidate.id === state.template);
        if (template) state.codes = template.codes;
        drawOptions();
        drawPreview();
      });
      const codesSelect = h('select', { id: 'lbl-codes' }, CODE_MODES.map((mode) => h('option', { value: mode, selected: mode === state.codes }, t(`lbl.codes.${mode}`))));
      codesSelect.addEventListener('change', () => ((state.codes = codesSelect.value), drawPreview()));
      const levelSelect = h('select', { id: 'lbl-level' }, QR_LEVELS.map((level) => h('option', { value: level, selected: level === state.level }, t(`code.level.${level}`))));
      levelSelect.addEventListener('change', () => ((state.level = levelSelect.value), drawPreview()));
      const modeSelect = h('select', { id: 'lbl-mode' }, PRINT_MODES.map((mode) => h('option', { value: mode, selected: mode === state.mode }, t(`lbl.mode.${mode}`))));
      modeSelect.addEventListener('change', () => ((state.mode = modeSelect.value), drawPreview()));
      const sizeInput = (id, key, labelText) => {
        const input = h('input', { id, type: 'text', inputmode: 'decimal', value: state[key], autocomplete: 'off', dir: 'ltr' });
        input.addEventListener('input', () => ((state[key] = input.value), drawPreview()));
        return h('div', { class: 'field' }, h('label', { for: id }, h('span', {}, labelText)), input);
      };
      optionsHost.replaceChildren(
        h(
          'div',
          { class: 'form-grid' },
          h('div', { class: 'field' }, h('label', { for: 'lbl-template' }, h('span', {}, t('lbl.template'))), templateSelect),
          state.template === 'custom' ? sizeInput('lbl-width', 'width', t('lbl.width', { min: LIMITS.minWidth, max: LIMITS.maxWidth })) : null,
          state.template === 'custom' ? sizeInput('lbl-height', 'height', t('lbl.height', { min: LIMITS.minHeight, max: LIMITS.maxHeight })) : null,
          h('div', { class: 'field' }, h('label', { for: 'lbl-codes' }, h('span', {}, t('lbl.codes'))), codesSelect),
          h('div', { class: 'field' }, h('label', { for: 'lbl-level' }, h('span', {}, t('code.level'))), levelSelect),
          h('div', { class: 'field' }, h('label', { for: 'lbl-mode' }, h('span', {}, t('lbl.mode'))), modeSelect),
        ),
      );
    }

    /* ---- part lines ---- */
    function drawParts() {
      const all = h('input', { type: 'checkbox', id: 'lbl-all', checked: state.excluded.size === 0, 'aria-label': t('ep.selectAll', { count: fmt(allParts.length, 0) }) });
      all.addEventListener('change', () => {
        state.excluded = all.checked ? new Set() : new Set(allParts.map((part) => part.id));
        drawParts();
        drawPreview();
      });
      const rows = expandPartLines().map(({ part, first, last }) => {
        const box = h('input', { type: 'checkbox', checked: !state.excluded.has(part.id), 'aria-label': t('lbl.includePart', { code: part.id }) });
        box.addEventListener('change', () => {
          if (box.checked) state.excluded.delete(part.id);
          else state.excluded.add(part.id);
          all.checked = state.excluded.size === 0;
          drawPreview();
        });
        return [box, part.id, part.name, fmt(part.quantity ?? 1, 0), part.quantity > 1 ? `${first} … ${last}` : first];
      });
      partsHost.replaceChildren(dataTable([all, t('f.code'), t('f.name'), t('f.quantity'), t('lbl.pieceCodes')], rows, { numeric: [3], codes: [1] }));
    }
    function expandPartLines() {
      return allParts.map((part) => {
        const quantity = part.quantity ?? 1;
        const width = numberWidth(quantity);
        const pad = (n) => `${part.id}-${String(n).padStart(width, '0')}`;
        return { part, first: pad(1), last: pad(quantity) };
      });
    }

    /* ---- preview, warnings and actions ---- */
    function drawPreview() {
      const dimensions = size();
      const pieces = chosenPieces();
      const layout = dimensions.ok ? printLayout(state.mode, dimensions) : null;
      message.replaceChildren();
      if (!dimensions.ok) {
        previewHost.replaceChildren(h('p', { class: 'form-message error', role: 'alert' }, t('lbl.sizeInvalid', { minW: LIMITS.minWidth, maxW: LIMITS.maxWidth, minH: LIMITS.minHeight, maxH: LIMITS.maxHeight })));
        return;
      }
      if (!layout.ok) {
        previewHost.replaceChildren(h('p', { class: 'form-message error', role: 'alert' }, t(`lbl.layoutError.${layout.code}`)));
        return;
      }
      if (pieces.length === 0) {
        previewHost.replaceChildren(h('p', { class: 'muted' }, t('lbl.nothingSelected')));
        return;
      }
      // Preview: the first pieces, and the piece with the longest code (it gives the densest barcode).
      const longest = pieces.reduce((best, piece) => (piece.code.length > best.code.length ? piece : best), pieces[0]);
      const shown = pieces.slice(0, PREVIEW_COUNT);
      if (!shown.includes(longest)) shown.push(longest);
      const built = shown.map((piece) => ({ piece, label: buildOne(piece, dimensions) }));
      const warnings = summarizeWarnings(built.map((entry) => entry.label.warnings));

      const pagesNeeded = pageCount(pieces.length, layout);
      previewHost.replaceChildren(
        ...[
          statRow([
            [t('lbl.labels'), fmt(pieces.length, 0)],
            [t('lbl.pages'), fmt(pagesNeeded, 0)],
            ...(state.mode === 'sheet' ? [[t('lbl.perPage'), fmt(layout.perPage, 0)]] : []),
          ]),
          h('div', { class: 'label-preview', id: 'lbl-preview' }, built.map(({ label }) => h('figure', { class: 'label-figure' }, withStyle(toDom(label.tree))))),
          warningList(warnings),
          pieces.length > MAX_PRINT_LABELS ? h('p', { class: 'form-message error', role: 'alert' }, t('lbl.tooMany', { max: fmt(MAX_PRINT_LABELS, 0) })) : null,
          h(
            'div',
            { class: 'button-row no-print' },
            h('button', { type: 'button', class: 'primary', id: 'lbl-print', disabled: pieces.length > MAX_PRINT_LABELS, onclick: () => print(pieces, dimensions, layout) }, t('lbl.print', { count: fmt(pieces.length, 0) })),
            h('button', { type: 'button', id: 'lbl-csv', onclick: () => downloadText(`${safeFileName(project.code ?? project.name, 'project')}-pieces.csv`, `﻿${pieceCsv(pieces, { projectCode: project.code ?? '', materialName: (id) => materialName(id) ?? id })}`, 'text/csv;charset=utf-8') }, t('lbl.downloadCsv')),
          ),
          h('p', { class: 'muted flush' }, t(state.mode === 'roll' ? 'lbl.rollHelp' : 'lbl.sheetHelp')),
        ].filter(Boolean), // replaceChildren would turn a null into the text "null"
      );
    }

    function print(pieces, dimensions, layout) {
      // Every label is built first: a problem on any of them is shown before paper is used.
      const labels = pieces.map((piece) => buildOne(piece, dimensions));
      const warnings = summarizeWarnings(labels.map((label) => label.warnings));
      if (warnings.length > 0 && !globalThis.confirm(`${t('lbl.printWarnings')}\n\n${warnings.map((warning) => `• ${describeWarning(warning)}`).join('\n')}\n\n${t('lbl.printAnyway')}`)) return;
      const pagesPrinted = printTrees(labels.map((label) => label.tree), layout);
      message.replaceChildren(h('p', { class: 'form-message success', role: 'status' }, t('lbl.printSent', { labels: fmt(labels.length, 0), pages: fmt(pagesPrinted, 0) })));
    }

    /* ---- find a piece by its code (a barcode scanner types the code and presses Enter) ---- */
    function drawLookup() {
      const input = h('input', { id: 'lbl-lookup', type: 'text', value: state.lookup, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', dir: 'ltr', placeholder: `${project.code ?? 'KIT'}-001-01` });
      const form = h(
        'form',
        { class: 'button-row', role: 'search', 'aria-label': t('lbl.lookup') },
        h('div', { class: 'field grow' }, h('label', { for: 'lbl-lookup' }, h('span', {}, t('lbl.lookupLabel'))), input),
        h('button', { type: 'submit', id: 'lbl-find' }, t('lbl.find')),
      );
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        state.lookup = input.value;
        showLookup(input.value);
      });
      lookupHost.replaceChildren(h('h2', {}, t('lbl.lookup')), h('p', { class: 'muted flush' }, t('lbl.lookupHelp')), form, h('div', { id: 'lbl-found' }));
      if (state.lookup) showLookup(state.lookup);
    }
    function showLookup(text) {
      const target = lookupHost.querySelector('#lbl-found');
      const found = lookupPiece(text, data.parts);
      if (!found.ok) {
        target.replaceChildren(h('p', { class: 'form-message error', role: 'alert' }, t(`lbl.lookupFail.${found.reason}`)));
        return;
      }
      const { part } = found;
      const owner = data.projects.find((candidate) => candidate.id === part.projectId);
      const piece = { code: found.code, partId: part.id, instance: found.instance, of: found.of, part };
      const dimensions = size().ok ? size() : { width: 100, height: 60 };
      const label = buildLabel(labelData(piece, { projectCode: owner?.code ?? null, materialName: data.lookup(part.materialId)?.name ?? null, bandName }), { width: dimensions.width, height: dimensions.height, codes: state.codes, qrLevel: state.level }, captions);
      const layout = printLayout('roll', dimensions);
      target.replaceChildren(
        h(
          'div',
          { class: 'card stack found-piece' },
          h('p', { class: 'flush' }, h('strong', {}, found.code), ' — ', part.name),
          h('p', { class: 'muted flush' }, [owner ? `${t('pt.project')}: ${owner.name}` : null, `${t('lbl.pieceOf', { n: fmt(found.instance, 0), of: fmt(found.of, 0) })}`, `${fmt(part.length, 2)} × ${fmt(part.width, 2)} × ${fmt(part.thickness, 2)} ${t('unit.mm')}`, materialName(part.materialId)].filter(Boolean).join(' · ')),
          h('div', { class: 'label-preview' }, h('figure', { class: 'label-figure' }, withStyle(toDom(label.tree)))),
          h(
            'div',
            { class: 'button-row no-print' },
            h('button', { type: 'button', id: 'lbl-print-one', onclick: () => printTrees([label.tree], layout) }, t('lbl.printOne')),
            h('button', { type: 'button', id: 'lbl-svg-one', onclick: () => downloadText(`${safeFileName(found.code, 'label')}.svg`, toSvgFile(label.tree), 'image/svg+xml;charset=utf-8') }, t('code.downloadSvg')),
          ),
        ),
      );
    }

    body.append(
      h('section', { class: 'card stack no-print' }, h('h2', {}, t('lbl.settings')), optionsHost),
      h('section', { class: 'card stack no-print' }, h('h2', {}, t('lbl.partsToPrint')), partsHost),
      h('section', { class: 'card stack' }, h('h2', {}, t('lbl.preview')), previewHost, message),
      h('section', { class: 'card stack no-print' }, lookupHost),
    );
    drawOptions();
    drawParts();
    drawPreview();
    drawLookup();
  });
}

function withStyle(svg) {
  svg.setAttribute('style', 'max-width:100%;height:auto');
  return svg;
}

/** The words a label uses, in the language of the page. Numbers follow the numerals preference. */
function captionsFor(fmt) {
  return {
    mm: t('unit.mm'),
    edges: t('lbl.edges'),
    grain: { along: t('lbl.grain.along'), across: t('lbl.grain.across') },
    surface: { top: t('opt.surface.top'), bottom: t('opt.surface.bottom'), both: t('opt.surface.both') },
    sides: { N: t('lbl.side.N'), S: t('lbl.side.S'), E: t('lbl.side.E'), W: t('lbl.side.W') },
    number: (value) => fmt(value, 2),
  };
}

/** Warnings of many labels as one list: how many labels each concerns, and the worst case. */
function summarizeWarnings(listOfLists) {
  const summary = new Map();
  for (const warnings of listOfLists) {
    for (const warning of warnings) {
      const entry = summary.get(warning.code) ?? { code: warning.code, count: 0, moduleMm: null, lines: new Set() };
      entry.count += 1;
      if (warning.moduleMm !== undefined) entry.moduleMm = entry.moduleMm === null ? warning.moduleMm : Math.min(entry.moduleMm, warning.moduleMm);
      for (const line of warning.lines ?? []) entry.lines.add(line);
      summary.set(warning.code, entry);
    }
  }
  return [...summary.values()];
}
const describeWarning = (warning) => `${t(`lbl.warn.${warning.code}`, { mm: warning.moduleMm ?? '', lines: [...warning.lines].map((line) => t(`lbl.line.${line}`)).join(', ') })} ${t('lbl.affects', { count: warning.count })}`;
const warningList = (warnings) => (warnings.length === 0 ? null : h('ul', { class: 'link-list warning', role: 'status', id: 'lbl-warnings' }, warnings.map((warning) => h('li', {}, describeWarning(warning)))));
