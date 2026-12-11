import { describe, it, expect, afterEach } from 'vitest';
import { THEME_COLORS, effectiveTheme, oppositeTheme, otherLocale, currentTheme, applyPreferences } from '../src/app/appearance.js';
import { setLocale } from '../src/i18n/index.js';

/** The few parts of the page that applyPreferences touches, as plain objects. */
function fakeDocument() {
  const metas = [];
  const root = {
    lang: '',
    dir: '',
    dataset: {},
    removeAttribute(name) {
      if (name === 'data-theme') delete this.dataset.theme;
    },
  };
  const head = {
    querySelector: (selector) => (selector.includes('data-forced-theme-color') ? (metas[0] ?? null) : null),
    prepend: (meta) => metas.unshift(meta),
  };
  const doc = {
    documentElement: root,
    head,
    createElement: () => {
      const attrs = {};
      return {
        attrs,
        setAttribute: (key, value) => {
          attrs[key] = value;
        },
        getAttribute: (key) => attrs[key],
        remove() {
          metas.splice(metas.indexOf(this), 1);
        },
      };
    },
  };
  return { doc, metas, root };
}

afterEach(() => setLocale('en'));

describe('effectiveTheme', () => {
  it('follows the system only when the choice is "system"', () => {
    expect(effectiveTheme('system', true)).toBe('dark');
    expect(effectiveTheme('system', false)).toBe('light');
  });

  it('keeps an explicit choice whatever the system asks for', () => {
    expect(effectiveTheme('light', true)).toBe('light');
    expect(effectiveTheme('dark', false)).toBe('dark');
  });

  it('treats an unknown value like "system" rather than inventing a theme', () => {
    expect(effectiveTheme('sepia', true)).toBe('dark');
    expect(effectiveTheme(undefined, false)).toBe('light');
  });
});

describe('oppositeTheme and otherLocale', () => {
  it('offers the other theme', () => {
    expect(oppositeTheme('dark')).toBe('light');
    expect(oppositeTheme('light')).toBe('dark');
  });

  it('offers the other language', () => {
    expect(otherLocale('en')).toBe('ar');
    expect(otherLocale('ar')).toBe('en');
  });
});

describe('currentTheme', () => {
  const win = (dark) => ({ matchMedia: () => ({ matches: dark }) });

  it('reads a forced theme from the page', () => {
    expect(currentTheme({ documentElement: { dataset: { theme: 'light' } } }, win(true))).toBe('light');
    expect(currentTheme({ documentElement: { dataset: { theme: 'dark' } } }, win(false))).toBe('dark');
  });

  it('falls back to what the system asks for', () => {
    expect(currentTheme({ documentElement: { dataset: {} } }, win(true))).toBe('dark');
    expect(currentTheme({ documentElement: { dataset: {} } }, win(false))).toBe('light');
  });

  it('assumes light where the browser cannot say', () => {
    expect(currentTheme({ documentElement: { dataset: {} } }, {})).toBe('light');
  });
});

describe('applyPreferences', () => {
  it('sets language and direction', () => {
    const { doc, root } = fakeDocument();
    applyPreferences({ locale: 'ar', theme: 'system' }, doc);
    expect(root.lang).toBe('ar');
    expect(root.dir).toBe('rtl');
    applyPreferences({ locale: 'en', theme: 'system' }, doc);
    expect(root.lang).toBe('en');
    expect(root.dir).toBe('ltr');
  });

  it('puts a forced theme on the page and a matching browser bar colour first in the head', () => {
    const { doc, metas, root } = fakeDocument();
    applyPreferences({ locale: 'en', theme: 'dark' }, doc);
    expect(root.dataset.theme).toBe('dark');
    expect(metas).toHaveLength(1);
    expect(metas[0].attrs).toMatchObject({ name: 'theme-color', content: THEME_COLORS.dark });
  });

  it('updates that colour in place when the forced theme changes (never a second tag)', () => {
    const { doc, metas, root } = fakeDocument();
    applyPreferences({ locale: 'en', theme: 'dark' }, doc);
    applyPreferences({ locale: 'en', theme: 'light' }, doc);
    expect(root.dataset.theme).toBe('light');
    expect(metas).toHaveLength(1);
    expect(metas[0].attrs.content).toBe(THEME_COLORS.light);
  });

  it('hands the choice back to the system: no forced theme, no forced colour', () => {
    const { doc, metas, root } = fakeDocument();
    applyPreferences({ locale: 'en', theme: 'dark' }, doc);
    applyPreferences({ locale: 'en', theme: 'system' }, doc);
    expect(root.dataset.theme).toBeUndefined();
    expect(metas).toHaveLength(0);
  });

  it('copes with a page that has no head', () => {
    const { doc } = fakeDocument();
    doc.head = null;
    expect(() => applyPreferences({ locale: 'en', theme: 'dark' }, doc)).not.toThrow();
  });
});
