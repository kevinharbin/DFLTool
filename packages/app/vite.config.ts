import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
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
  // A pack tagged tutorial is marked, so the game can list it first until it has been played.
  const tutorial = (id: string) => {
    const m = files.get(`packs/${id}/manifest.json`);
    try {
      return !!m && (JSON.parse(readFileSync(m, 'utf8')) as { tags?: string[] }).tags?.includes('tutorial') === true;
    } catch {
      return false;
    }
  };
  return JSON.stringify({ packs: [...packs].map(([id, list]) => ({ id, path: `packs/${id}/`, files: list.sort(), ...(tutorial(id) ? { tutorial: true } : {}) })) });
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

/**
 * A safety net run before the page's scripts: if one fails to load while the service worker serves the page
 * (a saved page asking for files a newer deploy removed), clear the saved app once and reload from the network.
 */
const HEAL = `addEventListener('error', function (e) {
  var t = e.target, sw = navigator.serviceWorker;
  if (!t || (t.tagName !== 'SCRIPT' && t.tagName !== 'LINK') || !sw || !sw.controller) return;
  try { if (sessionStorage.getItem('dfl-heal')) return; sessionStorage.setItem('dfl-heal', '1'); } catch (_) { return; }
  Promise.all([
    caches.keys().then(function (k) { return Promise.all(k.map(function (n) { return caches.delete(n); })); }),
    sw.getRegistrations().then(function (r) { return Promise.all(r.map(function (x) { return x.unregister(); })); }),
  ]).then(function () { location.reload(); });
}, true);`;

/** Pages that keep working offline; the renderer comparison loads PixiJS from a CDN, so it is left out. */
const OFFLINE_PAGES = ['index.html', 'play.html', 'editor.html', 'laser-test.html'];

/**
 * Offline support for the build: writes sw.js (from src/sw.js) with every built file except packs/
 * and the renderer page, and registers it from the offline pages. Not used by the dev server.
 */
function offlinePlugin(): Plugin {
  let outDir = '';
  return {
    name: 'dfl-offline',
    apply: 'build',
    configResolved(c) {
      outDir = c.build.outDir.startsWith('/') ? c.build.outDir : resolve(c.root, c.build.outDir);
    },
    transformIndexHtml(html, ctx) {
      if (!OFFLINE_PAGES.some((p) => ctx.filename.endsWith(p))) return html;
      return [
        { tag: 'script', children: HEAL, injectTo: 'head-prepend' },
        { tag: 'script', children: "if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});", injectTo: 'body' },
      ];
    },
    closeBundle() {
      const assets: string[] = [];
      const hash = createHash('sha256');
      const walk = (d: string) => {
        for (const n of readdirSync(d).sort()) {
          const p = join(d, n);
          const url = relative(outDir, p).split(sep).join('/');
          if (url === 'packs' || url === 'sw.js' || url === 'renderer.html') continue;
          if (statSync(p).isDirectory()) walk(p);
          else {
            assets.push(url);
            hash.update(url).update(readFileSync(p));
          }
        }
      };
      walk(outDir);
      const src = readFileSync(resolve(import.meta.dirname, 'src/sw.js'), 'utf8')
        .replace('__VERSION__', hash.digest('hex').slice(0, 12))
        .replace('/* ASSETS */ []', JSON.stringify(assets));
      writeFileSync(join(outDir, 'sw.js'), src);
    },
  };
}

/** The commit the site is built from, as "abc1234, 21 Dec 2026 22:40 UTC", plus "(dev)" on the dev server. */
function versionText(dev: boolean): string {
  let v = 'unknown version';
  try {
    const [sha, iso] = execSync('git log -1 --format=%h%n%cI', { encoding: 'utf8' }).trim().split('\n');
    const d = new Date(iso!);
    const date = d.toLocaleString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).replace(',', '');
    v = `${sha}, ${date} UTC`;
  } catch {
    /* not a git checkout */
  }
  return dev ? `${v} (dev)` : v;
}

/** Fills %DFL_VERSION% in the pages, so each device shows which build it has loaded. */
function versionPlugin(): Plugin {
  let text = '';
  return {
    name: 'dfl-version',
    configResolved(c) {
      text = versionText(c.command === 'serve');
    },
    transformIndexHtml: (html) => html.replaceAll('%DFL_VERSION%', text),
  };
}

// Relative base so the build works under the GitHub Pages project path.
export default defineConfig({
  base: './',
  plugins: [packsPlugin(), offlinePlugin(), versionPlugin()],
  build: {
    rollupOptions: {
      input: {
        home: resolve(import.meta.dirname, 'index.html'),
        m0: resolve(import.meta.dirname, 'laser-test.html'),
        renderer: resolve(import.meta.dirname, 'renderer.html'),
        play: resolve(import.meta.dirname, 'play.html'),
        editor: resolve(import.meta.dirname, 'editor.html'),
        models: resolve(import.meta.dirname, 'models.html'),
      },
    },
  },
  worker: { format: 'es' },
});
