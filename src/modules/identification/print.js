import { toDom } from '../../engines/svg.js';
import { labelPages, printCss } from '../../engines/label-print.js';

/**
 * Prints SVG trees through the browser's print dialog, one label per cell of `layout` (see engines/label-print.js).
 * The labels are put into a container that only exists for printing (`#label-print`, hidden on screen) and the rest of the
 * app is hidden by the print style sheet while `body.printing-labels` is set. Everything is removed after printing.
 *
 * Returns the number of pages, or 0 when there was nothing to print.
 */
export function printTrees(trees, layout, { doc = globalThis.document, win = globalThis.window } = {}) {
  clearPrint(doc);
  if (trees.length === 0) return 0;
  const pages = labelPages(trees, layout);

  const style = doc.createElement('style');
  style.id = 'label-print-style';
  style.textContent = printCss(layout);
  const host = doc.createElement('div');
  host.id = 'label-print';
  for (const page of pages) {
    const sheet = doc.createElement('div');
    sheet.className = 'label-page';
    for (const tree of page) sheet.append(toDom(tree, doc));
    host.append(sheet);
  }
  doc.head.append(style);
  doc.body.append(host);
  doc.body.classList.add('printing-labels');

  const done = () => clearPrint(doc);
  win.addEventListener('afterprint', done, { once: true });
  win.print();
  return pages.length;
}

/** Removes what a previous print left behind. Safe to call at any time. */
export function clearPrint(doc = globalThis.document) {
  doc.getElementById('label-print')?.remove();
  doc.getElementById('label-print-style')?.remove();
  doc.body.classList.remove('printing-labels');
}
