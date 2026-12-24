import { readFileSync } from 'node:fs';
import { LISTING } from './listing.mjs';
import { createSettings } from './settings-manifest.mjs';

/** The extension's icon as Orca draws one in its theme's color: one path. */
function pathIcon() {
  const svg = readFileSync(new URL('../resources/icon.svg', import.meta.url), 'utf8');
  const [, viewBox] = /\sviewBox="([^"]+)"/.exec(svg) ?? [];
  const paths = [...svg.matchAll(/<path[^>]*\sd="([^"]+)"/g)].map(([, d]) => d);
  if (!viewBox || paths.length !== 1) throw new Error('resources/icon.svg is not a single path with a viewBox');
  return { path: paths[0], viewBox, mode: 'fill' };
}

/**
 * The plugin's `orca-plugin.json`. What it shares with the VS Code extension
 * comes from package.json, so a release bumps one version.
 * @param {{ version: string; license: string; repository: { url: string } } & Parameters<typeof createSettings>[0]} pkg
 * @param {Record<string, string>} nls package.nls.json
 */
export function createManifest(pkg, nls) {
  return {
    manifestVersion: 2,
    id: 'git-graph-plus',
    name: 'Git Graph Plus',
    version: pkg.version,
    description: 'A modern, full-featured Git GUI: commit graph, branches, diffs, interactive rebase and more',
    repository: pkg.repository.url,
    license: pkg.license,
    icon: 'icon.png',
    ...LISTING,
    // The oldest version it was tried on.
    engines: { orca: '>=1.4.318' },
    execution: 'trusted-worker',
    pluginApi: 1,
    main: 'worker.mjs',
    capabilities: [{ kind: 'workspace:read' }, { kind: 'workspace:write' }, { kind: 'storage:own' }, { kind: 'settings:own' }],
    contributes: {
      commands: [{ id: 'open', title: 'Git Graph+: Open', when: 'workspace' }],
      settings: createSettings(pkg, nls),
      // Orca takes no icon of our own here yet (stablyai/orca#56887).
      statusBarItems: [{ id: 'open', icon: 'branch', tooltip: 'Git Graph+', command: 'open' }],
      panels: [{ id: 'sidebar', title: 'Git Graph+', icon: pathIcon(), entry: 'sidebar/index.html', ui: 'html', whenHidden: 'close' }],
      customEditors: [{
        id: 'graph',
        title: 'Git Graph+',
        extensions: ['.gitgraphplus'],
        entry: 'frame/index.html',
        frame: 'isolated',
        icon: 'tab-icon.png',
      }],
    },
  };
}
