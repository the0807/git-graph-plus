import { fireEvent } from '@testing-library/svelte';
import type { Commit, DiffData, FileLines } from '../../../lib/types';
import { postFromHost } from '../../../__tests__/host-reply';

export function commit(over: Partial<Commit> = {}): Commit {
  return {
    hash: 'abcdef1234567890',
    abbreviatedHash: 'abcdef1',
    author: { name: 'Alice', email: 'a@x.com', date: '2024-01-15T10:00:00Z' },
    committer: { name: 'Alice', email: 'a@x.com', date: '2024-01-15T10:00:00Z' },
    subject: 'fix: thing',
    body: 'body line',
    parents: ['p1', 'p2'],
    refs: [],
    ...over,
  };
}

export function deliverCommitDiff(hash: string, files: Array<{ path: string; status: string; oldPath?: string }>) {
  postFromHost('commitDiffData', { hash, files });
}

export function deliverLines(hash: string, lines: FileLines[]) {
  postFromHost('fileLinesData', { hash, lines });
}

export function deliverFileDiff(hash: string, file: string, diff: DiffData) {
  postFromHost('fileDiffData', { hash, file, diff });
}

export function deliverLfs(files: Array<{ oid: string; path: string }>, locks: Array<{ path: string; owner: string; id: string }>) {
  postFromHost('lfsData', { files, locks });
}

export function deliverSignature(hash: string, signature: { status: 'good' | 'none' | 'unverified'; signer?: string; keyId?: string }) {
  postFromHost('commitSignatureData', { hash, signature });
}

export function findTab(container: HTMLElement, name: RegExp): HTMLButtonElement {
  const tab = Array.from(container.querySelectorAll<HTMLButtonElement>('.top-tab'))
    .find(t => name.test(t.textContent ?? ''));
  if (!tab) throw new Error(`no ${name} tab`);
  return tab;
}

export async function openCommitTab(container: HTMLElement): Promise<HTMLButtonElement> {
  const tab = findTab(container, /commit/i);
  await fireEvent.click(tab);
  return tab;
}

export async function openChangesTab(container: HTMLElement): Promise<HTMLButtonElement> {
  const tab = findTab(container, /change/i);
  await fireEvent.click(tab);
  return tab;
}

// A real double-click is click(detail 1), click(detail 2), dblclick.
export async function realDblClick(el: HTMLElement) {
  await fireEvent.click(el, { detail: 1 });
  await fireEvent.click(el, { detail: 2 });
  await fireEvent.dblClick(el, { detail: 2 });
}
