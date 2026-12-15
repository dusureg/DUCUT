import { h } from '../utils/dom.js';
import { t, formatDate } from '../i18n/index.js';
import { calculate, summaryOf } from '../services/calc-forms.js';
import { visibleSections } from '../services/calc-layouts.js';
import { getSession, resetSession, isPristine, markSaved, detachSaved, isChangedSinceSaved, chosenTool, chooseTool } from '../services/calc-session.js';
import { saveCalculation } from '../services/calculations.js';
import { listRecords } from '../services/records.js';
import { projects, timberSpecies } from '../data/entities.js';
import { buildForm, stationColumns } from './calc-fields.js';
import { buildWaiting, buildPlates, buildDetails, errorMessage, announcement, figureFormatter } from './calc-results.js';
import { dataTable } from './production.js';
import { UNITS } from '../engines/units.js';

/**
 * One calculator, drawn into a tab: the inputs, the plates and details, and the bar that saves it.
 *
 * What was typed lives in the session (src/services/calc-session.js), not in the page, so moving to another tab and
 * back, or changing the language, finds it as it was. The results are worked out again at every keystroke from the typed
 * text; the form itself is only drawn again when a choice changes which fields apply.
 */

// Which sections ("how it was worked out", "other units") the person has opened, per calculator, kept while the app is open.
const opened = new Map();

let printHooked = false;
/** A printed calculation shows everything, so the closed sections are opened for the print and closed again after it. */
function hookPrinting() {
  if (printHooked || typeof globalThis.addEventListener !== 'function') return;
  printHooked = true;
  const forced = [];
  globalThis.addEventListener('beforeprint', () => {
    for (const details of document.querySelectorAll('.calc details.calc-more:not([open])')) {
      details.open = true;
      forced.push(details);
    }
  });
  globalThis.addEventListener('afterprint', () => {
    for (const details of forced.splice(0)) details.open = false;
  });
}

export function mountCalculator(el, ctx, { tool }) {
  hookPrinting();
  const session = getSession(tool);
  const state = session.state;
  const prefix = `calc-${tool}`;
  const memoryOfOpen = opened.get(tool) ?? new Map();
  opened.set(tool, memoryOfOpen);
  const memory = {
    isOpen: (id, fallback) => (memoryOfOpen.has(id) ? memoryOfOpen.get(id) : fallback),
    onToggle: (id, isOpen) => memoryOfOpen.set(id, isOpen),
  };

  let controls = new Map();
  const formHost = h('div', { class: 'calc-form' });
  const headline = h('div', { class: 'calc-headline' });
  const details = h('div', { class: 'calc-details stack' });
  const live = h('p', { class: 'sr-only', role: 'status', 'aria-live': 'polite' });
  const printHost = h('section', { class: 'print-only calc-print' });

  // --- data the form can offer ---------------------------------------------------------------------------------------------
  let speciesPromise = null;
  const loadSpecies = ctx.db
    ? () => {
        speciesPromise ??= listRecords(ctx.db, timberSpecies).then((list) =>
          list
            .map((species) => ({ id: species.id, name: ctx.preferences.locale === 'ar' && species.commonNameAr ? species.commonNameAr : species.commonName, density: species.density, pricePerM3: species.pricePerM3, currency: species.currency }))
            .sort((a, b) => a.name.localeCompare(b.name, ctx.preferences.locale)),
        );
        return speciesPromise;
      }
    : undefined;
  // The materials page can take the volume the Volume & weight tab has worked out.
  const volumeFromCalculator =
    tool === 'material-timber'
      ? () => {
          const source = chosenTool('volume');
          const outcome = calculate(source, getSession(source).state);
          return outcome.ok ? { display: outcome.result.totalVolumeM3, unit: 'm3' } : null;
        }
      : undefined;

  // --- the form ----------------------------------------------------------------------------------------------------------------
  function drawForm(focusId = null) {
    const built = buildForm({
      ctx,
      tool,
      state,
      prefix,
      onChange: update,
      onStructure: (id) => {
        drawForm(id);
        update();
      },
      loadSpecies,
      volumeFromCalculator,
    });
    controls = built.controls;
    formHost.replaceChildren(built.element);
    if (focusId) formHost.querySelector(`#${CSS.escape(focusId)}`)?.focus();
  }

  function clearMarks() {
    for (const control of controls.values()) {
      control.wrapper.classList.remove('invalid');
      control.error.hidden = true;
      control.error.textContent = '';
      for (const input of control.inputs) input.removeAttribute('aria-invalid');
    }
  }

  /** Writes each mistake at its field. Returns the mistakes that have no field on the page, marked, so they are still shown. */
  function markProblems(outcome) {
    clearMarks();
    if (outcome.ok) return outcome;
    const shown = [];
    for (const problem of outcome.problems) {
      const control = controls.get(problem.field);
      if (!control) {
        shown.push({ ...problem, unplaced: true });
        continue;
      }
      shown.push(problem);
      if (!control.error.hidden) continue; // one message for each field
      control.wrapper.classList.add('invalid');
      control.error.textContent = errorMessage(ctx, problem);
      control.error.hidden = false;
      for (const input of control.inputs) input.setAttribute('aria-invalid', 'true');
    }
    return { ...outcome, problems: shown };
  }

  // --- the results -----------------------------------------------------------------------------------------------------------------
  let announceTimer = null;
  function announce(text) {
    clearTimeout(announceTimer);
    announceTimer = setTimeout(() => {
      live.textContent = text;
    }, 700);
  }

  function update() {
    const outcome = markProblems(calculate(tool, state));
    if (outcome.ok) {
      headline.replaceChildren(
        buildPlates(ctx, tool, state, outcome.result, (key, unit) => {
          state.values[key] = unit;
          update();
          headline.querySelector(`#calc-${CSS.escape(key)}`)?.focus();
        }),
      );
      details.replaceChildren(...buildDetails(ctx, tool, state, outcome.result, memory));
    } else {
      headline.replaceChildren(buildWaiting(ctx, state, outcome));
      details.replaceChildren();
    }
    announce(announcement(ctx, tool, state, outcome));
    printHost.replaceChildren(...buildPrintSummary());
    refreshSaveBar();
  }

  // --- the page for printing -----------------------------------------------------------------------------------------------------
  function buildPrintSummary() {
    const figure = figureFormatter(ctx);
    const rows = [];
    for (const part of visibleSections(tool, state.values)) {
      for (const field of part.fields) {
        const typed = (key) => String(state.values[key] ?? '').trim();
        if (field.type === 'measure' && typed(field.key) !== '') rows.push([t(`calc.f.${field.key}`), `${typed(field.key)} ${t(`calc.sym.${state.values[`${field.key}Unit`]}`)}`]);
        else if (field.type === 'unit') rows.push([t(`calc.f.${field.key}`), UNITS[state.values[field.key]] ? t(`calc.sym.${state.values[field.key]}`) : '']);
        else if ((field.type === 'count' || field.type === 'plain') && typed(field.key) !== '') rows.push([t(`calc.f.${field.key}`), field.suffix ? `${typed(field.key)} ${t(`calc.suffix.${field.suffix}`)}` : typed(field.key)]);
        else if (field.type === 'price' && typed(field.key) !== '') rows.push([t(`calc.f.${field.key}`), `${typed(field.key)} ${typed(field.currencyKey)} ${t(`calc.per.${state.values[field.unitKey]}`)}`.trim()]);
        else if (field.type === 'currency' && typed(field.key) !== '') rows.push([t(`calc.f.${field.key}`), typed(field.key)]);
        else if (field.type === 'choice') rows.push([t(`calc.f.${field.key}`), t(`calc.opt.${field.key}.${state.values[field.key]}`)]);
      }
    }
    const name = session.meta.name.trim();
    const stationRows = tool === 'irregular' ? state.rows.filter((row) => [row.position, row.size1, row.size2].some((cell) => String(cell ?? '').trim() !== '')) : [];
    const columns = stationColumns(state.values);
    const page = [h('h2', {}, `${t(`opt.calc.${tool}`)}${name ? ` — ${name}` : ''}`), h('p', { class: 'muted' }, formatDate(new Date(), { numerals: ctx.preferences.numerals })), dataTable([t('calc.inputsName'), t('calc.inputsEntered')], rows)];
    if (stationRows.length > 0) {
      page.push(dataTable(['#', ...columns.map(([, field]) => t(`calc.f.${field}`))], stationRows.map((row, index) => [figure(index + 1, 0), ...columns.map(([column]) => String(row[column] ?? '').trim())])));
    }
    return page;
  }

  // --- the bar that saves ----------------------------------------------------------------------------------------------------------
  const nameInput = h('input', { id: `${prefix}-save-name`, type: 'text', maxlength: 120, autocomplete: 'off', value: session.meta.name, 'aria-describedby': `${prefix}-save-name-error` });
  const nameError = h('p', { class: 'field-error', id: `${prefix}-save-name-error`, hidden: true });
  const projectSelect = h('select', { id: `${prefix}-save-project` }, h('option', { value: '' }, t('calc.save.noProject')));
  const notesInput = h('textarea', { id: `${prefix}-save-notes`, rows: 2 }, session.meta.notes);
  const status = h('p', { class: 'muted flush calc-status' });
  const message = h('p', { class: 'form-message', role: 'status' });
  const saveButton = h('button', { type: 'button', class: 'primary' });
  const saveNewButton = h('button', { type: 'button' }, t('calc.save.saveNew'));
  const newButton = h('button', { type: 'button' }, t('calc.save.new'));
  const printButton = h('button', { type: 'button' }, t('calc.save.print'));

  function showMessage(kind, text) {
    message.className = `form-message ${kind}`;
    message.textContent = text;
  }

  function refreshSaveBar() {
    const linked = session.meta.id !== null;
    saveButton.textContent = linked ? t('calc.save.update') : t('calc.save.save');
    saveNewButton.hidden = !linked;
    if (!linked) status.textContent = t('calc.status.new');
    else if (isChangedSinceSaved(tool)) status.textContent = t('calc.status.changed', { name: session.meta.name });
    else status.textContent = t('calc.status.saved', { name: session.meta.name });
  }

  nameInput.addEventListener('input', () => {
    session.meta.name = nameInput.value;
    nameError.hidden = true;
    printHost.replaceChildren(...buildPrintSummary());
  });
  projectSelect.addEventListener('change', () => {
    session.meta.projectId = projectSelect.value;
  });
  notesInput.addEventListener('input', () => {
    session.meta.notes = notesInput.value;
  });

  async function save(asNew) {
    nameError.hidden = true;
    const outcome = calculate(tool, state);
    if (!outcome.ok) return showMessage('error', t('calc.save.incomplete'));
    const updating = !asNew && session.meta.id !== null;
    try {
      const result = await saveCalculation(
        ctx.db,
        { tool, name: nameInput.value, projectId: session.meta.projectId, notes: session.meta.notes, state, summary: summaryOf(tool, outcome.result) },
        updating ? { id: session.meta.id } : {},
      );
      if (!result.ok) {
        const text = (error) => t(`err.${error.code}`, error.params ?? {});
        const onName = result.errors.find((error) => error.field === 'name');
        if (onName) {
          nameError.textContent = text(onName);
          nameError.hidden = false;
        }
        // The saved calculation was deleted somewhere else: the next save makes a new one.
        if (result.errors.some((error) => error.code === 'NOT_FOUND')) detachSaved(tool);
        refreshSaveBar();
        return showMessage('error', result.errors.filter((error) => error.field !== 'name').map(text).join(' ') || t('ep.fixFields'));
      }
      markSaved(tool, result.record);
      nameInput.value = result.record.name;
      refreshSaveBar();
      return showMessage('success', updating ? t('calc.save.updated', { name: result.record.name }) : t('calc.save.saved', { name: result.record.name }));
    } catch (error) {
      return showMessage('error', t('ep.failed', { message: error.message }));
    }
  }
  saveButton.addEventListener('click', () => save(false));
  saveNewButton.addEventListener('click', () => save(true));
  newButton.addEventListener('click', () => {
    if (!isPristine(tool) && !globalThis.confirm(t('calc.save.newConfirm'))) return;
    resetSession(tool);
    el.replaceChildren();
    mountCalculator(el, ctx, { tool });
  });
  printButton.addEventListener('click', () => globalThis.print());

  const saveBar = h(
    'section',
    { class: 'card calc-save no-print' },
    h('h3', {}, t('calc.save.title')),
    status,
    ctx.db
      ? [
          h('div', { class: 'form-grid' }, h('div', { class: 'field' }, h('label', { for: nameInput.id }, t('calc.save.name')), nameInput, nameError), h('div', { class: 'field' }, h('label', { for: projectSelect.id }, t('calc.save.project')), projectSelect)),
          h('div', { class: 'field' }, h('label', { for: notesInput.id }, t('calc.save.notes')), notesInput),
          h('div', { class: 'button-row' }, saveButton, saveNewButton, newButton, printButton),
          message,
        ]
      : [h('p', { class: 'muted' }, t('ep.noDb')), h('div', { class: 'button-row' }, newButton, printButton)],
  );

  if (ctx.db) {
    listRecords(ctx.db, projects).then(
      (list) => {
        for (const project of [...list].sort((a, b) => String(a.name).localeCompare(String(b.name), ctx.preferences.locale))) projectSelect.append(h('option', { value: project.id }, project.code ? `${project.name} (${project.code})` : project.name));
        projectSelect.value = session.meta.projectId;
      },
      () => {},
    );
  }

  // --- the page ---------------------------------------------------------------------------------------------------------------------
  el.append(
    h(
      'div',
      { class: 'calc', 'data-tool': tool },
      h('h2', { class: 'sr-only' }, t(`opt.calc.${tool}`)),
      h('p', { class: 'muted calc-intro no-print' }, t(`calc.intro.${tool}`)),
      h('div', { class: 'calc-top' }, h('section', { class: 'card calc-inputs no-print' }, formHost), h('section', { class: 'card calc-out', 'aria-label': t('calc.result') }, headline)),
      details,
      saveBar,
      printHost,
      live,
    ),
  );
  drawForm();
  update();
}

/**
 * A tab that holds several calculators behind a switch (the three shapes of timber; solid timber or sheets). Which one is
 * showing is kept with the sessions, so coming back to the tab, or opening a saved calculation of another one, finds the
 * right calculator.
 * @param {{ group: string, tools: string[], legend: string }} options
 */
export function mountToolSwitch(el, ctx, { group, tools, legend }) {
  const body = h('div', { class: 'calc-switch-body' });
  const name = `calc-switch-${group}`;
  const show = (tool) => {
    chooseTool(group, tool);
    body.replaceChildren();
    mountCalculator(body, ctx, { tool });
  };
  const options = tools.map((tool) => {
    const input = h('input', { type: 'radio', name, id: `${name}-${tool}`, value: tool, checked: chosenTool(group) === tool });
    input.addEventListener('change', () => {
      if (input.checked) show(tool);
    });
    return h('label', { class: 'segment' }, input, h('span', {}, t(`opt.calc.${tool}`)));
  });
  el.append(
    h('fieldset', { class: 'field choice calc-switch no-print' }, h('legend', { id: `${name}-legend` }, legend), h('div', { class: 'segmented', role: 'radiogroup', 'aria-labelledby': `${name}-legend` }, options)),
    body,
  );
  show(chosenTool(group));
}
