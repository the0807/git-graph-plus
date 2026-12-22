/**
 * The plugin's `orca-plugin.json`. What it shares with the VS Code extension
 * comes from package.json, so a release bumps one version.
 * @param {{ version: string; license: string; repository: { url: string } }} pkg
 */
export function createManifest(pkg) {
  return {
    manifestVersion: 2,
    id: 'git-graph-plus',
    name: 'Git Graph Plus',
    version: pkg.version,
    description: 'A modern, full-featured Git GUI: commit graph, branches, diffs, interactive rebase and more',
    repository: pkg.repository.url,
    license: pkg.license,
    icon: 'icon.png',
    engines: { orca: '>=1.4.300' },
    execution: 'trusted-worker',
    pluginApi: 1,
    main: 'worker.mjs',
    capabilities: [{ kind: 'workspace:read' }, { kind: 'workspace:write' }, { kind: 'storage:own' }],
    contributes: {
      commands: [{ id: 'open', title: 'Git Graph+: Open', when: 'workspace' }],
      statusBarItems: [{ id: 'open', icon: 'branch', tooltip: 'Git Graph+', command: 'open' }],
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
