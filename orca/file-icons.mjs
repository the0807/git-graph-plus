import { readFile } from 'fs/promises';
import { join } from 'path';

/**
 * The Material Icon Theme in one object: its 1,261 files alone would take
 * most of the 2,000 Orca allows a plugin.
 * @param {string} root The material-icon-theme package.
 * @returns {Promise<{ manifest: any; svgs: Record<string, string> }>} The
 *   images by the `iconPath` the manifest gives them.
 */
export async function createFileIconPack(root) {
  const dist = join(root, 'dist');
  const manifest = JSON.parse(await readFile(join(dist, 'material-icons.json'), 'utf8'));
  const paths = [...new Set(Object.values(manifest.iconDefinitions).map(({ iconPath }) => iconPath))];
  const svgs = await Promise.all(paths.map(async path => [path, await readFile(join(dist, path), 'utf8')]));
  return { manifest, svgs: Object.fromEntries(svgs) };
}
