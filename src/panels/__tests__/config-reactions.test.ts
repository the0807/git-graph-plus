import { describe, it, expect } from 'vitest';
import { configReactions } from '../config-reactions';

const changed = (...keys: string[]) => (key: string) => keys.includes(key);

describe('configReactions', () => {
  it('reacts to nothing for an unrelated setting', () => {
    expect([...configReactions(changed('editor.fontSize'))]).toEqual([]);
  });

  it('refreshes once however many graph settings changed together', () => {
    expect([...configReactions(changed('gitGraphPlus.graphSortOrder', 'gitGraphPlus.branchColors'))]).toEqual(['refresh']);
  });

  it('reloads the syntax theme for any theme preference', () => {
    expect(configReactions(changed('workbench.preferredHighContrastLightColorTheme')).has('syntaxTheme')).toBe(true);
    expect(configReactions(changed('window.autoDetectColorScheme')).has('syntaxTheme')).toBe(true);
    expect(configReactions(changed('window.autoDetectHighContrast')).has('syntaxTheme')).toBe(true);
  });

  it('rereads the diff encoding for either encoding setting', () => {
    expect(configReactions(changed('files.encoding')).has('diffEncoding')).toBe(true);
    expect(configReactions(changed('gitGraphPlus.diffEncoding')).has('diffEncoding')).toBe(true);
  });

  it('asks for the pipelines and pull requests again when they are turned on or another host counts as a forge', () => {
    expect([...configReactions(changed('gitGraphPlus.showPipelineStatus'))]).toEqual(['pipelines']);
    expect([...configReactions(changed('gitGraphPlus.showPullRequests'))]).toEqual(['pullRequests']);
    const hosts = configReactions(changed('gitGraphPlus.repoLinkHosts'));
    expect([hosts.has('pipelines'), hosts.has('pullRequests')]).toEqual([true, true]);
  });

  it('collects every reaction a combined change calls for', () => {
    const r = configReactions(changed('gitGraphPlus.autoRefresh', 'gitGraphPlus.locale', 'workbench.iconTheme', 'gitGraphPlus.timeout'));
    expect([...r].sort()).toEqual(['autoRefresh', 'fileIconTheme', 'locale', 'timeout']);
  });
});
