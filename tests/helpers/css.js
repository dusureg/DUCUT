import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * A small CSS reader for tests/styles.test.js. It is not a general CSS parser: it understands what these stylesheets use
 * (rules, declarations, @media/@supports/@keyframes nesting, @font-face, @page) and nothing more.
 */
export const STYLES_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'styles');

export const readStyle = (name) => readFileSync(join(STYLES_DIR, name), 'utf8');

/** Every stylesheet in src/styles, sorted by name. */
export const styleFiles = () => readdirSync(STYLES_DIR).filter((name) => name.endsWith('.css')).sort();

const GROUPING = /^@(media|supports|keyframes|container|layer)\b/;

const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Splits "a: b; c: url(x;y)" at the semicolons that are outside brackets and quotes. */
function splitDeclarations(body) {
  const parts = [];
  let depth = 0;
  let quote = null;
  let current = '';
  for (const char of body) {
    if (quote) {
      if (char === quote) quote = null;
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === '(') {
      depth += 1;
    } else if (char === ')') {
      depth -= 1;
    } else if (char === ';' && depth === 0) {
      parts.push(current);
      current = '';
      continue;
    }
    current += char;
  }
  parts.push(current);
  return parts;
}

function parseDeclarations(body) {
  const declarations = [];
  for (const part of splitDeclarations(body)) {
    const colon = part.indexOf(':');
    if (colon === -1) continue;
    const property = part.slice(0, colon).trim();
    let value = part.slice(colon + 1).trim();
    if (property === '' || value === '') continue;
    const important = /\s*!important$/i.test(value);
    if (important) value = value.replace(/\s*!important$/i, '');
    declarations.push({ property, value, important });
  }
  return declarations;
}

/**
 * @returns {{selector: string, at: string[], declarations: {property: string, value: string, important: boolean}[]}[]}
 * `at` lists the at-rules around the rule, outermost first, for example ['@media print'].
 */
export function parseCss(css, at = []) {
  const text = stripComments(css);
  const rules = [];
  let position = 0;
  while (position < text.length) {
    const open = text.indexOf('{', position);
    if (open === -1) break;
    const prelude = text.slice(position, open).trim();
    let depth = 1;
    let close = open + 1;
    while (close < text.length && depth > 0) {
      if (text[close] === '{') depth += 1;
      else if (text[close] === '}') depth -= 1;
      close += 1;
    }
    if (depth !== 0) throw new Error(`Unbalanced braces after "${prelude}"`);
    const body = text.slice(open + 1, close - 1);
    if (GROUPING.test(prelude)) rules.push(...parseCss(body, [...at, prelude.replace(/\s+/g, ' ')]));
    else rules.push({ selector: prelude.replace(/\s+/g, ' '), at, declarations: parseDeclarations(body) });
    position = close;
  }
  return rules;
}

/** The custom properties a rule declares, without the leading dashes: { bg: '#fff', ... }. */
export const customProperties = (rule) => Object.fromEntries(rule.declarations.filter((d) => d.property.startsWith('--')).map((d) => [d.property.slice(2), d.value]));

/** WCAG 2.x contrast ratio between two #rrggbb colours. */
export function contrastRatio(foreground, background) {
  const channel = (value) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const luminance = (hex) => {
    if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error(`Not a #rrggbb colour: ${hex}`);
    const n = Number.parseInt(hex.slice(1), 16);
    return 0.2126 * channel(n >> 16) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
  };
  const [lighter, darker] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}
