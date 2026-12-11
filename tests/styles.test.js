import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { THEME_COLORS } from '../src/app/appearance.js';
import { STYLES_DIR, contrastRatio, customProperties, parseCss, readStyle, styleFiles } from './helpers/css.js';

/*
 * The design rules, checked against the stylesheets themselves: the three colour blocks agree, text stays readable in every
 * theme (and on paper), the font files exist, only weights that exist are used, nothing is hard-wired to left or right, and
 * every custom property that is used is declared. These cannot show that the page looks right (the browser checks in e2e/ do
 * that); they stop a change from quietly breaking a rule.
 */

const rulesOf = (name) => parseCss(readStyle(name));
const tokenRules = rulesOf('tokens.css');

const lightBlock = tokenRules.find((rule) => rule.selector === ':root' && rule.at.length === 0 && 'bg' in customProperties(rule));
const sharedBlock = tokenRules.find((rule) => rule.selector === ':root' && rule.at.length === 0 && 'amber' in customProperties(rule));
const darkSystemBlock = tokenRules.find((rule) => rule.selector === ':root:not([data-theme="light"])' && rule.at.join() === '@media (prefers-color-scheme: dark)');
const darkChosenBlock = tokenRules.find((rule) => rule.selector === ':root[data-theme="dark"]');
const printBlock = rulesOf('print.css').find((rule) => rule.selector === ':root:root:root' && rule.at.join() === '@media print');

const shared = customProperties(sharedBlock);
const themes = {
  light: { ...shared, ...customProperties(lightBlock) },
  dark: { ...shared, ...customProperties(darkChosenBlock) },
  print: { ...shared, ...customProperties(lightBlock), ...customProperties(printBlock) },
};

describe('colour blocks', () => {
  it('finds all four blocks in tokens.css and the print block', () => {
    for (const block of [lightBlock, sharedBlock, darkSystemBlock, darkChosenBlock, printBlock]) expect(block).toBeDefined();
  });

  it('the dark theme chosen in the app and the dark theme chosen by the system are identical', () => {
    expect(customProperties(darkSystemBlock)).toEqual(customProperties(darkChosenBlock));
    expect(darkSystemBlock.declarations.find((d) => d.property === 'color-scheme').value).toBe('dark');
    expect(darkChosenBlock.declarations.find((d) => d.property === 'color-scheme').value).toBe('dark');
    expect(lightBlock.declarations.find((d) => d.property === 'color-scheme').value).toBe('light');
  });

  it('light and dark define the same set of themed tokens', () => {
    expect(Object.keys(customProperties(darkChosenBlock)).sort()).toEqual(Object.keys(customProperties(lightBlock)).sort());
  });

  it('themed tokens are not repeated in the shared block, and the shared tokens are not themed', () => {
    const themed = new Set(Object.keys(customProperties(lightBlock)));
    expect(Object.keys(shared).filter((name) => themed.has(name))).toEqual([]);
  });

  it('every themed colour is a plain #rrggbb value, so it can be checked and used in the theme-color meta tag', () => {
    for (const [name, value] of Object.entries(customProperties(lightBlock))) {
      if (name === 'color-scheme') continue;
      expect(value, name).toMatch(/^#[0-9a-f]{6}$/i);
    }
    for (const [name, value] of Object.entries(customProperties(darkChosenBlock))) expect(value, name).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it('printing redefines every themed token, so a dark screen theme cannot print pale text on white paper', () => {
    const printed = Object.keys(customProperties(printBlock));
    const missing = Object.keys(customProperties(lightBlock)).filter((name) => !printed.includes(name));
    expect(missing).toEqual([]);
  });

  it('the page colour of each theme is what the browser chrome is told in the theme-color metas', () => {
    expect(THEME_COLORS).toEqual({ light: themes.light.bg, dark: themes.dark.bg });
    const html = readFileSync(join(dirname(STYLES_DIR), '..', 'index.html'), 'utf8');
    const metas = [...html.matchAll(/<meta\s+name="theme-color"\s+content="(#[0-9a-f]{6})"\s+media="\(prefers-color-scheme: (light|dark)\)"/gi)];
    expect(Object.fromEntries(metas.map((m) => [m[2], m[1]]))).toEqual(THEME_COLORS);
  });
});

describe('contrast helper', () => {
  it('knows the extremes and a published value', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#336699', '#336699')).toBeCloseTo(1, 5);
    // #767676 is the lightest grey that reaches 4.5:1 on white (4.54).
    expect(contrastRatio('#767676', '#ffffff')).toBeCloseTo(4.54, 2);
    expect(contrastRatio('#777777', '#ffffff')).toBeLessThan(4.5);
  });

  it('does not depend on which colour is the foreground', () => {
    expect(contrastRatio('#123456', '#fedcba')).toBeCloseTo(contrastRatio('#fedcba', '#123456'), 10);
  });

  it('refuses a colour it cannot read, instead of reporting a wrong ratio', () => {
    expect(() => contrastRatio('rgba(0, 0, 0, 0.5)', '#ffffff')).toThrow();
    expect(() => contrastRatio('#fff', '#000000')).toThrow();
  });
});

/** [foreground token, background token, minimum ratio]. 4.5 is WCAG AA for text, 3 for the edges of controls and focus rings. */
const SCREEN_PAIRS = [
  ['text', 'bg', 4.5],
  ['text', 'panel', 4.5],
  ['text', 'panel-2', 4.5],
  ['text', 'field', 4.5],
  ['muted', 'bg', 4.5],
  ['muted', 'panel', 4.5],
  ['muted', 'panel-2', 4.5],
  ['muted', 'field', 4.5],
  ['accent-text', 'bg', 4.5],
  ['accent-text', 'panel', 4.5],
  ['accent-text', 'panel-2', 4.5],
  ['accent-text', 'field', 4.5],
  ['danger', 'bg', 4.5],
  ['danger', 'panel', 4.5],
  ['danger', 'field', 4.5],
  ['danger', 'danger-bg', 4.5],
  ['warn-text', 'bg', 4.5],
  ['warn-text', 'panel', 4.5],
  ['warn-text', 'warn-bg', 4.5],
  ['ok-text', 'bg', 4.5],
  ['ok-text', 'panel', 4.5],
  ['ok-text', 'ok-bg', 4.5],
  ['on-amber', 'amber', 4.5],
  ['on-amber', 'amber-hover', 4.5],
  ['readout', 'plate', 4.5],
  ['readout-unit', 'plate', 4.5],
  ['plate-label', 'plate', 4.5],
  ['rail-text', 'rail-bg', 4.5],
  ['rail-muted', 'rail-bg', 4.5],
  ['amber', 'rail-bg', 3],
  ['rail-focus', 'rail-bg', 3],
  ['line-strong', 'bg', 3],
  ['line-strong', 'panel', 3],
  ['line-strong', 'field', 3],
  ['focus', 'bg', 3],
  ['focus', 'panel', 3],
  ['focus', 'field', 3],
];

describe.each(['light', 'dark'])('contrast in the %s theme', (theme) => {
  it.each(SCREEN_PAIRS)('%s on %s is at least %s:1', (foreground, background, minimum) => {
    expect(themes[theme][foreground], `${foreground} is not defined`).toBeDefined();
    expect(themes[theme][background], `${background} is not defined`).toBeDefined();
    expect(contrastRatio(themes[theme][foreground], themes[theme][background])).toBeGreaterThanOrEqual(minimum);
  });
});

describe('contrast on paper', () => {
  it.each(['text', 'muted', 'accent-text', 'danger', 'warn-text', 'ok-text'])('%s on the paper colour is at least 4.5:1', (token) => {
    expect(contrastRatio(themes.print[token], themes.print.bg)).toBeGreaterThanOrEqual(4.5);
  });

  it('rules between table rows are visible on paper', () => {
    expect(contrastRatio(themes.print['line-strong'], themes.print.bg)).toBeGreaterThanOrEqual(3);
  });
});

describe('fonts', () => {
  const faces = rulesOf('fonts.css').filter((rule) => rule.selector === '@font-face');
  const value = (face, property) => face.declarations.find((d) => d.property === property)?.value;
  const fileOf = (face) => /url\('?([^')]+)'?\)/.exec(value(face, 'src'))[1];

  it('declares Tajawal in Latin and Arabic at weights 400, 500 and 700, and nothing else', () => {
    const declared = faces.map((face) => `${value(face, 'font-family')} ${fileOf(face).match(/tajawal-(latin|arabic)-(\d+)-normal/)?.slice(1).join(' ')}`);
    expect(declared.sort()).toEqual(
      ['arabic', 'latin'].flatMap((subset) => [400, 500, 700].map((weight) => `'Tajawal' ${subset} ${weight}`)).sort(),
    );
    for (const face of faces) expect(value(face, 'font-weight')).toBe(fileOf(face).match(/-(\d+)-normal/)[1]);
  });

  it('points at woff2 files that exist in the installed package', () => {
    for (const face of faces) {
      const file = join(STYLES_DIR, fileOf(face));
      expect(file.endsWith('.woff2'), file).toBe(true);
      expect(existsSync(file), `${file} is missing: run npm install`).toBe(true);
      expect(value(face, 'src')).toContain("format('woff2')");
    }
  });

  it('draws the Latin letters, digits and spaces from the Latin files and Arabic from the Arabic files', () => {
    for (const face of faces) {
      const range = value(face, 'unicode-range');
      if (fileOf(face).includes('-latin-')) {
        expect(range).toContain('U+0000-00FF');
        expect(range).not.toContain('U+0600-06FF');
      } else {
        expect(range).toContain('U+0600-06FF');
        expect(range).not.toContain('U+0000-00FF');
      }
    }
  });

  it('shows the fallback font straight away and swaps when the file is ready', () => {
    for (const face of faces) expect(value(face, 'font-display')).toBe('swap');
  });

  it('moves the baseline without changing the height of a line: ascent and descent add up to 100%', () => {
    for (const face of faces) {
      const ascent = Number.parseFloat(value(face, 'ascent-override'));
      const descent = Number.parseFloat(value(face, 'descent-override'));
      expect(ascent + descent).toBe(100);
      expect(ascent).toBeGreaterThan(64); // Tajawal's own ascent is 64%; the point of the override is to move it down
      expect(ascent).toBeLessThan(90);
    }
  });

  it('the font token starts with Tajawal and falls back to a system font', () => {
    expect(shared.font).toMatch(/^'Tajawal', system-ui, sans-serif$/);
  });

  it('no stylesheet names another font: text uses var(--font) or inherits it', () => {
    for (const name of styleFiles().filter((file) => file !== 'fonts.css')) {
      for (const rule of rulesOf(name)) {
        for (const declaration of rule.declarations) {
          if (declaration.property === 'font-family') expect(declaration.value, `${name} ${rule.selector}`).toMatch(/^(var\(--font\)|inherit)$/);
          if (declaration.property === 'font') expect(declaration.value, `${name} ${rule.selector}`).toBe('inherit');
        }
      }
    }
  });

  it('only weights that exist are asked for, so the browser never has to fake bold', () => {
    const available = new Set(faces.map((face) => value(face, 'font-weight')));
    const used = new Set();
    for (const name of styleFiles().filter((file) => file !== 'fonts.css')) {
      for (const rule of rulesOf(name)) {
        for (const declaration of rule.declarations) if (declaration.property === 'font-weight') used.add(declaration.value);
      }
    }
    expect([...used].filter((weight) => !available.has(weight) && !['normal', 'bold', 'inherit'].includes(weight))).toEqual([]);
    expect(used.size).toBeGreaterThan(0);
  });

  it('exported cutting sketches name Tajawal first', () => {
    const source = readFileSync(join(STYLES_DIR, '..', 'engines', 'layout-sketch.js'), 'utf8');
    expect(source).toContain("'font-family': 'Tajawal, Arial, sans-serif'");
  });
});

describe('stylesheets', () => {
  const importsOf = (css) => [...css.matchAll(/@import\s+['"]\.\/([\w-]+\.css)['"]\s*;/g)].map((match) => match[1]);

  it('main.css imports every other stylesheet once: fonts and tokens first, print last', () => {
    const imported = importsOf(readStyle('main.css'));
    expect(imported.slice().sort()).toEqual(styleFiles().filter((name) => name !== 'main.css'));
    expect(new Set(imported).size).toBe(imported.length);
    expect(imported.slice(0, 2)).toEqual(['fonts.css', 'tokens.css']);
    expect(imported.at(-1)).toBe('print.css');
  });

  it('every custom property that is used with var() is declared somewhere', () => {
    const declared = new Set();
    const used = [];
    for (const name of styleFiles()) {
      for (const rule of rulesOf(name)) {
        for (const declaration of rule.declarations) {
          if (declaration.property.startsWith('--')) declared.add(declaration.property);
          for (const match of declaration.value.matchAll(/var\(\s*(--[\w-]+)\s*(,)?/g)) {
            if (!match[2]) used.push({ name: match[1], where: `${name} ${rule.selector}` });
          }
        }
      }
    }
    expect(used.length).toBeGreaterThan(50);
    expect(used.filter((entry) => !declared.has(entry.name))).toEqual([]);
  });

  it('every declared custom property is used somewhere (no dead tokens)', () => {
    const declared = new Set();
    let text = '';
    for (const name of styleFiles()) {
      text += readStyle(name);
      for (const rule of rulesOf(name)) for (const declaration of rule.declarations) if (declaration.property.startsWith('--')) declared.add(declaration.property);
    }
    const usedNames = new Set([...text.matchAll(/var\(\s*(--[\w-]+)/g)].map((match) => match[1]));
    // Set by one stylesheet for another to read, or only meant to be read by scripts, would be listed here with the reason.
    expect([...declared].filter((name) => !usedNames.has(name))).toEqual([]);
  });

  it('nothing is fixed to the left or the right, so the page mirrors in Arabic (except what is listed here)', () => {
    // The tab cursor is placed with a transform from a fixed origin: it is measured from the left edge of the strip in both directions.
    const allowed = new Set(['components.css|.tab-laser|left']);
    const physical = /^(margin|padding)-(left|right)$|^border-(left|right)(-|$)|^border-(top|bottom)-(left|right)-radius$|^(left|right)$|^float$/;
    const found = [];
    for (const name of styleFiles()) {
      for (const rule of rulesOf(name)) {
        for (const declaration of rule.declarations) {
          const hardWired = physical.test(declaration.property) || (declaration.property === 'text-align' && /^(left|right)$/.test(declaration.value));
          if (hardWired && !allowed.has(`${name}|${rule.selector}|${declaration.property}`)) found.push(`${name} ${rule.selector} { ${declaration.property}: ${declaration.value} }`);
        }
      }
    }
    expect(found).toEqual([]);
  });

  it('the exceptions to that rule are still in use', () => {
    const laser = rulesOf('components.css').find((rule) => rule.selector === '.tab-laser');
    expect(laser.declarations.some((d) => d.property === 'left')).toBe(true);
  });

  it('!important is only used where it is needed and listed here', () => {
    const allowed = new Map([
      ['base.css|letter-spacing', 'Arabic letters join, so no rule may add space between them'],
      ['base.css|display', '[hidden] must win over any display value set by a component'],
      ['print.css|display', 'what must not reach the paper'],
      ['shell.css|transition', 'reduced motion switches off the menu slide whatever else sets it'],
    ]);
    const used = new Set();
    for (const name of styleFiles()) {
      for (const rule of rulesOf(name)) {
        for (const declaration of rule.declarations) if (declaration.important) used.add(`${name}|${declaration.property}`);
      }
    }
    expect([...used].filter((key) => !allowed.has(key))).toEqual([]);
    expect([...allowed.keys()].filter((key) => !used.has(key))).toEqual([]);
  });

  it('Arabic text gets no letter-spacing and a taller line', () => {
    const rules = rulesOf('base.css');
    const spacing = rules.find((rule) => rule.selector === 'html[lang="ar"] *');
    expect(spacing.declarations).toContainEqual({ property: 'letter-spacing', value: '0', important: true });
    const body = rules.find((rule) => rule.selector === 'html[lang="ar"] body');
    const arabic = Number.parseFloat(body.declarations.find((d) => d.property === 'line-height').value);
    const latin = Number.parseFloat(rules.find((rule) => rule.selector === 'body').declarations.find((d) => d.property === 'line-height').value);
    expect(arabic).toBeGreaterThan(latin);
  });

  it('browsers are told not to fake italics or bold, which would break joined Arabic letters', () => {
    const body = rulesOf('base.css').find((rule) => rule.selector === 'body');
    expect(body.declarations.find((d) => d.property === 'font-synthesis').value).toBe('none');
  });

  it('touch screens get 44px targets and text fields that do not make a phone zoom in', () => {
    const coarse = rulesOf('base.css').filter((rule) => rule.at.join() === '@media (pointer: coarse)');
    const target = coarse.find((rule) => rule.selector.includes('button') && rule.selector.includes('select'));
    expect(target.declarations).toContainEqual({ property: 'min-height', value: '44px', important: false });
    const fields = coarse.find((rule) => rule.selector === 'input, select, textarea');
    expect(Number.parseFloat(fields.declarations.find((d) => d.property === 'font-size').value)).toBeGreaterThanOrEqual(1); // 1rem = 16px
  });

  it('reduced motion switches off the menu slide, the tab slide and the tab cursor', () => {
    const calm = [...rulesOf('shell.css'), ...rulesOf('components.css')].filter((rule) => rule.at.join() === '@media (prefers-reduced-motion: reduce)');
    const switchedOff = calm.flatMap((rule) => rule.declarations.filter((d) => d.value === 'none' || d.value === 'auto').map(() => rule.selector));
    for (const selector of ['.sidebar', '.tab-panel[data-shift]', '.tab-laser[data-ready]']) {
      expect(switchedOff.some((entry) => entry.includes(selector)), selector).toBe(true);
    }
    // Everything inside such a block turns something off: none of them adds motion.
    for (const rule of calm) for (const d of rule.declarations) expect(['animation', 'transition', 'scroll-behavior'], `${rule.selector} ${d.property}`).toContain(d.property);
  });

  it('the menu is a drawer below 1024px and docked from 1024px, with the same breakpoint in both directions', () => {
    const queries = new Set(rulesOf('shell.css').flatMap((rule) => rule.at));
    expect(queries).toContain('@media (min-width: 1024px)');
    expect(queries).toContain('@media (max-width: 1023.98px)');
  });
});
