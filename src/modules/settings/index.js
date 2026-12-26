import { h } from '../../utils/dom.js';
import { t, LOCALES } from '../../i18n/index.js';
import { PREFERENCE_OPTIONS } from '../../config/preferences.js';
import { renderDataPanel } from './data-panel.js';
import { renderRepositoryPanels } from './repository-panel.js';

function select(name, options, selected) {
  return h(
    'select',
    { name, id: `pref-${name}` },
    options.map(([value, label]) => h('option', { value, selected: value === selected ? 'selected' : undefined }, label)),
  );
}

export function render(outlet, ctx) {
  const prefs = ctx.preferences;

  const locale = select('locale', Object.values(LOCALES).map((entry) => [entry.code, entry.label]), prefs.locale);
  const theme = select('theme', PREFERENCE_OPTIONS.theme.map((value) => [value, t(`settings.theme.${value}`)]), prefs.theme);
  const numerals = select('numerals', PREFERENCE_OPTIONS.numerals.map((value) => [value, t(`settings.numerals.${value}`)]), prefs.numerals);
  const unit = select('unit', PREFERENCE_OPTIONS.unit.map((value) => [value, t(`settings.unit.${value}`)]), prefs.unit);

  const field = (labelKey, control, helpKey = null) => h('label', { class: 'field', for: control.id }, h('span', {}, t(labelKey)), control, helpKey ? h('small', { class: 'muted' }, t(helpKey)) : null);

  const form = h(
    'form',
    {
      class: 'card form',
      onsubmit: (event) => {
        event.preventDefault();
        ctx.updatePreferences({ locale: locale.value, theme: theme.value, numerals: numerals.value, unit: unit.value });
      },
    },
    field('settings.language', locale),
    field('settings.theme', theme),
    field('settings.numerals', numerals),
    field('settings.unit', unit, 'settings.unitNote'),
    h('button', { type: 'submit', class: 'primary' }, t('settings.save')),
  );

  const warnings = ctx.warnings?.length
    ? h('section', { class: 'card warning' }, h('h2', {}, t('settings.warnings')), h('ul', {}, ctx.warnings.map((text) => h('li', {}, text))))
    : null;

  // Node.append() turns null into the text "null", so optional nodes are spread in only when present.
  outlet.append(
    h('header', { class: 'page-header' }, h('h1', {}, t('settings.title')), h('p', { class: 'muted' }, t('settings.storageNote'))),
    form,
    ...(warnings ? [warnings] : []),
    renderDataPanel(ctx),
    ...renderRepositoryPanels(ctx),
  );
}
