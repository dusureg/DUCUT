import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

/**
 * Vite plugin that writes dist/sw.js: the service worker template with the list of every file of the build and a
 * version that changes whenever any of them changes. The worker saves exactly that list, so what is available offline
 * is what was built, with no list to keep by hand.
 */
export const SW_OUTPUT = 'sw.js';
export const FILES_MARKER = '/*__SW_FILES__*/ []';
export const VERSION_MARKER = '__SW_VERSION__';

/** Files that are not part of the app itself: the worker (it must stay out of its own cache) and source maps (large, for developers). */
export const isLeftOut = (path) => path === SW_OUTPUT || path.endsWith('.map');

function walk(dir) {
  const found = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) found.push(...walk(full));
    else found.push(full);
  }
  return found;
}

/** Paths (relative to `dir`, with "/" separators, sorted) of every file the worker must save. */
export function listFiles(dir) {
  return walk(dir)
    .map((full) => relative(dir, full).split(sep).join('/'))
    .filter((path) => !isLeftOut(path))
    .sort();
}

/** A short code for this exact set of files and contents. Same files, same code; any change, a new code. */
export function versionOf(dir, files) {
  const hash = createHash('sha256');
  for (const file of files) {
    hash.update(file);
    hash.update('\0');
    hash.update(createHash('sha256').update(readFileSync(join(dir, file))).digest());
  }
  return hash.digest('hex').slice(0, 12);
}

/** The worker source for one build. Throws when the template no longer has the places to fill in. */
export function renderServiceWorker(template, { version, files }) {
  if (!template.includes(FILES_MARKER) || !template.includes(`'${VERSION_MARKER}'`)) {
    throw new Error('The service worker template is missing its version or file-list marker.');
  }
  if (!files.includes('index.html')) throw new Error('The build has no index.html, so there is nothing to start the app from offline.');
  return template.replace(FILES_MARKER, JSON.stringify(files, null, 2)).replace(`'${VERSION_MARKER}'`, JSON.stringify(version));
}

export function serviceWorker({ template = resolve(import.meta.dirname, 'sw-template.js') } = {}) {
  let outDir = null;
  return {
    name: 'timber-intel-service-worker',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    // After every file of the build is on disk (including the ones copied from public/).
    closeBundle() {
      const files = listFiles(outDir);
      const source = renderServiceWorker(readFileSync(template, 'utf8'), { version: versionOf(outDir, files), files });
      writeFileSync(join(outDir, SW_OUTPUT), source);
    },
  };
}
