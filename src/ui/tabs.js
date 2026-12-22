import { h, appendChildren } from '../utils/dom.js';
import { t } from '../i18n/index.js';
import { icon } from './icons.js';
import { tabForKey, neighbourTab, swipeTab, shiftDirection } from './tab-logic.js';

const remembered = new Map(); // module id -> last tab id, so a refresh keeps the tab

// A swipe that starts on one of these is not a swipe: it selects text, moves a slider, or is meant for the control.
const NO_SWIPE = 'input, select, textarea, [contenteditable="true"], [data-no-swipe]';

/** True when the touch began inside something that scrolls sideways (a wide table): that gesture belongs to it. */
function startsInsideSideScroller(target, boundary) {
  for (let element = target; element && element !== boundary; element = element.parentElement) {
    if (element.scrollWidth > element.clientWidth + 1) {
      const overflowX = getComputedStyle(element).overflowX;
      if (overflowX === 'auto' || overflowX === 'scroll') return true;
    }
  }
  return false;
}

/**
 * A page with a heading, an optional note and tabs. Each tab renders into its own panel.
 *
 * The person can move between tabs by clicking, with the arrow keys, Home and End on the tab bar, with the previous and
 * next buttons at the end of the bar, or by swiping sideways over the content on a touch screen. The content slides in
 * from the side the new tab lies on, and a marker slides along the bar to the open tab. In a right-to-left page every
 * direction is mirrored. With one tab the bar is left out.
 *
 * `render(el, ctx, controller)` gets a controller with `select(tabId)`, so a tab can send the person to another one
 * (opening a saved calculation takes them to the calculator tab). An unknown id is a mistake in the page and throws.
 * The same controller is returned to the page, which uses it to move the person after something happened outside the tabs.
 *
 * The page opens on the tab the person used last. `initial` names the tab to open instead, for a page that knows better
 * (a cutting job sent from the parts page opens on the parameters, whatever tab was open before).
 *
 * @param {{ id: string, title: string, note?: string, initial?: string, tabs: { id: string, title: string, render: (el: HTMLElement, ctx: object, controller: { select: (tabId: string) => void }) => void }[] }} spec
 * @returns {{ select: (tabId: string) => void }}
 */
export function renderTabs(outlet, ctx, { id, title, note = null, initial = null, tabs }) {
  const doc = outlet.ownerDocument;
  const direction = () => (doc.documentElement.dir === 'rtl' ? 'rtl' : 'ltr');
  const many = tabs.length > 1;
  const domId = (part) => `tabs-${id}-${part}`;

  let index = Math.max(0, tabs.findIndex((tab) => tab.id === (initial ?? remembered.get(id))));

  const controller = {
    select(tabId) {
      const position = tabs.findIndex((tab) => tab.id === tabId);
      if (position === -1) throw new RangeError(`Unknown tab: ${String(tabId)}`);
      show(position);
    },
  };

  const content = h('div', { class: 'tab-content' });
  const laser = h('span', { class: 'tab-laser', 'aria-hidden': 'true' });
  const buttons = tabs.map((tab, position) =>
    h('button', { type: 'button', role: 'tab', class: 'tab', id: domId(`tab-${tab.id}`), 'aria-controls': domId(`panel-${tab.id}`), onclick: () => show(position) }, tab.title),
  );
  const list = h(
    'div',
    { class: 'tablist', role: 'tablist', 'aria-label': t('tabs.label', { title }), onkeydown: onKeyDown },
    buttons,
    laser,
  );
  const stepButton = (step, iconName, labelKey) =>
    h('button', { type: 'button', class: 'icon-button tab-step', 'aria-label': t(labelKey), title: t(labelKey), onclick: () => show(neighbourTab({ index, count: tabs.length, step })) }, icon(iconName, { className: 'flip-rtl' }));
  const previous = stepButton(-1, 'chevron-left', 'tabs.previous');
  const next = stepButton(1, 'chevron-right', 'tabs.next');

  function onKeyDown(event) {
    if (event.altKey || event.ctrlKey || event.metaKey) return; // Alt+Arrow is the browser's back and forward
    const target = tabForKey({ key: event.key, index, count: tabs.length, dir: direction() });
    if (target === null) return;
    event.preventDefault();
    show(target, { focus: true });
  }

  /** Moves the marker under the open tab. The tabs and the marker share one coordinate system, so this holds in both directions. */
  function placeLaser() {
    const button = buttons[index];
    if (!button || !list.isConnected) return;
    laser.style.width = `${button.offsetWidth}px`;
    laser.style.transform = `translateX(${button.offsetLeft}px)`;
  }

  function keepTabInView() {
    const button = buttons[index];
    const box = list.getBoundingClientRect();
    const rect = button.getBoundingClientRect();
    if (rect.left < box.left || rect.right > box.right) button.scrollIntoView({ inline: 'center', block: 'nearest' });
  }

  function show(target, { focus = false } = {}) {
    if (target === null || target === undefined) return;
    const shift = shiftDirection(index, target);
    index = target;
    remembered.set(id, tabs[index].id);
    buttons.forEach((button, position) => {
      button.setAttribute('aria-selected', position === index ? 'true' : 'false');
      button.tabIndex = position === index ? 0 : -1;
    });
    previous.disabled = neighbourTab({ index, count: tabs.length, step: -1 }) === null;
    next.disabled = neighbourTab({ index, count: tabs.length, step: 1 }) === null;
    // A button that has just become disabled cannot keep the focus, so hand it to the one that still works.
    if (doc.activeElement === previous && previous.disabled) next.focus();
    else if (doc.activeElement === next && next.disabled) previous.focus();

    const holder = h('div', {
      class: 'tab-panel',
      role: many ? 'tabpanel' : undefined,
      id: domId(`panel-${tabs[index].id}`),
      'aria-labelledby': many ? domId(`tab-${tabs[index].id}`) : undefined,
      'data-shift': shift,
    });
    content.replaceChildren(holder);
    tabs[index].render(holder, ctx, controller);

    if (many) {
      placeLaser();
      keepTabInView();
      if (focus) buttons[index].focus();
    }
  }

  // --- Swiping over the content (touch only) ---------------------------------------------------------------------------
  let touch = null;
  if (many) {
    content.addEventListener('pointerdown', (event) => {
      touch = null;
      if (event.pointerType !== 'touch' || !event.isPrimary) return;
      if (event.target.closest?.(NO_SWIPE) || startsInsideSideScroller(event.target, content)) return;
      touch = { id: event.pointerId, x: event.clientX, y: event.clientY };
    });
    content.addEventListener('pointerup', (event) => {
      if (!touch || event.pointerId !== touch.id) return;
      const target = swipeTab({ dx: event.clientX - touch.x, dy: event.clientY - touch.y, index, count: tabs.length, dir: direction() });
      touch = null;
      if (target !== null) show(target);
    });
    content.addEventListener('pointercancel', () => {
      touch = null;
    });
  }

  appendChildren(
    outlet,
    h('header', { class: 'page-header' }, h('h1', {}, title), note ? h('p', { class: 'muted' }, note) : null),
    many ? h('div', { class: 'tabbar no-print' }, h('div', { class: 'tablist-wrap' }, list), h('div', { class: 'tab-steps' }, previous, next)) : null,
    content,
  );
  show(index);

  if (many) {
    // The marker is placed before it may animate, so the first paint does not slide in from the corner.
    requestAnimationFrame(() => laser.setAttribute('data-ready', ''));
    // Tab widths change when the fonts arrive or the window is resized.
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(() => {
        if (!list.isConnected) observer.disconnect();
        else placeLaser();
      });
      observer.observe(list);
      buttons.forEach((button) => observer.observe(button));
    }
    doc.fonts?.ready?.then(placeLaser);
  }
  return controller;
}
