import { h } from '../../utils/dom.js';
import { t, formatNumber } from '../../i18n/index.js';
import { PackingError, validateLayout, withCutAnalysis } from '../../engines/packing.js';
import { draftToInput, jobToDraft, recordToDraft } from '../../engines/job.js';
import { startUnit } from '../../engines/dimension.js';
import { renderTabs } from '../../ui/tabs.js';
import { takeCuttingHandoff } from '../../services/handoff.js';
import { runPacking } from './run.js';
import { state, draftKey, seedDraft, STORE } from './state.js';
import { renderParameters } from './parameters.js';
import { renderParts } from './parts-tab.js';
import { renderResults } from './results-tab.js';
import { renderSaved } from './saved-tab.js';

/*
 * The cutting page has four tabs, in the order of a SketchCut session: Parameters (the three cutting methods first, then the
 * sheet and the blade), Parts, Results and the layouts saved on this device. This file holds what the tabs share: the state of
 * the page, the messages, the calculation and opening a saved layout.
 */

const FIELD_KEYS = {
  sheetLength: 'cut.sheetLength',
  sheetWidth: 'cut.sheetWidth',
  kerf: 'cut.kerf',
  margin: 'cut.margin',
  maxSheets: 'cut.maxSheets',
  minRemnant: 'cut.minRemnant',
  partLength: 'cut.partLength',
  partWidth: 'cut.partWidth',
  partQuantity: 'cut.partQuantity',
};

/** The fields that live in the parts table; a problem in one of them is shown on the Parts tab. */
const PARTS_FIELDS = new Set(['parts', 'partLength', 'partWidth', 'partQuantity']);

function describeProblem(error) {
  if (error.field === 'parts') return t('cut.err.noParts');
  const label = t(FIELD_KEYS[error.field] ?? error.field);
  const where = error.row ? t('cut.where', { field: label, row: error.row }) : label;
  return t(`cut.err.${error.code}`, { where });
}

function engineProblems(error) {
  if (!(error instanceof PackingError)) return [{ kind: 'error', text: t('cut.err.engine', { message: error.message }) }];
  if (error.code !== 'INVALID_INPUT') return [{ kind: 'error', text: t('cut.err.engine', { message: error.message }) }];
  return error.details.map((detail) => ({
    kind: 'error',
    text: detail.code === 'MARGIN_TOO_LARGE' ? t('cut.err.marginTooLarge') : t('cut.err.engine', { message: `${detail.path} ${detail.code}` }),
  }));
}

/** What a result keeps of the draft it was calculated from: the sizes and the units they were typed in. The name belongs to the saved layout. */
function snapshotOf(draft) {
  const copy = structuredClone(draft);
  delete copy.name;
  return copy;
}

/** A job handed over from the parts or cut list pages replaces the draft once; nothing is calculated until the person asks. */
function applyHandoff(unit) {
  const job = takeCuttingHandoff();
  if (!job) return null;
  state.draft = jobToDraft(job, unit);
  state.input = null;
  state.result = null;
  state.calcDraft = null;
  state.calcKey = null;
  state.saved = null;
  state.pasteText = '';
  state.pasteUnit = null;
  return job;
}

export function render(outlet, ctx) {
  const unit = startUnit(ctx.preferences.unit);
  seedDraft(unit);
  const handedOver = applyHandoff(unit);
  if (handedOver) {
    state.messages = [{ kind: 'success', text: t('cut.handoff', { name: handedOver.name ?? '', count: handedOver.rows.length }) }];
    if (!handedOver.sheet) state.messages.push({ kind: 'warning', text: t('cut.handoffNoSheet') });
  }
  const fmt = (value, digits = 2) => formatNumber(value, { numerals: ctx.preferences.numerals, maximumFractionDigits: digits });
  const percent = (ratio) => `${fmt(ratio * 100, 1)}%`;
  const alive = () => outlet.isConnected;

  /* Messages are shown once, by whichever tab is open, and are gone when the person moves on. */
  const fillMessages = (box) => {
    box.replaceChildren(...state.messages.map((message) => h('p', { class: `form-message ${message.kind}`, role: message.kind === 'error' ? 'alert' : 'status' }, message.text)));
    state.messages = [];
  };

  const page = {
    ctx,
    fmt,
    percent,
    current: 'parameters',
    controller: null,
    box: null,
    refreshSaved: null,
    messagesBox() {
      const box = h('div', { class: 'stack', id: 'cut-messages' });
      page.box = box;
      fillMessages(box);
      return box;
    },
    showMessages() {
      if (page.box?.isConnected) fillMessages(page.box);
    },
    say(kind, text) {
      state.messages = [{ kind, text }];
      page.showMessages();
    },
    calculate,
    loadSaved,
    openSaved,
  };

  /* ---------- saved layouts ---------- */

  async function loadSaved() {
    if (!ctx.db) {
      state.saved = [];
      return;
    }
    const records = await ctx.db.getAll(STORE);
    const saved = [];
    let damaged = 0;
    for (const record of records) {
      if (record?.input && Array.isArray(record.input.parts) && record.input.sheet && typeof record.name === 'string') saved.push(record);
      else damaged += 1;
    }
    saved.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    state.saved = saved;
    state.damaged = damaged;
    if (alive()) page.refreshSaved?.();
  }

  /**
   * Opens a saved layout. A layout saved before the cut analysis existed gets it now, from its own inputs. Whatever comes
   * out is checked again, as every result is; a layout that does not match its inputs is opened for editing only.
   */
  function openSaved(record) {
    state.draft = recordToDraft(record);
    state.pasteUnit = null;
    let result = null;
    let problems = ['missing'];
    if (record.result && Array.isArray(record.result.sheets)) {
      try {
        result = record.result.sheets.every((sheet) => sheet.cuts !== undefined) ? record.result : withCutAnalysis(record.input, record.result);
        problems = validateLayout(record.input, result);
      } catch {
        problems = ['unreadable'];
      }
    }
    if (problems.length === 0) {
      state.input = record.input;
      state.result = result;
      state.calcDraft = snapshotOf(state.draft);
      state.calcKey = draftKey(state.draft);
      state.messages = [{ kind: 'success', text: t('cut.opened', { name: record.name }) }];
      page.controller.select('results');
    } else {
      state.input = null;
      state.result = null;
      state.messages = [{ kind: 'error', text: t('cut.openCheckFailed', { name: record.name }) }];
      page.controller.select('parameters');
    }
  }

  /* ---------- calculate ---------- */

  async function calculate(button) {
    if (state.busy) return;
    const built = draftToInput(state.draft);
    if (!built.ok) {
      state.messages = built.errors.map((error) => ({ kind: 'error', text: describeProblem(error) }));
      const target = PARTS_FIELDS.has(built.errors[0].field) ? 'parts' : 'parameters';
      if (target === page.current) page.showMessages();
      else page.controller.select(target);
      return;
    }
    state.busy = true;
    const label = button.textContent;
    button.disabled = true;
    button.textContent = t('cut.calculating');
    let succeeded = false;
    try {
      const result = await runPacking(built.input);
      const problems = validateLayout(built.input, result);
      if (problems.length > 0) {
        state.result = null;
        state.input = null;
        state.messages = [{ kind: 'error', text: t('cut.err.internal', { count: fmt(problems.length, 0) }) }];
      } else {
        state.input = built.input;
        state.result = result;
        state.calcDraft = snapshotOf(state.draft);
        state.calcKey = draftKey(state.draft);
        state.messages = [];
        succeeded = true;
      }
    } catch (error) {
      state.result = null;
      state.input = null;
      state.messages = engineProblems(error);
    } finally {
      state.busy = false;
    }
    if (!alive()) return;
    button.disabled = false;
    button.textContent = label;
    if (succeeded) {
      page.controller.select('results');
      outlet.querySelector('#cut-result')?.scrollIntoView?.({ block: 'start' });
    } else {
      page.showMessages();
    }
  }

  /* ---------- the page ---------- */

  const tab = (id, titleKey, draw) => ({
    id,
    title: t(titleKey),
    render: (el) => {
      page.current = id;
      draw(el, page);
    },
  });

  page.controller = renderTabs(outlet, ctx, {
    id: 'cutting',
    title: t('cut.title'),
    note: t('cut.intro'),
    initial: handedOver ? 'parameters' : null,
    tabs: [tab('parameters', 'cut.tab.parameters', renderParameters), tab('parts', 'cut.tab.parts', renderParts), tab('results', 'cut.tab.results', renderResults), tab('saved', 'cut.tab.saved', renderSaved)],
  });

  loadSaved().catch(() => {
    state.saved = [];
    if (alive()) page.refreshSaved?.();
  });
}
