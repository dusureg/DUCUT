import { createGitHubClient, GitHubError } from './github-api.js';
import { buildExport, serializeExport, parseExport, importExport, totalRecords, ExchangeError } from './data-exchange.js';
import { sha256Hex } from '../utils/hash.js';
import { targetKey } from '../config/repo-sync.js';

/** The repository file changed since this app last synced it. Pushing would overwrite someone else's version. */
export class SyncConflictError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SyncConflictError';
    this.code = 'CONFLICT_REMOTE_CHANGED';
  }
}

const location = (config) => ({ owner: config.owner, repo: config.repo, branch: config.branch, path: config.path });

function syncStateFor(config, { sha, contentHash, syncedAt }) {
  return { target: targetKey(config), sha, contentHash, syncedAt };
}

/** Confirms the repository exists, the token can see it, and the branch exists. */
export async function testConnection({ config, token, fetchImpl }) {
  const client = createGitHubClient({ token, fetchImpl });
  const repo = await client.getRepo(config.owner, config.repo);
  const found = await client.branchExists(config.owner, config.repo, config.branch);
  if (!found) {
    throw new GitHubError(`Branch "${config.branch}" was not found in ${config.owner}/${config.repo}.`, {
      code: 'BRANCH_NOT_FOUND',
    });
  }
  return { canPush: repo.canPush, defaultBranch: repo.defaultBranch };
}

/** Compares the local data with the state recorded at the last successful sync. */
export async function getLocalSyncStatus({ db, config, state }) {
  const envelope = await buildExport(db);
  const contentHash = await sha256Hex(JSON.stringify(envelope.stores));
  const matches = Boolean(state) && state.target === targetKey(config);
  return {
    localRecords: totalRecords(envelope.stores),
    localChanged: !matches || state.contentHash !== contentHash,
    lastSyncedAt: matches ? state.syncedAt : null,
  };
}

/**
 * Writes the local snapshot to the repository file.
 * Refuses when the remote file differs from the version this app last synced, unless `force` is set.
 */
export async function pushSnapshot({ db, config, token, state, force = false, fetchImpl, now = new Date() }) {
  const client = createGitHubClient({ token, fetchImpl });
  const envelope = await buildExport(db, { now });
  const text = serializeExport(envelope);
  const contentHash = await sha256Hex(JSON.stringify(envelope.stores));
  const target = location(config);
  const remote = await client.getFile(target);
  const knownSha = Boolean(state) && state.target === targetKey(config) ? state.sha : null;

  if (remote.exists && !force && remote.sha !== knownSha) {
    throw new SyncConflictError('The file in the repository changed after your last sync.');
  }
  try {
    const result = await client.putFile({
      ...target,
      text,
      sha: remote.exists ? remote.sha : undefined,
      message: `Sync timber-industrial data (${envelope.exportedAt})`,
    });
    return {
      state: syncStateFor(config, { sha: result.sha, contentHash, syncedAt: envelope.exportedAt }),
      records: totalRecords(envelope.stores),
    };
  } catch (error) {
    if (error instanceof GitHubError && error.code === 'CONFLICT') {
      throw new SyncConflictError('The file was changed on GitHub while it was being saved.');
    }
    throw error;
  }
}

/** Replaces the local data with the repository snapshot. The caller must confirm this with the user first. */
export async function pullSnapshot({ db, config, token, fetchImpl, now = new Date() }) {
  const client = createGitHubClient({ token, fetchImpl });
  const remote = await client.getFile(location(config));
  if (!remote.exists) {
    throw new ExchangeError(`No file at "${config.path}" on branch "${config.branch}".`, 'NOT_FOUND');
  }
  const envelope = parseExport(remote.text);
  const result = await importExport(db, envelope, { mode: 'replace' });
  const local = await buildExport(db, { now });
  const contentHash = await sha256Hex(JSON.stringify(local.stores));
  return {
    state: syncStateFor(config, { sha: remote.sha, contentHash, syncedAt: now.toISOString() }),
    records: result.records,
  };
}
