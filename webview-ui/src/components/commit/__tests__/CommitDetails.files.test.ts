import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { DEFAULT_UI_PREFS } from '../../../../../src/utils/ui-prefs';
import { render, fireEvent, waitFor } from '@testing-library/svelte';
import CommitDetails from '../CommitDetails.svelte';
import { fileHistoryStore } from '../../../lib/stores/file-history.svelte';
import { uiStore } from '../../../lib/stores/ui.svelte';
import { modalStore } from '../../../lib/stores/modals.svelte';
import { uiPrefs } from '../../../lib/stores/uiPrefs.svelte';
import { fileIconStore } from '../../../lib/stores/fileIcons.svelte';
import { worktreeRowHash } from '../../../../../src/git/uncommitted';
import { waitUntil } from '../../../__tests__/wait-until';
import { settle } from '../../../__tests__/host-reply';
import type { ChangedFile } from '../../../lib/types';
import { commit, deliverCommitDiff, deliverFileDiff, deliverLfs, deliverLines, openChangesTab, openCommitTab } from './CommitDetails.helpers';

afterEach(() => { uiStore.animations = true; });

describe('CommitDetails — files list', () => {
  it('renders file count and list when commitDiffData arrives', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', [
      { path: 'src/a.ts', status: 'M' },
      { path: 'src/b.ts', status: 'A' },
    ]);
    await waitFor(() => {
      const counts = container.querySelectorAll('.tab-count');
      const text = Array.from(counts).map(c => c.textContent?.trim());
      expect(text.some(t => t === '2')).toBe(true);
    });
  });

  it('discards commitDiffData with mismatched hash', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('OTHER', [{ path: 'x.ts', status: 'M' }]);
    await settle();
    // Still not known, which is not the same as none.
    expect(container.querySelector('.tab-count')).toBeNull();
    deliverCommitDiff('h1', []);
    await settle();
    expect(container.querySelector('.tab-count')?.textContent?.trim()).toBe('0');
  });
});

describe('CommitDetails - lines added and deleted (#145)', () => {
  afterEach(() => { uiPrefs.reset(); });
  const files: ChangedFile[] = [{ path: 'src/a.ts', status: 'M' }, { path: 'src/b.ts', status: 'A' }, { path: 'pic.png', status: 'M' }];
  const lines = [{ path: 'src/a.ts', added: 1200, deleted: 3 }, { path: 'src/b.ts', added: 34, deleted: 0 }];
  const textOf = (el: Element | null) => el?.textContent?.replace(/\s+/g, ' ').trim();

  it('shows the total in both tabs once it is counted', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    await openCommitTab(container);
    // Its place is kept from the start.
    expect(container.querySelector('.changed-row')).not.toBeNull();
    deliverCommitDiff('h1', files);
    await settle();
    expect(textOf(container.querySelector('.changed-row .meta-value'))).toBe('3 file(s)');
    deliverLines('h1', lines);
    await settle();
    expect(textOf(container.querySelector('.changed-row .meta-value'))).toBe('3 file(s) +1,234 -3');
    await openChangesTab(container);
    expect(textOf(container.querySelector('.files-header .line-counts'))).toBe('+1,234 -3');
  });

  it('says them on the status letter while the row does not show them', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', files);
    deliverLines('h1', lines);
    await openChangesTab(container);
    const tipOf = async (path: string) => {
      const letter = container.querySelector(`[data-file-key="${path}"] .file-status`)!;
      await fireEvent.mouseEnter(letter);
      await waitFor(() => expect(document.body.querySelector('.vsg-tooltip')).not.toBeNull());
      const text = document.body.querySelector('.vsg-tooltip')!.textContent;
      await fireEvent.mouseLeave(letter);
      await waitFor(() => expect(document.body.querySelector('.vsg-tooltip')).toBeNull());
      return text;
    };
    expect(await tipOf('src/a.ts')).toBe('Modified\n1,200 line(s) added, 3 deleted');
    expect(await tipOf('pic.png')).toBe('Modified');
    uiPrefs.set({ showFileLines: true });
    await settle();
    expect(await tipOf('src/a.ts')).toBe('Modified');
  });

  it('shows those of the open file beside its name', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', files);
    await openChangesTab(container);
    await fireEvent.click(container.querySelector('[data-file-key="src/a.ts"]')!);
    deliverFileDiff('h1', 'src/a.ts', { file: 'src/a.ts', isBinary: false, isImage: false, hunks: [{ header: '@@ -1 +1,2 @@', oldStart: 1, oldLines: 1, newStart: 1, newLines: 2, lines: [
      { type: 'delete', content: 'a', oldLineNumber: 1 }, { type: 'add', content: 'b', newLineNumber: 1 }, { type: 'add', content: 'c', newLineNumber: 2 },
    ] }] });
    await waitFor(() => expect(textOf(container.querySelector('.diff-toolbar .line-counts'))).toBe('+2 -1'));
  });

  it('keeps the counts of a worktree with its list, until that is shown anew', async () => {
    const hash = worktreeRowHash('/a');
    const { container } = render(CommitDetails, { commit: commit({ hash, uncommitted: { staged: 0, unstaged: 1, total: 1, modified: 1, added: 0, deleted: 0, worktree: { path: '/a', isMain: false, head: 'c1', name: 'a' } } }) });
    const total = () => textOf(container.querySelector('.files-header .line-counts'));
    const count = (added: number) => ({ path: 'a.ts', staged: false, added, deleted: 0 });
    const file = (path: string): ChangedFile => ({ path, status: 'M', staged: false });
    deliverCommitDiff(hash, [file('a.ts')]);
    deliverLines(hash, [count(1)]);
    await waitFor(() => expect(total()).toBe('+1'));
    deliverCommitDiff(hash, [file('a.ts')]);
    deliverLines(hash, [count(2)]);
    await waitFor(() => expect(total()).toBe('+2'));
    deliverCommitDiff(hash, [file('a.ts'), file('b.ts')]);
    deliverLines(hash, [count(2), { ...count(5), path: 'b.ts' }]);
    await settle();
    expect(total()).toBe('+2');
    await fireEvent.click(container.querySelector('.update-btn')!);
    expect(total()).toBe('+7');
  });

  it('ignores the counts of another commit', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', files);
    deliverLines('OTHER', lines);
    await settle();
    expect(container.querySelector('.line-counts')).toBeNull();
  });

  it('shows them for each file only when asked to, and remembers that', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', files);
    deliverLines('h1', lines);
    await openChangesTab(container);
    const shown = () => Array.from(container.querySelectorAll('.file-item')).map(row => textOf(row.querySelector('.line-counts')));
    expect(shown()).toEqual([undefined, undefined, undefined]);
    const button = container.querySelector('.files-lines-btn')!;
    expect(button.getAttribute('aria-pressed')).toBe('false');
    await fireEvent.click(button);
    expect(shown().sort()).toEqual(['+1,200 -3', '+34', undefined]);
    expect(uiPrefs.showFileLines).toBe(true);
    await fireEvent.click(button);
    expect(shown()).toEqual([undefined, undefined, undefined]);
  });
});

describe('CommitDetails — LFS badges', () => {
  it('shows an LFS badge on files in the LFS file set', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', [{ path: 'assets/big.bin', status: 'M' }]);
    deliverLfs([{ oid: 'o', path: 'assets/big.bin' }], []);
    await openChangesTab(container);
    await waitUntil(() => container.querySelector('.lfs-badge'));
  });

  it('shows the locked variant when an LFS file is locked', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', [{ path: 'a.bin', status: 'M' }]);
    deliverLfs(
      [{ oid: 'o', path: 'a.bin' }],
      [{ path: 'a.bin', owner: 'alice', id: 'L1' }],
    );
    await openChangesTab(container);
    await waitUntil(() => container.querySelector('.lfs-badge.locked'));
  });
});

describe('CommitDetails — directory toggle', () => {
  // A folder's rows go once they have closed.
  beforeEach(() => { uiStore.animations = false; });

  it('compacts a chain of single-child folders into one visible row', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', [{ path: 'src/main/java/App.java', status: 'M' }]);
    await openChangesTab(container);
    await waitFor(() => expect(container.querySelector('.file-item')).toBeTruthy());

    const labels = Array.from(container.querySelectorAll('.dir-name'))
      .map(el => (el.textContent ?? '').replace(/\s+/g, ''));
    expect(labels).toEqual(['src/main/java']);
    expect(container.querySelector('.file-name')?.textContent).toBe('App.java');
  });

  it('shows the full path as a tooltip on a compacted folder only', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', [
      { path: 'src/main/java/App.java', status: 'M' },
      { path: 'src/test/App.test.ts', status: 'A' },
    ]);
    await openChangesTab(container);
    await waitFor(() => expect(container.querySelectorAll('.file-item')).toHaveLength(2));
    const dir = (label: string) => Array.from(container.querySelectorAll<HTMLElement>('.dir-name'))
      .find(el => el.textContent === label)!;

    vi.useFakeTimers();
    try {
      await fireEvent.mouseEnter(dir('main/java'));
      vi.advanceTimersByTime(1000);
      expect(document.body.querySelector('.vsg-tooltip')?.textContent).toBe('src/main/java');
      await fireEvent.mouseLeave(dir('main/java'));

      await fireEvent.mouseEnter(dir('test'));
      vi.advanceTimersByTime(1000);
      expect(document.body.querySelector('.vsg-tooltip')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('handles a pathological deep folder chain without overflowing the stack', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    const deepPath = `${Array.from({ length: 3000 }, (_, i) => `d${i}`).join('/')}/leaf.ts`;
    deliverCommitDiff('h1', [{ path: deepPath, status: 'M' }]);
    await openChangesTab(container);
    await waitFor(() => expect(container.querySelector('.file-item')).toBeTruthy());

    expect(container.querySelectorAll('.dir-item')).toHaveLength(1);
    expect(container.querySelector('.file-name')?.textContent).toBe('leaf.ts');
  });

  it('stops compacting at a directory branch', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', [
      { path: 'src/main/java/App.java', status: 'M' },
      { path: 'src/test/java/AppTest.java', status: 'A' },
    ]);
    await openChangesTab(container);
    await waitFor(() => expect(container.querySelectorAll('.file-item')).toHaveLength(2));

    const labels = Array.from(container.querySelectorAll('.dir-name'))
      .map(el => (el.textContent ?? '').replace(/\s+/g, ''));
    expect(labels).toEqual(['src', 'main/java', 'test/java']);
  });

  it('does not compact across a folder that also contains a file', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', [
      { path: 'src/index.ts', status: 'M' },
      { path: 'src/lib/a.ts', status: 'M' },
    ]);
    await openChangesTab(container);
    await waitFor(() => expect(container.querySelectorAll('.file-item')).toHaveLength(2));

    const labels = Array.from(container.querySelectorAll('.dir-name'))
      .map(el => (el.textContent ?? '').replace(/\s+/g, ''));
    expect(labels).toEqual(['src', 'lib']);
  });

  it('clicking a dir toggles its expand state', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', [
      { path: 'src/sub/a.ts', status: 'M' },
      { path: 'src/sub/b.ts', status: 'M' },
    ]);
    await openChangesTab(container);
    await waitUntil(() => container.querySelector('.dir-item'));
    const dirs = container.querySelectorAll<HTMLButtonElement>('.dir-item');
    // Auto-expand effect makes all dirs expanded initially.
    expect(container.querySelectorAll('.file-item').length).toBeGreaterThan(0);
    // Click the top dir to collapse → files disappear
    await fireEvent.click(dirs[0]);
    await waitFor(() => {
      expect(container.querySelectorAll('.file-item').length).toBe(0);
    });
    // Click again to re-expand
    await fireEvent.click(container.querySelectorAll<HTMLButtonElement>('.dir-item')[0]);
    await waitFor(() => {
      expect(container.querySelectorAll('.file-item').length).toBeGreaterThan(0);
    });
  });
});

describe('CommitDetails — folder selection highlight', () => {
  async function openChanges(container: HTMLElement) {
    await openChangesTab(container);
    await waitUntil(() => container.querySelector('.file-item'));
  }

  it('selecting the only file in an expanded folder does not mark the folder selected', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', [{ path: 'src/sub/only.ts', status: 'M' }]);
    await openChanges(container);
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.file-item')!);
    // The file itself is selected …
    expect(container.querySelector('.file-item')!.classList.contains('selected')).toBe(true);
    // … but no expanded folder above it should be highlighted.
    const selectedDirs = Array.from(container.querySelectorAll<HTMLButtonElement>('.dir-item'))
      .filter(d => d.classList.contains('selected'));
    expect(selectedDirs.length).toBe(0);
  });

  it('a collapsed folder with all its files selected is marked selected', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', [{ path: 'src/sub/only.ts', status: 'M' }]);
    await openChanges(container);
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.file-item')!);
    // Collapse the innermost folder (src/sub); its only file stays selected.
    const dirs = Array.from(container.querySelectorAll<HTMLButtonElement>('.dir-item'));
    await fireEvent.click(dirs[dirs.length - 1]);
    await waitFor(() => {
      const sub = Array.from(container.querySelectorAll<HTMLButtonElement>('.dir-item'))
        .find(d => /sub/.test(d.textContent ?? ''))!;
      expect(sub.classList.contains('selected')).toBe(true);
    });
  });
});

describe('CommitDetails — Esc-driven file deselection', () => {
  async function openAndSelect(container: HTMLElement) {
    await openChangesTab(container);
    await waitUntil(() => container.querySelector('.file-item'));
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.file-item')!);
  }

  it('selecting a file sets uiStore.commitFileSelected', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', [{ path: 'a.ts', status: 'M' }]);
    await openAndSelect(container);
    await waitFor(() => expect(uiStore.commitFileSelected).toBe(true));
  });

  it('requestClearCommitFileSelection deselects the current file', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', [{ path: 'a.ts', status: 'M' }]);
    await openAndSelect(container);
    await waitFor(() => expect(container.querySelector('.file-item')!.classList.contains('selected')).toBe(true));
    uiStore.requestClearCommitFileSelection();
    await waitFor(() => {
      expect(container.querySelector('.file-item')!.classList.contains('selected')).toBe(false);
      expect(uiStore.commitFileSelected).toBe(false);
    });
  });

  it('clearing blurs the focused file item so no focus outline lingers', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', [{ path: 'a.ts', status: 'M' }]);
    await openAndSelect(container);
    const fileBtn = container.querySelector<HTMLButtonElement>('.file-item')!;
    fileBtn.focus();
    expect(document.activeElement).toBe(fileBtn);
    uiStore.requestClearCommitFileSelection();
    await waitFor(() => expect(document.activeElement).not.toBe(fileBtn));
  });
});

describe('CommitDetails - a file\'s history in the graph', () => {
  it('shows what each commit did to the file, under its name there, and leaves the arrow keys to the commits', async () => {
    fileHistoryStore.commits = { requestId: '', hashes: ['h1', 'h2'], truncated: false, paths: { h1: 'new.ts', h2: 'old.ts' } };
    const { container, rerender } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    const selected = () => container.querySelector('.file-item.selected')?.getAttribute('data-file-key');
    deliverCommitDiff('h1', [{ path: 'a.ts', status: 'M' }, { path: 'new.ts', status: 'M' }]);
    await waitFor(() => expect(selected()).toBe('new.ts'));
    expect(uiStore.commitFileSelected).toBe(false);
    await fireEvent.keyDown(window, { key: 'ArrowUp' });
    expect(selected()).toBe('new.ts');

    await rerender({ commit: commit({ hash: 'h2' }) });
    deliverCommitDiff('h2', [{ path: 'a.ts', status: 'M' }, { path: 'old.ts', status: 'M' }]);
    await waitFor(() => expect(selected()).toBe('old.ts'));
  });
});

describe('CommitDetails — keyboard file navigation', () => {
  const tree: ChangedFile[] = [
    { path: 'src/a.ts', status: 'M' },
    { path: 'src/b.ts', status: 'A' },
    { path: 'z.ts', status: 'M' },
  ];

  beforeEach(() => { uiPrefs.set({ fileViewMode: 'tree' }); });

  async function setup() {
    const r = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', tree);
    await openChangesTab(r.container);
    await waitUntil(() => r.container.querySelector('[data-file-key="src/a.ts"]'));
    return r.container;
  }
  const selectedKeys = (c: HTMLElement) =>
    Array.from(c.querySelectorAll<HTMLElement>('.file-item.selected')).map(el => el.dataset.fileKey);
  const key = (k: string) => fireEvent.keyDown(window, { key: k });

  it('does nothing without a selected file', async () => {
    const c = await setup();
    await key('ArrowDown');
    expect(selectedKeys(c)).toEqual([]);
  });

  it('↑/↓ move the selection through the visible files', async () => {
    const c = await setup();
    await fireEvent.click(c.querySelector<HTMLElement>('[data-file-key="src/a.ts"]')!);
    await key('ArrowDown');
    expect(selectedKeys(c)).toEqual(['src/b.ts']);
    await key('ArrowDown');
    expect(selectedKeys(c)).toEqual(['z.ts']);
    await key('ArrowDown'); // stays on the last file
    expect(selectedKeys(c)).toEqual(['z.ts']);
    await key('ArrowUp');
    expect(selectedKeys(c)).toEqual(['src/b.ts']);
  });

  it('← collapses the selected file\'s folder, → expands it again', async () => {
    uiStore.animations = false;
    const c = await setup();
    await fireEvent.click(c.querySelector<HTMLElement>('[data-file-key="src/b.ts"]')!);
    await key('ArrowLeft');
    expect(c.querySelector('[data-file-key="src/b.ts"]')).toBeNull();
    await key('ArrowRight');
    expect(c.querySelector('[data-file-key="src/b.ts"]')).not.toBeNull();
  });

  it('↓ from a file hidden in a collapsed folder steps past that folder', async () => {
    uiStore.animations = false;
    const c = await setup();
    await fireEvent.click(c.querySelector<HTMLElement>('[data-file-key="src/a.ts"]')!);
    await key('ArrowLeft');
    await key('ArrowDown');
    expect(selectedKeys(c)).toEqual(['z.ts']);
  });

  it('ignores modified arrows (left to the graph)', async () => {
    const c = await setup();
    await fireEvent.click(c.querySelector<HTMLElement>('[data-file-key="src/a.ts"]')!);
    await fireEvent.keyDown(window, { key: 'ArrowDown', metaKey: true });
    expect(selectedKeys(c)).toEqual(['src/a.ts']);
  });
});

describe('CommitDetails — file context menu actions', () => {
  /** Open the context menu of the first file, or folder, and click the item named `label`. */
  async function choose(container: HTMLElement, label: string, on: '.file-item' | '.dir-item' = '.file-item') {
    await waitUntil(() => container.querySelector(on));
    await fireEvent.contextMenu(container.querySelector(on)!, { clientX: 10, clientY: 10 });
    const items = await waitFor(() => {
      const found = Array.from(document.querySelectorAll<HTMLButtonElement>('.context-menu button'));
      expect(found.length).toBeGreaterThan(0);
      return found;
    });
    const item = items.find(b => b.textContent?.trim() === label);
    if (!item) throw new Error(`no "${label}" in: ${items.map(b => b.textContent?.trim()).join(' | ')}`);
    globalThis.__postedMessages = [];
    await fireEvent.click(item);
    return globalThis.__postedMessages.map(m => m.data);
  }

  it('each file action sends its request for that file of the commit', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', [{ path: 'src/a.ts', status: 'M' }]);
    await openChangesTab(container);
    const actions: [string, string, object][] = [
      ['Open File', 'openFile', { file: 'src/a.ts', ref: 'h1' }],
      ['Open Changes', 'openDiff', { file: 'src/a.ts', target: { hash: 'h1' } }],
      ['Open with External Diff Tool', 'openExternalDiff', { file: 'src/a.ts', target: { hash: 'h1' } }],
      ['Reveal in File Explorer', 'revealInExplorer', { file: 'src/a.ts' }],
      ['Copy Path', 'copyFilePath', { file: 'src/a.ts' }],
      ['Copy Relative Path', 'copyToClipboard', { text: 'src/a.ts' }],
      ['Create Patch', 'saveCommitPatch', { hash: 'h1', paths: ['src/a.ts'] }],
      ['Reverse File', 'reverseCommitChanges', { commit: 'h1', file: 'src/a.ts' }],
    ];
    for (const [label, type, payload] of actions) {
      expect(await choose(container, label), label).toContainEqual({ type, payload: expect.objectContaining(payload) });
    }
  });

  it('an LFS file offers to lock it, or to unlock it with or without force once locked', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', [{ path: 'a.bin', status: 'M' }]);
    const files = [{ oid: 'o', path: 'a.bin' }];
    deliverLfs(files, []);
    await openChangesTab(container);
    expect(await choose(container, 'LFS Lock')).toContainEqual({ type: 'lfsLock', payload: { file: 'a.bin' } });
    deliverLfs(files, [{ path: 'a.bin', owner: 'alice', id: 'L1' }]);
    await settle();
    expect(await choose(container, 'LFS Unlock')).toEqual([{ type: 'lfsUnlock', payload: expect.not.objectContaining({ force: true }) }]);
    expect(await choose(container, 'LFS Force Unlock')).toEqual([{ type: 'lfsUnlock', payload: expect.objectContaining({ file: 'a.bin', force: true }) }]);
  });

  it('folder "Create Patch from folder" posts saveCommitPatch for the folder', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', [{ path: 'src/main/java/App.java', status: 'M' }]);
    await openChangesTab(container);
    expect(await choose(container, 'Create Patch from folder', '.dir-item'))
      .toContainEqual({ type: 'saveCommitPatch', payload: expect.objectContaining({ hash: 'h1', paths: ['src/main/java'] }) });
  });

  it('a file or folder of a stash can be restored from it, instead of reversed', async () => {
    const spy = vi.spyOn(modalStore, 'openStashRestore');
    const { container } = render(CommitDetails, { commit: commit({ hash: 's1', refs: [{ type: 'stash', name: 'stash@{0}' }] }) });
    deliverCommitDiff('s1', [{ path: 'src/a.ts', status: 'M' }]);
    await openChangesTab(container);
    await choose(container, 'Restore file from stash');
    expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ hash: 's1', index: 0 }), ['src/a.ts']);
    expect(document.body.textContent).not.toContain('Reverse File');
    await choose(container, 'Restore folder from stash', '.dir-item');
    expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ hash: 's1', index: 0 }), ['src']);
    spy.mockRestore();
  });
});

describe('CommitDetails — file list/tree toggle', () => {
  const twoFiles: ChangedFile[] = [
    { path: 'src/b.ts', status: 'A' },
    { path: 'src/a.ts', status: 'M' },
  ];

  it('shows the tree view by default', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', twoFiles);
    await openChangesTab(container);
    await waitFor(() => expect(container.querySelector('.dir-item')).not.toBeNull());
    expect(container.querySelector('.file-dir')).toBeNull();
    expect(container.querySelector('.files-header-btn .codicon-list-flat')).not.toBeNull();
  });

  it('switches to a sorted flat list and persists the choice', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', twoFiles);
    await openChangesTab(container);
    await waitUntil(() => container.querySelector('.dir-item'));
    await fireEvent.click(container.querySelector('.files-header-btn .codicon-list-flat')!.closest('button')!);

    expect(container.querySelector('.dir-item')).toBeNull();
    const names = Array.from(container.querySelectorAll('.file-item .file-name')).map(e => e.textContent);
    expect(names).toEqual(['a.ts', 'b.ts']);
    const dirs = Array.from(container.querySelectorAll('.file-item .file-dir')).map(e => e.textContent);
    expect(dirs).toEqual(['src', 'src']);
    expect(uiPrefs.fileViewMode).toBe('list');
    expect(globalThis.__postedMessages.some((m) => {
      const d = m.data as { type?: string; payload?: { fileViewMode?: string } };
      return d.type === 'setUiPref' && d.payload?.fileViewMode === 'list';
    })).toBe(true);
    expect(container.querySelector('.files-header-btn .codicon-list-tree')).not.toBeNull();
  });

  it('honors a stored list mode on mount', async () => {
    uiPrefs.hydrate({ ...DEFAULT_UI_PREFS, fileViewMode: 'list' });
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', twoFiles);
    await openChangesTab(container);
    await waitFor(() => expect(container.querySelectorAll('.file-item').length).toBe(2));
    expect(container.querySelector('.dir-item')).toBeNull();
  });

  it('omits the dir label for root-level files in list view', async () => {
    uiPrefs.hydrate({ ...DEFAULT_UI_PREFS, fileViewMode: 'list' });
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', [{ path: 'README.md', status: 'M' }]);
    await openChangesTab(container);
    await waitUntil(() => container.querySelector('.file-item'));
    expect(container.querySelector('.file-dir')).toBeNull();
  });

  it('selects a file clicked in list view', async () => {
    uiPrefs.hydrate({ ...DEFAULT_UI_PREFS, fileViewMode: 'list' });
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', twoFiles);
    await openChangesTab(container);
    await waitUntil(() => container.querySelector('.file-item'));
    const first = container.querySelector<HTMLButtonElement>('.file-item')!;
    await fireEvent.click(first);
    expect(first.classList.contains('selected')).toBe(true);
  });

  it('hides the sort button in tree view', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', twoFiles);
    await openChangesTab(container);
    await waitUntil(() => container.querySelector('.dir-item'));
    expect(container.querySelector('.files-sort-btn')).toBeNull();
  });

  it('re-sorts the list when a sort key is picked from the menu', async () => {
    uiPrefs.hydrate({ ...DEFAULT_UI_PREFS, fileViewMode: 'list' });
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', [
      { path: 'src/z.ts', status: 'D' },
      { path: 'lib/b.ts', status: 'M' },
      { path: 'src/a.ts', status: 'A' },
    ]);
    await openChangesTab(container);
    await waitFor(() => expect(container.querySelectorAll('.file-item').length).toBe(3));
    const names = () => Array.from(container.querySelectorAll('.file-item .file-name')).map(e => e.textContent);
    expect(names()).toEqual(['b.ts', 'a.ts', 'z.ts']);

    await fireEvent.click(container.querySelector<HTMLButtonElement>('.files-sort-btn')!);
    expect(document.querySelector('.context-menu')!.classList.contains('compact')).toBe(true);
    const statusItem = Array.from(document.querySelectorAll<HTMLElement>('.context-menu .menu-item'))
      .find(el => /status/i.test(el.textContent ?? ''))!;
    await fireEvent.click(statusItem);

    expect(names()).toEqual(['a.ts', 'b.ts', 'z.ts']);
    expect(uiPrefs.fileSortKey).toBe('status');
    expect(globalThis.__postedMessages.some((m) => {
      const d = m.data as { type?: string; payload?: { fileSortKey?: string } };
      return d.type === 'setUiPref' && d.payload?.fileSortKey === 'status';
    })).toBe(true);
  });
});

describe('CommitDetails — file icons', () => {
  const iconTheme = {
    iconUris: { file: 'u/file.svg', ts: 'u/ts.svg', folder: 'u/folder.svg', 'folder-open': 'u/folder-open.svg' },
    file: 'file', folder: 'folder', folderExpanded: 'folder-open',
    fileExtensions: { ts: 'ts' },
    languageByFileName: {}, languageByExtension: {},
  };

  afterEach(() => fileIconStore.set(null, 'dark'));

  it('renders theme icons for files and expanded folders', async () => {
    fileIconStore.set(iconTheme, 'dark');
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', [{ path: 'src/a.ts', status: 'M' }]);
    await openChangesTab(container);
    await waitFor(() => expect(container.querySelector('.file-item img.file-icon')).not.toBeNull());
    expect(container.querySelector('.file-item img.file-icon')!.getAttribute('src')).toBe('u/ts.svg');
    expect(container.querySelector('.dir-item img.file-icon')!.getAttribute('src')).toBe('u/folder-open.svg');
    expect(container.querySelector('.file-item .codicon-file')).toBeNull();
  });

  it('keeps the codicon when no icon theme is loaded', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', [{ path: 'src/a.ts', status: 'M' }]);
    await openChangesTab(container);
    await waitFor(() => expect(container.querySelector('.file-item .codicon-file')).not.toBeNull());
    expect(container.querySelector('img.file-icon')).toBeNull();
  });
});

describe('CommitDetails — tree indentation and guides', () => {
  afterEach(() => { uiStore.treeIndent = 8; uiStore.treeIndentGuides = 'onHover'; });

  async function openTree(container: HTMLElement, files: ChangedFile[]) {
    deliverCommitDiff('h1', files);
    await openChangesTab(container);
    await waitFor(() => expect(container.querySelector('.file-item')).not.toBeNull());
  }

  const rowFor = (container: HTMLElement, name: string) =>
    Array.from(container.querySelectorAll<HTMLElement>('.file-item, .dir-item'))
      .find(r => r.querySelector('.file-name, .dir-name')?.textContent === name)!;

  it('indents each level by workbench.tree.indent like VS Code', async () => {
    uiStore.treeIndent = 12;
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    await openTree(container, [{ path: 'src/lib/a.ts', status: 'M' }, { path: 'src/b.ts', status: 'M' }]);
    expect(rowFor(container, 'src').style.paddingLeft).toBe('0.8rem');
    expect(rowFor(container, 'lib').style.paddingLeft).toBe('2rem');
    expect(rowFor(container, 'a.ts').style.paddingLeft).toBe('3.2rem');
  });

  it('draws one guide per ancestor level, under each parent chevron', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    await openTree(container, [{ path: 'src/lib/a.ts', status: 'M' }, { path: 'src/b.ts', status: 'M' }]);
    const guides = Array.from(rowFor(container, 'a.ts').querySelectorAll<HTMLElement>('.indent-guide'));
    expect(guides.map(g => g.style.left)).toEqual(['1.6rem', '2.4rem']);
    expect(rowFor(container, 'src').querySelectorAll('.indent-guide')).toHaveLength(0);
  });

  it('compacts single-child folder chains into one row (#71)', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    await openTree(container, [
      { path: 'app/src/main/java/Foo.java', status: 'M' },
      { path: 'app/src/main/res/a.xml', status: 'M' },
    ]);
    const dirNames = Array.from(container.querySelectorAll('.dir-item .dir-name')).map(e => e.textContent);
    expect(dirNames).toEqual(['app/src/main', 'java', 'res']);
    expect(rowFor(container, 'Foo.java')).toBeTruthy();
  });

  it('highlights the guide of the selected file\'s parent folder', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    await openTree(container, [{ path: 'src/a.ts', status: 'M' }, { path: 'src/b.ts', status: 'M' }]);
    await fireEvent.click(rowFor(container, 'a.ts'));
    for (const name of ['a.ts', 'b.ts']) {
      const guide = rowFor(container, name).querySelector('.indent-guide')!;
      expect(guide.classList.contains('active')).toBe(true);
    }
  });

  it('follows renderIndentGuides: none hides guides, always shows them', async () => {
    uiStore.treeIndentGuides = 'none';
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    await openTree(container, [{ path: 'src/a.ts', status: 'M' }]);
    expect(container.querySelector('.indent-guide')).toBeNull();
    uiStore.treeIndentGuides = 'always';
    await waitFor(() => expect(container.querySelector('.files-list.guides-always .indent-guide')).not.toBeNull());
  });

  it('draws no guides in list view', async () => {
    uiPrefs.hydrate({ ...DEFAULT_UI_PREFS, fileViewMode: 'list' });
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    await openTree(container, [{ path: 'src/lib/a.ts', status: 'M' }]);
    expect(container.querySelector('.indent-guide')).toBeNull();
  });
});
