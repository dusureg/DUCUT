/**
 * Minimal DOM builder. Text is always inserted as text nodes, never as HTML,
 * so user-provided strings cannot inject markup.
 *
 * Attributes: `class`, `text` (textContent), `onXxx` (event listeners).
 * `false`, `null` and `undefined` attribute values are skipped.
 */
export function h(tag, attrs = {}, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') {
      element.className = value;
    } else if (key === 'text') {
      element.textContent = value;
    } else if (key.startsWith('on') && typeof value === 'function') {
      element.addEventListener(key.slice(2).toLowerCase(), value);
    } else {
      element.setAttribute(key, value === true ? '' : String(value));
    }
  }
  for (const child of children.flat()) {
    if (child === undefined || child === null || child === false) continue;
    element.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return element;
}

/**
 * Appends children but skips null, undefined and false. The built-in Node.append() would write the
 * word "null" into the page for a missing optional element.
 */
export function appendChildren(parent, ...children) {
  for (const child of children.flat()) {
    if (child === undefined || child === null || child === false) continue;
    parent.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return parent;
}

/** Replaces all children of `parent`, skipping null, undefined and false. */
export function setChildren(parent, ...children) {
  parent.replaceChildren();
  return appendChildren(parent, ...children);
}
