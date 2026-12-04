import { h, appendChildren } from '../utils/dom.js';

const remembered = new Map(); // module id -> last tab id, so a refresh keeps the tab

/**
 * A page with a heading, an optional note and tabs. Each tab renders into its own container.
 * With one tab the tab bar is left out.
 * @param {{id: string, title: string, note?: string, tabs: {id: string, title: string, render: (el: HTMLElement, ctx: object) => void}[]}} spec
 */
export function renderTabs(outlet, ctx, { id, title, note = null, tabs }) {
  const content = h('div', { class: 'tab-content' });
  const buttons = [];
  let index = Math.max(0, tabs.findIndex((tab) => tab.id === remembered.get(id)));

  function show(next) {
    index = next;
    remembered.set(id, tabs[index].id);
    buttons.forEach((button, position) => button.setAttribute('aria-selected', position === index ? 'true' : 'false'));
    const holder = h('div', { role: 'tabpanel' });
    content.replaceChildren(holder);
    tabs[index].render(holder, ctx);
  }

  tabs.forEach((tab, position) => {
    buttons.push(h('button', { type: 'button', role: 'tab', class: 'tab', onclick: () => show(position) }, tab.title));
  });

  appendChildren(
    outlet,
    h('header', { class: 'page-header' }, h('h1', {}, title), note ? h('p', { class: 'muted' }, note) : null),
    tabs.length > 1 ? h('div', { class: 'tabs', role: 'tablist' }, buttons) : null,
    content,
  );
  show(index);
}
