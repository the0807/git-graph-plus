import { afterEach, describe, it, expect, vi } from 'vitest';
import { buildCommitMenuGroups, type CommitMenuContext } from '../commit-menu';
import { branchStore } from '../stores/branches.svelte';
import { modalStore } from '../stores/modals.svelte';
import { pipelineStore } from '../stores/pipelines.svelte';
import { uiStore } from '../stores/ui.svelte';
import type { Commit, Ref } from '../types';
import { run } from '../../../../src/pipelines/__tests__/run-fixture';
import { ready } from '../../__tests__/pipelines-fixture';

const person = { name: 'a', email: 'a@x', date: '' };
function commit(over: Partial<Commit> = {}): Commit {
  return { hash: 'c1', abbreviatedHash: 'c1', author: person, committer: person, subject: 's', body: '', parents: ['p'], refs: [], ...over };
}

function ctx(over: Partial<CommitMenuContext> = {}): CommitMenuContext {
  return {
    currentBranch: 'main',
    isOnCurrentBranch: false,
    pushableBranches: [],
    bisectBadCommit: null,
    fold: undefined,
    mergeFoldState: { anyExpanded: false, anyCollapsed: false },
    openModal: vi.fn(),
    openInteractiveRebase: vi.fn(),
    checkoutDetached: vi.fn(),
    startBisect: vi.fn(),
    setBisectBad: vi.fn(),
    setMergeCollapsed: vi.fn(),
    ...over,
  };
}

const labels = (c: Commit, x: CommitMenuContext) => buildCommitMenuGroups(c, x).flat().map(i => i.label);
/** The entries of the submenu `label`. */
const under = (c: Commit, x: CommitMenuContext, label: string) =>
  (item(c, x, label).children ?? []).flatMap(i => (i.separator ? [] : [i.label]));
const item = (c: Commit, x: CommitMenuContext, label: string) => {
  const found = buildCommitMenuGroups(c, x).flat().flatMap(i => [i, ...(i.children ?? [])]).filter(i => !i.separator).find(i => i.label === label);
  if (!found) throw new Error(`no "${label}" item`);
  return found;
};

describe('buildCommitMenuGroups', () => {
  it('offers cherry-pick and rebase for a commit off the current branch, but not revert or reset-only items', () => {
    const l = labels(commit(), ctx());
    expect(l).toContain('Cherry-pick');
    expect(l).toContain("Rebase 'main' to Here");
    expect(l).not.toContain('Revert');
    expect(l).not.toContain('Create Autosquash Commit');
  });

  it.each<[Ref, string]>([
    [{ type: 'branch', name: 'feat' }, 'refs/heads/feat'],
    [{ type: 'remote-branch', remote: 'origin', name: 'feat' }, 'refs/remotes/origin/feat'],
    [{ type: 'tag', name: 'feat' }, 'refs/tags/feat'],
    // A tag named like the current branch is still something to merge.
    [{ type: 'tag', name: 'main' }, 'refs/tags/main'],
  ])('merges the full ref of %o', (ref, source) => {
    item(commit({ refs: [ref] }), ctx(), "Merge into 'main'").action();
    expect(modalStore.merge.source).toBe(source);
  });

  it('puts checkout, cherry-pick and revert right after the create group', () => {
    const groups = buildCommitMenuGroups(commit(), ctx()).map(g => g.map(i => i.label));
    expect(groups[0]).toContain('New Branch');
    expect(groups[1]).toEqual(['Checkout', 'Cherry-pick']);
    expect(groups[2]).toContain("Rebase 'main' to Here");
  });

  it('offers revert and fixup for an ancestor of HEAD, and no cherry-pick', () => {
    const l = labels(commit(), ctx({ isOnCurrentBranch: true }));
    expect(l).toContain('Revert');
    expect(l).toContain('Create Autosquash Commit');
    expect(l).not.toContain('Cherry-pick');
  });

  it('offers amend on HEAD but no reset to it', () => {
    const l = labels(commit({ refs: [{ type: 'head', name: 'main' }] }), ctx({ isOnCurrentBranch: true }));
    expect(l).toContain('Amend Last Commit');
    expect(l).not.toContain("Reset 'main' to Here");
  });

  it('offers push up to here only for an unpushed commit with a remote', () => {
    expect(labels(commit(), ctx({ pushableBranches: ['main'] }))).not.toContain("Push 'main' up to Here");
    branchStore.remotes = [{ name: 'origin', fetchUrl: '', pushUrl: '' }] as typeof branchStore.remotes;
    expect(labels(commit(), ctx({ pushableBranches: ['main'] }))).toContain("Push 'main' up to Here");
  });

  it('offers an interactive rebase from root on a root commit of the current branch', () => {
    const x = ctx({ isOnCurrentBranch: true });
    item(commit({ parents: [] }), x, "Interactively Rebase 'main' from Root").action();
    expect(x.openInteractiveRebase).toHaveBeenCalledWith(null);
  });

  it('opens graph modals through the context', () => {
    const x = ctx({ isOnCurrentBranch: true });
    item(commit(), x, 'Revert').action();
    item(commit(), x, "Reset 'main' to Here").action();
    expect(x.openModal).toHaveBeenNthCalledWith(1, { kind: 'revert', hash: 'c1' });
    expect(x.openModal).toHaveBeenNthCalledWith(2, { kind: 'reset', hash: 'c1' });
    item(commit(), x, 'Checkout').action();
    expect(x.checkoutDetached).toHaveBeenCalledWith('c1');
  });

  it('walks bisect from picking the bad end to starting it', () => {
    const pick = ctx();
    item(commit(), pick, 'Bisect: Select as Bad').action();
    expect(pick.setBisectBad).toHaveBeenCalledWith('c1');

    const start = ctx({ bisectBadCommit: 'bad1' });
    item(commit(), start, 'Bisect: Start (Good)').action();
    expect(start.startBisect).toHaveBeenCalledWith('bad1', 'c1');
    item(commit(), start, 'Cancel Bisect Selection').action();
    expect(start.setBisectBad).toHaveBeenCalledWith(null);
  });

  it('keeps a reflog-only commit out of bisect and interactive rebase', () => {
    const l = labels(commit({ unreachable: true }), ctx());
    expect(l).not.toContain('Bisect: Select as Bad');
    expect(l.some(label => label.startsWith('Interactively Rebase'))).toBe(false);
  });

  it('gives a reflog-only commit only the items that work on a commit no branch reaches', () => {
    // Recover it (branch, tag, worktree, checkout, reset, cherry-pick), rebase
    // onto it, or read it; nothing that needs it in the current branch's history.
    expect(labels(commit({ unreachable: true }), ctx())).toEqual([
      'New Branch', 'New Tag', 'New Worktree',
      'Checkout', 'Cherry-pick',
      "Rebase 'main' to Here",
      "Reset 'main' to Here",
      'Compare with Working Tree',
      'Save as Patch', 'Copy',
    ]);
    expect(under(commit({ unreachable: true }), ctx(), 'Copy')).toEqual(['Copy Commit SHA', 'Copy Short SHA', 'Copy Commit Info']);
  });

  it('offers merge folding only when unpinned', () => {
    const x = ctx({ fold: 'collapsed', mergeFoldState: { anyExpanded: true, anyCollapsed: false } });
    expect(under(commit(), x, 'Fold Merges')).toEqual(['Expand Merge', 'Collapse All Merges']);
    item(commit(), x, 'Expand Merge').action();
    expect(x.setMergeCollapsed).toHaveBeenCalledWith('c1', false);
    uiStore.slice = { hash: 'c1' };
    expect(labels(commit(), x)).not.toContain('Fold Merges');
    uiStore.slice = null;
  });

  it('offers a single way to fold merges without a submenu', () => {
    const l = labels(commit(), ctx({ mergeFoldState: { anyExpanded: true, anyCollapsed: false } }));
    expect(l).toContain('Collapse All Merges');
    expect(l).not.toContain('Fold Merges');
  });

  it('gives a stash only compare and copy items', () => {
    const l = labels(commit({ refs: [{ type: 'stash', name: 'stash@{0}' }] }), ctx());
    expect(l[0]).toBe('Compare with Working Tree');
    expect(l).not.toContain('Save as Patch');
    expect(l).not.toContain('Checkout');
  });

  it('leaves a multi-selection when a stash is compared to local, as a commit does', () => {
    uiStore.selectCommit('c9');
    uiStore.modifierSelect('c8', { range: false, orderedHashes: ['c9', 'c8'] });
    item(commit({ refs: [{ type: 'stash', name: 'stash@{0}' }] }), ctx(), 'Compare with Working Tree').action();
    expect(uiStore.multiSelectArmed).toBe(false);
    expect(uiStore.selectedCommitHashes).toEqual([]);
    expect(uiStore).toMatchObject({ comparing: true, compareRef1: 'c1', compareRef2: null });
    uiStore.exitMultiSelect();
  });
});

describe('New Worktree on a commit', () => {
  const requested = () => globalThis.__postedMessages.map(m => m.data as { type: string; payload?: { startPoint?: string } })
    .filter(m => m.type === 'worktreeAddModalRequest').map(m => m.payload?.startPoint);

  it('is offered on a commit with no branch, starting from the commit', () => {
    globalThis.__postedMessages = [];
    item(commit(), ctx(), 'New Worktree').action();
    expect(requested()).toEqual(['c1']);
  });

  it('hands over the branch on the commit when there is one', () => {
    globalThis.__postedMessages = [];
    item(commit({ refs: [{ type: 'branch', name: 'feat' }] }), ctx(), 'New Worktree').action();
    expect(requested()).toEqual(['feat']);
  });
});

describe('the pipelines of a commit', () => {
  afterEach(() => {
    pipelineStore.clear();
    uiStore.showPipelineStatus = true;
    uiStore.viewMode = 'graph';
  });

  it('stands between merge folding and export, and opens the run', () => {
    const shown = run(1, { hash: 'c1' });
    pipelineStore.receive(ready([shown]));
    const x = ctx({ fold: 'expanded' });
    const groups = buildCommitMenuGroups(commit(), x).map(g => g.map(i => i.label));
    const at = groups.findIndex(g => g.includes('Pipeline'));
    expect(groups[at]).toEqual(['Pipeline']);
    expect(under(commit(), x, 'Pipeline')).toEqual(['Open in Pipelines', 'Open in Browser']);
    expect(groups[at - 1]).toContain('Collapse Merge');
    expect(groups[at + 1]).toContain('Save as Patch');

    item(commit(), x, 'Open in Pipelines').action();
    expect(pipelineStore.selectedRunId).toBe(shown.id);
    expect(uiStore.viewMode).toBe('pipelines');
  });

  it('opens a run in the browser', () => {
    pipelineStore.receive(ready([run(1, { hash: 'c1', url: 'https://ci.test/1' })]));
    item(commit(), ctx(), 'Open in Browser').action();
    expect(globalThis.__postedMessages.at(-1)!.data).toEqual({ type: 'openExternalUrl', payload: { url: 'https://ci.test/1' } });
    expect(uiStore.viewMode).toBe('graph');
  });

  it('lets one of several be picked, the one the icon opens first', () => {
    const tag = (n: number, name: string) => run(n, { hash: 'c1', ref: name, refKind: 'tag' });
    // Its CI failed and passed since: only that counts.
    pipelineStore.receive(ready([run(9, { hash: 'c1' }), run(8, { hash: 'c1', state: 'failed' }), tag(3, 'v2'), tag(2, 'v1'), run(1, { hash: 'c1', state: 'failed', workflow: '2', name: 'Lint' })]));
    expect(under(commit(), ctx(), 'Pipeline')).toEqual(['Lint · main (Failed)', 'CI · main (Passed)', 'CI · v2 (Passed)', 'CI · v1 (Passed)']);
    pipelineStore.open('c1');
    expect(pipelineStore.selectedRunId).toBe('1');
    const [view, browse] = (item(commit(), ctx(), 'CI · v1 (Passed)').children ?? []).flatMap(i => (i.separator ? [] : [i]));
    expect([view.label, browse.label]).toEqual(['Open in Pipelines', 'Open in Browser']);
    view.action();
    expect(pipelineStore.selectedRunId).toBe('2');
    browse.action();
    expect(globalThis.__postedMessages.at(-1)!.data).toEqual({ type: 'openExternalUrl', payload: { url: tag(2, 'v1').url } });
  });

  it('lists only so many', () => {
    pipelineStore.receive(ready(Array.from({ length: 12 }, (_, i) => run(i + 1, { hash: 'c1', workflow: String(i) }))));
    expect(under(commit(), ctx(), 'Pipeline').slice(9)).toEqual(['CI · main (Passed)', '...and 2 more']);
  });

  it('is offered with the icons turned off too', () => {
    pipelineStore.receive(ready([run(1, { hash: 'c1' })]));
    uiStore.showPipelineStatus = false;
    expect(labels(commit(), ctx())).toContain('Pipeline');
  });

  it('is left out where the commit has no known pipeline', () => {
    pipelineStore.receive(ready([run(1, { hash: 'other' })]));
    expect(labels(commit(), ctx())).not.toContain('Pipeline');
  });
});
