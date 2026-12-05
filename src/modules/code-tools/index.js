import { h } from '../../utils/dom.js';
import { t } from '../../i18n/index.js';
import { parseNumber } from '../../utils/number.js';
import { MAX_CODE_LENGTH, QR_LEVELS, CodeError } from '../../engines/codes.js';
import { codeImage, IMAGE_LIMITS } from '../../engines/code-image.js';
import { toDom, toSvgFile } from '../../engines/svg.js';
import { downloadText, safeFileName } from '../../utils/download.js';
import { printTrees } from '../identification/print.js';
import { printLayout } from '../../engines/label-print.js';

/** One page for both tools. The route says which: Barcode (Code 128) or QR code. Page state survives language changes. */
const saved = { barcode: { text: '', width: '60', height: '20', showText: true }, qr: { text: '', size: '40', level: 'M', showText: true } };

export function render(outlet, ctx) {
  const kind = ctx.route?.moduleId === 'qr' ? 'qr' : 'barcode';
  const state = saved[kind];
  const preview = h('div', { class: 'code-preview', 'aria-live': 'polite' });
  const buttons = h('div', { class: 'button-row no-print' });
  let current = null;

  const field = (id, labelText, value, onInput, { dir = 'ltr', maxlength } = {}) => {
    const input = h('input', { id, type: 'text', value, autocomplete: 'off', dir, maxlength });
    input.addEventListener('input', () => onInput(input.value));
    return h('div', { class: 'field' }, h('label', { for: id }, h('span', {}, labelText)), input);
  };
  const redraw = () => {
    current = null;
    preview.replaceChildren();
    buttons.replaceChildren();
    if (state.text.trim() === '') {
      preview.append(h('p', { class: 'muted' }, t('code.enter')));
      return;
    }
    const text = state.text; // exactly as typed: spaces inside a code are part of it
    try {
      const options = kind === 'qr' ? { size: parseNumber(state.size), level: state.level, showText: state.showText } : { width: parseNumber(state.width), height: parseNumber(state.height), showText: state.showText };
      if (Object.values(options).some((value) => typeof value === 'number' && Number.isNaN(value))) throw new RangeError('NaN');
      current = codeImage(kind, text, options);
    } catch (error) {
      let message;
      if (error instanceof CodeError) message = t(`code.err.${error.code}`, { max: MAX_CODE_LENGTH });
      else if (error instanceof RangeError) message = kind === 'qr' ? t('code.err.sizeQr', rangeParams(kind)) : t('code.err.sizeBarcode', rangeParams(kind));
      else message = t('ep.failed', { message: error.message });
      preview.append(h('p', { class: 'form-message error', role: 'alert' }, message));
      return;
    }
    const svg = toDom(current.tree);
    svg.setAttribute('style', 'max-width:100%;height:auto');
    preview.append(h('div', { class: 'code-frame' }, svg));
    for (const warning of current.warnings) preview.append(h('p', { class: 'form-message warning', role: 'status' }, t(`lbl.warn.${warning.code}`, { mm: warning.moduleMm })));
    buttons.append(
      h('button', { type: 'button', id: 'code-svg', onclick: () => downloadText(`${kind}-${safeFileName(text, 'code')}.svg`, toSvgFile(current.tree), 'image/svg+xml;charset=utf-8') }, t('code.downloadSvg')),
      h('button', { type: 'button', id: 'code-print', onclick: () => printTrees([current.tree], printLayout('roll', current)) }, t('code.print')),
    );
  };

  const fields = [field('code-text', t('code.text'), state.text, (value) => ((state.text = value), redraw()), { maxlength: MAX_CODE_LENGTH })];
  if (kind === 'qr') {
    const level = h('select', { id: 'code-level' }, QR_LEVELS.map((value) => h('option', { value, selected: value === state.level }, t(`code.level.${value}`))));
    level.addEventListener('change', () => ((state.level = level.value), redraw()));
    fields.push(field('code-size', t('code.size'), state.size, (value) => ((state.size = value), redraw())), h('div', { class: 'field' }, h('label', { for: 'code-level' }, h('span', {}, t('code.level'))), level));
  } else {
    fields.push(field('code-width', t('code.width'), state.width, (value) => ((state.width = value), redraw())), field('code-height', t('code.height'), state.height, (value) => ((state.height = value), redraw())));
  }
  const showText = h('input', { id: 'code-show-text', type: 'checkbox', checked: state.showText });
  showText.addEventListener('change', () => ((state.showText = showText.checked), redraw()));

  outlet.append(
    h('header', { class: 'page-header no-print' }, h('h1', {}, t(`module.${kind}`)), h('p', { class: 'muted' }, t(kind === 'qr' ? 'code.qrNote' : 'code.barcodeNote', { max: MAX_CODE_LENGTH }))),
    h(
      'section',
      { class: 'card stack no-print' },
      h('div', { class: 'form-grid' }, fields),
      h('label', { class: 'checkbox', for: 'code-show-text' }, showText, h('span', {}, t('code.showText'))),
      h('p', { class: 'muted flush' }, t('code.scanNote')),
    ),
    h('section', { class: 'card stack' }, preview, buttons),
  );
  redraw();
}

function rangeParams(kind) {
  const lim = IMAGE_LIMITS[kind];
  return kind === 'qr' ? { min: lim.minSize, max: lim.maxSize } : { minW: lim.minWidth, maxW: lim.maxWidth, minH: lim.minHeight, maxH: lim.maxHeight };
}

