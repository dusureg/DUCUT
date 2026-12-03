import { describe, it, expect, vi } from 'vitest';
import { normalizePath, matchRoute, validateRoutes, createRouter } from '../src/core/router.js';

describe('normalizePath', () => {
  it.each([
    ['', '/'],
    ['#', '/'],
    ['#/', '/'],
    ['/', '/'],
    ['#/timber/', '/timber'],
    ['timber', '/timber'],
    ['/a//b/', '/a/b'],
    ['#/cut-list?filter=x', '/cut-list'],
    ['  /plywood  ', '/plywood'],
  ])('normalises %j to %j', (input, expected) => {
    expect(normalizePath(input)).toBe(expected);
  });
});

describe('validateRoutes', () => {
  const load = () => Promise.resolve({});

  it('accepts a well-formed route list', () => {
    expect(validateRoutes([{ path: '/', load }, { path: '/timber', load }])).toBe(true);
  });

  it('rejects duplicate paths, including after normalisation', () => {
    expect(() => validateRoutes([{ path: '/a', load }, { path: '/a/', load }])).toThrow(/Duplicate route path/);
  });

  it('rejects paths that do not start with a slash', () => {
    expect(() => validateRoutes([{ path: 'timber', load }])).toThrow(TypeError);
  });

  it('rejects routes without a load function', () => {
    expect(() => validateRoutes([{ path: '/x' }])).toThrow(/no load function/);
  });

  it('rejects non-array input', () => {
    expect(() => validateRoutes(null)).toThrow(TypeError);
  });
});

describe('matchRoute', () => {
  const routes = [
    { path: '/', name: 'home' },
    { path: '/timber', name: 'timber' },
    { path: '/projects/:id', name: 'project' },
    { path: '/projects/:id/layout/:layoutId', name: 'layout' },
  ];

  it('matches the root and static paths', () => {
    expect(matchRoute('#/', routes).route.name).toBe('home');
    expect(matchRoute('#/timber', routes).route.name).toBe('timber');
  });

  it('extracts named parameters', () => {
    const match = matchRoute('#/projects/kitchen-01', routes);
    expect(match.route.name).toBe('project');
    expect(match.params).toEqual({ id: 'kitchen-01' });
  });

  it('decodes URL-encoded parameters', () => {
    expect(matchRoute('#/projects/Abdo%20Dusur', routes).params).toEqual({ id: 'Abdo Dusur' });
  });

  it('matches nested parameters', () => {
    const match = matchRoute('#/projects/p1/layout/L2', routes);
    expect(match.params).toEqual({ id: 'p1', layoutId: 'L2' });
  });

  it('returns null for unknown paths and wrong segment counts', () => {
    expect(matchRoute('#/nope', routes)).toBeNull();
    expect(matchRoute('#/projects', routes)).toBeNull();
    expect(matchRoute('#/timber/extra', routes)).toBeNull();
  });

  it('treats malformed percent-encoding as a non-match instead of throwing', () => {
    expect(matchRoute('#/projects/%E0%A4%A', routes)).toBeNull();
  });
});

describe('createRouter', () => {
  function fakeOutlet() {
    return {
      children: [],
      replaceChildren(...nodes) {
        this.children = nodes;
      },
    };
  }

  function makeViews() {
    return {
      loading: vi.fn(),
      error: vi.fn(),
      notFound: vi.fn(),
    };
  }

  it('renders the matched module with route context', async () => {
    const outlet = fakeOutlet();
    const page = { render: vi.fn((target, ctx) => target.replaceChildren(`page:${ctx.route.path}:${ctx.params.id}`)) };
    const routes = [{ path: '/projects/:id', load: () => Promise.resolve(page) }];
    const router = createRouter({ routes, getOutlet: () => outlet, getContext: () => ({ lang: 'en' }), views: makeViews() });

    expect(await router.render('#/projects/42')).toBe('ok');
    expect(outlet.children).toEqual(['page:/projects/:id:42']);
    expect(page.render.mock.calls[0][1]).toMatchObject({ lang: 'en', params: { id: '42' }, path: '/projects/42' });
  });

  it('shows the not-found view for unknown paths without loading anything', async () => {
    const outlet = fakeOutlet();
    const views = makeViews();
    const load = vi.fn();
    const router = createRouter({ routes: [{ path: '/', load }], getOutlet: () => outlet, getContext: () => ({}), views });

    expect(await router.render('#/missing')).toBe('not-found');
    expect(views.notFound).toHaveBeenCalledWith(outlet, '/missing');
    expect(load).not.toHaveBeenCalled();
  });

  it('shows the error view when a module fails to load, and allows a retry', async () => {
    const outlet = fakeOutlet();
    const views = makeViews();
    let attempts = 0;
    const load = vi.fn(() => {
      attempts += 1;
      return attempts === 1
        ? Promise.reject(new Error('chunk failed'))
        : Promise.resolve({ render: (target) => target.replaceChildren('ok') });
    });
    const router = createRouter({ routes: [{ path: '/x', load }], getOutlet: () => outlet, getContext: () => ({}), views });

    expect(await router.render('#/x')).toBe('error');
    expect(views.error.mock.calls[0][1].message).toBe('chunk failed');
    expect(await router.render('#/x')).toBe('ok');
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('reports a module without render() as an error', async () => {
    const outlet = fakeOutlet();
    const views = makeViews();
    const router = createRouter({ routes: [{ path: '/x', load: () => Promise.resolve({}) }], getOutlet: () => outlet, getContext: () => ({}), views });
    expect(await router.render('#/x')).toBe('error');
    expect(views.error.mock.calls[0][1].message).toMatch(/no render\(\) export/);
  });

  it('discards a render that was superseded by a newer navigation', async () => {
    const outlet = fakeOutlet();
    const views = makeViews();
    let releaseSlow;
    const slow = new Promise((resolve) => {
      releaseSlow = () => resolve({ render: (target) => target.replaceChildren('slow') });
    });
    const fast = { render: (target) => target.replaceChildren('fast') };
    const routes = [
      { path: '/slow', load: () => slow },
      { path: '/fast', load: () => Promise.resolve(fast) },
    ];
    const router = createRouter({ routes, getOutlet: () => outlet, getContext: () => ({}), views });

    const first = router.render('#/slow');
    expect(await router.render('#/fast')).toBe('ok');
    releaseSlow();
    expect(await first).toBe('stale');
    expect(outlet.children).toEqual(['fast']);
  });

  it('throws when no outlet is mounted', async () => {
    const router = createRouter({ routes: [], getOutlet: () => null, getContext: () => ({}), views: makeViews() });
    await expect(router.render('/')).rejects.toThrow(/outlet is not mounted/);
  });
});
