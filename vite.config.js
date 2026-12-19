import { defineConfig } from 'vite';
import { thirdPartyNotices } from './build/third-party-notices.js';
import { serviceWorker } from './build/service-worker.js';

// VITE_BASE is set by the deploy workflow to "/<repository-name>/" so that
// assets resolve correctly on GitHub Pages project sites. Local dev uses "/".
export default defineConfig({
  base: process.env.VITE_BASE ?? '/',
  plugins: [thirdPartyNotices(), serviceWorker()],
  build: {
    outDir: 'dist',
    sourcemap: true,
    target: 'es2022',
  },
  server: {
    port: 5173,
    host: true,
  },
  test: {
    include: ['tests/**/*.test.js'],
    environment: 'node',
    setupFiles: ['tests/setup.js'],
  },
});
