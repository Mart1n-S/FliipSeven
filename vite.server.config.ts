import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'

/**
 * Build of the multiplayer server: one Node file in dist-server/, with the
 * shared game code (src/domain, src/application) bundled in. Packages from
 * node_modules (socket.io) stay outside and are installed next to it.
 */
export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  publicDir: false,
  build: {
    ssr: 'server/src/index.ts',
    outDir: 'dist-server',
    emptyOutDir: true,
    target: 'node24',
    sourcemap: true,
    minify: false,
    rollupOptions: {
      output: { entryFileNames: 'index.js' },
    },
  },
})
