import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const PACKS = resolve(import.meta.dirname, '../../packs');

/** Every file of every pack under packs/, by URL path (packs/<pack>/<file>). */
function packFiles(): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (d: string) => {
    for (const n of readdirSync(d)) {
      if (n.startsWith('.')) continue;
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else out.set('packs/' + relative(PACKS, p).split(sep).join('/'), p);
    }
  };
  walk(PACKS);
  return out;
}

/** The static pack index (spec 6.8): each pack's folder and file list, so the game can fetch a whole pack. */
function packIndex(files: Map<string, string>): string {
  const packs = new Map<string, string[]>();
  for (const url of files.keys()) {
    const [, id, ...rest] = url.split('/');
    packs.set(id!, [...(packs.get(id!) ?? []), rest.join('/')]);
  }
  return JSON.stringify({ packs: [...packs].map(([id, list]) => ({ id, path: `packs/${id}/`, files: list.sort() })) });
}

/** Serves packs/ in dev and copies it into the build next to the pages. */
function packsPlugin(): Plugin {
  return {
    name: 'dfl-packs',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = decodeURIComponent((req.url ?? '').split('?')[0]!).replace(/^\//, '');
        if (!url.startsWith('packs/')) return next();
        const files = packFiles();
        if (url === 'packs/index.json') {
          res.setHeader('content-type', 'application/json');
          return res.end(packIndex(files));
        }
        const f = files.get(url);
        if (!f) return next();
        res.end(readFileSync(f));
      });
    },
    generateBundle() {
      const files = packFiles();
      for (const [url, f] of files) this.emitFile({ type: 'asset', fileName: url, source: readFileSync(f) });
      this.emitFile({ type: 'asset', fileName: 'packs/index.json', source: packIndex(files) });
    },
  };
}

// Relative base so the build works under the GitHub Pages project path.
export default defineConfig({
  base: './',
  plugins: [packsPlugin()],
  build: {
    rollupOptions: {
      input: {
        home: resolve(import.meta.dirname, 'index.html'),
        m0: resolve(import.meta.dirname, 'laser-test.html'),
        renderer: resolve(import.meta.dirname, 'renderer.html'),
        play: resolve(import.meta.dirname, 'play.html'),
        editor: resolve(import.meta.dirname, 'editor.html'),
      },
    },
  },
  worker: { format: 'es' },
});
