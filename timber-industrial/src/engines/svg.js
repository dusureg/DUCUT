/**
 * Tiny SVG tree. A node is { tag, attrs, children }, a child is a node or a string (text).
 * The same tree is turned into a string (for files) or into DOM nodes (for the page).
 * Text and attribute values are always escaped, so a part name can never inject markup.
 */
export const SVG_NS = 'http://www.w3.org/2000/svg';

export function node(tag, attrs = {}, ...children) {
  return { tag, attrs, children: children.flat().filter((child) => child !== null && child !== undefined && child !== false) };
}

// XML 1.0 forbids most control characters, even when escaped.
// eslint-disable-next-line no-control-regex
const INVALID_XML_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g;

export function escapeXml(value) {
  return String(value)
    .replace(INVALID_XML_CHARS, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function serialize(tree) {
  if (typeof tree === 'string') return escapeXml(tree);
  const attrs = Object.entries(tree.attrs)
    .filter(([, value]) => value !== undefined && value !== null && value !== false)
    .map(([key, value]) => ` ${key}="${escapeXml(value === true ? '' : value)}"`)
    .join('');
  if (tree.children.length === 0) return `<${tree.tag}${attrs}/>`;
  return `<${tree.tag}${attrs}>${tree.children.map(serialize).join('')}</${tree.tag}>`;
}

export function toDom(tree, doc = globalThis.document) {
  if (typeof tree === 'string') return doc.createTextNode(tree.replace(INVALID_XML_CHARS, ''));
  const element = doc.createElementNS(SVG_NS, tree.tag);
  for (const [key, value] of Object.entries(tree.attrs)) {
    if (value === undefined || value === null || value === false) continue;
    element.setAttribute(key, value === true ? '' : String(value));
  }
  for (const child of tree.children) element.append(toDom(child, doc));
  return element;
}

/** A complete standalone .svg file. */
export function toSvgFile(tree) {
  return `<?xml version="1.0" encoding="UTF-8"?>\n${serialize(tree)}\n`;
}
