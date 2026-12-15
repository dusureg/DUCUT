import { h } from '../utils/dom.js';
import { t, formatFigure, formatMoney, formatNumber } from '../i18n/index.js';
import { fromBase, UNITS } from '../engines/units.js';
import { OUTPUT_UNITS, figuresOf, splitNotes } from '../services/calc-forms.js';
import { readout } from './components.js';
import { dataTable } from './production.js';
import { stationColumns } from './calc-fields.js';

/**
 * The output side of a calculator page: what is said while the inputs are not complete, the plates, and the details under
 * them. Everything here only draws a result that the calculator has already produced; no figure is worked out here except
 * a conversion into the unit the person chose to read it in.
 */

const label = (key) => t(`calc.f.${key}`);
const symbol = (unit) => t(`calc.sym.${unit}`);

/** Figures are read to four significant digits on the plates and to six in the steps. */
export const PLATE_DIGITS = 4;
export const STEP_DIGITS = 6;

export const figureFormatter = (ctx) => (value, significant = PLATE_DIGITS) => formatFigure(value, { numerals: ctx.preferences.numerals, significant });

/** The text for a mistake the calculator reported. The numbers in it are shown in the chosen digits. */
export function errorMessage(ctx, error) {
  const figure = figureFormatter(ctx);
  const params = { ...(error.params ?? {}) };
  if (error.code === 'TOO_LARGE') {
    params.limit = `${figure(params.limit)}${params.unit ? ` ${symbol(params.unit)}` : ''}`;
  } else {
    for (const key of ['min', 'max', 'limit']) if (typeof params[key] === 'number') params[key] = figure(params[key]);
  }
  return t(`calc.err.${error.code}`, params);
}

/** The name of a field a missing value or a mistake is reported against, for a sentence ("Enter: length, width"). */
function nameOfField(ctx, state, field) {
  const match = /^rows\.(\d+)\.(\w+)$/.exec(field);
  if (!match) return label(field);
  const column = stationColumns(state.values).find(([name]) => name === match[2]);
  const figure = figureFormatter(ctx);
  return t('calc.stationItem', { row: figure(Number(match[1]) + 1), column: column ? label(column[1]) : match[2] });
}

/** "Enter: length, width." for the values that are still missing. */
export function promptText(ctx, state, missing) {
  const items = [];
  for (const entry of missing) {
    const text = entry.code === 'REQUIRED' ? nameOfField(ctx, state, entry.field) : t(`calc.need.${entry.code}`);
    if (!items.includes(text)) items.push(text);
  }
  const MAX = 6;
  const shown = items.slice(0, MAX).join(t('calc.listSeparator'));
  return t('calc.enter', { list: items.length > MAX ? `${shown}${t('calc.listMore')}` : shown });
}

/** The text of a warning, with the sizes in the chosen digits. */
export function warningMessage(ctx, state, warning) {
  const figure = figureFormatter(ctx);
  const params = { ...(warning.params ?? {}) };
  if (warning.code === 'UNUSUAL_SIZE') {
    const row = params.row === undefined ? '' : ` (${t('calc.row', { row: figure(params.row) })})`;
    return t('calc.warn.UNUSUAL_SIZE', { field: `${label(params.field)}${row}`, value: figure(params.value), unit: symbol(params.unit), size: params.tooSmall ? t('calc.size.small') : t('calc.size.large') });
  }
  if (warning.code === 'RANGE_ONLY') return t('calc.warn.RANGE_ONLY', { from: `${figure(params.from)} ${symbol('m')}`, to: `${figure(params.to)} ${symbol('m')}` });
  return t(`calc.warn.${warning.code}`, params);
}

// --- while the result is not there ---------------------------------------------------------------------------------------

/** What the plates area says while the calculator cannot give a result yet. Mistakes are marked at their fields. */
export function buildWaiting(ctx, state, outcome) {
  const lines = [];
  if (outcome.missing.length > 0) lines.push(h('p', { class: 'calc-prompt' }, promptText(ctx, state, outcome.missing)));
  if (outcome.problems.length > 0) {
    lines.push(h('p', { class: 'calc-prompt calc-fix' }, t('calc.fix')));
    // A mistake that the form has no field for (it should not happen) is written here so it is never lost.
    for (const problem of outcome.problems.filter((entry) => entry.unplaced)) lines.push(h('p', { class: 'field-error' }, errorMessage(ctx, problem)));
  }
  return h('div', { class: 'calc-waiting' }, lines);
}

// --- the plates -------------------------------------------------------------------------------------------------------

/** The text of a plate's label: "Volume of all 10 pieces". */
function plateLabel(ctx, figureSpec, result) {
  return t(`calc.fig.${figureSpec.id}`, { count: formatNumber(result.quantity ?? 1, { numerals: ctx.preferences.numerals, maximumFractionDigits: 0 }) });
}

/**
 * The plates with the figures, and the two lists that pick the unit to read the volume and the weight in.
 * `onUnit(key, unit)` is called when one of them changes.
 */
export function buildPlates(ctx, tool, state, result, onUnit) {
  const figure = figureFormatter(ctx);
  const specs = figuresOf(tool, result);
  const picks = [];
  for (const [kind, key, list] of [['volume', 'volumeOut', OUTPUT_UNITS.volume], ['mass', 'massOut', OUTPUT_UNITS.mass]]) {
    if (!specs.some((spec) => spec.kind === kind)) continue;
    const select = h('select', { id: `calc-${key}`, 'data-name': key }, list.map((unit) => h('option', { value: unit }, symbol(unit))));
    select.value = list.includes(state.values[key]) ? state.values[key] : list[0];
    select.addEventListener('change', () => onUnit(key, select.value));
    picks.push(h('div', { class: 'field inline calc-pick' }, h('label', { for: `calc-${key}` }, t(`calc.show.${kind}`)), select));
  }

  const plates = specs.map((spec) => {
    let value;
    let unit = null;
    if (spec.kind === 'volume' || spec.kind === 'mass') {
      const chosen = state.values[spec.kind === 'volume' ? 'volumeOut' : 'massOut'];
      const list = OUTPUT_UNITS[spec.kind];
      unit = list.includes(chosen) ? chosen : list[0];
      value = figure(fromBase(spec.base, unit));
      unit = symbol(unit);
    } else if (spec.kind === 'area') {
      value = figure(spec.base);
      unit = symbol('m2');
    } else if (spec.kind === 'money') {
      value = formatMoney(spec.base, { numerals: ctx.preferences.numerals });
      unit = spec.currency;
    } else {
      value = formatNumber(spec.base, { numerals: ctx.preferences.numerals, maximumFractionDigits: 0 });
    }
    return readout({ label: plateLabel(ctx, spec, result), value, unit });
  });
  return h('div', { class: 'calc-plates' }, picks.length > 0 ? h('div', { class: 'calc-picks no-print' }, picks) : null, h('div', { class: 'readout-grid' }, plates));
}

// --- the details under the plates ---------------------------------------------------------------------------------------------

/** A section that opens and closes; whether it is open is remembered by the page, so drawing the results again keeps it. */
function section(id, title, content, { isOpen, onToggle, open = false }) {
  const details = h('details', { class: 'calc-more', 'data-id': id }, h('summary', {}, title), h('div', { class: 'calc-more-body' }, content));
  details.open = isOpen(id, open);
  details.addEventListener('toggle', () => onToggle(id, details.open));
  return details;
}

function stepsTable(ctx, steps) {
  const figure = figureFormatter(ctx);
  const unitText = (unit) => (unit === '' ? '' : Object.hasOwn(UNITS, unit) ? ` ${symbol(unit)}` : ` ${unit}`);
  const rows = steps.map((step) => [
    t(`calc.step.${step.id}`),
    h('span', { class: 'formula', dir: 'ltr' }, step.formula),
    h('span', { class: 'formula', dir: 'ltr' }, step.expression.map((part) => (typeof part === 'number' ? figure(part, STEP_DIGITS) : part)).join(' ')),
    h('span', { class: 'formula', dir: 'ltr' }, `${figure(step.result, STEP_DIGITS)}${unitText(step.unit)}`),
  ]);
  return dataTable([t('calc.stepsStep'), t('calc.stepsFormula'), t('calc.stepsNumbers'), t('calc.stepsResult')], rows);
}

function inputsTable(ctx, used) {
  const figure = figureFormatter(ctx);
  const rows = used.map((item) => [
    item.kind ? `${label(item.key)} (${t(`calc.opt.middleKind.${item.kind}`)})` : label(item.key),
    h('span', { dir: 'ltr' }, `${figure(item.value, STEP_DIGITS)} ${symbol(item.unit)}`),
    h('span', { dir: 'ltr' }, `${figure(item.base, STEP_DIGITS)} ${symbol(item.baseUnit)}`),
  ]);
  return dataTable([t('calc.inputsName'), t('calc.inputsEntered'), t('calc.inputsSi')], rows, { numeric: [1, 2] });
}

function otherUnits(ctx, tool, result) {
  const figure = figureFormatter(ctx);
  const specs = figuresOf(tool, result);
  const blocks = [];
  for (const kind of ['volume', 'mass']) {
    const own = specs.filter((spec) => spec.kind === kind);
    if (own.length === 0) continue;
    const list = OUTPUT_UNITS[kind];
    blocks.push(dataTable([t(`calc.show.${kind}`), ...list.map(symbol)], own.map((spec) => [plateLabel(ctx, spec, result), ...list.map((unit) => figure(fromBase(spec.base, unit)))]), { numeric: list.map((_, i) => i + 1) }));
  }
  return blocks.length > 0 ? h('div', { class: 'stack' }, blocks) : null;
}

function segmentsTable(ctx, result) {
  const figure = figureFormatter(ctx);
  const rows = result.segments.map((segment) => [figure(segment.index, 0), figure(segment.from), figure(segment.to), figure(segment.length), figure(segment.startAreaM2), figure(segment.endAreaM2), figure(segment.volumeM3)]);
  return h(
    'div',
    { class: 'stack' },
    h('p', { class: 'muted flush' }, t('calc.segmentsNote', { length: `${figure(result.measuredLengthM)} ${symbol('m')}` })),
    dataTable(['#', `${t('calc.seg.from')} (${symbol('m')})`, `${t('calc.seg.to')} (${symbol('m')})`, `${t('calc.seg.length')} (${symbol('m')})`, `${t('calc.seg.startArea')} (${symbol('m2')})`, `${t('calc.seg.endArea')} (${symbol('m2')})`, `${t('calc.seg.volume')} (${symbol('m3')})`], rows, { numeric: [0, 1, 2, 3, 4, 5, 6] }),
  );
}

/** The table of the four log formulas: the volume of each, and how far each is from Newton's. */
export function methodsTable(ctx, state, result) {
  const figure = figureFormatter(ctx);
  const unit = OUTPUT_UNITS.volume.includes(state.values.volumeOut) ? state.values.volumeOut : OUTPUT_UNITS.volume[0];
  const percent = (value) => `${value > 0 ? '+' : ''}${formatNumber(value, { numerals: ctx.preferences.numerals, maximumFractionDigits: 1 })} %`;
  const rows = result.methods.map((method) => [
    h('span', {}, h('strong', {}, t(`calc.method.${method.id}`)), h('br'), h('span', { class: 'muted' }, t(`calc.methodNote.${method.id}`))),
    method.available ? figure(fromBase(method.volumePerLogM3, unit)) : h('span', { class: 'muted' }, t('calc.needs', { list: method.missing.map(label).join(t('calc.listSeparator')) })),
    method.available ? figure(fromBase(method.totalVolumeM3, unit)) : '—',
    method.available && method.differenceFromNewtonPct !== null ? percent(method.differenceFromNewtonPct) : '—',
  ]);
  return dataTable([t('calc.methodName'), `${t('calc.methodPerLog')} (${symbol(unit)})`, `${t('calc.methodTotal')} (${symbol(unit)})`, t('calc.methodDifference')], rows, { numeric: [1, 2, 3] });
}

/**
 * Everything under the plates. `memory` is `{ isOpen(id, fallback), onToggle(id, open) }`.
 * @returns {HTMLElement[]}
 */
export function buildDetails(ctx, tool, state, result, memory) {
  const out = [];
  const { warnings, hints } = splitNotes(result);
  for (const warning of warnings) out.push(h('div', { class: 'notice warning', role: 'status' }, h('p', { class: 'flush' }, warningMessage(ctx, state, warning))));
  if (hints.length > 0) out.push(h('ul', { class: 'calc-hints muted' }, hints.map((hint) => h('li', {}, t(`calc.hint.${hint.code}`)))));

  if (tool === 'log') {
    out.push(h('section', { class: 'card' }, h('h3', {}, t('calc.methodsTitle')), methodsTable(ctx, state, result), h('p', { class: 'muted flush' }, result.comparedWith === 'newton' ? t('calc.methodsBaseline') : t('calc.methodsNoBaseline'))));
    if (result.barkDeductionM > 0) out.push(h('p', { class: 'muted flush' }, t('calc.barkApplied', { deduction: `${figureFormatter(ctx)(result.barkDeductionM * 1000)} ${symbol('mm')}` })));
  }

  if (result.limitations.length > 0) {
    out.push(h('section', { class: 'card calc-limits' }, h('h3', {}, t('calc.limitsTitle')), h('ul', {}, result.limitations.map((code) => h('li', {}, t(`calc.limit.${code}`))))));
  }

  const units = tool === 'log' ? null : otherUnits(ctx, tool, result);
  if (units) out.push(section('units', t('calc.otherUnits'), units, memory));
  if (tool === 'irregular') out.push(section('segments', t('calc.segmentsTitle'), segmentsTable(ctx, result), memory));

  const stepBlocks = [];
  if ((result.inputsUsed ?? []).length > 0) stepBlocks.push(h('div', { class: 'stack' }, h('h4', {}, t('calc.inputsTitle')), inputsTable(ctx, result.inputsUsed)));
  if (tool === 'log') {
    for (const method of result.methods.filter((item) => item.available)) stepBlocks.push(h('div', { class: 'stack' }, h('h4', {}, t(`calc.method.${method.id}`)), stepsTable(ctx, method.details)));
  } else {
    stepBlocks.push(stepsTable(ctx, result.details));
  }
  stepBlocks.push(h('p', { class: 'muted flush' }, t('calc.roundingNote', { plate: formatNumber(PLATE_DIGITS, { numerals: ctx.preferences.numerals, maximumFractionDigits: 0 }), steps: formatNumber(STEP_DIGITS, { numerals: ctx.preferences.numerals, maximumFractionDigits: 0 }) })));
  out.push(section('steps', t('calc.stepsTitle'), h('div', { class: 'stack' }, stepBlocks), memory));
  return out;
}

/** A line for a screen reader that says what the result is now (kept short: it is read out each time it changes). */
export function announcement(ctx, tool, state, outcome) {
  if (!outcome.ok) return outcome.problems.length > 0 ? t('calc.fix') : promptText(ctx, state, outcome.missing);
  const figure = figureFormatter(ctx);
  return figuresOf(tool, outcome.result)
    .map((spec) => {
      if (spec.kind === 'volume' || spec.kind === 'mass') {
        const chosen = state.values[spec.kind === 'volume' ? 'volumeOut' : 'massOut'];
        const unit = OUTPUT_UNITS[spec.kind].includes(chosen) ? chosen : OUTPUT_UNITS[spec.kind][0];
        return `${plateLabel(ctx, spec, outcome.result)}: ${figure(fromBase(spec.base, unit))} ${symbol(unit)}`;
      }
      if (spec.kind === 'money') return `${plateLabel(ctx, spec, outcome.result)}: ${formatMoney(spec.base, { numerals: ctx.preferences.numerals })} ${spec.currency}`;
      return `${plateLabel(ctx, spec, outcome.result)}: ${spec.kind === 'area' ? `${figure(spec.base)} ${symbol('m2')}` : formatNumber(spec.base, { numerals: ctx.preferences.numerals, maximumFractionDigits: 0 })}`;
    })
    .join('. ');
}
