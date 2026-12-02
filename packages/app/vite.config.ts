import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// Relative base so the build works under the GitHub Pages project path.
export default defineConfig({
  base: './',
  build: {
    rollupOptions: {
      input: {
        m0: resolve(import.meta.dirname, 'index.html'),
        renderer: resolve(import.meta.dirname, 'renderer.html'),
      },
    },
  },
  worker: { format: 'es' },
});
