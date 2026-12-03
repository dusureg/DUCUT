/**
 * Repository connection settings, sync bookkeeping and Dusur client links.
 *
 * Not stored here, by design:
 * - The GitHub token. It stays in memory, or in sessionStorage (cleared when the tab closes) if the user opts in.
 * - Client secret keys. They are typed for each lookup and never saved.
 */
export const REPO_CONFIG_KEY = 'timber-industrial:repo-sync';
export const SYNC_STATE_KEY = 'timber-industrial:repo-sync-state';
export const DUSUR_LINKS_KEY = 'timber-industrial:dusur-links';
export const TOKEN_SESSION_KEY = 'timber-industrial:github-token';

export const DEFAULT_SNAPSHOT_PATH = 'data/timber-industrial/snapshot.json';
export const DEFAULT_CLIENTS_FOLDER = 'data/clients';
export const DEFAULT_BRANCH = 'main';

export const CLIENT_ID_PATTERN = /^[A-Za-z0-9-]{3,64}$/;

const OWNER_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const REPO_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;
const BRANCH_PATTERN = /^[A-Za-z0-9._/-]{1,200}$/;
const SEGMENT_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;

function checkRelativePath(path) {
  if (!path || path.startsWith('/') || path.endsWith('/')) {
    return ['must be a relative path with no leading or trailing "/"'];
  }
  const bad = path.split('/').some((segment) => !SEGMENT_PATTERN.test(segment) || segment === '.' || segment === '..');
  return bad ? ['may only use letters, digits, ".", "_" and "-" in each folder or file name'] : [];
}

/**
 * Validates repository settings. Values are reported as errors, never silently changed.
 * @returns {{ valid: boolean, errors: string[], value: object }}
 */
export function validateRepoConfig(input = {}) {
  const value = {
    owner: String(input.owner ?? '').trim(),
    repo: String(input.repo ?? '').trim(),
    branch: String(input.branch ?? '').trim(),
    path: String(input.path ?? '').trim(),
    clientsFolder: String(input.clientsFolder ?? DEFAULT_CLIENTS_FOLDER).trim(),
  };
  const errors = [];
  if (!OWNER_PATTERN.test(value.owner)) {
    errors.push('Owner must be a GitHub user or organization name.');
  }
  if (!REPO_PATTERN.test(value.repo) || value.repo === '.' || value.repo === '..') {
    errors.push('Repository name is not valid.');
  }
  if (
    !BRANCH_PATTERN.test(value.branch) ||
    value.branch.includes('..') ||
    value.branch.startsWith('/') ||
    value.branch.endsWith('/')
  ) {
    errors.push('Branch name is not valid.');
  }
  for (const message of checkRelativePath(value.path)) {
    errors.push(`File path ${message}.`);
  }
  if (!value.path.endsWith('.json')) {
    errors.push('File path must end with .json.');
  }
  for (const message of checkRelativePath(value.clientsFolder)) {
    errors.push(`Clients folder ${message}.`);
  }
  return { valid: errors.length === 0, errors, value };
}

export function loadRepoConfig(storage = globalThis.localStorage) {
  const empty = {
    owner: '',
    repo: '',
    branch: DEFAULT_BRANCH,
    path: DEFAULT_SNAPSHOT_PATH,
    clientsFolder: DEFAULT_CLIENTS_FOLDER,
  };
  let raw;
  try {
    raw = storage?.getItem(REPO_CONFIG_KEY) ?? null;
  } catch (error) {
    return { config: empty, warnings: [`Storage unavailable: ${error.message}`] };
  }
  if (raw === null) return { config: empty, warnings: [] };
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { config: empty, warnings: ['Saved repository settings are not valid JSON.'] };
  }
  const check = validateRepoConfig(parsed);
  return { config: check.value, warnings: check.valid ? [] : check.errors };
}

/** @returns {{ ok: true, config: object } | { ok: false, reason: 'invalid' | 'storage', errors: string[] }} */
export function saveRepoConfig(input, storage = globalThis.localStorage) {
  const check = validateRepoConfig(input);
  if (!check.valid) {
    return { ok: false, reason: 'invalid', errors: check.errors };
  }
  try {
    storage.setItem(REPO_CONFIG_KEY, JSON.stringify(check.value));
    return { ok: true, config: check.value };
  } catch (error) {
    return { ok: false, reason: 'storage', errors: [error.message] };
  }
}

/** Identifies the repository file a sync state refers to. */
export function targetKey(config) {
  return `${config.owner}/${config.repo}@${config.branch}:${config.path}`;
}

export function loadSyncState(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(SYNC_STATE_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw);
    const valid =
      typeof value?.target === 'string' &&
      typeof value.sha === 'string' &&
      typeof value.contentHash === 'string' &&
      typeof value.syncedAt === 'string';
    return valid ? value : null;
  } catch {
    return null;
  }
}

export function saveSyncState(state, storage = globalThis.localStorage) {
  try {
    storage.setItem(SYNC_STATE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function readSessionToken(storage = globalThis.sessionStorage) {
  try {
    return storage?.getItem(TOKEN_SESSION_KEY) ?? null;
  } catch {
    return null;
  }
}

export function writeSessionToken(token, storage = globalThis.sessionStorage) {
  try {
    storage.setItem(TOKEN_SESSION_KEY, token);
    return true;
  } catch {
    return false;
  }
}

export function clearSessionToken(storage = globalThis.sessionStorage) {
  try {
    storage?.removeItem(TOKEN_SESSION_KEY);
  } catch {
    // storage unavailable: nothing was stored
  }
}

/** Linked Dusur client IDs. Only IDs are kept; client details are fetched again with the secret key. */
export function loadDusurLinks(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(DUSUR_LINKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((link) => typeof link?.clientId === 'string' && CLIENT_ID_PATTERN.test(link.clientId))
      .map((link) => ({ clientId: link.clientId }));
  } catch {
    return [];
  }
}

export function saveDusurLinks(links, storage = globalThis.localStorage) {
  try {
    storage.setItem(DUSUR_LINKS_KEY, JSON.stringify(links));
    return true;
  } catch {
    return false;
  }
}
