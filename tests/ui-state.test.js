import { describe, it, expect, vi } from 'vitest';
import { UI_STORAGE_KEY, UI_DEFAULTS, SIDEBAR_STATES, validateUiState, toggledSidebar, loadUiState, saveUiState } from '../src/app/ui-state.js';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: vi.fn((key) => (data.has(key) ? data.get(key) : null)),
    setItem: vi.fn((key, value) => data.set(key, String(value))),
    data,
  };
}

const failingStorage = () => {
  const fail = () => {
    throw new Error('storage blocked');
  };
  return { getItem: fail, setItem: fail };
};

describe('validateUiState', () => {
  it('accepts both menu states', () => {
    for (const sidebar of SIDEBAR_STATES) {
      expect(validateUiState({ sidebar })).toEqual({ valid: true, errors: [], value: { sidebar } });
    }
  });

  it('uses the default when the field is missing', () => {
    expect(validateUiState({})).toEqual({ valid: true, errors: [], value: { sidebar: 'expanded' } });
  });

  it('rejects an unknown state and falls back to the default', () => {
    const result = validateUiState({ sidebar: 'hidden' });
    expect(result.valid).toBe(false);
    expect(result.value).toEqual(UI_DEFAULTS);
    expect(result.errors[0]).toContain('hidden');
  });

  it.each([null, undefined, 'collapsed', 5, [], true])('rejects %j as a whole', (input) => {
    const result = validateUiState(input);
    expect(result.valid).toBe(false);
    expect(result.value).toEqual(UI_DEFAULTS);
  });

  it('does not let extra fields through', () => {
    expect(validateUiState({ sidebar: 'collapsed', token: 'x' }).value).toEqual({ sidebar: 'collapsed' });
  });
});

describe('toggledSidebar', () => {
  it('flips between the two states', () => {
    expect(toggledSidebar('expanded')).toBe('collapsed');
    expect(toggledSidebar('collapsed')).toBe('expanded');
  });

  it('treats anything else as expanded, so the first press collapses', () => {
    expect(toggledSidebar(undefined)).toBe('collapsed');
  });
});

describe('loadUiState', () => {
  it('gives the defaults, without a warning, when nothing is stored', () => {
    expect(loadUiState(memoryStorage())).toEqual({ state: { sidebar: 'expanded' }, warnings: [] });
  });

  it('reads a stored state', () => {
    const storage = memoryStorage({ [UI_STORAGE_KEY]: '{"sidebar":"collapsed"}' });
    expect(loadUiState(storage)).toEqual({ state: { sidebar: 'collapsed' }, warnings: [] });
    expect(storage.getItem).toHaveBeenCalledWith(UI_STORAGE_KEY);
  });

  it('reports damaged text and uses the defaults', () => {
    const result = loadUiState(memoryStorage({ [UI_STORAGE_KEY]: '{not json' }));
    expect(result.state).toEqual(UI_DEFAULTS);
    expect(result.warnings).toHaveLength(1);
  });

  it('reports a value that is not a menu state and uses the defaults', () => {
    const result = loadUiState(memoryStorage({ [UI_STORAGE_KEY]: '{"sidebar":"wide"}' }));
    expect(result.state).toEqual(UI_DEFAULTS);
    expect(result.warnings[0]).toContain('wide');
  });

  it('survives storage that throws', () => {
    const result = loadUiState(failingStorage());
    expect(result.state).toEqual(UI_DEFAULTS);
    expect(result.warnings[0]).toContain('storage blocked');
  });

  it('survives having no storage at all', () => {
    expect(loadUiState(null)).toEqual({ state: UI_DEFAULTS, warnings: [] });
  });
});

describe('saveUiState', () => {
  it('stores only the known field', () => {
    const storage = memoryStorage();
    expect(saveUiState({ sidebar: 'collapsed', extra: 1 }, storage)).toEqual({ ok: true });
    expect(storage.data.get(UI_STORAGE_KEY)).toBe('{"sidebar":"collapsed"}');
  });

  it('refuses an invalid state and leaves the storage alone', () => {
    const storage = memoryStorage();
    const result = saveUiState({ sidebar: 'sideways' }, storage);
    expect(result).toMatchObject({ ok: false, reason: 'invalid' });
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it('reports storage that refuses the write', () => {
    expect(saveUiState({ sidebar: 'collapsed' }, failingStorage())).toMatchObject({ ok: false, reason: 'storage' });
  });

  it('round-trips with load', () => {
    const storage = memoryStorage();
    saveUiState({ sidebar: 'collapsed' }, storage);
    expect(loadUiState(storage).state).toEqual({ sidebar: 'collapsed' });
  });
});
