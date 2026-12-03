import { defineConfig } from 'vite';

// VITE_BASE is set by the deploy workflow to "/<repository-name>/" so that
// assets resolve correctly on GitHub Pages project sites. Local dev uses "/".
export default defineConfig({
  base: process.env.VITE_BASE ?? '/',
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
