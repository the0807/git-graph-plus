import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CommitFileSelection } from '../commit-file-selection.svelte';
import { buildFileTree } from '../fileTree';

let inEditor: boolean;
let multiple: boolean;
const open = vi.fn();
let selection: CommitFileSelection;
const click = (path: string, init: MouseEventInit = {}) => selection.clickFile(new MouseEvent('click', { detail: 1, ...init }), path);
const state = () => [selection.current, [...selection.paths]];

beforeEach(() => {
  vi.useFakeTimers();
  open.mockClear();
  inEditor = false;
  multiple = true;
  selection = new CommitFileSelection({ multiple: () => multiple, order: () => ['a', 'b', 'c', 'd', 'e'], opensInEditor: () => inEditor, open });
});
afterEach(() => { vi.useRealTimers(); });

describe('CommitFileSelection', () => {
  it('closes the open file on a second click, but not for a double-click', () => {
    click('a');
    click('a');
    expect(selection.current).toBe('a');
    vi.runAllTimers();
    expect(state()).toEqual([null, []]);

    click('a');
    click('a');
    click('a', { detail: 2 });
    selection.cancelCollapse();
    vi.runAllTimers();
    expect(selection.current).toBe('a');
  });

  it('does not close a file picked meanwhile', () => {
    click('a');
    click('a');
    click('b');
    vi.runAllTimers();
    expect(state()).toEqual(['b', ['b']]);
  });

  it('picks several files with Ctrl/Cmd only where that is offered', () => {
    click('a');
    click('b', { ctrlKey: true });
    expect(state()).toEqual(['b', ['a', 'b']]);
    multiple = false;
    click('c', { metaKey: true });
    expect(state()).toEqual(['c', ['c']]);
  });

  it('picks the files between two with Shift, from the last one clicked without it', () => {
    click('b');
    click('d', { shiftKey: true });
    expect(state()).toEqual(['d', ['b', 'c', 'd']]);
    click('a', { shiftKey: true });
    expect(state()).toEqual(['a', ['a', 'b']]);
    click('d', { ctrlKey: true });
    click('e', { shiftKey: true, ctrlKey: true });
    expect(state()).toEqual(['e', ['a', 'b', 'd', 'e']]);
    // Nothing to start from.
    selection.select(null);
    click('c', { shiftKey: true });
    expect(state()).toEqual(['c', ['c']]);
  });

  it('opens the editor on a click, not on a keyboard step', () => {
    inEditor = true;
    click('a', { detail: 0 });
    expect(open).not.toHaveBeenCalled();
    click('b');
    expect(open.mock.calls).toEqual([['b']]);
    expect(selection.current).toBe('b');
  });

  it('adds every file under a folder, and takes them out again', () => {
    const [folder] = buildFileTree([{ path: 'src/a' }, { path: 'src/b' }]);
    click('x');
    selection.toggleFolder(folder);
    expect(state()).toEqual(['src/b', ['x', 'src/a', 'src/b']]);
    selection.toggleFolder(folder);
    expect(state()).toEqual(['x', ['x']]);
  });
});
