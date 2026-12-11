/**
 * Layout choices that belong to this device, not to the person's account: for now, whether the side menu is open or
 * collapsed to icons on a wide screen. Kept apart from the preferences (language, theme, numerals) because changing it
 * must not re-render the page the person is working on.
 *
 * Like the preferences, an invalid stored value is reported and replaced by the default, never silently reinterpreted.
 */
export const UI_STORAGE_KEY = 'timber-industrial:ui';
export const SIDEBAR_STATES = Object.freeze(['expanded', 'collapsed']);
export const UI_DEFAULTS = Object.freeze({ sidebar: 'expanded' });

/** @returns {{ valid: boolean, errors: string[], value: { sidebar: 'expanded' | 'collapsed' } }} */
export function validateUiState(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return { valid: false, errors: ['Interface state must be an object'], value: { ...UI_DEFAULTS } };
  }
  const candidate = input.sidebar ?? UI_DEFAULTS.sidebar;
  if (SIDEBAR_STATES.includes(candidate)) {
    return { valid: true, errors: [], value: { sidebar: candidate } };
  }
  return { valid: false, errors: [`Invalid sidebar: ${String(candidate)}`], value: { ...UI_DEFAULTS } };
}

/** The other menu state: what a press of the menu button switches to. */
export function toggledSidebar(current) {
  return current === 'collapsed' ? 'expanded' : 'collapsed';
}

/** Reads the stored state. Never throws: unavailable storage or bad data gives the defaults and a warning. */
export function loadUiState(storage = globalThis.localStorage) {
  let raw;
  try {
    raw = storage?.getItem(UI_STORAGE_KEY) ?? null;
  } catch (error) {
    return { state: { ...UI_DEFAULTS }, warnings: [`Interface storage unavailable: ${error.message}`] };
  }
  if (raw === null) return { state: { ...UI_DEFAULTS }, warnings: [] };
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { state: { ...UI_DEFAULTS }, warnings: ['Stored interface state is not valid JSON; defaults applied'] };
  }
  const check = validateUiState(parsed);
  return { state: check.value, warnings: check.errors };
}

/** @returns {{ ok: true } | { ok: false, reason: 'invalid' | 'storage', errors: string[] }} */
export function saveUiState(input, storage = globalThis.localStorage) {
  const check = validateUiState(input);
  if (!check.valid) return { ok: false, reason: 'invalid', errors: check.errors };
  try {
    storage.setItem(UI_STORAGE_KEY, JSON.stringify(check.value));
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: 'storage', errors: [error.message] };
  }
}
