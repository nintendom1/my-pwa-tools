import {
  copyFileSync,
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
} from 'node:fs';
import { extname } from 'node:path';
import { defineConfig, type Plugin } from 'vitest/config';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';
import pkg from './package.json' with { type: 'json' };

const renpyLock = JSON.parse(readFileSync('scripts/renpy/runtime.lock.json', 'utf8')) as {
  version: string;
  files: string[];
};

// Copies only the allow-listed Ren'Py runtime files (never upstream service-worker.js) to
// dist/renpy/<version>/ when `npm run renpy:fetch` has been run; otherwise does nothing.
function renpyRuntime(): Plugin {
  let building = false;
  return {
    name: 'renpy-runtime',
    configResolved(config) {
      building = config.command === 'build';
    },
    // Dev: serve the allow-listed files from vendor/ so the engine loads without a build. A file
    // that is absent is a 404, never the SPA's index.html (the app rejects HTML as "missing").
    configureServer(server) {
      const prefix = `${base.replace(/\/$/, '')}/renpy/${renpyLock.version}/`;
      const types: Record<string, string> = {
        '.wasm': 'application/wasm',
        '.js': 'text/javascript',
        '.data': 'application/octet-stream',
        '.txt': 'text/plain',
      };
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? '').split('?')[0]!;
        if (!path.startsWith(prefix)) return next();
        const name = decodeURIComponent(path.slice(prefix.length));
        const file = `vendor/renpy-web/${name}`;
        if (![...renpyLock.files, 'LICENSE.txt'].includes(name) || !existsSync(file)) {
          res.statusCode = 404;
          res.setHeader('content-type', 'text/plain');
          return res.end('Not found');
        }
        res.setHeader('content-type', types[extname(name)] ?? 'application/octet-stream');
        res.setHeader('content-length', statSync(file).size);
        createReadStream(file).pipe(res);
      });
    },
    closeBundle() {
      if (!building) return;
      const from = 'vendor/renpy-web';
      if (!existsSync(from)) return;
      const to = `dist/renpy/${renpyLock.version}`;
      mkdirSync(to, { recursive: true });
      for (const f of [...renpyLock.files, 'LICENSE.txt'])
        copyFileSync(`${from}/${f}`, `${to}/${f}`);
    },
  };
}

// GitHub Pages serves the site from /my-pwa-tools/
const base = process.env.BASE_PATH ?? '/my-pwa-tools/';

export default defineConfig({
  base,
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILD_DATE__: JSON.stringify(new Date().toISOString()),
    __COMMIT_SHA__: JSON.stringify((process.env.GITHUB_SHA ?? '').slice(0, 7)),
  },
  worker: { format: 'es' },
  plugins: [
    preact(),
    renpyRuntime(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/apple-touch-icon.png'],
      manifest: {
        name: 'My PWA Tools',
        short_name: 'PWA Tools',
        description: 'Small, private, offline-first tools.',
        start_url: base,
        scope: base,
        display: 'standalone',
        background_color: '#ffffff',
        theme_color: '#ffffff',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'icons/maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,woff2}'],
        // The HEIC decoder is ~2 MB and rarely needed: don't precache it for everyone,
        // cache it the first time it is used so HEIC still works offline afterwards.
        // The Ren'Py runtime (~38 MB) is never precached either: it is cached on first use.
        globIgnores: ['**/heic.worker-*.js', 'renpy/**'],
        navigateFallbackDenylist: [/\/renpy\//],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => /\/heic\.worker-[^/]*\.js$/.test(url.pathname),
            handler: 'CacheFirst',
            options: { cacheName: 'heic-decoder' },
          },
          {
            urlPattern: ({ url }) => url.pathname.includes('/renpy/'),
            handler: 'CacheFirst',
            options: { cacheName: `renpy-runtime-${renpyLock.version}` },
          },
        ],
      },
    }),
  ],
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'app',
          environment: 'node',
          include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'convex',
          environment: 'edge-runtime',
          include: ['convex/**/*.test.ts'],
          env: {
            SITE_URL: 'https://app.example/tools/',
            AGENT_SECRET: 'only-for-tests-only-for-tests-only-for-tests',
            CONVEX_CLOUD_URL: 'https://cloud.example',
            CONVEX_SITE_URL: 'https://backend.example',
          },
        },
      },
    ],
  },
});
