import { describe, it, expect } from 'vitest';
import { serialize } from '../src/engines/svg.js';
import { ALGORITHMS } from '../src/engines/packing.js';
import { METHODS } from '../src/modules/cutting-optimization/parameters.js';
import { METHOD_ICON_NAMES, methodIconTree } from '../src/modules/cutting-optimization/method-icons.js';

const lines = (tree) => tree.children.filter((child) => child.tag === 'line');

describe('the three cutting methods on the first tab', () => {
  it('are by length, by width and optimal, in that order, and all are methods the engine has', () => {
    expect(METHODS).toEqual(['by-length', 'by-width', 'optimal']);
    for (const method of METHODS) expect(ALGORITHMS).toContain(method);
  });

  it('each has a pattern icon, and nothing else has one', () => {
    expect([...METHOD_ICON_NAMES].sort()).toEqual([...METHODS].sort());
    expect(() => methodIconTree('auto')).toThrow(RangeError);
  });
});

describe('the pattern icons', () => {
  it('draw valid, finite SVG that stays inside the little sheet', () => {
    for (const method of METHODS) {
      const tree = methodIconTree(method);
      const xml = serialize(tree);
      expect(xml, method).not.toMatch(/NaN|Infinity|undefined/);
      expect(xml, method).toContain('aria-hidden="true"');
      for (const line of lines(tree)) {
        for (const key of ['x1', 'x2']) expect(line.attrs[key], `${method} ${key}`).toBeGreaterThanOrEqual(3);
        for (const key of ['x1', 'x2']) expect(line.attrs[key], `${method} ${key}`).toBeLessThanOrEqual(69);
        for (const key of ['y1', 'y2']) expect(line.attrs[key], `${method} ${key}`).toBeGreaterThanOrEqual(3);
        for (const key of ['y1', 'y2']) expect(line.attrs[key], `${method} ${key}`).toBeLessThanOrEqual(49);
      }
    }
  });

  it('by length makes its first cuts along the length of the sheet (horizontal lines)', () => {
    const first = lines(methodIconTree('by-length')).filter((line) => line.attrs.class === 'mi-first');
    expect(first.length).toBeGreaterThanOrEqual(2);
    for (const line of first) {
      expect(line.attrs.y1).toBe(line.attrs.y2);
      expect(line.attrs.x2 - line.attrs.x1).toBe(66); // the whole sheet
    }
  });

  it('by width makes its first cuts across the width of the sheet (vertical lines)', () => {
    const first = lines(methodIconTree('by-width')).filter((line) => line.attrs.class === 'mi-first');
    expect(first.length).toBeGreaterThanOrEqual(2);
    for (const line of first) {
      expect(line.attrs.x1).toBe(line.attrs.x2);
      expect(line.attrs.y2 - line.attrs.y1).toBe(46); // the whole sheet
    }
  });

  it('optimal has no fixed first cut, mixes both directions, and carries the star', () => {
    const tree = methodIconTree('optimal');
    expect(lines(tree).some((line) => line.attrs.class === 'mi-first')).toBe(false);
    expect(lines(tree).some((line) => line.attrs.y1 === line.attrs.y2)).toBe(true);
    expect(lines(tree).some((line) => line.attrs.x1 === line.attrs.x2)).toBe(true);
    expect(tree.children.some((child) => child.tag === 'polygon' && child.attrs.class === 'mi-star')).toBe(true);
  });

  it('the strip methods have only strips: every second-stage cut stays inside one strip', () => {
    // by length: every vertical cut lies between two horizontal strip lines; by width: every horizontal cut lies between two vertical ones.
    const inside = (value, edges) => edges.some(([a, b]) => value >= a && value <= b);
    const byLength = lines(methodIconTree('by-length'));
    const strips = [[3, 18], [18, 34], [34, 49]];
    for (const line of byLength.filter((l) => l.attrs.x1 === l.attrs.x2)) {
      expect(inside(line.attrs.y1, strips) && inside(line.attrs.y2, strips)).toBe(true);
      expect(strips.some(([a, b]) => line.attrs.y1 >= a && line.attrs.y2 <= b)).toBe(true);
    }
    const byWidth = lines(methodIconTree('by-width'));
    const columns = [[3, 25], [25, 47], [47, 69]];
    for (const line of byWidth.filter((l) => l.attrs.y1 === l.attrs.y2)) {
      expect(columns.some(([a, b]) => line.attrs.x1 >= a && line.attrs.x2 <= b)).toBe(true);
    }
  });
});
