import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';
import {resolveFirebaseConfig} from './src/services/firebaseConfigResolver';

const DEV_SW_UNREGISTER_SCRIPT = `
self.addEventListener('install', () => {
  self.skipWaiting();
});
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    try {
      if ('caches' in self) {
        const keys = await caches.keys();
        await Promise.all(
          keys
            .filter((key) => key.includes('workbox'))
            .map((key) => caches.delete(key))
        );
      }
      await self.registration.unregister();
      const clients = await self.clients.matchAll({ type: 'window' });
      for (const client of clients) {
        if ('navigate' in client) {
          await client.navigate(client.url);
        }
      }
    } catch {
      // Ignora falhas de limpeza no navegador
    }
  })());
});
`.trim();

function devSwCleanupPlugin() {
  return {
    name: 'dev-sw-cleanup',
    apply: 'serve' as const,
    configureServer(server: {
      middlewares: {
        use: (
          fn: (
            req: { url?: string },
            res: {
              statusCode: number;
              setHeader: (name: string, value: string) => void;
              end: (body: string) => void;
            },
            next: () => void
          ) => void
        ) => void;
      };
    }) {
      server.middlewares.use((req, res, next) => {
        const pathname = (req.url || '').split('?')[0];
        if (pathname === '/dev-sw.js' || pathname === '/sw.js') {
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
          res.setHeader('Service-Worker-Allowed', '/');
          res.end(DEV_SW_UNREGISTER_SCRIPT);
          return;
        }
        if (pathname === '/registerSW.js') {
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
          res.end('// Service worker desativado em previa/desenvolvimento.\n');
          return;
        }
        next();
      });
    },
  };
}

function firebaseEnvSeparationPlugin(mode: string) {
  return {
    name: 'firebase-env-separation',
    configResolved(config: { command: string }) {
      if (config.command === 'build' && process.env.REQUIRE_PROD_FIREBASE_ENV === 'true') {
        const loaded = loadEnv(mode, process.cwd(), 'VITE_');
        resolveFirebaseConfig({
          isDev: false,
          env: {
            VITE_FIREBASE_API_KEY: loaded.VITE_FIREBASE_API_KEY ?? process.env.VITE_FIREBASE_API_KEY,
            VITE_FIREBASE_AUTH_DOMAIN: loaded.VITE_FIREBASE_AUTH_DOMAIN ?? process.env.VITE_FIREBASE_AUTH_DOMAIN,
            VITE_FIREBASE_PROJECT_ID: loaded.VITE_FIREBASE_PROJECT_ID ?? process.env.VITE_FIREBASE_PROJECT_ID,
            VITE_FIREBASE_STORAGE_BUCKET: loaded.VITE_FIREBASE_STORAGE_BUCKET ?? process.env.VITE_FIREBASE_STORAGE_BUCKET,
            VITE_FIREBASE_MESSAGING_SENDER_ID: loaded.VITE_FIREBASE_MESSAGING_SENDER_ID ?? process.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
            VITE_FIREBASE_APP_ID: loaded.VITE_FIREBASE_APP_ID ?? process.env.VITE_FIREBASE_APP_ID,
            VITE_FIREBASE_DATABASE_ID: loaded.VITE_FIREBASE_DATABASE_ID ?? process.env.VITE_FIREBASE_DATABASE_ID,
          },
          devFallback: null,
        });
      }
    },
  };
}

export default defineConfig(({ command, mode }) => {
  const isBuild = command === 'build';
  return {
    plugins: [
      firebaseEnvSeparationPlugin(mode),
      devSwCleanupPlugin(),
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'favicon.ico',
          'favicon.png',
          'apple-touch-icon.png',
          'icon.svg',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-192x192.png',
          'pwa-maskable-512x512.png',
        ],
        manifest: {
          id: '/',
          name: 'Minha Safra',
          short_name: 'Minha Safra',
          description: 'Minha Safra — Do campo à venda, tudo mais simples.',
          theme_color: '#14251C',
          background_color: '#14251C',
          display: 'standalone',
          orientation: 'portrait',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'maskable',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          navigateFallbackDenylist: [/^\/__/, /^\/dev-sw\.js/, /^\/api\//],
        },
        devOptions: {
          enabled: false,
        },
      }),
    ],
    resolve: {
      alias: [
        ...(isBuild
          ? [
              {
                find: /^\.\/devFirebaseFallback$/,
                replacement: path.resolve(import.meta.dirname, 'src/services/devFirebaseFallback.prod.ts'),
              },
              {
                find: path.resolve(import.meta.dirname, 'src/services/devFirebaseFallback.ts'),
                replacement: path.resolve(import.meta.dirname, 'src/services/devFirebaseFallback.prod.ts'),
              },
            ]
          : []),
        {
          find: '@',
          replacement: path.resolve(import.meta.dirname, '.'),
        },
      ],
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
