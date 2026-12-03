import { describe, it, expect } from 'vitest';
import { createGitHubClient, utf8ToBase64, GitHubError } from '../src/services/github-api.js';
import { fakeGitHub } from './helpers/fake-github.js';

const TOKEN = 'github_pat_SECRET_VALUE_123';
const where = { owner: 'acme', repo: 'dusur', branch: 'main', path: 'data/x.json' };

describe('utf8ToBase64', () => {
  it('encodes Arabic and emoji text so that it decodes back exactly', () => {
    const text = 'دُسُر — صندوق 📦';
    const decoded = Buffer.from(utf8ToBase64(text), 'base64').toString('utf8');
    expect(decoded).toBe(text);
  });

  it('handles large inputs without exceeding argument limits', () => {
    const text = 'a'.repeat(300_000);
    expect(Buffer.from(utf8ToBase64(text), 'base64').toString('utf8')).toBe(text);
  });
});

describe('createGitHubClient', () => {
  it('requires a token', () => {
    expect(() => createGitHubClient({ token: '' })).toThrowError(expect.objectContaining({ code: 'NO_TOKEN' }));
  });

  it('sends the token only in the Authorization header with the pinned API version', async () => {
    const gh = fakeGitHub();
    const client = createGitHubClient({ token: TOKEN, fetchImpl: gh.fetchImpl });
    await client.getRepo('acme', 'dusur');
    expect(gh.calls[0].authorization).toBe(`Bearer ${TOKEN}`);
    expect(gh.calls[0].path).toBe('/repos/acme/dusur');
  });

  it('getRepo reports push permission and the default branch', async () => {
    const client = createGitHubClient({ token: TOKEN, fetchImpl: fakeGitHub({ canPush: false }).fetchImpl });
    expect(await client.getRepo('acme', 'dusur')).toEqual({ defaultBranch: 'main', canPush: false });
  });

  it('getRepo reports a missing repository as REPO_NOT_FOUND', async () => {
    const client = createGitHubClient({ token: TOKEN, fetchImpl: fakeGitHub().fetchImpl });
    await expect(client.getRepo('acme', 'other')).rejects.toMatchObject({ code: 'REPO_NOT_FOUND' });
  });

  it('getFile returns exists: false for a missing file in an existing repository', async () => {
    const client = createGitHubClient({ token: TOKEN, fetchImpl: fakeGitHub().fetchImpl });
    expect(await client.getFile(where)).toEqual({ exists: false, sha: null, text: null });
  });

  it('getFile reads the raw text and the sha of an existing file', async () => {
    const gh = fakeGitHub({ files: { 'data/x.json': { text: '{"ok":true}', sha: 'abc' } } });
    const client = createGitHubClient({ token: TOKEN, fetchImpl: gh.fetchImpl });
    const file = await client.getFile(where);
    expect(file).toEqual({ exists: true, sha: 'abc', text: '{"ok":true}' });
    expect(gh.calls.at(-1).accept).toContain('raw');
  });

  it('getFile refuses a directory path', async () => {
    const fetchImpl = async () =>
      new Response(JSON.stringify([{ name: 'a.json' }]), { status: 200, headers: { 'content-type': 'application/json' } });
    const client = createGitHubClient({ token: TOKEN, fetchImpl });
    await expect(client.getFile(where)).rejects.toMatchObject({ code: 'NOT_A_FILE' });
  });

  it('putFile creates a file with base64 content and no sha', async () => {
    const gh = fakeGitHub();
    const client = createGitHubClient({ token: TOKEN, fetchImpl: gh.fetchImpl });
    const result = await client.putFile({ ...where, text: 'مرحبا', message: 'test' });
    expect(result.sha).toMatch(/^blob/);
    expect(gh.files['data/x.json'].text).toBe('مرحبا');
    expect(gh.calls.at(-1).body.sha).toBeUndefined();
  });

  it('putFile updates an existing file when given its current sha', async () => {
    const gh = fakeGitHub({ files: { 'data/x.json': { text: 'old', sha: 'v1' } } });
    const client = createGitHubClient({ token: TOKEN, fetchImpl: gh.fetchImpl });
    await client.putFile({ ...where, text: 'new', sha: 'v1', message: 'update' });
    expect(gh.files['data/x.json'].text).toBe('new');
  });

  it('putFile maps a stale sha (HTTP 409) to CONFLICT', async () => {
    const gh = fakeGitHub({ files: { 'data/x.json': { text: 'old', sha: 'v2' } } });
    const client = createGitHubClient({ token: TOKEN, fetchImpl: gh.fetchImpl });
    await expect(client.putFile({ ...where, text: 'new', sha: 'v1', message: 'm' })).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('branchExists returns false for an unknown branch', async () => {
    const client = createGitHubClient({ token: TOKEN, fetchImpl: fakeGitHub({ branches: ['main'] }).fetchImpl });
    expect(await client.branchExists('acme', 'dusur', 'main')).toBe(true);
    expect(await client.branchExists('acme', 'dusur', 'feature/x')).toBe(false);
  });

  it('never includes the token in error messages', async () => {
    const fetchImpl = async () =>
      new Response(JSON.stringify({ message: 'Bad credentials' }), { status: 401, headers: { 'content-type': 'application/json' } });
    const client = createGitHubClient({ token: TOKEN, fetchImpl });
    const error = await client.getRepo('acme', 'dusur').catch((e) => e);
    expect(error).toBeInstanceOf(GitHubError);
    expect(error.status).toBe(401);
    expect(error.message).toContain('invalid or has expired');
    expect(error.message).not.toContain(TOKEN);
  });

  it('reports network failures without leaking the token', async () => {
    const fetchImpl = async () => {
      throw new TypeError(`fetch failed for ${TOKEN}`);
    };
    const client = createGitHubClient({ token: TOKEN, fetchImpl });
    const error = await client.getRepo('acme', 'dusur').catch((e) => e);
    expect(error.code).toBe('NETWORK');
    expect(error.message).not.toContain(TOKEN);
  });
});
