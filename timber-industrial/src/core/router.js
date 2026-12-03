/**
 * Hash-based application router with lazy-loaded page modules.
 *
 * A route is { path, load } where load() returns a Promise resolving to a module
 * exporting render(outlet, context). Paths may contain ":name" parameters.
 */

/** Normalises "#/a/b/", "a/b", "/a//b" and "/a/b?x=1" to "/a/b". The root is "/". */
export function normalizePath(input = '') {
  let path = String(input).replace(/^#/, '').split('?')[0].trim();
  if (!path.startsWith('/')) path = `/${path}`;
  path = path.replace(/\/{2,}/g, '/').replace(/\/+$/, '');
  return path === '' ? '/' : path;
}

export function validateRoutes(routes) {
  if (!Array.isArray(routes)) {
    throw new TypeError('Routes must be an array');
  }
  const seen = new Set();
  for (const route of routes) {
    if (!route || typeof route.path !== 'string' || !route.path.startsWith('/')) {
      throw new TypeError(`Invalid route path: ${route?.path}`);
    }
    if (typeof route.load !== 'function') {
      throw new TypeError(`Route ${route.path} has no load function`);
    }
    const key = normalizePath(route.path);
    if (seen.has(key)) {
      throw new Error(`Duplicate route path: ${key}`);
    }
    seen.add(key);
  }
  return true;
}

/** @returns {{ route: object, params: Record<string, string> } | null} */
export function matchRoute(path, routes) {
  const target = normalizePath(path).split('/').filter(Boolean);
  for (const route of routes) {
    const pattern = normalizePath(route.path).split('/').filter(Boolean);
    if (pattern.length !== target.length) continue;

    const params = {};
    let matched = true;
    for (let index = 0; index < pattern.length; index += 1) {
      const segment = pattern[index];
      if (segment.startsWith(':')) {
        try {
          params[segment.slice(1)] = decodeURIComponent(target[index]);
        } catch {
          matched = false;
          break;
        }
      } else if (segment !== target[index]) {
        matched = false;
        break;
      }
    }
    if (matched) return { route, params };
  }
  return null;
}

/**
 * @param {object} options
 * @param {object[]} options.routes
 * @param {() => HTMLElement | null} options.getOutlet
 * @param {() => object} options.getContext
 * @param {{ loading(outlet): void, error(outlet, error): void, notFound(outlet, path): void }} options.views
 */
export function createRouter({ routes, getOutlet, getContext, views }) {
  validateRoutes(routes);
  const modules = new Map();
  let generation = 0;

  function loadModule(route) {
    if (!modules.has(route.path)) {
      const promise = Promise.resolve()
        .then(() => route.load())
        .catch((error) => {
          modules.delete(route.path); // allow a retry after a failed chunk load
          throw error;
        });
      modules.set(route.path, promise);
    }
    return modules.get(route.path);
  }

  /** Renders the page for `path`. Superseded renders are discarded. */
  async function render(path) {
    const current = (generation += 1);
    const outlet = getOutlet();
    if (!outlet) {
      throw new Error('Router outlet is not mounted');
    }
    const normalized = normalizePath(path);
    const match = matchRoute(normalized, routes);
    if (!match) {
      views.notFound(outlet, normalized);
      return 'not-found';
    }

    views.loading(outlet);
    try {
      const mod = await loadModule(match.route);
      if (current !== generation) return 'stale';
      if (typeof mod.render !== 'function') {
        throw new TypeError(`Module for ${match.route.path} has no render() export`);
      }
      outlet.replaceChildren();
      await mod.render(outlet, {
        ...getContext(),
        params: match.params,
        route: match.route,
        path: normalized,
      });
      return 'ok';
    } catch (error) {
      if (current !== generation) return 'stale';
      outlet.replaceChildren();
      views.error(outlet, error);
      return 'error';
    }
  }

  return { render };
}
