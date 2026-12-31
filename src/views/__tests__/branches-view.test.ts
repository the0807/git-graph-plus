import { describe, it, expect, vi } from 'vitest';
import * as vscode from 'vscode';
import { BranchesViewProvider } from '../branches-view';
import { branch, mockSvc, remoteBranch, themeId } from './view-fixtures';

vi.mock('vscode', async () => (await import('./view-fixtures')).vscodeTreeMock());

describe('BranchesViewProvider', () => {
  it('groups slashed branches into folders and sorts primary branches first', async () => {
    const svc = mockSvc({ branches: [
      branch('feature/login'),
      branch('zeta'),
      branch('main'),
    ] });
    const p = new BranchesViewProvider(svc);
    const roots = await p.getChildren();
    // Order: primary 'main', then 'zeta', then the 'feature' folder.
    expect(roots.map(r => r.label)).toEqual(['main', 'zeta', 'feature']);
    // The folder expands to its leaf.
    const folder = roots.find(r => r.label === 'feature')!;
    const children = await p.getChildren(folder);
    expect(children.map(c => c.label)).toEqual(['login']);
    expect(folder.contextValue).toBe('branch-folder');
    expect(themeId(folder)).toBe('folder');
  });

  it('tells a branch checked out in a linked worktree apart, for its Remove Worktree item', async () => {
    const wt = (b: string, isMain: boolean) => ({ path: `/${b}`, hash: 'h', branch: b, detached: false, locked: false, prunable: false, isMain });
    const svc = mockSvc({
      branches: [branch('main', { current: true }), branch('feat'), branch('dev')],
      worktreeList: [wt('main', true), wt('feat', false)],
    });
    const p = new BranchesViewProvider(svc);
    await p.refresh();
    const items = await p.getChildren();
    const byName = (n: string) => items.find(i => i.label === n) as { contextValue?: string; worktree?: { path: string } };
    expect(byName('main').contextValue).toBe('branch-current');
    expect(byName('feat')).toMatchObject({ contextValue: 'branch-worktree', worktree: { path: '/feat' } });
    expect(byName('dev').contextValue).toBe('branch');
  });

  it('takes the main worktree for the other one when a linked one is open', async () => {
    const wt = (b: string, isMain: boolean) => ({ path: `/${b}`, hash: 'h', branch: b, detached: false, locked: false, prunable: false, isMain });
    const p = new BranchesViewProvider(mockSvc({
      branches: [branch('main'), branch('feat', { current: true })],
      worktreeList: [wt('main', true), wt('feat', false)],
    }));
    await p.refresh();
    expect((await p.getChildren()).map(i => [i.label, i.contextValue]).sort()).toEqual([['feat', 'branch-current'], ['main', 'branch-main-worktree']]);
  });

  it('names a merge request by the remote each branch is on', async () => {
    const p = new BranchesViewProvider(mockSvc({
      branches: [branch('main', { current: true, upstream: 'origin/main' }), branch('new'), branch('other', { upstream: 'hub/other' })],
      remotes: [{ name: 'origin', fetchUrl: 'git@gitlab.com:o/r.git', pushUrl: '' }, { name: 'hub', fetchUrl: 'git@github.com:o/r.git', pushUrl: '' }],
    }));
    expect((await p.getChildren()).map(i => i.contextValue)).toEqual(['branch-current-mr', 'branch-mr', 'branch']);
  });

  it('marks the current branch and renders ahead/behind badges', async () => {
    const svc = mockSvc({ branches: [branch('main', { current: true, ahead: 2, behind: 1, upstream: 'origin/main' })] });
    const p = new BranchesViewProvider(svc);
    // refresh() goes through fetch(), which also pushes the setContext key.
    await p.refresh();
    const [item] = await p.getChildren();
    expect(item.contextValue).toBe('branch-current');
    expect(themeId(item)).toBe('check');
    // l10n is mocked to return the key.
    expect(item.description).toBe('branchCurrent ↑2 ↓1');
    // A click shows the branch in the graph instead of popping a QuickPick.
    expect(item.command?.command).toBe('gitGraphPlus.showRefInGraph');
    expect(item.command?.arguments).toEqual([{ hash: 'h'.repeat(40) }]);
    expect(p.getCurrentItem()?.label).toBe('main');
    // setContext is pushed so the sidebar shows Push vs Publish correctly.
    expect(vscode.commands.executeCommand).toHaveBeenCalledWith('setContext', 'gitGraphPlus.currentBranchHasUpstream', true);
  });

  it('excludes remote branches and returns [] on error', async () => {
    const svc = mockSvc({ branches: [branch('local'), remoteBranch('origin/x', 'origin')] });
    expect((await new BranchesViewProvider(svc).getChildren()).map(i => i.label)).toEqual(['local']);

    const failing = mockSvc();
    (failing.branches as unknown as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('boom'));
    expect(await new BranchesViewProvider(failing).getChildren()).toEqual([]);
  });

  it('refresh fires onDidChangeTreeData once the fetch settles', async () => {
    const p = new BranchesViewProvider(mockSvc({ branches: [branch('main')] }));
    const spy = vi.fn();
    p.onDidChangeTreeData(spy);
    await p.refresh();
    expect(spy).toHaveBeenCalled();
  });
});
