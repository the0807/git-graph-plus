import { fileURLToPath } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';
import { menus } from './menus-plugin.mjs';

export default defineConfig({
  plugins: [svelte({ configFile: fileURLToPath(new URL('../../webview-ui/svelte.config.js', import.meta.url)) }), menus],
  // The webview's components find another copy in webview-ui/node_modules.
  resolve: { dedupe: ['svelte'] },
  build: {
    cssCodeSplit: false,
    rollupOptions: {
      input: fileURLToPath(new URL('./main.ts', import.meta.url)),
      output: { entryFileNames: 'main.js', assetFileNames: 'main.css', manualChunks: undefined },
    },
  },
});
