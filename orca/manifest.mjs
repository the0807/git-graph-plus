import { LISTING } from './listing.mjs';
import { createSettings } from './settings-manifest.mjs';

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
      statusBarItems: [{ id: 'open', icon: 'branch', tooltip: 'Git Graph+', command: 'open' }],
      panels: [{ id: 'sidebar', title: 'Git Graph+', icon: 'branch', entry: 'sidebar/index.html', ui: 'html', whenHidden: 'close' }],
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
