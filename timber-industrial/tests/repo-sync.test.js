import { describe, it, expect } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { openDatabase } from '../src/database/db.js';
import { pushSnapshot, pullSnapshot, testConnection, getLocalSyncStatus, SyncConflictError } from '../src/services/repo-sync.js';
import { validateRepoConfig } from '../src/config/repo-sync.js';
import { ExchangeError } from '../src/services/data-exchange.js';
import { GitHubError } from '../src/services/github-api.js';
import { fakeGitHub } from './helpers/fake-github.js';

const TOKEN = 'github_pat_TEST_TOKEN';
const config = validateRepoConfig({
  owner: 'acme',
  repo: 'dusur',
  branch: 'main',
  path: 'data/timber-industrial/snapshot.json',
}).value;
const remoteKey = 'data/timber-industrial/snapshot.json';

async function freshDb(name) {
  return openDatabase({ name, factory: new IDBFactory() });
}

describe('testConnection', () => {
  it('reports write access when the branch exists', async () => {
    const result = await testConnection({ config, token: TOKEN, fetchImpl: fakeGitHub().fetchImpl });
    expect(result).toEqual({ canPush: true, defaultBranch: 'main' });
  });

  it('fails clearly when the branch does not exist', async () => {
    const gh = fakeGitHub({ branches: ['develop'] });
    await expect(testConnection({ config, token: TOKEN, fetchImpl: gh.fetchImpl })).rejects.toMatchObject({
      code: 'BRANCH_NOT_FOUND',
    });
  });

  it('reports a read-only token', async () => {
    const result = await testConnection({ config, token: TOKEN, fetchImpl: fakeGitHub({ canPush: false }).fetchImpl });
    expect(result.canPush).toBe(false);
  });
});

describe('pushSnapshot', () => {
  it('creates the file on the first push and returns a sync state', async () => {
    const db = await freshDb('push-first');
    await db.put('materials', { id: 'm1', name: 'Oak' });
    const gh = fakeGitHub();

    const result = await pushSnapshot({ db, config, token: TOKEN, state: null, fetchImpl: gh.fetchImpl });

    expect(result.records).toBe(1);
    expect(result.state.target).toBe('acme/dusur@main:data/timber-industrial/snapshot.json');
    expect(JSON.parse(gh.files[remoteKey].text).stores.materials).toEqual([{ id: 'm1', name: 'Oak' }]);
    db.close();
  });

  it('updates the file when the state matches the remote version', async () => {
    const db = await freshDb('push-update');
    const gh = fakeGitHub();
    const first = await pushSnapshot({ db, config, token: TOKEN, state: null, fetchImpl: gh.fetchImpl });
    await db.put('suppliers', { id: 's1', name: 'Mill' });

    const second = await pushSnapshot({ db, config, token: TOKEN, state: first.state, fetchImpl: gh.fetchImpl });

    expect(second.state.sha).not.toBe(first.state.sha);
    expect(JSON.parse(gh.files[remoteKey].text).stores.suppliers).toHaveLength(1);
    db.close();
  });

  it('refuses to overwrite a file that changed on the remote since the last sync', async () => {
    const db = await freshDb('push-conflict');
    const gh = fakeGitHub();
    const first = await pushSnapshot({ db, config, token: TOKEN, state: null, fetchImpl: gh.fetchImpl });
    // Someone else commits to the file.
    gh.files[remoteKey] = { ...gh.files[remoteKey], sha: 'someone-else' };

    await expect(
      pushSnapshot({ db, config, token: TOKEN, state: first.state, fetchImpl: gh.fetchImpl }),
    ).rejects.toBeInstanceOf(SyncConflictError);
    db.close();
  });

  it('treats an existing remote file as a conflict when this app has never synced it', async () => {
    const db = await freshDb('push-unknown');
    const gh = fakeGitHub({ files: { [remoteKey]: { text: '{}', sha: 'other' } } });
    await expect(pushSnapshot({ db, config, token: TOKEN, state: null, fetchImpl: gh.fetchImpl })).rejects.toBeInstanceOf(
      SyncConflictError,
    );
    db.close();
  });

  it('overwrites on purpose when forced', async () => {
    const db = await freshDb('push-force');
    const gh = fakeGitHub({ files: { [remoteKey]: { text: '{}', sha: 'other' } } });
    const result = await pushSnapshot({ db, config, token: TOKEN, state: null, force: true, fetchImpl: gh.fetchImpl });
    expect(result.state.sha).toMatch(/^blob/);
    db.close();
  });

  it('maps a race where the file changes during the write to a conflict', async () => {
    const db = await freshDb('push-race');
    const gh = fakeGitHub();
    const first = await pushSnapshot({ db, config, token: TOKEN, state: null, fetchImpl: gh.fetchImpl });
    const realFetch = gh.fetchImpl;
    // The GET sees the expected sha, then another writer changes the file before our PUT.
    const racing = async (url, init = {}) => {
      if ((init.method ?? 'GET') === 'PUT') {
        gh.files[remoteKey] = { ...gh.files[remoteKey], sha: 'raced' };
      }
      return realFetch(url, init);
    };
    await expect(
      pushSnapshot({ db, config, token: TOKEN, state: first.state, fetchImpl: racing }),
    ).rejects.toBeInstanceOf(SyncConflictError);
    db.close();
  });
});

describe('pullSnapshot', () => {
  it('replaces local data with the remote snapshot and records a state that matches it', async () => {
    const source = await freshDb('pull-source');
    await source.put('materials', { id: 'remote-m', name: 'From repo' });
    const gh = fakeGitHub();
    await pushSnapshot({ db: source, config, token: TOKEN, state: null, fetchImpl: gh.fetchImpl });

    const target = await freshDb('pull-target');
    await target.put('materials', { id: 'local-only', name: 'Will be replaced' });
    const result = await pullSnapshot({ db: target, config, token: TOKEN, fetchImpl: gh.fetchImpl });

    expect((await target.getAll('materials')).map((r) => r.id)).toEqual(['remote-m']);
    const status = await getLocalSyncStatus({ db: target, config, state: result.state });
    expect(status.localChanged).toBe(false);
    expect(status.lastSyncedAt).toBe(result.state.syncedAt);
    source.close();
    target.close();
  });

  it('reports a missing remote file as NOT_FOUND', async () => {
    const db = await freshDb('pull-missing');
    await expect(pullSnapshot({ db, config, token: TOKEN, fetchImpl: fakeGitHub().fetchImpl })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    db.close();
  });

  it('rejects a remote file that is not a valid export and changes nothing', async () => {
    const db = await freshDb('pull-invalid');
    await db.put('materials', { id: 'keep' });
    const gh = fakeGitHub({ files: { [remoteKey]: { text: '{"format":"other"}', sha: 'x' } } });
    await expect(pullSnapshot({ db, config, token: TOKEN, fetchImpl: gh.fetchImpl })).rejects.toBeInstanceOf(ExchangeError);
    expect((await db.getAll('materials')).map((r) => r.id)).toEqual(['keep']);
    db.close();
  });
});

describe('getLocalSyncStatus', () => {
  it('detects local changes since the last sync', async () => {
    const db = await freshDb('status');
    const gh = fakeGitHub();
    const pushed = await pushSnapshot({ db, config, token: TOKEN, state: null, fetchImpl: gh.fetchImpl });
    expect((await getLocalSyncStatus({ db, config, state: pushed.state })).localChanged).toBe(false);

    await db.put('parts', { id: 'p1', projectId: 'P1' });
    expect((await getLocalSyncStatus({ db, config, state: pushed.state })).localChanged).toBe(true);
    db.close();
  });

  it('treats any state for a different repository target as unknown', async () => {
    const db = await freshDb('status-target');
    const other = validateRepoConfig({ ...config, branch: 'dev' }).value;
    const gh = fakeGitHub({ branches: ['main', 'dev'] });
    const pushed = await pushSnapshot({ db, config, token: TOKEN, state: null, fetchImpl: gh.fetchImpl });
    const status = await getLocalSyncStatus({ db, config: other, state: pushed.state });
    expect(status.localChanged).toBe(true);
    expect(status.lastSyncedAt).toBeNull();
    db.close();
  });
});

describe('error handling', () => {
  it('surfaces GitHub errors with the token hidden', async () => {
    const db = await freshDb('errors');
    const gh = fakeGitHub({
      failWith: () =>
        new Response(JSON.stringify({ message: 'Bad credentials' }), { status: 401, headers: { 'content-type': 'application/json' } }),
    });
    const error = await pushSnapshot({ db, config, token: TOKEN, state: null, fetchImpl: gh.fetchImpl }).catch((e) => e);
    expect(error).toBeInstanceOf(GitHubError);
    expect(error.message).not.toContain(TOKEN);
    db.close();
  });
});
