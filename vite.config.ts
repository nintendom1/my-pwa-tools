import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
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
  return {
    name: 'renpy-runtime',
    apply: 'build',
    closeBundle() {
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
        globPatterns: ['**/*.{js,css,html,png,svg}'],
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
  test: { environment: 'node', include: ['src/**/*.test.ts', 'tests/**/*.test.ts'] },
});
