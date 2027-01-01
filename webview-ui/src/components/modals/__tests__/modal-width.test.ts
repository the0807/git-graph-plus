import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/svelte';
import { tick } from 'svelte';
import type { UndoPlan } from '../../../../../src/git/types';
import { makeCommit } from '../../../__tests__/commit-fixture';
import { postFromHost, replyToLatest, settle } from '../../../__tests__/host-reply';
import { tagClash } from '../../../__tests__/tag-clash-fixture';
import CleanUpBranchesModal from '../CleanUpBranchesModal.svelte';
import FastForwardModal from '../FastForwardModal.svelte';
import FetchModal from '../FetchModal.svelte';
import MergeBranchModal from '../MergeBranchModal.svelte';
import PushModal from '../PushModal.svelte';
import RebaseBranchModal from '../RebaseBranchModal.svelte';
import UndoModal from '../UndoModal.svelte';

const noop = vi.fn();
const isWide = (container: Element) => container.querySelector('.modal')!.classList.contains('modal--wide');
const land = async () => { await settle(); await tick(); };

/** Answer the commit ranges asked for: `counts` commits each, null when they can't be read. */
async function answerRanges(...counts: Array<number | null>) {
  const asked = globalThis.__postedMessages.map(m => m.data as { type: string; payload: { requestId: string } }).filter(m => m.type === 'getCommitRange').slice(-counts.length);
  asked.forEach(({ payload: { requestId } }, i) => {
    const total = counts[i] ?? 0;
    postFromHost('commitRangeData', { requestId, commits: Array.from({ length: total }, (_, n) => makeCommit(`c${n}`)), total, failed: counts[i] === null });
  });
  await land();
}

describe('a modal is wide only with something to list', () => {
  const lists: Array<[string, () => { container: Element }]> = [
    ['Merge', () => render(MergeBranchModal, { props: { source: 'topic', target: 'main', onClose: noop, onMerge: noop } })],
    ['Rebase', () => render(RebaseBranchModal, { branch: 'topic', onto: 'main', onClose: noop, onRebase: noop })],
    ['Fast-forward', () => render(FastForwardModal, { localBranch: 'main', remote: 'origin/main', isCurrentBranch: true, onClose: noop, onConfirm: noop })],
    ['Push', () => render(PushModal, { branchName: 'main', hasUpstream: true, upstream: 'origin/main', remotes: [{ name: 'origin' }], remoteBranches: ['origin/main'], initialRemote: 'origin', onClose: noop, onPush: noop })],
  ];
  it.each(lists)('%s', async (_, mount) => {
    for (const [count, wide] of [[2, true], [0, false], [null, false]] as const) {
      const { container } = mount();
      await answerRanges(count);
      expect(isWide(container)).toBe(wide);
    }
  });

  it('Undo, with commits in either list', async () => {
    const reset: UndoPlan = { kind: 'reset', action: 'commit', message: 'commit: two', mode: 'soft', branch: 'main', from: 'b'.repeat(40), to: 'a'.repeat(40), pushedTo: null };
    const mount = async (plan: UndoPlan) => {
      const { container } = render(UndoModal, { onClose: noop, onUndo: noop });
      replyToLatest('getUndoPlan', 'undoPlanData', { plan });
      await land();
      return container;
    };
    for (const [counts, wide] of [[[1, 0], true], [[0, 1], true], [[0, 0], false]] as const) {
      const container = await mount(reset);
      await answerRanges(...counts);
      expect(isWide(container)).toBe(wide);
    }
    expect(isWide(await mount({ kind: 'none', reason: 'empty' }))).toBe(false);
  });

  it('Clean Up Branches', async () => {
    const row = { name: 'a', hash: '1', subject: 'Fix', author: 'Ann', authorEmail: 'ann@example.com', authorDate: '2024-01-01T00:00:00Z', committerDate: '2024-02-02T00:00:00Z', atBase: false };
    for (const merged of [[row], []]) {
      const { container } = render(CleanUpBranchesModal, { onClose: noop, onDelete: noop });
      replyToLatest('getBranchCleanup', 'branchCleanupData', { cleanup: { base: 'main', merged, gone: [] } });
      await land();
      expect(isWide(container)).toBe(merged.length > 0);
    }
  });

  it('Fetch, with tags that differ', async () => {
    for (const clashes of [[tagClash('v1', 'origin')], []]) {
      const { container } = render(FetchModal, { remotes: [{ name: 'origin' }], initialRemote: 'origin', onClose: noop, onFetch: noop });
      expect(isWide(container)).toBe(false);
      replyToLatest('getTagClashes', 'tagClashes', { clashes });
      await land();
      expect(isWide(container)).toBe(clashes.length > 0);
    }
  });
});
