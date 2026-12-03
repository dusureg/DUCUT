import { h } from '../../utils/dom.js';
import { t, formatNumber } from '../../i18n/index.js';
import {
  buildExport,
  serializeExport,
  parseExport,
  importExport,
  totalRecords,
  exportFileName,
  EXCHANGED_STORES,
} from '../../services/data-exchange.js';
import { messageBox, setMessage, sectionCard } from './form-helpers.js';

/** Export the whole database to a JSON file, or import a file made by this app. */
export function renderDataPanel(ctx) {
  const format = (value) => formatNumber(value, { numerals: ctx.preferences.numerals });
  const message = messageBox();
  const summary = h('div', { class: 'import-summary' });
  const fileInput = h('input', { type: 'file', id: 'import-file', accept: '.json,application/json' });
  const mergeRadio = h('input', { type: 'radio', name: 'import-mode', id: 'import-merge', value: 'merge', checked: true });
  const replaceRadio = h('input', { type: 'radio', name: 'import-mode', id: 'import-replace', value: 'replace' });
  const importButton = h('button', { type: 'button', class: 'primary', disabled: true }, t('data.import'));
  const exportButton = h('button', { type: 'button' }, t('data.export'));
  let pending = null;

  exportButton.addEventListener('click', async () => {
    if (!ctx.db) {
      setMessage(message, 'error', t('data.noDb'));
      return;
    }
    try {
      const envelope = await buildExport(ctx.db);
      const url = URL.createObjectURL(new Blob([serializeExport(envelope)], { type: 'application/json' }));
      const link = h('a', { href: url, download: exportFileName() });
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage(
        message,
        'success',
        t('data.exported', { records: format(totalRecords(envelope.stores)), stores: format(EXCHANGED_STORES.length) }),
      );
    } catch (error) {
      setMessage(message, 'error', t('data.failed', { message: error.message }));
    }
  });

  fileInput.addEventListener('change', async () => {
    pending = null;
    importButton.disabled = true;
    summary.replaceChildren();
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      const envelope = parseExport(await file.text());
      pending = envelope;
      const counts = EXCHANGED_STORES.map((name) => h('li', {}, `${name}: ${format(envelope.stores[name].length)}`));
      summary.append(
        h('p', {}, t('data.importSummary', {
          date: envelope.exportedAt.slice(0, 10),
          records: format(totalRecords(envelope.stores)),
          stores: format(EXCHANGED_STORES.length),
        })),
        h('details', {}, h('summary', {}, t('data.storeList')), h('ul', {}, counts)),
      );
      importButton.disabled = !ctx.db;
      setMessage(message, '', '');
    } catch (error) {
      setMessage(message, 'error', t('data.invalidFile', { message: error.message }));
    }
  });

  importButton.addEventListener('click', async () => {
    if (!pending || !ctx.db) return;
    const mode = replaceRadio.checked ? 'replace' : 'merge';
    if (mode === 'replace' && !window.confirm(t('data.importConfirmReplace'))) return;
    importButton.disabled = true;
    try {
      const result = await importExport(ctx.db, pending, { mode });
      pending = null;
      fileInput.value = '';
      ctx.refresh({ kind: 'success', key: 'data.imported', params: { records: format(result.records) } });
    } catch (error) {
      importButton.disabled = false;
      setMessage(message, 'error', t('data.failed', { message: error.message }));
    }
  });

  return sectionCard(
    t('data.title'),
    t('data.intro'),
    h('div', { class: 'button-row' }, exportButton),
    h('hr'),
    h('label', { class: 'field', for: 'import-file' }, h('span', {}, t('data.importPick')), fileInput),
    h(
      'fieldset',
      { class: 'radio-group' },
      h('legend', {}, t('data.importMode')),
      h('label', { class: 'checkbox', for: 'import-merge' }, mergeRadio, h('span', {}, t('data.modeMerge'))),
      h('label', { class: 'checkbox', for: 'import-replace' }, replaceRadio, h('span', {}, t('data.modeReplace'))),
    ),
    summary,
    h('div', { class: 'button-row' }, importButton),
    message,
  );
}
