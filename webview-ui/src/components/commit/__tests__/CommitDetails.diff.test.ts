import { describe, it, expect, afterEach, vi } from 'vitest';
import { tick } from 'svelte';
import { render, fireEvent, waitFor } from '@testing-library/svelte';
import CommitDetails from '../CommitDetails.svelte';
import { uiStore } from '../../../lib/stores/ui.svelte';
import type { DiffData } from '../../../lib/types';
import { waitUntil } from '../../../__tests__/wait-until';
import { postFromHost, settle } from '../../../__tests__/host-reply';
import { commit, deliverCommitDiff, deliverFileDiff, openCommitTab, openChangesTab, realDblClick } from './CommitDetails.helpers';

describe('CommitDetails — file tree & diff', () => {
  it('clicking a file sets selectedFile and renders the diff toolbar', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', [{ path: 'src/a.ts', status: 'M' }]);
    // switch to changes tab
    await openChangesTab(container);
    await waitUntil(() => container.querySelector('.file-item'));
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.file-item')!);
    // After clicking, a fileDiff request is posted
    expect(globalThis.__postedMessages.some(
      (m) => (m.data as { type?: string }).type === 'getFileDiff'
    )).toBe(true);
    // Then deliver the diff and verify the toolbar appears
    deliverFileDiff('h1', 'src/a.ts', {
      file: 'src/a.ts',
      isBinary: false,
      isImage: false,
      hunks: [{ header: '', oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: [
        { type: 'add', content: 'x', newLineNumber: 1 },
      ] }],
    });
    await waitUntil(() => container.querySelector('.diff-toolbar'));
  });

  it('clicking a file twice deselects it', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', [{ path: 'a.ts', status: 'M' }]);
    await openChangesTab(container);
    await waitUntil(() => container.querySelector('.file-item'));
    const fileBtn = container.querySelector<HTMLButtonElement>('.file-item')!;
    await fireEvent.click(fileBtn);
    expect(fileBtn.classList.contains('selected')).toBe(true);
    await fireEvent.click(fileBtn);
    // The collapse waits out the double-click window.
    await waitFor(() => expect(fileBtn.classList.contains('selected')).toBe(false));
  });

  it('double-clicking a file leaves its inline diff open, whether it was open or closed', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', [{ path: 'a.ts', status: 'M' }]);
    await openChangesTab(container);
    await waitUntil(() => container.querySelector('.file-item'));
    const fileBtn = container.querySelector<HTMLButtonElement>('.file-item')!;
    vi.useFakeTimers();
    await realDblClick(fileBtn);
    expect(fileBtn.classList.contains('selected')).toBe(true);
    await realDblClick(fileBtn);
    expect(fileBtn.classList.contains('selected')).toBe(true);
    vi.advanceTimersByTime(300);
    await tick();
    expect(fileBtn.classList.contains('selected')).toBe(true);
  });

  it('double-clicking a file posts openDiff', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', [{ path: 'a.ts', status: 'M' }]);
    await openChangesTab(container);
    await waitUntil(() => container.querySelector('.file-item'));
    globalThis.__postedMessages = [];
    await fireEvent.dblClick(container.querySelector<HTMLButtonElement>('.file-item')!);
    const req = globalThis.__postedMessages.find(
      (m) => (m.data as { type?: string }).type === 'openDiff'
    );
    expect(req).toBeDefined();
    expect((req!.data as { payload: { file: string } }).payload.file).toBe('a.ts');
  });

  it('sends a renamed file\'s old path with its diff and editor requests', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', [{ path: 'new.ts', status: 'R', oldPath: 'old.ts' }]);
    await openChangesTab(container);
    await waitUntil(() => container.querySelector('.file-item'));
    globalThis.__postedMessages = [];
    const fileBtn = container.querySelector<HTMLButtonElement>('.file-item')!;
    await fireEvent.click(fileBtn);
    await fireEvent.dblClick(fileBtn);
    const payloadOf = (type: string) => (globalThis.__postedMessages.find(
      (m) => (m.data as { type?: string }).type === type,
    )?.data as { payload: { file: string; oldPath?: string } } | undefined)?.payload;
    expect(payloadOf('getFileDiff')).toMatchObject({ file: 'new.ts', oldPath: 'old.ts' });
    expect(payloadOf('openDiff')).toMatchObject({ file: 'new.ts', oldPath: 'old.ts' });
  });

  it('right-clicking a file outlines it (context-active) until the menu closes', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', [{ path: 'a.ts', status: 'M' }]);
    await openChangesTab(container);
    await waitUntil(() => container.querySelector('.file-item'));

    const fileBtn = container.querySelector<HTMLButtonElement>('.file-item')!;
    expect(fileBtn.classList.contains('context-active')).toBe(false);

    await fireEvent.contextMenu(fileBtn);
    expect(fileBtn.classList.contains('context-active')).toBe(true);

    // Closing the context menu (Escape) drops the outline.
    await fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(fileBtn.classList.contains('context-active')).toBe(false));
  });

  it('renders the colored status badge for each file', async () => {
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', [
      { path: 'added.ts', status: 'A' },
      { path: 'mod.ts', status: 'M' },
      { path: 'del.ts', status: 'D' },
    ]);
    await openChangesTab(container);
    await waitUntil(() => container.querySelectorAll('.file-status').length === 3);
    const statuses = Array.from(container.querySelectorAll('.file-status')).map(el => el.textContent?.trim());
    expect(statuses).toEqual(expect.arrayContaining(['A', 'M', 'D']));
  });
});

describe('CommitDetails — multi-commit sections (3+ mode)', () => {
  it("asks for an opened file's sections and renders one per commit", async () => {
    uiStore.comparing = true;
    uiStore.selectedCommitHashes = ['c3', 'c2', 'c1'];
    globalThis.__postedMessages = [];
    const { findByText, getByText } = render(CommitDetails);
    const commits = [{ commit: 'c3aaaaaaaa' }, { commit: 'c1bbbbbbbb' }];
    postFromHost('multiCommitFilesData', { files: [{ path: 'a.txt', status: 'M', commits }] });
    const fileEl = await findByText('a.txt');
    await fireEvent.click(fileEl.closest('button')!);
    await waitFor(() => {
      expect(globalThis.__postedMessages.map(m => m.data)).toContainEqual({ type: 'getMultiCommitFileSections', payload: { file: 'a.txt', commits } });
    });
    postFromHost('multiCommitFileSectionsData', {
        file: 'a.txt',
        commits,
        sections: [
          { commit: 'c3aaaaaaaa', diff: { file: 'a.txt', hunks: [], isBinary: false, isImage: false } },
          { commit: 'c1bbbbbbbb', diff: { file: 'a.txt', hunks: [], isBinary: false, isImage: false } },
        ],
      });
    await waitFor(() => {
      expect(getByText(/c3aaaaa/)).toBeTruthy();
      expect(getByText(/c1bbbbb/)).toBeTruthy();
    });
  });

  it('drops sections answered for a different commit list', async () => {
    uiStore.comparing = true;
    uiStore.selectedCommitHashes = ['c3', 'c2', 'c1'];
    const { findByText, queryByText } = render(CommitDetails);
    postFromHost('multiCommitFilesData', { files: [{ path: 'a.txt', status: 'M', commits: [{ commit: 'c3aaaaaaaa' }] }] });
    const fileEl = await findByText('a.txt');
    await fireEvent.click(fileEl.closest('button')!);
    postFromHost('multiCommitFileSectionsData', {
        file: 'a.txt',
        commits: [{ commit: 'oldsel1234' }],
        sections: [{ commit: 'oldsel1234', diff: { file: 'a.txt', hunks: [], isBinary: false, isImage: false } }],
      });
    await settle();
    expect(queryByText(/oldsel1/)).toBeNull();
  });
});

describe('CommitDetails — markdown toggle', () => {

  it('renders inline code with markup characters without exposing HTML entities', () => {
    const snippet = '<if test="onlyHasVideo==true">';
    const { container } = render(CommitDetails, {
      commit: commit({ body: `- \`${snippet}\``, parents: [] }),
    });

    expect(container.querySelector('.message-section .md-codespan')?.textContent).toBe(snippet);
    expect(container.querySelector('.message-section if')).toBeNull();
  });

  it('renders quotes in plain Markdown text without exposing HTML entities', () => {
    const { container } = render(CommitDetails, {
      commit: commit({ body: '- getEnumByCode("250")', parents: [] }),
    });

    expect(container.querySelector('.message-section .md-li')?.textContent?.trim())
      .toBe('getEnumByCode("250")');
  });

  it('shows the subject as the title, apart from the body, in Markdown and in plain text', async () => {
    const { container } = render(CommitDetails, {
      commit: commit({ subject: '## Add `retry` option', body: '- one', parents: [] }),
    });
    const title = () => container.querySelector('.message-subject')!;
    expect(title().textContent).toBe('Add retry option');
    expect(title().querySelector('.md-codespan')?.textContent).toBe('retry');
    expect(container.querySelector('.message-markdown')?.textContent?.trim()).toBe('one');
    await fireEvent.click(container.querySelector('.message-view-toggle button:last-child')!);
    expect(title().textContent).toBe('## Add `retry` option');
    expect(container.querySelector('.message-body')?.textContent).toBe('- one');
  });

  it('hides the toggle and shows plain text when the message has no markdown', async () => {
    const { container, queryByText } = render(CommitDetails, {
      commit: commit({ subject: 'Fix crash on startup', body: 'No markdown here.', parents: [] }),
    });
    await openCommitTab(container);
    expect(container.querySelector('.message-view-toggle')).toBeNull();
    expect(queryByText('Markdown')).toBeNull();
    expect(container.querySelector('.message-subject')?.textContent).toContain('Fix crash on startup');
  });
});

describe('CommitDetails — reverse changes (committed view)', () => {
  // A small modified-file diff: context (idx 0), delete (idx 1), add (idx 2).
  // FileDiffView renders one .diff-line per entry; gutters share those indices.
  function reversibleDiff(): DiffData {
    return {
      file: 'src/a.ts', isBinary: false, isImage: false,
      hunks: [{ header: '', oldStart: 1, oldLines: 2, newStart: 1, newLines: 2, lines: [
        { type: 'context', content: 'ctx', oldLineNumber: 1, newLineNumber: 1 },
        { type: 'delete', content: 'old', oldLineNumber: 2 },
        { type: 'add', content: 'new', newLineNumber: 2 },
      ] }],
    };
  }

  // Mount into the committed single-file view (canReverseInThisView === true) and
  // render the embedded FileDiffView so its reverse affordances are wired to the
  // CommitDetails handlers under test.
  async function setupReversible() {
    const r = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', [{ path: 'src/a.ts', status: 'M' }]);
    await openChangesTab(r.container);
    await waitUntil(() => r.container.querySelector('.file-item'));
    await fireEvent.click(r.container.querySelector<HTMLButtonElement>('.file-item')!);
    deliverFileDiff('h1', 'src/a.ts', reversibleDiff());
    await waitUntil(() => r.container.querySelector('.diff-content .diff-line'));
    globalThis.__postedMessages = [];
    return r;
  }

  function rightClick(el: Element) {
    el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 20 }));
  }

  function lastReverse() {
    return globalThis.__postedMessages
      .map(m => m.data as { type?: string; payload?: { commit: string; file: string; hunkIndex?: number; lineIndices?: number[] } })
      .filter(m => m.type === 'reverseCommitChanges')
      .pop();
  }

  it('per-hunk reverse button posts reverseCommitChanges for the whole hunk', async () => {
    const { container } = await setupReversible();
    const btn = container.querySelector<HTMLButtonElement>('.hunk-hunk-btn');
    expect(btn).not.toBeNull();
    await fireEvent.click(btn!);
    const msg = lastReverse();
    expect(msg).toBeDefined();
    expect(msg!.payload).toMatchObject({ commit: 'h1', file: 'src/a.ts', hunkIndex: 0 });
    expect(msg!.payload!.lineIndices).toBeUndefined();
  });

  it('right-click → "Reverse Hunk" menu item reverses the whole hunk', async () => {
    const { container } = await setupReversible();
    rightClick(container.querySelectorAll('.diff-content .diff-line')[1]);
    await waitUntil(() => container.querySelector('.context-menu'));
    const item = Array.from(container.querySelectorAll<HTMLButtonElement>('.context-menu .menu-item'))
      .find(b => b.textContent?.trim() === 'Reverse Hunk')!;
    expect(item).toBeDefined();
    await fireEvent.click(item);
    const msg = lastReverse();
    expect(msg!.payload).toMatchObject({ commit: 'h1', file: 'src/a.ts', hunkIndex: 0 });
    expect(msg!.payload!.lineIndices).toBeUndefined();
    // The menu closes after the action.
    await waitFor(() => expect(container.querySelector('.context-menu')).toBeNull());
  });

  it('selected-lines reverse button reverses just the dragged changed lines', async () => {
    const { container } = await setupReversible();
    const g = container.querySelectorAll('.diff-content .diff-line .line-gutter');
    await fireEvent.mouseDown(g[1]);
    await fireEvent.mouseEnter(g[2].closest('.diff-line')!);
    await fireEvent.mouseUp(window);
    const btn = container.querySelector<HTMLButtonElement>('.hunk-lines-btn');
    expect(btn).not.toBeNull();
    await fireEvent.click(btn!);
    const msg = lastReverse();
    expect(msg!.payload).toMatchObject({ commit: 'h1', file: 'src/a.ts', hunkIndex: 0, lineIndices: [1, 2] });
  });

  it('right-click on a selection → "Reverse Selected Lines" reverses those lines', async () => {
    const { container } = await setupReversible();
    const g = container.querySelectorAll('.diff-content .diff-line .line-gutter');
    await fireEvent.mouseDown(g[1]);
    await fireEvent.mouseEnter(g[2].closest('.diff-line')!);
    await fireEvent.mouseUp(window);
    rightClick(container.querySelectorAll('.diff-content .diff-line')[2]);
    await waitUntil(() => container.querySelector('.context-menu'));
    const item = Array.from(container.querySelectorAll<HTMLButtonElement>('.context-menu .menu-item'))
      .find(b => /Reverse Selected Lines/.test(b.textContent ?? ''))!;
    expect(item).toBeDefined();
    await fireEvent.click(item);
    const msg = lastReverse();
    expect(msg!.payload).toMatchObject({ commit: 'h1', file: 'src/a.ts', hunkIndex: 0, lineIndices: [1, 2] });
  });
});

describe('CommitDetails — waiting for a diff', () => {
  async function openFile() {
    const r = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', [{ path: 'src/a.ts', status: 'M' }]);
    await openChangesTab(r.container);
    await waitUntil(() => r.container.querySelector('.file-item'));
    expect(r.container.querySelector('.empty-state')).toBeNull();
    await fireEvent.click(r.container.querySelector<HTMLButtonElement>('.file-item')!);
    await waitUntil(() => r.container.querySelector('.empty-state .spinner'));
    return r.container;
  }

  const answer = (payload: object) => window.dispatchEvent(new MessageEvent('message', {
    data: { type: 'fileDiffData', payload: { hash: 'h1', file: 'src/a.ts', diff: null, ...payload } },
  }));

  it('says that it loads until the diff is there', async () => {
    const container = await openFile();
    deliverFileDiff('h1', 'src/a.ts', { file: 'src/a.ts', isBinary: false, isImage: false, hunks: [] });
    await waitFor(() => expect(container.querySelector('.empty-state')).toBeNull());
  });

  it('says so when it could not be read, and stops waiting when there is none', async () => {
    const container = await openFile();
    answer({ failed: true });
    await waitFor(() => expect(container.querySelector('.empty-state')?.textContent).toContain("Couldn't load this"));
    answer({});
    await waitFor(() => expect(container.querySelector('.empty-state')).toBeNull());
  });
});

describe('CommitDetails — a file diff the host asks for', () => {
  afterEach(() => {
    uiStore.commitDetailFullscreen = false;
    uiStore.fullscreenForDiff = false;
    uiStore.commitDetailsLayout = 'tabs';
  });

  it.each(['tabs', 'combined'] as const)('shows it over the whole view in the %s layout', async layout => {
    uiStore.commitDetailsLayout = layout;
    render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    deliverCommitDiff('h1', [{ path: 'a.ts', status: 'M' }, { path: 'b.ts', status: 'M' }]);
    await tick();
    globalThis.__postedMessages = [];
    uiStore.showFileDiff('b.ts');
    await waitFor(() => expect(globalThis.__postedMessages.map(m => m.data)).toContainEqual(
      { type: 'getFileDiff', payload: { hash: 'h1', file: 'b.ts', oldPath: undefined } }));
    expect(uiStore.commitDetailFullscreen).toBe(true);
    expect(uiStore.fileDiffRequest).toBeNull();
  });

  it('shows the first file of a commit opened for its diff', async () => {
    render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    uiStore.showFileDiff(null);
    await tick();
    globalThis.__postedMessages = [];
    deliverCommitDiff('h1', [{ path: 'a.ts', status: 'M' }, { path: 'b.ts', status: 'M' }]);
    await waitFor(() => expect(globalThis.__postedMessages.map(m => m.data)).toContainEqual(
      { type: 'getFileDiff', payload: { hash: 'h1', file: 'a.ts', oldPath: undefined } }));
  });

  it('keeps the combined layout for a full screen the user asked for', async () => {
    uiStore.commitDetailsLayout = 'combined';
    const { container } = render(CommitDetails, { commit: commit({ hash: 'h1' }) });
    uiStore.commitDetailFullscreen = true;
    await tick();
    expect(container.querySelector('.combined-content')).not.toBeNull();
  });
});
