import { describe, it, expect } from 'vitest';
import { applyStoreMessage } from '../store-messages';
import { uiStore } from '../stores/ui.svelte';
import { statsStore } from '../stores/stats.svelte';
import { avatarStore } from '../stores/avatars.svelte';
import { dateFormatStore } from '../stores/date-format.svelte';
import { fileIconStore } from '../stores/fileIcons.svelte';
import type { ExtensionMessage } from '../../../../src/utils/message-bus';
import { branchStore } from '../stores/branches.svelte';
import { commitStore } from '../stores/commits.svelte';

describe('applyStoreMessage', () => {
  it('writes each setting into its store and reports it as handled', () => {
    const theme = { iconUris: { file: 'u/file.svg' }, file: 'file', languageByFileName: {}, languageByExtension: {} };
    const cases: Array<[ExtensionMessage, () => unknown, unknown]> = [
      [{ type: 'setDoubleClickCheckout', payload: { commitRow: true, refBadge: false } },
        () => [uiStore.dblClickCheckoutCommitRow, uiStore.dblClickCheckoutRefBadge], [true, false]],
      [{ type: 'setCommitDetailsDefaultTab', payload: { tab: 'changes' } }, () => uiStore.commitDetailsDefaultTab, 'changes'],
      [{ type: 'setCommitDetailsLayout', payload: { layout: 'combined' } }, () => uiStore.commitDetailsLayout, 'combined'],
      [{ type: 'setShowReflogCommits', payload: { enabled: true } }, () => uiStore.showReflogCommits, true],
      [{ type: 'setRenderMarkdownInGraph', payload: { enabled: false } }, () => uiStore.renderMarkdownInGraph, false],
      [{ type: 'setShowPullRequests', payload: { enabled: false } }, () => uiStore.showPullRequests, false],
      [{ type: 'setShowCommitBody', payload: { enabled: true } }, () => uiStore.showCommitBody, true],
      [{ type: 'setAnimations', payload: { enabled: false } }, () => uiStore.animations, false],
      [{ type: 'setShowSignatureStatus', payload: { enabled: false } }, () => uiStore.showSignatureStatus, false],
      [{ type: 'setInteractiveRebaseMode', payload: { mode: 'classic' } }, () => uiStore.interactiveRebaseMode, 'classic'],
      [{ type: 'setTabSize', payload: { size: 2 } }, () => uiStore.tabSize, 2],
      [{ type: 'setGraphStyle', payload: { style: 'angular' } }, () => uiStore.graphStyle, 'angular'],
      [{ type: 'setHostFeatures', payload: { pickFolder: true, previewExtensions: ['md'] } }, () => uiStore.previewExtensions, ['md']],
      [{ type: 'setHostFeatures', payload: { pickFolder: true, previewExtensions: [] } }, () => uiStore.previewExtensions, []],
      [{ type: 'setAutoLoadHistory', payload: { enabled: false } }, () => uiStore.autoLoadHistory, false],
      [{ type: 'setAutoLoadHistory', payload: { enabled: true } }, () => uiStore.autoLoadHistory, true],
      [{ type: 'setTreeSettings', payload: { indent: 14, renderIndentGuides: 'always' } },
        () => [uiStore.treeIndent, uiStore.treeIndentGuides], [14, 'always']],
      [{ type: 'setAvatarMode', payload: { mode: 'off' } }, () => [avatarStore.mode, avatarStore.enabled], ['off', false]],
      [{ type: 'setAvatarMode', payload: { mode: 'local' } }, () => [avatarStore.mode, avatarStore.enabled], ['local', true]],
      [{ type: 'setDateFormat', payload: { type: 'relative', pattern: 'YYYY/MM/DD', locale: 'en-CA', source: 'committer' } },
        () => [dateFormatStore.type, dateFormatStore.pattern, dateFormatStore.locale, dateFormatStore.source], ['relative', 'YYYY/MM/DD', 'en-CA', 'committer']],
      [{ type: 'setFileIconTheme', payload: { theme, kind: 'light' } }, () => [fileIconStore.theme, fileIconStore.kind], [theme, 'light']],
    ];
    for (const [message, read, expected] of cases) {
      expect(applyStoreMessage(message), message.type).toBe(true);
      expect(read(), message.type).toEqual(expected);
    }
  });

  it('keeps the remotes of each tag', () => {
    const remotes = [{ remote: 'origin', tags: ['v1', 'v2'] }, { remote: 'fork', tags: ['v1'] }];
    expect(applyStoreMessage({ type: 'remoteTags', payload: { remotes } })).toBe(true);
    expect([...branchStore.tagRemotes]).toEqual([['v1', ['origin', 'fork']], ['v2', ['origin']]]);
    applyStoreMessage({ type: 'remoteTags', payload: { remotes: [] } });
    expect(branchStore.tagRemotes.size).toBe(0);
  });

  it('swaps in the uncommitted row', () => {
    const row = { hash: 'UNCOMMITTED', abbreviatedHash: 'UNCOMMITTED', subject: 'Uncommitted changes (3)', body: '', parents: [], refs: [], author: { name: '', email: '', date: '' }, committer: { name: '', email: '', date: '' } };
    commitStore.setData({ commits: [{ ...row, subject: 'Uncommitted changes (1)' }] });
    expect(applyStoreMessage({ type: 'uncommittedRow', payload: { row } })).toBe(true);
    expect(commitStore.commits[0].subject).toBe('Uncommitted changes (3)');
  });

  it('drops the last statistics on a repo switch, not on a ref change', () => {
    const stats = { byAuthor: [], byWeekdayHour: [] };
    statsStore.set('all', stats);
    expect(applyStoreMessage({ type: 'repoChanged', payload: { what: 'refs' } })).toBe(false);
    expect(statsStore.current).toBe(stats);
    expect(applyStoreMessage({ type: 'repoChanged', payload: { what: 'repo' } })).toBe(false);
    expect(statsStore.current).toBeNull();
  });

  it('leaves messages that touch view state to App', () => {
    expect(applyStoreMessage({ type: 'notGitRepo' })).toBe(false);
    expect(applyStoreMessage({ type: 'bisectState', payload: { state: null } })).toBe(false);
  });
});
