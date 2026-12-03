/**
 * Minimal GitHub REST client (Contents and Repos endpoints only).
 * The token is sent only in the Authorization header and is never included in error messages.
 */
const DEFAULT_API_BASE = 'https://api.github.com';
const API_VERSION = '2022-11-28';

export class GitHubError extends Error {
  constructor(message, { status = null, code = 'GITHUB_ERROR' } = {}) {
    super(message);
    this.name = 'GitHubError';
    this.status = status;
    this.code = code;
  }
}

const HINTS = Object.freeze({
  401: 'The token is invalid or has expired.',
  403: 'The token does not allow this action, or the GitHub rate limit was reached.',
  404: 'Not found, or the token cannot see it.',
  409: 'The file changed on GitHub while it was being saved.',
  422: 'GitHub rejected the request. Check the branch name and file path.',
});

/** UTF-8 safe base64 for the Contents API. */
export function utf8ToBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(binary);
}

function encodeRepoPath(path) {
  return path.split('/').map(encodeURIComponent).join('/');
}

export function createGitHubClient({ token, fetchImpl = globalThis.fetch, apiBase = DEFAULT_API_BASE } = {}) {
  if (typeof token !== 'string' || token.trim() === '') {
    throw new GitHubError('A GitHub token is required.', { code: 'NO_TOKEN' });
  }
  if (typeof fetchImpl !== 'function') {
    throw new GitHubError('fetch is not available in this environment.', { code: 'NO_FETCH' });
  }
  const authorization = `Bearer ${token.trim()}`;

  async function send(method, pathname, { body, accept = 'application/vnd.github+json' } = {}) {
    try {
      return await fetchImpl(`${apiBase}${pathname}`, {
        method,
        headers: {
          Accept: accept,
          Authorization: authorization,
          'X-GitHub-Api-Version': API_VERSION,
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new GitHubError('Could not reach GitHub. Check your internet connection.', { code: 'NETWORK' });
    }
  }

  async function failure(response) {
    let detail = '';
    try {
      const data = await response.json();
      if (typeof data?.message === 'string') detail = data.message;
    } catch {
      // body was not JSON
    }
    const hint = HINTS[response.status] ?? `GitHub returned HTTP ${response.status}.`;
    return new GitHubError(detail ? `${hint} (${detail})` : hint, {
      status: response.status,
      code: `HTTP_${response.status}`,
    });
  }

  const repoPath = (owner, repo) => `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

  async function getRepo(owner, repo) {
    const response = await send('GET', repoPath(owner, repo));
    if (response.status === 404) {
      throw new GitHubError('Repository not found, or this token cannot see it.', { status: 404, code: 'REPO_NOT_FOUND' });
    }
    if (!response.ok) throw await failure(response);
    const data = await response.json();
    return { defaultBranch: data.default_branch ?? null, canPush: Boolean(data.permissions?.push) };
  }

  async function branchExists(owner, repo, branch) {
    const response = await send('GET', `${repoPath(owner, repo)}/branches/${encodeRepoPath(branch)}`);
    if (response.status === 404) return false;
    if (!response.ok) throw await failure(response);
    return true;
  }

  /** Returns { exists, sha, text }. A missing file is not an error; a missing repository is. */
  async function getFile({ owner, repo, path, branch }) {
    const location = `${repoPath(owner, repo)}/contents/${encodeRepoPath(path)}?ref=${encodeURIComponent(branch)}`;
    const meta = await send('GET', location);
    if (meta.status === 404) {
      await getRepo(owner, repo); // throws REPO_NOT_FOUND when the repository itself is missing
      return { exists: false, sha: null, text: null };
    }
    if (!meta.ok) throw await failure(meta);
    const info = await meta.json();
    if (Array.isArray(info) || info.type !== 'file') {
      throw new GitHubError(`"${path}" is not a file in the repository.`, { code: 'NOT_A_FILE' });
    }
    // The raw media type returns the full content, including files over the 1 MB JSON limit.
    const raw = await send('GET', location, { accept: 'application/vnd.github.raw+json' });
    if (!raw.ok) throw await failure(raw);
    return { exists: true, sha: info.sha, text: await raw.text() };
  }

  /** Creates or updates a file. Pass the current `sha` when updating. */
  async function putFile({ owner, repo, path, branch, text, sha, message }) {
    const body = { message, content: utf8ToBase64(text), branch };
    if (sha) body.sha = sha;
    const response = await send('PUT', `${repoPath(owner, repo)}/contents/${encodeRepoPath(path)}`, { body });
    if (response.status === 409) {
      throw new GitHubError(HINTS[409], { status: 409, code: 'CONFLICT' });
    }
    if (!response.ok) throw await failure(response);
    const data = await response.json();
    return { sha: data.content?.sha ?? null, commitSha: data.commit?.sha ?? null };
  }

  return { getRepo, branchExists, getFile, putFile };
}
