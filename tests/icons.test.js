import { describe, it, expect } from 'vitest';
import { ICON_NAMES, ICON_SHAPES, MODULE_ICONS, iconNodes, icon, brandMark } from '../src/ui/icons.js';
import { MODULES } from '../src/config/modules.js';

/** A stand-in for the page that records what would be built, so the SVG construction can be checked without a browser. */
function fakeDoc() {
  return {
    createElementNS(ns, tag) {
      return {
        ns,
        tag,
        attrs: {},
        children: [],
        setAttribute(key, value) {
          this.attrs[key] = value;
        },
        append(...nodes) {
          this.children.push(...nodes);
        },
      };
    },
  };
}

describe('icon registry', () => {
  it('gives every module an icon that exists', () => {
    for (const module of MODULES) {
      expect(MODULE_ICONS[module.id], module.id).toBeTruthy();
      expect(ICON_NAMES, module.id).toContain(MODULE_ICONS[module.id]);
    }
  });

  it('names no icon for a module that does not exist', () => {
    const ids = new Set(MODULES.map((module) => module.id));
    for (const id of Object.keys(MODULE_ICONS)) expect(ids.has(id), id).toBe(true);
  });

  it('uses the interface icons the shell and the tabs ask for', () => {
    for (const name of ['menu', 'close', 'chevron-left', 'chevron-right', 'sun', 'moon', 'language', 'menu-collapse', 'menu-expand', 'success', 'warning', 'error', 'info']) {
      expect(ICON_NAMES, name).toContain(name);
    }
  });

  it('describes every icon as a non-empty list of known shapes with plain attributes', () => {
    for (const name of ICON_NAMES) {
      const nodes = iconNodes(name);
      expect(Array.isArray(nodes) && nodes.length > 0, name).toBe(true);
      for (const [tag, attrs] of nodes) {
        expect(ICON_SHAPES, `${name}: ${tag}`).toContain(tag);
        for (const [key, value] of Object.entries(attrs)) {
          expect(typeof value === 'string' || typeof value === 'number', `${name}: ${key}`).toBe(true);
          expect(String(key)).toMatch(/^[a-z][a-z0-9-]*$/);
        }
      }
    }
  });

  it('refuses a name it does not have, instead of drawing nothing', () => {
    expect(() => iconNodes('nope')).toThrow(RangeError);
    expect(() => icon('nope', { doc: fakeDoc() })).toThrow(RangeError);
  });

  it('does not treat an inherited object property as an icon', () => {
    expect(() => iconNodes('constructor')).toThrow(RangeError);
    expect(() => iconNodes('__proto__')).toThrow(RangeError);
  });
});

describe('icon()', () => {
  it('builds a hidden, text-coloured SVG with the machined line style', () => {
    const svg = icon('menu', { size: 24, className: 'extra', doc: fakeDoc() });
    expect(svg.tag).toBe('svg');
    expect(svg.ns).toBe('http://www.w3.org/2000/svg');
    expect(svg.attrs).toMatchObject({
      viewBox: '0 0 24 24',
      width: '24',
      height: '24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-linecap': 'square',
      'stroke-linejoin': 'bevel',
      'aria-hidden': 'true',
      focusable: 'false',
      class: 'icon extra',
    });
  });

  it('draws every shape of the icon, in the SVG namespace', () => {
    const svg = icon('log', { doc: fakeDoc() });
    expect(svg.children.map((child) => child.tag)).toEqual(iconNodes('log').map(([tag]) => tag));
    for (const child of svg.children) expect(child.ns).toBe('http://www.w3.org/2000/svg');
  });

  it('defaults to 20px and a plain class', () => {
    const svg = icon('sun', { doc: fakeDoc() });
    expect(svg.attrs.width).toBe('20');
    expect(svg.attrs.class).toBe('icon');
  });
});

describe('brandMark()', () => {
  it('is a plate with three arches of grain and six legs below the cut, coloured from the stylesheet', () => {
    const svg = brandMark({ size: 40, doc: fakeDoc() });
    expect(svg.attrs).toMatchObject({ viewBox: '0 0 64 64', width: '40', height: '40', 'aria-hidden': 'true', class: 'brand-mark' });
    expect(svg.children.map((child) => child.attrs.class)).toEqual(['brand-plate', 'brand-grain', 'brand-grain', 'brand-grain', 'brand-leg', 'brand-leg', 'brand-leg', 'brand-leg', 'brand-leg', 'brand-leg']);
    // No colour is written into the shapes: the stylesheet decides (theme tokens), so the mark follows light and dark.
    for (const child of svg.children) {
      expect(child.attrs.stroke).toBeUndefined();
      expect(['none', undefined]).toContain(child.attrs.fill);
      expect(child.attrs.d).toMatch(/^M[\d.]+ /);
    }
  });
});
