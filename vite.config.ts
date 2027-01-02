import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export default defineConfig(() => {
  return {
    base: process.env.VITE_BASE_PATH || '/',
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'favicon-32x32.png',
          'apple-touch-icon.png',
          'pwa-48x48.png',
          'pwa-72x72.png',
          'pwa-96x96.png',
          'pwa-128x128.png',
          'pwa-144x144.png',
          'pwa-152x152.png',
          'pwa-192x192.png',
          'pwa-384x384.png',
          'pwa-512x512.png',
          'pwa-maskable-192x192.png',
          'pwa-maskable-512x512.png',
          'android-adaptive-foreground.png',
          'android-adaptive-background.png',
        ],
        manifest: {
          id: '/',
          name: 'VYBE CONNECT — Watch, Connect, Chat, Create & Earn',
          short_name: 'VYBE CONNECT',
          description:
            'WATCH • CONNECT • CHAT • CREATE • EARN — Short-form vertical video feed, live creator streams, real-time messaging, and creator communities.',
          theme_color: '#050507',
          background_color: '#000000',
          display: 'standalone',
          orientation: 'portrait',
          scope: '/',
          start_url: '/',
          icons: [
            {
              src: '/pwa-48x48.png?v=3',
              sizes: '48x48',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-72x72.png?v=3',
              sizes: '72x72',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-96x96.png?v=3',
              sizes: '96x96',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-128x128.png?v=3',
              sizes: '128x128',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-144x144.png?v=3',
              sizes: '144x144',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-152x152.png?v=3',
              sizes: '152x152',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-192x192.png?v=3',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-384x384.png?v=3',
              sizes: '384x384',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png?v=3',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-192x192.png?v=3',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'maskable',
            },
            {
              src: '/pwa-maskable-512x512.png?v=3',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          cacheId: 'vybe-connect-v3',
          skipWaiting: true,
          clientsClaim: true,
          cleanupOutdatedCaches: true,
          ignoreURLParametersMatching: [/^v$/],
          globPatterns: ['**/*.{js,css,html,ico,png,svg,webp,woff2}'],
          maximumFileSizeToCacheInBytes: 10 * 1024 * 1024,
          navigateFallbackDenylist: [
            /^\/api\//,
            /^\/uploads\//,
            /^\/ws(?:\/|$)/,
            /^\/firebase-messaging-sw\.js$/,
          ],
          runtimeCaching: [
            {
              urlPattern: /^\/api\/(health|catalog\/economy|system-notifications|sounds)$/,
              handler: 'NetworkFirst',
              options: {
                cacheName: 'vybe-api-cache',
                expiration: { maxEntries: 30, maxAgeSeconds: 60 * 15 },
                networkTimeoutSeconds: 4,
              },
            },
            {
              urlPattern:
                /^https:\/\/firebasestorage\.googleapis\.com\/v0\/b\/[^/]+\/o\/.*(?:\.(?:png|jpg|jpeg|webp|gif|avif)|%2F(?:thumbnails|avatars|covers|images)%2F)(?:\?.*)?$/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'vybe-poster-cache',
                expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 30 },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
            {
              urlPattern: /^\/uploads\/thumbs\/.*\.(?:png|jpg|jpeg|webp|avif)(?:\?.*)?$/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'vybe-local-thumbs-cache',
                expiration: { maxEntries: 150, maxAgeSeconds: 60 * 60 * 24 * 30 },
                cacheableResponse: { statuses: [0, 200] },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.(?:googleapis|gstatic)\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'vybe-fonts-cache',
                expiration: { maxEntries: 16, maxAgeSeconds: 60 * 60 * 24 * 365 },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
      // Guards Vite 8 + vite-plugin-pwa dev SW registration against SendBeforeConnectError
      // when HMR is disabled (DISABLE_HMR=true) or before the HMR WebSocket finishes connecting.
      {
        name: 'vybe-pwa-vite8-hmr-guard',
        apply: 'serve',
        transformIndexHtml: {
          order: 'post',
          handler(html: string): string {
            if (process.env.DISABLE_HMR === 'true') {
              return html.replace(
                /<script id="vite-plugin-pwa:register-dev-sw"[^>]*>[\s\S]*?<\/script>/g,
                ''
              );
            }
            return html;
          },
        },
        transform(code: string, id: string): { code: string; map: null } | undefined {
          if (!id.includes('pwa-entry-point-loaded')) {
            return undefined;
          }
          const hmrDisabled = process.env.DISABLE_HMR === 'true';
          const patched = code.replace(
            /import\.meta\.hot\.send\(([^)]*)\);?/g,
            hmrDisabled
              ? '/* HMR disabled: skipped dev SW WS handshake */'
              : `if (import.meta.hot) {
                  import.meta.hot.on('vite:ws:connect', () => {
                    Promise.resolve(import.meta.hot?.send($1)).catch(() => {});
                  });
                }`
          );
          return { code: patched, map: null };
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    build: {
      chunkSizeWarningLimit: 900,
      rollupOptions: {
        output: {
          manualChunks(id: string) {
            if (id.includes('node_modules')) {
              if (id.includes('/firebase/') || id.includes('/@firebase/')) return 'vendor-firebase';
              if (
                id.includes('/react/') ||
                id.includes('/react-dom/') ||
                id.includes('/react-is/') ||
                id.includes('/scheduler/')
              ) {
                return 'vendor-react';
              }
              if (id.includes('/lucide-react/')) return 'vendor-icons';
              if (id.includes('/motion/') || id.includes('/framer-motion/')) return 'vendor-motion';
              if (id.includes('/three/')) return 'vendor-three';
              return undefined;
            }
            if (
              id.includes('/src/data/languageCatalogue') ||
              id.includes('/src/utils/subtitles') ||
              id.includes('/src/hooks/useLanguagePreferences') ||
              id.includes('/src/components/CommentTranslateControl') ||
              id.includes('/src/components/VideoSubtitlesOverlay') ||
              id.includes('/src/components/LanguageSettingsPanel')
            ) {
              return 'vybe-i18n';
            }
            if (
              id.includes('/src/data/vybeSafariCatalogue') ||
              id.includes('/src/data/vybeSafariAnimations') ||
              id.includes('/src/components/Safari3DRigBuilder')
            ) {
              return 'vybe-safari';
            }
            if (id.includes('/src/components/FeedView')) return 'vybe-feed';
            if (id.includes('/src/components/Modals')) return 'vybe-modals';
            return undefined;
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
