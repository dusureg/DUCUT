import { h } from '../../utils/dom.js';
import { t } from '../../i18n/index.js';
import { state, STORE } from './state.js';

/** Fourth tab: the layouts saved on this device. Opening one fills every tab and goes to its results. */
export function renderSaved(el, page) {
  const { ctx, fmt } = page;

  const list = () => {
    if (!ctx.db) return h('p', { class: 'muted' }, t('cut.noDb'));
    if (state.saved === null) return h('p', { class: 'loading' }, t('app.loading'));
    if (state.saved.length === 0) return h('p', { class: 'muted' }, t('cut.noSaved'));
    return h(
      'ul',
      { class: 'link-list saved-list' },
      state.saved.map((record) =>
        h(
          'li',
          {},
          h('strong', {}, record.name),
          ' ',
          h('span', { class: 'muted' }, t('cut.savedMeta', { sheets: fmt(record.result?.stats?.sheetCount ?? 0, 0), date: String(record.updatedAt).slice(0, 10) })),
          ' ',
          h('button', { type: 'button', onclick: () => page.openSaved(record) }, t('cut.open')),
          ' ',
          h(
            'button',
            {
              type: 'button',
              onclick: async () => {
                if (!globalThis.confirm(t('cut.deleteConfirm', { name: record.name }))) return;
                try {
                  await ctx.db.remove(STORE, record.id);
                  await page.loadSaved();
                  page.say('success', t('cut.deleted'));
                } catch (error) {
                  page.say('error', t('cut.saveFailed', { message: error.message }));
                }
              },
            },
            t('cut.delete'),
          ),
        ),
      ),
    );
  };

  const draw = () => {
    el.replaceChildren(
      page.messagesBox(),
      h('section', { class: 'card stack no-print', id: 'cut-saved' }, h('h2', {}, t('cut.savedList')), list(), state.damaged > 0 ? h('p', { class: 'warning' }, t('cut.damaged', { count: fmt(state.damaged, 0) })) : null),
    );
  };
  page.refreshSaved = () => {
    if (el.isConnected) draw();
  };
  draw();
}
