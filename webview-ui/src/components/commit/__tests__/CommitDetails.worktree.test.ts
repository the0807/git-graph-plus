import { fireEvent, render, waitFor } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import { worktreeRowHash } from '../../../../../src/git/uncommitted';
import type { ChangedFile, DiffData } from '../../../lib/types';
import { postFromHost, settle } from '../../../__tests__/host-reply';
import CommitDetails from '../CommitDetails.svelte';
import { commit, deliverCommitDiff, deliverFileDiff } from './CommitDetails.helpers';

const ROW = worktreeRowHash('/wt');
const row = () => commit({
  hash: ROW, subject: '', body: '', parents: [],
  uncommitted: { staged: 0, unstaged: 2, total: 2, modified: 2, added: 0, deleted: 0, worktree: { path: '/wt', isMain: false, head: 'c1', name: 'feature' } },
});
const diff = (text: string): DiffData => ({ file: 'a.ts', isBinary: false, isImage: false, hunks: [{ header: '@@ -1 +1 @@', oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: [{ type: 'add', content: text, newLineNumber: 1 }] }] });
const files: ChangedFile[] = [{ path: 'a.ts', status: 'M' }, { path: 'b.ts', status: 'A' }];
const asked = (type: string) => globalThis.__postedMessages.filter(m => (m.data as { type?: string }).type === type).length;

async function open() {
  globalThis.__postedMessages = [];
  const view = render(CommitDetails, { commit: row() });
  deliverCommitDiff(ROW, files);
  const file = await waitFor(() => {
    const el = view.container.querySelector<HTMLElement>('.file-item[data-file-key="a.ts"]');
    if (!el) throw new Error('no file yet');
    return el;
  });
  await fireEvent.click(file);
  await settle();
  return view.container;
}

describe('CommitDetails - the changes of another worktree', () => {
  it('shows only the changes, and opens the worktree', async () => {
    const container = await open();
    expect(container.querySelectorAll('.top-tab')).toHaveLength(1);
    await fireEvent.click(container.querySelector('[aria-label="Open Worktree"]')!);
    expect(asked('openWorktreeInNewWindow')).toBe(1);
    expect(asked('getFileDiff')).toBe(1);
    expect(asked('getCommitSignature') + asked('getLfsFiles')).toBe(0);
  });

  const button = (container: HTMLElement) => container.querySelector<HTMLElement>('.update-btn');

  it('keeps the diff that is read, and offers the new one', async () => {
    const container = await open();
    deliverFileDiff(ROW, 'a.ts', diff('one'));
    await waitFor(() => expect(container.textContent).toContain('one'));
    deliverCommitDiff(ROW, files);
    await settle();
    expect(asked('getFileDiff')).toBe(2);
    deliverFileDiff(ROW, 'a.ts', diff('one'));
    await settle();
    expect(button(container)).toBeNull();
    deliverFileDiff(ROW, 'a.ts', diff('two'));
    await waitFor(() => expect(button(container)).not.toBeNull());
    expect(container.textContent).toContain('one');
    await fireEvent.click(button(container)!);
    await waitFor(() => expect(container.textContent).toContain('two'));
    expect(button(container)).toBeNull();
    expect(asked('getFileDiff')).toBe(2);
  });

  it('withdraws the offer when the file is as it was again', async () => {
    const container = await open();
    for (const text of ['one', 'two', 'one']) deliverFileDiff(ROW, 'a.ts', diff(text));
    await settle();
    expect(button(container)).toBeNull();
  });

  it('reads a file anew when it is opened again', async () => {
    const container = await open();
    deliverFileDiff(ROW, 'a.ts', diff('one'));
    deliverFileDiff(ROW, 'a.ts', diff('two'));
    await settle();
    await fireEvent.click(container.querySelector('.file-item[data-file-key="b.ts"]')!);
    await settle();
    await fireEvent.click(container.querySelector('.file-item[data-file-key="a.ts"]')!);
    await settle();
    expect(asked('getFileDiff')).toBe(3);
    deliverFileDiff(ROW, 'a.ts', diff('two'));
    await waitFor(() => expect(container.textContent).toContain('two'));
    expect(button(container)).toBeNull();
  });

  it('does not ask over and over for a file without a diff', async () => {
    await open();
    postFromHost('fileDiffData', { hash: ROW, file: 'a.ts', diff: null });
    await settle();
    await settle();
    expect(asked('getFileDiff')).toBe(1);
  });

  it('closes a file that has no change any more once the user asks for its new state', async () => {
    const container = await open();
    deliverFileDiff(ROW, 'a.ts', diff('one'));
    await settle();
    deliverCommitDiff(ROW, [files[1]]);
    await settle();
    postFromHost('fileDiffData', { hash: ROW, file: 'a.ts', diff: null });
    await waitFor(() => expect(button(container)).not.toBeNull());
    expect(container.querySelectorAll('.file-item')).toHaveLength(2);
    expect(container.textContent).toContain('one');
    await fireEvent.click(button(container)!);
    await waitFor(() => expect(container.querySelector('.diff-wrapper')).toBeNull());
    expect(container.querySelectorAll('.file-item')).toHaveLength(1);
    expect(button(container)).toBeNull();
  });

  it('keeps the list and its count too, also with no file open', async () => {
    const { container } = render(CommitDetails, { commit: row() });
    deliverCommitDiff(ROW, files);
    await waitFor(() => expect(container.querySelectorAll('.file-item')).toHaveLength(2));
    deliverCommitDiff(ROW, [...files, { path: 'c.ts', status: 'A' }]);
    await waitFor(() => expect(button(container)).not.toBeNull());
    expect(container.querySelectorAll('.file-item')).toHaveLength(2);
    expect(container.querySelector('.tab-count')!.textContent!.trim()).toBe('2');
    await fireEvent.click(button(container)!);
    await waitFor(() => expect(container.querySelectorAll('.file-item')).toHaveLength(3));
    expect(container.querySelector('.tab-count')!.textContent!.trim()).toBe('3');
  });

  it('lists the staged files apart, and reads each side of a file that is in both', async () => {
    globalThis.__postedMessages = [];
    const { container } = render(CommitDetails, { commit: row() });
    postFromHost('commitDiffData', { hash: ROW, files: [
      { path: 'src/a.ts', status: 'M', staged: true }, { path: 'src/a.ts', status: 'M', staged: false }, { path: 'src/b.ts', status: 'A', staged: false },
    ] });
    await waitFor(() => expect(container.querySelectorAll('.file-item')).toHaveLength(3));
    expect([...container.querySelectorAll('.files-group')].map(g => g.textContent!.trim())).toEqual(['Staged1', 'Unstaged2']);
    const requests = () => globalThis.__postedMessages.map(m => m.data as { type: string; payload: unknown }).filter(m => m.type === 'getFileDiff').map(m => m.payload);
    const [staged, unstaged] = container.querySelectorAll<HTMLElement>('.file-item');
    await fireEvent.click(staged);
    await settle();
    expect(container.querySelectorAll('.file-item.selected')).toHaveLength(1);
    expect(requests()).toMatchObject([{ file: 'src/a.ts', staged: true }]);
    postFromHost('fileDiffData', { hash: ROW, file: 'src/a.ts', staged: true, diff: { ...diff('in the index'), file: 'src/a.ts' } });
    await waitFor(() => expect(container.textContent).toContain('in the index'));
    await fireEvent.click(unstaged);
    await settle();
    expect(requests()[1]).toMatchObject({ file: 'src/a.ts', staged: false });
    expect(container.textContent).not.toContain('in the index');
    const [stagedGroup] = container.querySelectorAll<HTMLElement>('.files-group');
    expect(stagedGroup.getAttribute('aria-expanded')).toBe('true');
    await fireEvent.click(stagedGroup);
    expect(stagedGroup.getAttribute('aria-expanded')).toBe('false');
    await fireEvent.click(stagedGroup);
    // One folder closes without the other's of the same name.
    await fireEvent.click(container.querySelector('.dir-item')!);
    await settle();
    expect([...container.querySelectorAll('.dir-item .motion-chevron')].map(c => c.classList.contains('open'))).toEqual([false, true]);
  });
});
