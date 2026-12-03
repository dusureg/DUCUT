/**
 * In-memory stand-in for the subset of the GitHub REST API the app uses.
 * It mirrors the status codes that matter: 404 for missing files/repos, 409 for stale sha, 422 when sha is missing.
 */
let counter = 0;

function json(status, body) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

export function fakeGitHub({
  owner = 'acme',
  repo = 'dusur',
  branches = ['main'],
  canPush = true,
  files = {},
  failWith = null,
} = {}) {
  const calls = [];
  const store = { ...files };

  const fetchImpl = async (url, init = {}) => {
    if (failWith) return failWith();
    const parsed = new URL(url);
    const method = init.method ?? 'GET';
    const accept = init.headers?.Accept ?? '';
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method, path: parsed.pathname + parsed.search, accept, authorization: init.headers?.Authorization, body });

    const base = `/repos/${owner}/${repo}`;
    if (parsed.pathname === base) {
      return json(200, { default_branch: 'main', permissions: { push: canPush } });
    }
    if (parsed.pathname.startsWith(`${base}/branches/`)) {
      const name = decodeURIComponent(parsed.pathname.slice(`${base}/branches/`.length));
      return branches.includes(name) ? json(200, { name }) : json(404, { message: 'Branch not found' });
    }
    if (parsed.pathname.startsWith(`${base}/contents/`)) {
      if (!parsed.pathname.startsWith(`${base}/contents/`)) return json(404, { message: 'Not Found' });
      const filePath = decodeURIComponent(parsed.pathname.slice(`${base}/contents/`.length));
      if (method === 'GET') {
        const file = store[filePath];
        if (!file) return json(404, { message: 'Not Found' });
        if (accept.includes('raw')) return new Response(file.text, { status: 200 });
        return json(200, { type: 'file', path: filePath, sha: file.sha, encoding: 'none', content: '' });
      }
      if (method === 'PUT') {
        const existing = store[filePath];
        if (existing && !body.sha) return json(422, { message: 'sha wasn\'t supplied' });
        if (existing && body.sha !== existing.sha) return json(409, { message: 'is at a different sha' });
        counter += 1;
        const sha = `blob${counter}`;
        store[filePath] = { text: Buffer.from(body.content, 'base64').toString('utf8'), sha };
        return json(existing ? 200 : 201, { content: { sha, path: filePath }, commit: { sha: `commit${counter}` } });
      }
    }
    if (parsed.pathname.startsWith('/repos/')) return json(404, { message: 'Not Found' });
    return json(500, { message: `unhandled ${method} ${parsed.pathname}` });
  };

  return { fetchImpl, calls, files: store };
}
