/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from 'vite'
import { fileURLToPath, URL } from 'node:url'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

const fromRoot = (path: string) => fileURLToPath(new URL(path, import.meta.url))

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // `--mode multi` (see .env.multi) builds the version with multiplayer,
  // served by the multiplayer server. Any other build is solo only: it swaps
  // the multiplayer entry point for an empty one, so none of it is bundled.
  // Tests run the real one: they cover the multiplayer screens too.
  const multiplayer =
    mode === 'test' || loadEnv(mode, fromRoot('.'), 'VITE_').VITE_MULTIPLAYER === 'true'
  // GitHub Pages serves the solo version under https://mart1n-s.github.io/FliipSeven/;
  // the multiplayer server serves its version at the root of its own address.
  const base = mode === 'multi' ? '/' : '/FliipSeven/'
  const soloOnly = multiplayer
    ? []
    : [
        {
          find: /^@\/presentation\/multiplayer$/,
          replacement: fromRoot('./src/presentation/multiplayer.solo.ts'),
        },
      ]

  return {
    // The router uses hash history, so no 404 fallback is needed.
    base,
    plugins: [
      vue(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        // The glob below already picks up every icon in public/: adding them
        // again (includeAssets, manifest icons) would list them twice.
        includeManifestIcons: false,
        workbox: {
          // Precache the whole app on the first visit so it then works offline:
          // JS/CSS/HTML, card images (WebP), icons, fonts and the rules PDF.
          // Only woff2 fonts: every browser with service workers reads woff2,
          // so the woff fallbacks would be downloaded for nothing.
          globPatterns: ['**/*.{js,css,html,ico,png,svg,webp,woff2,pdf}'],
          // Raise the per-file limit (default 2 MB) so the rules PDF (3.4 MB) is kept.
          maximumFileSizeToCacheInBytes: 10 * 1024 * 1024, // 10 MB
        },
        manifest: {
          name: 'Flip 7',
          short_name: 'Flip 7',
          description: 'Le jeu de cartes Flip 7 - version web responsive',
          theme_color: '#141226',
          background_color: '#141226',
          display: 'standalone',
          orientation: 'portrait',
          lang: 'fr',
          // Set so the manifest works whatever the deployment subpath
          // (GitHub Pages serves under /FliipSeven/).
          scope: base,
          start_url: base,
          icons: [
            {
              src: 'pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
            },
            {
              src: 'pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
            },
            {
              src: 'maskable-icon-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
      }),
    ],
    resolve: {
      alias: [...soloOnly, { find: '@', replacement: fromRoot('./src') }],
    },
    server: {
      // `npm run dev:multi` + `npm run dev:server`: the page talks to the
      // multiplayer server through the dev server, on the same origin as in
      // production.
      proxy: {
        '/socket.io/': { target: 'http://localhost:3000', ws: true },
      },
    },
    test: {
      environment: 'jsdom',
      // Server tests set `@vitest-environment node` at the top of the file.
      include: ['src/**/*.{test,spec}.ts', 'server/**/*.{test,spec}.ts'],
      coverage: {
        provider: 'v8',
        reporter: ['text', 'html'],
        include: ['src/domain/**/*.ts', 'src/application/**/*.ts', 'server/src/**/*.ts'],
      },
    },
  }
})
