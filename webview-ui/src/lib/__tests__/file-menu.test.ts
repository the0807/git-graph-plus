import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { buildCommitFileMenu, type CommitFileMenuContext } from '../file-menu';
import { modalStore } from '../stores/modals.svelte';
import { uiStore } from '../stores/ui.svelte';
import type { Commit } from '../types';
import type { MenuItem } from '../../components/common/ContextMenu.svelte';
import { menuAction, menuLabels } from '../../__tests__/menu-items';

const person = { name: 'a', email: 'a@x', date: '' };
const COMMIT: Commit = { hash: 'c1', abbreviatedHash: 'c1', author: person, committer: person, subject: 'stash subject', body: '', parents: ['p'], refs: [] };

function ctx(over: Partial<CommitFileMenuContext> = {}): CommitFileMenuContext {
  return {
    commit: COMMIT,
    stashIndex: null,
    canReverse: false,
    selectedPaths: new Set(),
    lfsFiles: new Set(),
    lfsLocks: new Map(),
    oldPathOf: () => undefined,
    openDiff: vi.fn(),
    reverseFile: vi.fn(),
    ...over,
  };
}

const labels = menuLabels;
const click = (items: MenuItem[], label: string) => menuAction(items, label).action();
const posted = () => globalThis.__postedMessages.map(m => m.data);

describe('buildCommitFileMenu', () => {
  it('offers open, diff, patch and path items for a committed file', () => {
    expect(labels(buildCommitFileMenu('a.ts', ctx()))).toEqual([
      'Open File', 'Open Changes', 'Open with External Diff Tool', 'File History',
      'Create Patch',
      'Reveal in File Explorer', 'Copy Path', 'Copy Relative Path',
    ]);
  });

  it('lists the history of the file from the commit that has it under this name', () => {
    uiStore.commitDetailFullscreen = true;
    click(buildCommitFileMenu('a.ts', ctx()), 'File History');
    // Over the graph, where the list is shown.
    expect(uiStore.commitDetailFullscreen).toBe(false);
    // A stash is no part of the history, and the branch has the old name.
    click(buildCommitFileMenu('new.ts', ctx({ stashIndex: 0, oldPathOf: () => 'old.ts' })), 'File History');
    uiStore.comparing = true;
    uiStore.compareRef1 = 'main';
    uiStore.compareRef2 = 'feat';
    click(buildCommitFileMenu('a.ts', ctx({ commit: null })), 'File History');
    uiStore.compareRef2 = 'working';
    click(buildCommitFileMenu('a.ts', ctx({ commit: null })), 'File History');
    expect(posted()).toEqual([
      { type: 'getFileHistory', payload: { requestId: expect.any(String), path: 'a.ts', from: 'c1' } },
      { type: 'getFileHistory', payload: { requestId: expect.any(String), path: 'old.ts', from: undefined } },
      { type: 'getFileHistory', payload: { requestId: expect.any(String), path: 'a.ts', from: 'feat' } },
      { type: 'getFileHistory', payload: { requestId: expect.any(String), path: 'a.ts', from: 'main' } },
    ]);
    uiStore.reset();
  });

  it('has no file history for several files', () => {
    const items = (picked: string[]) => labels(buildCommitFileMenu('a.ts', ctx({ selectedPaths: new Set(picked) })));
    expect(items(['a.ts', 'b.ts'])).not.toContain('File History');
    // Not one of those picked.
    expect(items(['b.ts', 'c.ts'])).toContain('File History');
  });

  describe('Preview', () => {
    beforeEach(() => { uiStore.previewExtensions = ['md']; });
    afterEach(() => { uiStore.previewExtensions = []; uiStore.comparing = false; });

    it('comes after Open File, for a file the editor can preview', () => {
      expect(labels(buildCommitFileMenu('docs/README.MD', ctx())).slice(0, 3)).toEqual(['Open File', 'Preview', 'Open Changes']);
      for (const path of ['a.ts', 'md', 'x.md/a']) expect(labels(buildCommitFileMenu(path, ctx())), path).not.toContain('Preview');
    });

    it('shows the file as of the commit, or of the newer side of a comparison', () => {
      click(buildCommitFileMenu('a.md', ctx()), 'Preview');
      uiStore.comparing = true;
      uiStore.compareRef1 = 'main';
      uiStore.compareRef2 = 'feat';
      click(buildCommitFileMenu('a.md', ctx({ commit: null })), 'Preview');
      uiStore.compareRef2 = 'working';
      click(buildCommitFileMenu('a.md', ctx({ commit: null })), 'Preview');
      expect(posted()).toEqual([
        { type: 'openPreview', payload: { file: 'a.md', ref: 'c1' } },
        { type: 'openPreview', payload: { file: 'a.md', ref: 'feat' } },
        { type: 'openPreview', payload: { file: 'a.md' } },
      ]);
    });
  });

  it('opens the file at the commit, so a file deleted since still opens (#122)', () => {
    click(buildCommitFileMenu('a.ts', ctx()), 'Open File');
    expect(posted()).toContainEqual({ type: 'openFile', payload: { file: 'a.ts', ref: 'c1' } });
  });

  it('opens the file at the compared ref when comparing, skipping the working tree', () => {
    uiStore.comparing = true;
    uiStore.compareRef1 = 'main';
    uiStore.compareRef2 = 'working';
    click(buildCommitFileMenu('a.ts', ctx({ commit: null })), 'Open File');
    uiStore.compareRef2 = 'feat';
    click(buildCommitFileMenu('a.ts', ctx({ commit: null })), 'Open File');
    expect(posted()).toEqual([
      { type: 'openFile', payload: { file: 'a.ts', ref: 'main' } },
      { type: 'openFile', payload: { file: 'a.ts', ref: 'feat' } },
    ]);
  });

  it('leaves out commit-only items when comparing refs', () => {
    const items = labels(buildCommitFileMenu('a.ts', ctx({ commit: null, canReverse: true })));
    expect(items).not.toContain('Reverse File');
    expect(items).not.toContain('Create Patch');
  });

  it('opens the external diff tool on the same sides as the panel shows (#138)', () => {
    const open = (over: Partial<CommitFileMenuContext>) =>
      click(buildCommitFileMenu('b.ts', ctx({ oldPathOf: () => 'a.ts', ...over })), 'Open with External Diff Tool');
    open({});
    uiStore.comparing = true;
    uiStore.compareRef1 = 'old';
    uiStore.compareRef2 = 'new';
    open({ commit: null });
    uiStore.compareRef2 = null;
    open({ commit: null });
    uiStore.comparing = false;
    expect(posted()).toEqual([{ hash: 'c1' }, { ref1: 'old', ref2: 'new' }, { ref1: 'old', ref2: null }]
      .map(target => ({ type: 'openExternalDiff', payload: { file: 'b.ts', oldPath: 'a.ts', target } })));
    expect(labels(buildCommitFileMenu('b.ts', ctx({ commit: null })))).not.toContain('Open with External Diff Tool');
  });

  it('offers Reverse File as a danger item only when reversing is possible', () => {
    expect(labels(buildCommitFileMenu('a.ts', ctx()))).not.toContain('Reverse File');
    const reverseFile = vi.fn();
    const items = buildCommitFileMenu('a.ts', ctx({ canReverse: true, reverseFile }));
    expect(menuAction(items, 'Reverse File').danger).toBe(true);
    click(items, 'Reverse File');
    expect(reverseFile).toHaveBeenCalledWith('c1', 'a.ts');
  });

  it('acts on the whole selection when the file is part of a 2+ file selection', () => {
    const selectedPaths = new Set(['a.ts', 'b.ts']);
    const items = buildCommitFileMenu('a.ts', ctx({ selectedPaths }));
    click(items, 'Create Patch from 2 selected files');
    expect(posted()).toContainEqual({ type: 'saveCommitPatch', payload: { hash: 'c1', paths: ['a.ts', 'b.ts'] } });
  });

  it('acts on the file alone when it is outside the selection', () => {
    const items = buildCommitFileMenu('c.ts', ctx({ selectedPaths: new Set(['a.ts', 'b.ts']) }));
    click(items, 'Create Patch');
    expect(posted()).toContainEqual({ type: 'saveCommitPatch', payload: { hash: 'c1', paths: ['c.ts'] } });
  });

  it('offers restoring from a stash commit', () => {
    click(buildCommitFileMenu('a.ts', ctx({ stashIndex: 2 })), 'Restore file from stash');
    expect(modalStore.stashRestore).toMatchObject({ show: true, hash: 'c1', index: 2, message: 'stash subject', paths: ['a.ts'] });
  });

  it('offers LFS lock for an unlocked LFS file, and unlock or force unlock for a locked one', () => {
    expect(labels(buildCommitFileMenu('a.bin', ctx({ lfsFiles: new Set(['a.bin']) })))).toContain('LFS Lock');
    const locked = buildCommitFileMenu('a.bin', ctx({ lfsFiles: new Set(['a.bin']), lfsLocks: new Map([['a.bin', 'kim']]) }));
    expect(labels(locked)).toEqual(expect.arrayContaining(['LFS Unlock', 'LFS Force Unlock']));
    expect(labels(locked)).not.toContain('LFS Lock');
    click(locked, 'LFS Force Unlock');
    expect(posted()).toContainEqual({ type: 'lfsUnlock', payload: { file: 'a.bin', force: true } });
    expect(labels(buildCommitFileMenu('a.ts', ctx()))).not.toContain('LFS Lock');
  });
});
