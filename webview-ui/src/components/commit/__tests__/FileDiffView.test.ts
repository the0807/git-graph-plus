import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/svelte';
import { flushSync } from 'svelte';
import FileDiffView from '../FileDiffView.svelte';
import { BLOCK_ROWS } from '../../../lib/diff-blocks';
import { i18n } from '../../../lib/i18n/index.svelte';
import { uiStore } from '../../../lib/stores/ui.svelte';
import { uiPrefs } from '../../../lib/stores/uiPrefs.svelte';
import { waitUntil } from '../../../__tests__/wait-until';
import type { DiffData } from '../../../lib/types';

// One hunk holding two separate change blocks split by a context line. The whole
// hunk is the reverse unit now, so the clicked line only identifies its hunk.
//   0 ctx a
//   1 del b
//   2 add b2
//   3 ctx c
//   4 add d1
//   5 add d2
//   6 ctx e
function sampleDiff(): DiffData {
  return {
    file: 'src/foo.ts',
    isBinary: false,
    isImage: false,
    hunks: [
      {
        header: '@@ -1,4 +1,5 @@',
        oldStart: 1,
        oldLines: 4,
        newStart: 1,
        newLines: 5,
        lines: [
          { type: 'context', content: 'a', oldLineNumber: 1, newLineNumber: 1 },
          { type: 'delete', content: 'b', oldLineNumber: 2 },
          { type: 'add', content: 'b2', newLineNumber: 2 },
          { type: 'context', content: 'c', oldLineNumber: 3, newLineNumber: 3 },
          { type: 'add', content: 'd1', newLineNumber: 4 },
          { type: 'add', content: 'd2', newLineNumber: 5 },
          { type: 'context', content: 'e', oldLineNumber: 4, newLineNumber: 6 },
        ],
      },
    ],
  };
}

// A diff whose single hunk is far longer than the view.
function hugeDiff(): DiffData {
  const lines = [
    { type: 'delete' as const, content: 'old', oldLineNumber: 1 },
    { type: 'add' as const, content: 'new', newLineNumber: 1 },
  ];
  for (let i = 0; i < 3100; i++) {
    lines.push({ type: 'context' as const, content: `ctx${i}`, oldLineNumber: i + 2, newLineNumber: i + 2 } as never);
  }
  return {
    file: 'src/big.ts',
    isBinary: false,
    isImage: false,
    hunks: [{ header: '@@ -1,3101 +1,3101 @@', oldStart: 1, oldLines: 3101, newStart: 1, newLines: 3101, lines }],
  };
}

// Dispatch a real contextmenu MouseEvent we can inspect afterwards (so we can
// assert preventDefault was / wasn't called).
function rightClick(el: Element): MouseEvent {
  const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 20 });
  el.dispatchEvent(ev);
  return ev;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('FileDiffView toolbar', () => {
  it('offers the line layouts for text only: an image has its own ways to be compared', () => {
    const toggles = (diff: DiffData) => {
      const { container, unmount } = render(FileDiffView, { diff });
      const count = container.querySelectorAll('.diff-mode-toggle').length;
      unmount();
      return count;
    };
    expect(toggles(sampleDiff())).toBe(1);
    expect(toggles({ file: 'logo.png', isBinary: true, isImage: true, hunks: [] })).toBe(0);
  });
});

describe('FileDiffView reverse context menu', () => {
  it('reports the hunk for a changed line', () => {
    const onReverse = vi.fn();
    const onReverseHunk = vi.fn();
    const { container } = render(FileDiffView, { diff: sampleDiff(), commitHash: 'deadbeef', onReverse, onReverseHunk });

    const lines = container.querySelectorAll('.diff-content .diff-line');
    expect(lines.length).toBe(7);

    // Right-click the added line of the modify pair (index 2) → hunk 0.
    const ev = rightClick(lines[2]);
    expect(onReverse).toHaveBeenCalledTimes(1);
    expect(ev.defaultPrevented).toBe(true);
    const arg = onReverse.mock.calls[0][0];
    expect(arg).toMatchObject({ commitHash: 'deadbeef', file: 'src/foo.ts', hunkIndex: 0 });
    expect(arg).not.toHaveProperty('blockLineIndices');
    expect(arg).not.toHaveProperty('isSingleLine');
  });

  it('reports the same hunk regardless of which changed line is clicked', () => {
    const onReverse = vi.fn();
    const { container } = render(FileDiffView, { diff: sampleDiff(), commitHash: 'deadbeef', onReverse });
    const lines = container.querySelectorAll('.diff-content .diff-line');

    rightClick(lines[5]); // second add of the second block, still hunk 0
    expect(onReverse.mock.calls[0][0]).toMatchObject({ hunkIndex: 0 });
  });

  it('offers Reverse Hunk on a context line', () => {
    const onReverse = vi.fn();
    const { container } = render(FileDiffView, { diff: sampleDiff(), commitHash: 'deadbeef', onReverse });
    const lines = container.querySelectorAll('.diff-content .diff-line');

    const ev = rightClick(lines[0]); // context line → still reverses the whole hunk
    expect(onReverse).toHaveBeenCalledTimes(1);
    expect(ev.defaultPrevented).toBe(true);
    const arg = onReverse.mock.calls[0][0];
    expect(arg).toMatchObject({ hunkIndex: 0 });
    expect(arg.selectedLineIndices).toBeUndefined();
  });

  it('reverses a wholly-added file like any other (whole-file hunk/line reverse)', () => {
    // Added/deleted files have no special gating: reversing every line of the
    // hunk undoes the add/delete, and a partial selection reverses just those
    // lines (the backend rewrites the whole-file header). So the affordances
    // behave exactly as for a modified file.
    const added: DiffData = {
      file: 'new.ts', isBinary: false, isImage: false,
      hunks: [{ header: '@@ -0,0 +1,3 @@', oldStart: 0, oldLines: 0, newStart: 1, newLines: 3, lines: [
        { type: 'add', content: 'a', newLineNumber: 1 },
        { type: 'add', content: 'b', newLineNumber: 2 },
        { type: 'add', content: 'c', newLineNumber: 3 },
      ] }],
    };
    const onReverse = vi.fn();
    const onReverseHunk = vi.fn();
    const { container } = render(FileDiffView, { diff: added, commitHash: 'deadbeef', onReverse, onReverseHunk });
    const lines = container.querySelectorAll('.diff-content .diff-line');

    const ev = rightClick(lines[2]);
    expect(onReverse).toHaveBeenCalledTimes(1);
    expect(ev.defaultPrevented).toBe(true);
    expect(onReverse.mock.calls[0][0]).toMatchObject({ hunkIndex: 0 });
    // canReverse is true → the per-hunk reverse button renders.
    expect(container.querySelector('.hunk-hunk-btn')).not.toBeNull();
  });

  it('does nothing without a commit hash (compare/uncommitted view)', () => {
    const onReverse = vi.fn();
    const { container } = render(FileDiffView, { diff: sampleDiff(), onReverse });
    const lines = container.querySelectorAll('.diff-content .diff-line');

    rightClick(lines[2]);
    expect(onReverse).not.toHaveBeenCalled();
  });

  it('forwards the current text selection', () => {
    vi.spyOn(window, 'getSelection').mockReturnValue({ toString: () => 'picked text' } as unknown as Selection);
    const onReverse = vi.fn();
    const { container } = render(FileDiffView, { diff: sampleDiff(), commitHash: 'deadbeef', onReverse });
    const lines = container.querySelectorAll('.diff-content .diff-line');

    rightClick(lines[2]);
    expect(onReverse.mock.calls[0][0]).toMatchObject({ selectionText: 'picked text' });
  });

  it('renders a per-hunk reverse button that reverses the hunk on click', async () => {
    const onReverse = vi.fn();
    const onReverseHunk = vi.fn();
    const { container } = render(FileDiffView, { diff: sampleDiff(), commitHash: 'deadbeef', onReverse, onReverseHunk });

    const btn = container.querySelector('.hunk-hunk-btn');
    expect(btn).not.toBeNull();

    await fireEvent.click(btn!);
    expect(onReverseHunk).toHaveBeenCalledTimes(1);
    expect(onReverseHunk.mock.calls[0][0]).toEqual({ commitHash: 'deadbeef', file: 'src/foo.ts', hunkIndex: 0 });
  });

  it('reverses a hunk of which only some lines are drawn', async () => {
    const onReverseHunk = vi.fn();
    const { container } = render(FileDiffView, { diff: hugeDiff(), commitHash: 'deadbeef', onReverse: vi.fn(), onReverseHunk });
    await fireEvent.click(container.querySelector('.hunk-hunk-btn')!);
    expect(onReverseHunk).toHaveBeenCalledWith({ commitHash: 'deadbeef', file: 'src/big.ts', hunkIndex: 0 });
  });
});

describe('FileDiffView gutter line-selection', () => {
  // The inline gutters, one per rendered line (indices match sampleDiff()).
  function gutters(container: HTMLElement): NodeListOf<Element> {
    return container.querySelectorAll('.diff-content .diff-line .line-gutter');
  }

  it('drag-selects two changed lines and reverses just those', async () => {
    const onReverse = vi.fn();
    const { container } = render(FileDiffView, { diff: sampleDiff(), commitHash: 'deadbeef', onReverse });
    const g = gutters(container);

    // Drag from the first add (4) to the second add (5).
    await fireEvent.mouseDown(g[4]);
    await fireEvent.mouseEnter(g[5].closest('.diff-line')!);
    await fireEvent.mouseUp(window);

    rightClick(container.querySelectorAll('.diff-content .diff-line')[5]);
    expect(onReverse).toHaveBeenCalledTimes(1);
    expect(onReverse.mock.calls[0][0]).toMatchObject({ hunkIndex: 0, selectedLineIndices: [4, 5] });
  });

  it('excludes context lines from a range that spans them', async () => {
    const onReverse = vi.fn();
    const { container } = render(FileDiffView, { diff: sampleDiff(), commitHash: 'deadbeef', onReverse });
    const g = gutters(container);

    // Select indices 2..4 — index 3 is a context line and must be dropped.
    await fireEvent.mouseDown(g[2]);
    await fireEvent.mouseEnter(g[3].closest('.diff-line')!);
    await fireEvent.mouseEnter(g[4].closest('.diff-line')!);
    await fireEvent.mouseUp(window);

    rightClick(container.querySelectorAll('.diff-content .diff-line')[4]);
    expect(onReverse.mock.calls[0][0].selectedLineIndices).toEqual([2, 4]);
  });

  it('shift-click extends the selection', async () => {
    const onReverse = vi.fn();
    const { container } = render(FileDiffView, { diff: sampleDiff(), commitHash: 'deadbeef', onReverse });
    const g = gutters(container);

    await fireEvent.mouseDown(g[1]);
    await fireEvent.mouseUp(window);
    await fireEvent.mouseDown(g[4], { shiftKey: true });
    await fireEvent.mouseUp(window);

    rightClick(container.querySelectorAll('.diff-content .diff-line')[4]);
    // 1..4 → changed lines are 1 (del), 2 (add), 4 (add); 3 is context.
    expect(onReverse.mock.calls[0][0].selectedLineIndices).toEqual([1, 2, 4]);
  });

  it('Escape clears the selection (context right-click then reverses the whole hunk)', async () => {
    const onReverse = vi.fn();
    const { container } = render(FileDiffView, { diff: sampleDiff(), commitHash: 'deadbeef', onReverse });
    const g = gutters(container);

    await fireEvent.mouseDown(g[4]);
    await fireEvent.mouseEnter(g[5].closest('.diff-line')!);
    await fireEvent.mouseUp(window);
    // Spent on the selection: the app's own Esc, on the window, leaves the file open.
    expect(await fireEvent.keyDown(document.body, { key: 'Escape' })).toBe(false);
    expect(await fireEvent.keyDown(document.body, { key: 'Escape' })).toBe(true);

    // With the selection cleared, a context-line right-click reverses the whole
    // hunk (no selected lines).
    rightClick(container.querySelectorAll('.diff-content .diff-line')[6]); // context line
    expect(onReverse).toHaveBeenCalledTimes(1);
    expect(onReverse.mock.calls[0][0]).toMatchObject({ hunkIndex: 0 });
    expect(onReverse.mock.calls[0][0].selectedLineIndices).toBeUndefined();
  });

  it('keeps an active selection when right-clicking the gutter (right-click does not reset it)', async () => {
    const onReverse = vi.fn();
    const { container } = render(FileDiffView, { diff: sampleDiff(), commitHash: 'deadbeef', onReverse });
    const g = gutters(container);

    // Drag-select the two adds (4, 5).
    await fireEvent.mouseDown(g[4]);
    await fireEvent.mouseEnter(g[5].closest('.diff-line')!);
    await fireEvent.mouseUp(window);

    // A right-click mousedown in the gutter must NOT collapse the selection.
    await fireEvent.mouseDown(g[1], { button: 2 });

    // Right-click a line INSIDE the selection so the selected-lines target is offered.
    rightClick(container.querySelectorAll('.diff-content .diff-line')[4]);
    expect(onReverse).toHaveBeenCalledTimes(1);
    expect(onReverse.mock.calls[0][0]).toMatchObject({ hunkIndex: 0, selectedLineIndices: [4, 5] });
  });

  it('does not offer Reverse Selected Lines when right-clicking outside the selected region', async () => {
    const onReverse = vi.fn();
    const { container } = render(FileDiffView, { diff: sampleDiff(), commitHash: 'deadbeef', onReverse });
    const g = gutters(container);

    // Drag-select the two adds (4, 5).
    await fireEvent.mouseDown(g[4]);
    await fireEvent.mouseEnter(g[5].closest('.diff-line')!);
    await fireEvent.mouseUp(window);

    // Right-click a changed line NOT in the selection → falls back to whole-hunk.
    rightClick(container.querySelectorAll('.diff-content .diff-line')[2]);
    expect(onReverse).toHaveBeenCalledTimes(1);
    expect(onReverse.mock.calls[0][0]).toMatchObject({ hunkIndex: 0 });
    expect(onReverse.mock.calls[0][0].selectedLineIndices).toBeUndefined();
  });

  const selected = (container: HTMLElement, pane = '.diff-content') =>
    [...container.querySelectorAll(`${pane} .diff-line`)].flatMap((l, i) => (l.classList.contains('line-selected') ? [i] : []));

  async function drag(from: Element, to: Element, init: MouseEventInit = {}) {
    await fireEvent.mouseDown(from, init);
    await fireEvent.mouseEnter(to.closest('.diff-line')!);
    await fireEvent.mouseUp(window);
  }

  it('selects just the clicked line, and nothing when it was the only one', async () => {
    const { container } = render(FileDiffView, { diff: sampleDiff(), commitHash: 'deadbeef', onReverse: vi.fn() });
    const g = gutters(container);
    await drag(g[4], g[5]);
    await drag(g[4], g[4]);
    expect(selected(container)).toEqual([4]);
    await drag(g[4], g[4]);
    expect(selected(container)).toEqual([]);
  });

  it.each(['ctrlKey', 'metaKey'])('adds and takes away lines with %s', async key => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue(key === 'metaKey' ? 'MacIntel' : 'Win32');
    const { container } = render(FileDiffView, { diff: sampleDiff(), commitHash: 'deadbeef', onReverse: vi.fn() });
    const g = gutters(container);
    await drag(g[1], g[1]);
    await drag(g[4], g[5], { [key]: true });
    expect(selected(container)).toEqual([1, 4, 5]);
    await drag(g[4], g[4], { [key]: true });
    expect(selected(container)).toEqual([1, 5]);
  });

  it('keeps the selection when the code is clicked', async () => {
    const { container } = render(FileDiffView, { diff: sampleDiff(), commitHash: 'deadbeef', onReverse: vi.fn() });
    const g = gutters(container);
    await drag(g[4], g[5]);
    await fireEvent.mouseDown(container.querySelectorAll('.diff-content .line-content')[2]);
    expect(selected(container)).toEqual([4, 5]);
  });

  it('selects nothing where nothing can be reversed', async () => {
    const { container } = render(FileDiffView, { diff: sampleDiff() });
    const g = gutters(container);
    await drag(g[4], g[5]);
    expect(selected(container)).toEqual([]);
  });

  it('selects the lines of one pane side by side', async () => {
    const onReverse = vi.fn();
    const onReverseLines = vi.fn();
    uiPrefs.set({ diffMode: 'side-by-side' });
    const { container } = render(FileDiffView, { diff: sampleDiff(), commitHash: 'deadbeef', onReverse, onReverseLines });
    // right: a, b2, c, d1, d2, e
    const right = container.querySelectorAll('.sbs-right .diff-line .sbs-gutter');
    await drag(right[0], right[3]);
    expect(selected(container, '.sbs-right')).toEqual([0, 1, 2, 3]);
    // The context lines are the same ones on the left; the deleted one isn't selected.
    expect(selected(container, '.sbs-left')).toEqual([0, 2]);
    rightClick(container.querySelector('.sbs-right .diff-add')!);
    expect(onReverse).toHaveBeenCalledTimes(1);
    expect(onReverse.mock.calls[0][0]).toMatchObject({ selectedLineIndices: [2, 4], copyLinesText: 'a\nb2\nc\nd1', copyLinesCount: 4 });
    await fireEvent.click(container.querySelector('.sbs-header .hunk-lines-btn')!);
    expect(onReverseLines.mock.calls[0][0].lineIndices).toEqual([2, 4]);
  });

  it('hunk header shows the Hunk N: Lines A-B label', () => {
    const { container } = render(FileDiffView, { diff: sampleDiff(), commitHash: 'deadbeef', onReverse: vi.fn() });
    const range = container.querySelector('.diff-hunk-range')!;
    expect(range.textContent).toContain('Hunk 1');
    expect(range.textContent).toContain('Lines 1-5');
  });

  it('words the hunk label in the UI language, in its own order', () => {
    i18n.setLocale('ko');
    const { container } = render(FileDiffView, { diff: sampleDiff(), commitHash: 'deadbeef', onReverse: vi.fn() });
    expect(container.querySelector('.diff-hunk-range')!.textContent).toContain('Hunk 1: 1-5줄');
  });

  it('renders a Reverse Lines button that reverses the selection on click', async () => {
    const onReverse = vi.fn();
    const onReverseLines = vi.fn();
    const { container } = render(FileDiffView, { diff: sampleDiff(), commitHash: 'deadbeef', onReverse, onReverseLines });
    const g = gutters(container);

    await fireEvent.mouseDown(g[4]);
    await fireEvent.mouseEnter(g[5].closest('.diff-line')!);
    await fireEvent.mouseUp(window);

    const btn = container.querySelector('.hunk-lines-btn');
    expect(btn).not.toBeNull();
    await fireEvent.click(btn!);
    expect(onReverseLines).toHaveBeenCalledTimes(1);
    expect(onReverseLines.mock.calls[0][0]).toMatchObject({ hunkIndex: 0, lineIndices: [4, 5] });
  });

  it('applies the line-selected class to selected lines', async () => {
    const { container } = render(FileDiffView, { diff: sampleDiff(), commitHash: 'deadbeef', onReverse: vi.fn() });
    const g = gutters(container);

    await fireEvent.mouseDown(g[4]);
    await fireEvent.mouseEnter(g[5].closest('.diff-line')!);
    await fireEvent.mouseUp(window);

    const lines = container.querySelectorAll('.diff-content .diff-line');
    expect(lines[4].classList.contains('line-selected')).toBe(true);
    expect(lines[5].classList.contains('line-selected')).toBe(true);
    expect(lines[0].classList.contains('line-selected')).toBe(false);
  });

  it('clears the selection when switching to side-by-side (no stale invisible selection)', async () => {
    const onReverse = vi.fn();
    const { container } = render(FileDiffView, { diff: sampleDiff(), commitHash: 'deadbeef', onReverse });
    const g = gutters(container);

    await fireEvent.mouseDown(g[4]);
    await fireEvent.mouseEnter(g[5].closest('.diff-line')!);
    await fireEvent.mouseUp(window);

    // Toggle to side-by-side (second button in the mode toggle).
    const sbsBtn = container.querySelectorAll('.diff-mode-toggle button')[1];
    await fireEvent.click(sbsBtn);

    // Right-clicking a changed line in SBS reverses the hunk, not a stale selection.
    const addLine = container.querySelector('.sbs-right .diff-line.diff-add')!;
    rightClick(addLine);
    expect(onReverse).toHaveBeenCalledTimes(1);
    expect(onReverse.mock.calls[0][0].selectedLineIndices).toBeUndefined();
  });

  it('offers Reverse Hunk for a right-click anywhere in an SBS hunk (including empty rows)', async () => {
    const onReverse = vi.fn();
    const { container } = render(FileDiffView, { diff: sampleDiff(), commitHash: 'deadbeef', onReverse });

    const sbsBtn = container.querySelectorAll('.diff-mode-toggle button')[1];
    await fireEvent.click(sbsBtn);

    // Right-click an empty placeholder row inside an SBS hunk → bubbles to the
    // wrapper and offers Reverse Hunk.
    const emptyRow = container.querySelector('.diff-sbs .diff-filler')!;
    const ev = rightClick(emptyRow);
    expect(onReverse).toHaveBeenCalledTimes(1);
    expect(ev.defaultPrevented).toBe(true);
    expect(onReverse.mock.calls[0][0]).toMatchObject({ hunkIndex: 0 });
    expect(onReverse.mock.calls[0][0].selectedLineIndices).toBeUndefined();
  });

  it('shows - on deleted lines in the left pane and + on added lines in the right pane', async () => {
    const { container } = render(FileDiffView, { diff: sampleDiff(), commitHash: 'deadbeef' });
    await fireEvent.click(container.querySelectorAll('.diff-mode-toggle button')[1]);

    const prefixes = (sel: string) => [...container.querySelectorAll(`${sel} .diff-line .line-prefix`)].map(e => e.textContent);
    // left: a, b(deleted), c, e   right: a, b2, c, d1, d2, e (added: b2, d1, d2)
    expect(prefixes('.sbs-left')).toEqual([' ', '-', ' ', ' ']);
    expect(prefixes('.sbs-right')).toEqual([' ', '+', ' ', '+', '+', ' ']);
  });

  it('gives each SBS hunk one header over both panes, with both ranges and the button', async () => {
    const onReverse = vi.fn();
    const onReverseHunk = vi.fn();
    const { container } = render(FileDiffView, { diff: sampleDiff(), commitHash: 'deadbeef', onReverse, onReverseHunk });

    await fireEvent.click(container.querySelectorAll('.diff-mode-toggle button')[1]);

    expect(container.querySelectorAll('.diff-hunk-header')).toHaveLength(1);
    expect(container.querySelector('.diff-hunk-range')!.textContent).toMatch(/1-4 → 1-5$/);

    const btn = container.querySelector('.sbs-header .hunk-hunk-btn');
    expect(btn).not.toBeNull();
    await fireEvent.click(btn!);
    expect(onReverseHunk).toHaveBeenCalledWith({ commitHash: 'deadbeef', file: 'src/foo.ts', hunkIndex: 0 });
  });
});

// A blank line whose content is the empty string — exercises the edge where
// selectedLinesText() returns '' for a single selected blank line.
function blankLineDiff(): DiffData {
  return {
    file: 'src/blank.ts',
    isBinary: false,
    isImage: false,
    hunks: [
      {
        header: '@@ -1,1 +1,2 @@',
        oldStart: 1,
        oldLines: 1,
        newStart: 1,
        newLines: 2,
        lines: [
          { type: 'add', content: '', newLineNumber: 1 }, // blank added line
          { type: 'context', content: 'x', oldLineNumber: 1, newLineNumber: 2 },
        ],
      },
    ],
  };
}

// Two complete hunks, so a selection in one hunk can be tested against a
// right-click in the other.
function twoHunkDiff(): DiffData {
  return {
    file: 'src/two.ts',
    isBinary: false,
    isImage: false,
    hunks: [
      {
        header: '@@ -1,1 +1,1 @@',
        oldStart: 1,
        oldLines: 1,
        newStart: 1,
        newLines: 1,
        lines: [
          { type: 'delete', content: 'a', oldLineNumber: 1 },
          { type: 'add', content: 'a2', newLineNumber: 1 },
        ],
      },
      {
        header: '@@ -10,1 +10,1 @@',
        oldStart: 10,
        oldLines: 1,
        newStart: 10,
        newLines: 1,
        lines: [
          { type: 'delete', content: 'b', oldLineNumber: 10 },
          { type: 'add', content: 'b2', newLineNumber: 10 },
        ],
      },
    ],
  };
}

describe('FileDiffView copy lines (gutter)', () => {
  function gutters(container: HTMLElement): NodeListOf<Element> {
    return container.querySelectorAll('.diff-content .diff-line .line-gutter');
  }

  it('sets copyLinesText to the joined content of the selection on a gutter right-click', async () => {
    const onReverse = vi.fn();
    const { container } = render(FileDiffView, { diff: sampleDiff(), commitHash: 'deadbeef', onReverse });
    const g = gutters(container);

    // Select the two adds (4 = 'd1', 5 = 'd2').
    await fireEvent.mouseDown(g[4]);
    await fireEvent.mouseEnter(g[5].closest('.diff-line')!);
    await fireEvent.mouseUp(window);

    // Right-click in the GUTTER of a selected line.
    rightClick(g[4]);
    expect(onReverse).toHaveBeenCalledTimes(1);
    expect(onReverse.mock.calls[0][0].copyLinesText).toBe('d1\nd2');
  });

  it('includes context lines in copyLinesText (copies everything selected)', async () => {
    const onReverse = vi.fn();
    const { container } = render(FileDiffView, { diff: sampleDiff(), commitHash: 'deadbeef', onReverse });
    const g = gutters(container);

    // Select 2..4: 'b2' (add), 'c' (context), 'd1' (add) — context is kept here.
    await fireEvent.mouseDown(g[2]);
    await fireEvent.mouseEnter(g[3].closest('.diff-line')!);
    await fireEvent.mouseEnter(g[4].closest('.diff-line')!);
    await fireEvent.mouseUp(window);

    rightClick(g[3]);
    expect(onReverse.mock.calls[0][0].copyLinesText).toBe('b2\nc\nd1');
  });

  it('offers copy lines when right-clicking the code of a selected line too', async () => {
    const onReverse = vi.fn();
    const { container } = render(FileDiffView, { diff: sampleDiff(), commitHash: 'deadbeef', onReverse });
    const g = gutters(container);

    await fireEvent.mouseDown(g[4]);
    await fireEvent.mouseEnter(g[5].closest('.diff-line')!);
    await fireEvent.mouseUp(window);

    const contents = container.querySelectorAll('.diff-content .diff-line .line-content');
    rightClick(contents[4]);
    expect(onReverse).toHaveBeenCalledTimes(1);
    expect(onReverse.mock.calls[0][0].copyLinesText).toBe('d1\nd2');
  });

  it('does NOT offer copy lines on a gutter right-click when nothing is selected', () => {
    const onReverse = vi.fn();
    const { container } = render(FileDiffView, { diff: sampleDiff(), commitHash: 'deadbeef', onReverse });
    const g = gutters(container);

    rightClick(g[2]);
    expect(onReverse.mock.calls[0][0].copyLinesText).toBeUndefined();
  });

  it('still offers copy lines for a single blank selected line (empty string, not undefined)', async () => {
    const onReverse = vi.fn();
    const { container } = render(FileDiffView, { diff: blankLineDiff(), commitHash: 'deadbeef', onReverse });
    const g = gutters(container);

    // Select only the blank added line (index 0).
    await fireEvent.mouseDown(g[0]);
    await fireEvent.mouseUp(window);

    rightClick(g[0]);
    expect(onReverse).toHaveBeenCalledTimes(1);
    // Empty string must be passed (defined) so the parent's `!== undefined` gate
    // still shows the menu item for a lone blank line.
    expect(onReverse.mock.calls[0][0].copyLinesText).toBe('');
  });

  it('does NOT offer copy lines when right-clicking a different hunk than the selection', async () => {
    const onReverse = vi.fn();
    const { container } = render(FileDiffView, { diff: twoHunkDiff(), commitHash: 'deadbeef', onReverse });
    const g = gutters(container);
    expect(g.length).toBe(4); // hunk0: 0,1  hunk1: 2,3

    // Select a line in hunk 0.
    await fireEvent.mouseDown(g[1]);
    await fireEvent.mouseUp(window);

    // Right-click the gutter of a line in hunk 1 → copy-lines gated out.
    rightClick(g[2]);
    expect(onReverse).toHaveBeenCalledTimes(1);
    expect(onReverse.mock.calls[0][0]).toMatchObject({ hunkIndex: 1 });
    expect(onReverse.mock.calls[0][0].copyLinesText).toBeUndefined();
  });
});

describe('FileDiffView inner changes', () => {
  it('marks changed characters once the diff has painted', async () => {
    const diff: DiffData = {
      file: 'src/foo.ts',
      isBinary: false,
      isImage: false,
      hunks: [{
        header: '@@ -1 +1 @@', oldStart: 1, oldLines: 1, newStart: 1, newLines: 1,
        lines: [
          { type: 'delete', content: 'const t = 10000;', oldLineNumber: 1 },
          { type: 'add', content: 'const t = 15000;', newLineNumber: 1 },
        ],
      }],
    };
    const { container } = render(FileDiffView, { diff });
    // Deferred past the first paint: the lines show before their marks.
    expect(container.querySelector('.word-add')).toBeNull();
    await vi.waitFor(() => {
      expect(container.querySelector('.diff-add .word-add')?.textContent).toBe('5');
      expect(container.querySelector('.diff-delete .word-delete')?.textContent).toBe('0');
    });
  });
});

// Toggling the mode writes the shared uiPrefs store: start each test inline.
describe('FileDiffView diff mode', () => {
  beforeEach(() => { uiPrefs.reset(); });
  

  const modified = (): DiffData => ({
    file: 'a.ts', isBinary: false, isImage: false,
    hunks: [{ header: '', oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: [
      { type: 'context', content: 'ctx', oldLineNumber: 1, newLineNumber: 1 },
      { type: 'delete', content: 'old', oldLineNumber: 2 },
      { type: 'add', content: 'new', newLineNumber: 2 },
    ] }],
  });

  it('starts inline, and the side-by-side button switches to two panes', async () => {
    const { container } = render(FileDiffView, { diff: modified(), commitHash: 'h1' });
    const btns = container.querySelectorAll<HTMLButtonElement>('.diff-mode-toggle button');
    expect(btns[0].classList.contains('active')).toBe(true);
    expect(container.querySelector('.diff-content')).not.toBeNull();
    await fireEvent.click(btns[1]);
    expect(btns[1].classList.contains('active')).toBe(true);
    expect(container.querySelector('.diff-sbs')).not.toBeNull();
    expect([...btns].map(b => b.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
  });

  it('starts the hatching of missing lines after the line numbers, as VS Code does', async () => {
    const { container } = render(FileDiffView, { diff: sampleDiff(), commitHash: 'h1' });
    await fireEvent.click(container.querySelectorAll('.diff-mode-toggle button')[1]);
    const filler = container.querySelector('.sbs-left .diff-filler')!;
    expect([...filler.children].map(c => c.className.split(' ')[0])).toEqual(['sbs-gutter', 'diff-hatching']);
    expect(filler.textContent!.trim()).toBe('');
  });

  // Both panes share .diff-panel's vertical scroller; only horizontal scroll
  // is per-pane, and it is mirrored to the other pane.
  it('mirrors one side-by-side pane\'s horizontal scroll to the other', async () => {
    const { container } = render(FileDiffView, { diff: modified(), commitHash: 'h1' });
    await fireEvent.click(container.querySelectorAll<HTMLButtonElement>('.diff-mode-toggle button')[1]);
    const panes = container.querySelectorAll<HTMLDivElement>('.sbs-pane');
    expect(panes.length).toBe(2);
    panes[0].scrollLeft = 75;
    await fireEvent.scroll(panes[0]);
    expect(panes[1].scrollLeft).toBe(75);
  });

  it('shows a placeholder for a binary file and the image diff for an image', async () => {
    const binary = render(FileDiffView, { diff: { file: 'data.bin', isBinary: true, isImage: false, hunks: [] }, commitHash: 'h1' });
    expect(binary.container.querySelector('.diff-empty')).not.toBeNull();
    cleanup();
    const image = render(FileDiffView, { diff: { file: 'logo.png', isBinary: true, isImage: true, hunks: [] }, commitHash: 'h1' });
    await waitUntil(() => image.container.querySelector('.image-diff'));
  });
});

describe('FileDiffView long diff', () => {
  // Says which blocks are near the view, as the browser would.
  let show: (el: Element, near: boolean) => void;
  beforeEach(() => {
    vi.stubGlobal('IntersectionObserver', class {
      constructor(callback: (entries: Array<{ target: Element; isIntersecting: boolean }>) => void) {
        show = (target, isIntersecting) => { callback([{ target, isIntersecting }]); flushSync(); };
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    });
  });
  afterEach(() => {
    document.getSelection()?.removeAllRanges();
    vi.unstubAllGlobals();
  });

  const linesIn = (el: Element) => el.querySelectorAll('.diff-line').length;

  it.each(['inline', 'side-by-side'] as const)('draws the lines near the view, and the height of the others (%s)', mode => {
    uiPrefs.set({ diffMode: mode });
    const { container } = render(FileDiffView, { diff: hugeDiff(), commitHash: 'h1' });
    const pane = container.querySelector(mode === 'inline' ? '.diff-content' : '.sbs-left')!;
    const blocks = [...pane.querySelectorAll<HTMLElement>('.diff-rows')];
    const last = blocks[blocks.length - 1];
    expect(linesIn(pane)).toBeLessThan(200);
    expect(linesIn(last)).toBe(0);
    expect(last.style.getPropertyValue('--rows')).toBe(String((mode === 'inline' ? 3102 : 3101) % BLOCK_ROWS));
    show(last, true);
    expect(last.textContent).toContain('ctx3099');
    show(blocks[0], false);
    expect(linesIn(blocks[0])).toBe(0);
  });

  it('keeps the ends of the selected text, and draws all of it to be copied', () => {
    uiPrefs.set({ diffMode: 'inline' });
    const { container } = render(FileDiffView, { diff: hugeDiff(), commitHash: 'h1' });
    const blocks = [...container.querySelectorAll('.diff-rows')];
    show(blocks[5], true);
    const text = (block: Element) => block.querySelector('.line-content')!.firstChild!;
    document.getSelection()!.setBaseAndExtent(text(blocks[0]), 0, text(blocks[5]), 1);
    document.dispatchEvent(new Event('selectionchange'));
    for (const block of blocks.slice(0, 6)) show(block, false);
    expect(blocks.slice(0, 7).map(b => linesIn(b) > 0)).toEqual([true, false, false, false, false, true, false]);
    document.dispatchEvent(new Event('copy'));
    flushSync();
    expect(blocks.slice(0, 7).map(b => linesIn(b) > 0)).toEqual([true, true, true, true, true, true, false]);
    document.getSelection()!.removeAllRanges();
    document.dispatchEvent(new Event('selectionchange'));
    flushSync();
    expect(blocks.some(b => linesIn(b) > 0)).toBe(false);
  });
});

describe('FileDiffView missing final newline', () => {
  const diff = (): DiffData => ({
    file: 'a.txt', isBinary: false, isImage: false,
    hunks: [{
      header: '', oldStart: 1, oldLines: 1, newStart: 1, newLines: 1,
      lines: [
        { type: 'delete', content: 'last', oldLineNumber: 1, noNewline: true },
        { type: 'add', content: 'last', newLineNumber: 1 },
      ],
    }],
  });

  it.each(['inline', 'side-by-side'] as const)('marks only the line without it (%s)', (mode) => {
    uiPrefs.set({ diffMode: mode });
    const { container } = render(FileDiffView, { diff: diff(), commitHash: 'h1' });
    expect(container.querySelectorAll('.no-newline')).toHaveLength(1);
    expect(container.querySelector('.diff-delete .no-newline')).not.toBeNull();
  });
});

describe('FileDiffView tab width', () => {
  it("follows the editor's tab size", () => {
    uiStore.tabSize = 2;
    const { container } = render(FileDiffView, { diff: sampleDiff(), commitHash: 'h1' });
    expect(container.querySelector<HTMLElement>('.diff-wrapper')!.style.getPropertyValue('tab-size')).toBe('2');
  });
});

describe('FileDiffView syntax highlighting', () => {
  it("never shows the previous file's lines under the next one", async () => {
    const oneLine = (file: string, content: string): DiffData => ({
      file, isBinary: false, isImage: false,
      hunks: [{ header: '@@ -0,0 +1 @@', oldStart: 0, oldLines: 0, newStart: 1, newLines: 1, lines: [{ type: 'add', content, newLineNumber: 1 }] }],
    });
    const { container, rerender } = render(FileDiffView, { diff: oneLine('a.ts', 'const first = 1;'), commitHash: 'x' });
    await waitUntil(() => container.querySelector('.line-content span[style*="color"]'), { timeout: 10_000 });
    await rerender({ diff: oneLine('b.ts', 'const second = 2;') });
    expect(container.querySelector('.line-content')?.textContent).toBe('const second = 2;');
  }, 15_000);

  it('colours a change far down a long file, where lines are highlighted one by one', async () => {
    const n = 4500;
    const lines = Array.from({ length: n }, (_, i) => `const v${i} = ${i};`);
    const text = lines.join('\n');
    const diff: DiffData = {
      file: 'a.ts', isBinary: false, isImage: false, content: { oldPath: 'a.ts', newPath: 'a.ts', oldText: text, newText: text },
      hunks: [{ header: '', oldStart: n, oldLines: 1, newStart: n, newLines: 1, lines: [
        { type: 'delete', content: lines[n - 1], oldLineNumber: n }, { type: 'add', content: lines[n - 1], newLineNumber: n },
      ] }],
    };
    const { container } = render(FileDiffView, { diff, commitHash: 'x' });
    await waitUntil(() => container.querySelector('.line-content span[style*="color"]'), { timeout: 10_000 });
  }, 15_000);
});

it('fades in the diff of another file, not the same one read again', async () => {
  const animate = vi.spyOn(Element.prototype, 'animate');
  try {
    const { container, rerender } = render(FileDiffView, { diff: sampleDiff(), commitHash: 'deadbeef' });
    const faded = () => animate.mock.contexts.filter(el => el === container.querySelector('.diff-panel')).length;
    await rerender({ diff: sampleDiff() });
    expect(faded()).toBe(0);
    await rerender({ diff: { ...sampleDiff(), file: 'src/bar.ts' } });
    expect(faded()).toBe(1);
  } finally {
    animate.mockRestore();
  }
});
