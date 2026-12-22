import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig, type Plugin } from 'vite';
import { sidebarMenus } from '../menus.mjs';

const read = async (name: string) => JSON.parse(await readFile(new URL(`../../${name}`, import.meta.url), 'utf8')) as never;

/** `virtual:sidebar-menus`: the menus of package.json, without the rest of it. */
const menus: Plugin = {
  name: 'sidebar-menus',
  resolveId: id => (id === 'virtual:sidebar-menus' ? `\0${id}` : null),
  async load(id) {
    if (id !== '\0virtual:sidebar-menus') return null;
    const [pkg, en, ko, zh] = await Promise.all(['package.json', 'package.nls.json', 'package.nls.ko.json', 'package.nls.zh-cn.json'].map(read));
    return `export default ${JSON.stringify(sidebarMenus(pkg, { en, ko, zh }))}`;
  },
};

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
