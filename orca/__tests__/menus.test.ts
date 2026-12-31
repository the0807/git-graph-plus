import { describe, it, expect } from 'vitest';
import en from '../../package.nls.json';
import ko from '../../package.nls.ko.json';
import zh from '../../package.nls.zh-cn.json';
import pkg from '../../package.json';
import { evaluateWhen, sidebarMenus } from '../menus.mjs';

const menus = sidebarMenus(pkg, { en, ko, zh });
const short = (command: string) => command.replace('gitGraphPlus.', '');
const menuOf = (view: string, context: string) => menus.item.filter(i => i.view === view && !i.inline && i.contexts.includes(context)).map(i => short(i.command));

describe('sidebarMenus', () => {
  it('has every button and menu item of the VS Code sidebar', () => {
    const commandsOf = (entries: Array<{ command: string }>) => entries.map(e => e.command).sort();
    expect(commandsOf(menus.title)).toEqual(commandsOf(pkg.contributes.menus['view/title']));
    expect(commandsOf(menus.item)).toEqual(commandsOf(pkg.contributes.menus['view/item/context']));
    expect(menus.item.every(i => i.contexts.length > 0)).toBe(true);
    expect(menus.title.every(b => b.views.length > 0 && b.icon !== 'circle')).toBe(true);
  });

  it('gives each kind of row its own menu, in order', () => {
    expect(menuOf('branches', 'branch')).toEqual(['checkoutBranch', 'mergeBranch', 'rebaseBranch', 'pushBranch', 'createPullRequest', 'setUpstream', 'addWorktree', 'renameBranch', 'copyBranchName', 'deleteBranch']);
    expect(menuOf('branches', 'branch-current')).toEqual(['pushBranch', 'createPullRequest', 'setUpstream', 'addWorktree', 'renameBranch', 'copyBranchName']);
    expect(menuOf('branches', 'branch-main-worktree')).toEqual(['openWorktree', 'checkoutBranch', 'mergeBranch', 'rebaseBranch', 'pullWorktree', 'pushBranch', 'createPullRequest', 'renameBranch', 'copyBranchName']);
    expect(menuOf('branches', 'branch-worktree-mr')).toEqual(['openWorktree', 'checkoutBranch', 'mergeBranch', 'rebaseBranch', 'pullWorktree', 'pushBranch', 'createMergeRequest', 'renameBranch', 'copyBranchName', 'removeWorktree', 'deleteBranch']);
    expect(menuOf('branches', 'branch-folder')).toEqual([]);
    expect(menuOf('remotes', 'remote-branch')).toEqual(['checkoutRemoteBranch', 'mergeBranch', 'rebaseBranch', 'createPullRequest', 'copyBranchName', 'deleteRemoteBranch']);
    expect(menuOf('remotes', 'remote-branch-mr')).toEqual(['checkoutRemoteBranch', 'mergeBranch', 'rebaseBranch', 'createMergeRequest', 'copyBranchName', 'deleteRemoteBranch']);
    expect(menuOf('tags', 'tag')).toEqual(['showTagDetails', 'checkoutTag', 'mergeBranch', 'pushTag', 'copyTagName', 'deleteTag', 'deleteRemoteTag']);
    expect(menuOf('worktrees', 'worktree-main')).toEqual(['openWorktree', 'openWorktreeInFileExplorer', 'pullWorktree']);
    expect(menus.item.filter(i => i.inline).map(i => [i.view, short(i.command), i.icon])).toEqual([['remotes', 'openRemoteInBrowser', 'link-external']]);
  });

  it('offers Push or Publish, not both', () => {
    const buttons = (hasUpstream: boolean) => menus.title.filter(b => b.views.includes('branches') && b.hasUpstream !== !hasUpstream).map(b => short(b.command));
    expect(buttons(true)).toEqual(['refresh', 'fetch', 'pull', 'push', 'createBranch', 'cleanUpBranches']);
    expect(buttons(false)).toEqual(['refresh', 'fetch', 'pull', 'publishBranch', 'createBranch', 'cleanUpBranches']);
  });

  it('names everything in every language', () => {
    for (const labels of Object.values(menus.labels)) {
      for (const id of [...menus.title, ...menus.item].map(e => e.command).concat('branches', 'remotes', 'tags', 'stashes', 'worktrees')) {
        expect(labels[id]).toBeTruthy();
        expect(labels[id]).not.toMatch(/^%/);
      }
    }
    expect(menus.labels.ko['gitGraphPlus.deleteBranch']).not.toBe(menus.labels.en['gitGraphPlus.deleteBranch']);
  });
});

describe('evaluateWhen', () => {
  it.each(['view', 'view == ', 'view == a && !b', 'view in list', '(view == a', 'view == a b == c'])('does not guess at %s', when => {
    expect(() => evaluateWhen(when, { get: () => 'a' })).toThrow('when clause');
  });
});
