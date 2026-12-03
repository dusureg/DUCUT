import { describe, it, expect, vi } from 'vitest';
import {
  validateRepoConfig,
  loadRepoConfig,
  saveRepoConfig,
  loadSyncState,
  saveSyncState,
  targetKey,
  readSessionToken,
  writeSessionToken,
  clearSessionToken,
  loadDusurLinks,
  saveDusurLinks,
  REPO_CONFIG_KEY,
  TOKEN_SESSION_KEY,
  DUSUR_LINKS_KEY,
} from '../src/config/repo-sync.js';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: vi.fn((key, value) => data.set(key, String(value))),
    removeItem: (key) => data.delete(key),
    data,
  };
}

const failingStorage = () => ({
  getItem() {
    throw new Error('blocked');
  },
  setItem() {
    throw new Error('quota exceeded');
  },
  removeItem() {
    throw new Error('blocked');
  },
});

const good = { owner: 'acme', repo: 'dusur', branch: 'main', path: 'data/timber-industrial/snapshot.json', clientsFolder: 'data/clients' };

describe('validateRepoConfig', () => {
  it('accepts a complete valid configuration', () => {
    const result = validateRepoConfig(good);
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it.each([
    ['owner with a space', { owner: 'bad owner' }],
    ['owner starting with a hyphen', { owner: '-acme' }],
    ['empty owner', { owner: '' }],
    ['repo named ".."', { repo: '..' }],
    ['repo with a slash', { repo: 'a/b' }],
    ['branch with ".."', { branch: 'a..b' }],
    ['branch ending with "/"', { branch: 'feature/' }],
    ['absolute path', { path: '/data/snapshot.json' }],
    ['path traversal', { path: 'data/../secrets.json' }],
    ['path without .json', { path: 'data/snapshot.txt' }],
    ['clients folder traversal', { clientsFolder: '../clients' }],
  ])('rejects %s', (_label, patch) => {
    const result = validateRepoConfig({ ...good, ...patch });
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it('does not silently change values it rejects', () => {
    const result = validateRepoConfig({ ...good, owner: ' bad owner ' });
    expect(result.value.owner).toBe('bad owner');
    expect(result.valid).toBe(false);
  });
});

describe('saved repository settings', () => {
  it('saves valid settings and loads them back', () => {
    const storage = memoryStorage();
    expect(saveRepoConfig(good, storage).ok).toBe(true);
    expect(loadRepoConfig(storage).config).toEqual(good);
  });

  it('refuses invalid settings without writing anything', () => {
    const storage = memoryStorage();
    const result = saveRepoConfig({ ...good, owner: 'no good' }, storage);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('invalid');
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it('reports a storage failure as its own reason', () => {
    expect(saveRepoConfig(good, failingStorage())).toMatchObject({ ok: false, reason: 'storage' });
  });

  it('returns defaults and a warning for corrupt stored settings', () => {
    const storage = memoryStorage({ [REPO_CONFIG_KEY]: '{oops' });
    const result = loadRepoConfig(storage);
    expect(result.config.branch).toBe('main');
    expect(result.warnings).toHaveLength(1);
  });

  it('returns empty defaults on first run', () => {
    const result = loadRepoConfig(memoryStorage());
    expect(result.config.owner).toBe('');
    expect(result.config.clientsFolder).toBe('data/clients');
    expect(result.warnings).toEqual([]);
  });
});

describe('sync state', () => {
  it('builds a target key that identifies repository, branch and path', () => {
    expect(targetKey(good)).toBe('acme/dusur@main:data/timber-industrial/snapshot.json');
  });

  it('round-trips a valid state and ignores malformed ones', () => {
    const storage = memoryStorage();
    const state = { target: 't', sha: 's', contentHash: 'h', syncedAt: '2026-11-21T00:00:00Z' };
    saveSyncState(state, storage);
    expect(loadSyncState(storage)).toEqual(state);

    storage.data.set('timber-industrial:repo-sync-state', JSON.stringify({ target: 't' }));
    expect(loadSyncState(storage)).toBeNull();
  });
});

describe('session token', () => {
  it('stores, reads and clears the token in session storage only', () => {
    const session = memoryStorage();
    expect(writeSessionToken('abc', session)).toBe(true);
    expect(readSessionToken(session)).toBe('abc');
    clearSessionToken(session);
    expect(readSessionToken(session)).toBeNull();
    expect(session.data.has(TOKEN_SESSION_KEY)).toBe(false);
  });

  it('fails quietly when session storage is blocked', () => {
    expect(readSessionToken(failingStorage())).toBeNull();
    expect(writeSessionToken('abc', failingStorage())).toBe(false);
    expect(() => clearSessionToken(failingStorage())).not.toThrow();
  });
});

describe('Dusur client links', () => {
  it('stores only client IDs and drops invalid entries on load', () => {
    const storage = memoryStorage({
      [DUSUR_LINKS_KEY]: JSON.stringify([{ clientId: 'DS-CL-1234' }, { clientId: '../etc' }, { clientId: 42 }, 'x']),
    });
    expect(loadDusurLinks(storage)).toEqual([{ clientId: 'DS-CL-1234' }]);
  });

  it('round-trips saved links', () => {
    const storage = memoryStorage();
    saveDusurLinks([{ clientId: 'DS-CL-0001' }], storage);
    expect(loadDusurLinks(storage)).toEqual([{ clientId: 'DS-CL-0001' }]);
  });

  it('returns an empty list when storage is blocked or the value is not a list', () => {
    expect(loadDusurLinks(failingStorage())).toEqual([]);
    expect(loadDusurLinks(memoryStorage({ [DUSUR_LINKS_KEY]: '{"a":1}' }))).toEqual([]);
  });
});
