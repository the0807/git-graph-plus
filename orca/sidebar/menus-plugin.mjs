import { readFile } from 'node:fs/promises';
import { sidebarMenus } from '../menus.mjs';

const read = async name => JSON.parse(await readFile(new URL(`../../${name}`, import.meta.url), 'utf8'));

/** `virtual:sidebar-menus`: the menus of package.json, without the rest of it.
 *  @type {import('vite').Plugin} */
export const menus = {
  name: 'sidebar-menus',
  resolveId: id => (id === 'virtual:sidebar-menus' ? `\0${id}` : null),
  async load(id) {
    if (id !== '\0virtual:sidebar-menus') return null;
    const [pkg, en, ko, zh] = await Promise.all(['package.json', 'package.nls.json', 'package.nls.ko.json', 'package.nls.zh-cn.json'].map(read));
    return `export default ${JSON.stringify(sidebarMenus(pkg, { en, ko, zh }))}`;
  },
};
