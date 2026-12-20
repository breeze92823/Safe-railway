import { defineConfig } from 'vite'
import { resolve } from 'node:path'

// Relative asset paths so the zipped dist/ runs from any Bloxity host path.
// es2022 for top-level await in main.js (Rapier's wasm init).
// Two pages: the game (index.html) and the hub (hub.html, Junction Town: the 4 boarding slots).
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 4000, // rapier3d-compat inlines its wasm
    rollupOptions: { input: { main: resolve(import.meta.dirname, 'index.html'), hub: resolve(import.meta.dirname, 'hub.html') } },
  },
  optimizeDeps: { esbuildOptions: { target: 'es2022' } },
})
