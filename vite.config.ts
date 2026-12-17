import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['favicon.ico', 'favicon-32x32.png', 'favicon-48x48.png', 'icon.svg', 'apple-touch-icon.png', 'logo-light.png', 'logo-dark.png', 'og-preview.png', 'robots.txt', 'sitemap.xml'],
      manifest: {
        id: '/',
        name: 'JEE JARVIS — The Intelligent Personal AI Assistant',
        short_name: 'JEE JARVIS',
        description:
          'JEE JARVIS — The Intelligent Personal AI Assistant for voice, engineering, research, workspace automation, and cross-device sync.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'any',
        theme_color: '#05070e',
        background_color: '#05070e',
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
            src: '/pwa-maskable-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
        shortcuts: [
          {
            name: 'Open Assistant Chat',
            short_name: 'Chat',
            url: '/?view=chat',
            icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
          },
          {
            name: 'JEE Study Coach',
            short_name: 'JEE Coach',
            url: '/?mode=learning',
            icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
          },
        ],
      },
      workbox: {
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [
          /^\/api\//,
          /^\/ws\//,
          /^\/robots\.txt$/,
          /^\/sitemap\.xml$/,
          /^\/favicon\.ico$/,
          /^\/favicon-32x32\.png$/,
          /^\/favicon-48x48\.png$/,
          /^\/apple-touch-icon\.png$/,
          /^\/og-preview\.png$/,
        ],
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
        runtimeCaching: [
          {
            urlPattern: /^\/api\/.*/i,
            handler: 'NetworkOnly',
          },
          {
            urlPattern: /^\/ws\/.*/i,
            handler: 'NetworkOnly',
          },
          {
            urlPattern: /^https:\/\/fonts\.(?:googleapis|gstatic)\.com\/.*/i,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'jee-jarvis-fonts-v1',
              expiration: { maxEntries: 16, maxAgeSeconds: 60 * 60 * 24 * 30 },
            },
          },
        ],
      },
      devOptions: {
        enabled: false,
      },
    }),
  ],
  server: {
    port: 3000,
    host: '0.0.0.0',
    hmr: false,
    allowedHosts: true,
  },
});
