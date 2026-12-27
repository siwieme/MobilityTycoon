import { svelte } from '@sveltejs/vite-plugin-svelte';
import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { VitePWA } from 'vite-plugin-pwa';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

/** The live-feed helper from worker/, inside the local dev and preview server. */
function feedHelper(): Plugin {
  const kept = new Map<string, Response>();
  const store = { match: async (k: string) => kept.get(k)?.clone(), put: async (k: string, r: Response) => void kept.set(k, r) };
  const use = (s: { middlewares: { use: (path: string, f: (req: { url?: string }, res: { statusCode: number; setHeader(k: string, v: string): void; end(x: string): void }) => void) => void } }) => {
    s.middlewares.use('/feeds', async (req, res) => {
      const { answer } = await import('./worker/index.ts');
      const r = await answer(new URL(req.url ?? '/', 'http://localhost'), store, { waitUntil: () => {} });
      res.statusCode = r.status;
      res.setHeader('Content-Type', 'application/json');
      res.end(await r.text());
    });
  };
  return { name: 'feed-helper', configureServer: use, configurePreviewServer: use };
}

export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  worker: { format: 'es' },
  plugins: [
    svelte(),
    feedHelper(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'TrainTramBusPlane Tycoon',
        short_name: 'TTBP Tycoon',
        description: 'Run one network of trains, trams, buses and planes across Europe.',
        theme_color: '#0b1220',
        background_color: '#0b1220',
        display: 'standalone',
        start_url: './',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,mjs,css,html,png,gif,json,svg,woff2}'],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        runtimeCaching: [
          {
            urlPattern: /\/img\/photos\//,
            handler: 'CacheFirst',
            options: { cacheName: 'photos', expiration: { maxEntries: 400 } },
          },
          {
            urlPattern: /^https:\/\/tiles\.openfreemap\.org\/.*/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'map-tiles',
              expiration: { maxEntries: 4000, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
  build: { chunkSizeWarningLimit: 1800 },
  optimizeDeps: { exclude: ['maplibre-gl'] },
  test: { environment: 'node', include: ['src/**/*.test.ts', 'tests/**/*.test.ts', 'worker/**/*.test.ts'], testTimeout: 60000 },
});
