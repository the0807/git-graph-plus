import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

export default defineConfig({
  plugins: [svelte()],
  build: {
    outDir: 'dist',
    rollupOptions: {
      output: {
        entryFileNames: 'main.js',
        assetFileNames: 'main.css',
        manualChunks: undefined,
      },
    },
    assetsInlineLimit: 100000,
    cssCodeSplit: false,
    // Loaded from disk, not over a network, and what is large (Shiki and its
    // languages) is split off already.
    chunkSizeWarningLimit: 1000,
  },
});
