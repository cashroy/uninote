import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import pkg from './package.json' with { type: 'json' };
import { SECURITY_HEADERS } from './csp.ts';

export default defineConfig({
  base: '/app/',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  server: { port: 5173, strictPort: true },
  // The preview server sends the real headers, so the smoke tests run under the real policy.
  preview: { port: 4173, strictPort: true, headers: SECURITY_HEADERS },
  // Workers load the reader for each kind of file only when it is needed.
  worker: { format: 'es' },
  build: {
    target: ['chrome111', 'safari16.4', 'firefox114'],
    sourcemap: false,
    // The security policy allows fonts from our own address only, so small ones must stay files.
    assetsInlineLimit: (file) => (/\.(woff2?|ttf)$/.test(file) ? false : undefined),
    rolldownOptions: {
      output: {
        // Shared code in two files, instead of one tiny file for every icon.
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|react-router|scheduler)[\\/]/ },
            { name: 'ui', test: /packages[\\/]ui[\\/]|node_modules[\\/]lucide-react[\\/]/ },
          ],
        },
      },
    },
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      manifest: {
        id: '/app/',
        name: 'UniNote',
        short_name: 'UniNote',
        description: 'Your papers, notes and deadlines in one place.',
        start_url: '/app/',
        scope: '/app/',
        display: 'standalone',
        background_color: '#ffffff',
        theme_color: '#ffffff',
        icons: [
          { src: 'icons/192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,woff2,png,svg}'],
        globIgnores: ['**/node_modules/**/*', 'sw*.js'],
        importScripts: ['sw-start-over.js'],
        navigateFallback: '/app/index.html',
        cleanupOutdatedCaches: true,
        // From the very first visit, screens that have not been opened yet work offline too. An update still waits to be asked.
        clientsClaim: true,
        // Fonts, character maps and decoders that only some PDFs need. Kept after the first use.
        // What runs the speech models (ort-) is kept with them, by the recorder.
        runtimeCaching: [
          { urlPattern: /\/app\/assets\/(?!ort-)[^/]+\.(?:bcmap|pfb|ttf|wasm)$/, handler: 'CacheFirst', options: { cacheName: 'uninote-pdf-parts' } },
        ],
      },
    }),
  ],
});
