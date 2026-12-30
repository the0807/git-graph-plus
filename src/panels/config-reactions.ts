// Which settings changes the graph panel reacts to, and how. Kept apart from
// MainPanel so the mapping is testable without VS Code.

/** What the panel does after a settings change. */
export type ConfigReaction =
  | 'autoRefresh'
  | 'locale'
  | 'refresh'
  | 'commitLinkRules'
  | 'pipelines'
  | 'pullRequests'
  | 'worktreeChanges'
  | 'treeSettings'
  | 'syntaxTheme'
  | 'fileIconTheme'
  | 'timeout'
  | 'diffEncoding';

const REACTIONS: ReadonlyArray<readonly [ConfigReaction, readonly string[]]> = [
  ['autoRefresh', ['gitGraphPlus.autoRefresh']],
  ['locale', ['gitGraphPlus.locale']],
  ['refresh', ['gitGraphPlus.graphSortOrder', 'gitGraphPlus.showReflogCommits', 'gitGraphPlus.branchColors']],
  ['commitLinkRules', ['gitGraphPlus.commitMessageLinks', 'gitGraphPlus.autoDetectRepoLinks', 'gitGraphPlus.repoLinkHosts', 'gitGraphPlus.repoLinkRemote']],
  ['pipelines', ['gitGraphPlus.showPipelineStatus', 'gitGraphPlus.repoLinkHosts']],
  ['pullRequests', ['gitGraphPlus.showPullRequests', 'gitGraphPlus.repoLinkHosts']],
  ['worktreeChanges', ['gitGraphPlus.showWorktreeChanges']],
  ['treeSettings', ['workbench.tree.indent', 'workbench.tree.renderIndentGuides']],
  ['syntaxTheme', [
    'workbench.colorTheme',
    'window.autoDetectColorScheme',
    'window.autoDetectHighContrast',
    'workbench.preferredDarkColorTheme',
    'workbench.preferredLightColorTheme',
    'workbench.preferredHighContrastColorTheme',
    'workbench.preferredHighContrastLightColorTheme',
  ]],
  ['fileIconTheme', ['workbench.iconTheme']],
  ['timeout', ['gitGraphPlus.timeout']],
  ['diffEncoding', ['gitGraphPlus.diffEncoding', 'files.encoding']],
];

/**
 * The reactions a settings change calls for, each once however many of its
 * settings changed together (e.g. Settings Sync changing several at once).
 * `affects` is the change event's `affectsConfiguration`.
 */
export function configReactions(affects: (key: string) => boolean): Set<ConfigReaction> {
  const out = new Set<ConfigReaction>();
  for (const [reaction, keys] of REACTIONS) {
    if (keys.some(key => affects(key))) out.add(reaction);
  }
  return out;
}
