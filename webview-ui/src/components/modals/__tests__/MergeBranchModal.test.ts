import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import { tick } from 'svelte';
import MergeBranchModal from '../MergeBranchModal.svelte';
import { i18n, t } from '../../../lib/i18n/index.svelte';
import { defaultsStore } from '../../../lib/stores/defaults.svelte';
import { DEFAULT_MODAL_DEFAULTS } from '../../../lib/defaults-shape';
import { postFromHost, replyToLatest } from '../../../__tests__/host-reply';

beforeEach(() => { i18n.setLocale('en'); });
afterEach(() => { defaultsStore.current = structuredClone(DEFAULT_MODAL_DEFAULTS); });

describe('MergeBranchModal', () => {
  it('on mount, posts predictConflicts with ours=HEAD, theirs=source, whatever the target label', () => {
    render(MergeBranchModal, {
      props: { source: 'feature/x', target: 'current branch', onClose: vi.fn(), onMerge: vi.fn() },
    });
    const posted = globalThis.__postedMessages.map(m => m.data) as Array<{ type: string; payload?: Record<string, unknown> }>;
    const predict = posted.find(p => p.type === 'predictConflicts');
    expect(predict).toBeDefined();
    // A merge applies `source` onto HEAD; the target is only a label.
    expect(predict!.payload!.ours).toBe('HEAD');
    expect(predict!.payload!.theirs).toBe('feature/x');
  });

  it('default click sends noFf=false, squash=false', async () => {
    const onMerge = vi.fn();
    const { container } = render(MergeBranchModal, {
      props: { source: 'feature/x', target: 'main', onClose: vi.fn(), onMerge },
    });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onMerge).toHaveBeenCalledWith({ noFf: false, squash: false, pushAfter: false, deleteSource: false });
  });

  it('selecting no-ff via the ColorSelect dropdown sets noFf=true, squash=false', async () => {
    const onMerge = vi.fn();
    const { container } = render(MergeBranchModal, {
      props: { source: 'feature/x', target: 'main', onClose: vi.fn(), onMerge },
    });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.color-select-btn')!);
    const noFfOption = Array.from(container.querySelectorAll<HTMLButtonElement>('.color-select-option'))
      .find(o => o.textContent?.toLowerCase().includes('no fast'));
    expect(noFfOption).toBeDefined();
    await fireEvent.click(noFfOption!);
    await tick();
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onMerge).toHaveBeenCalledWith({ noFf: true, squash: false, pushAfter: false, deleteSource: false });
  });

  it('asks for the squash message only once squash is chosen', async () => {
    globalThis.__postedMessages = [];
    const { container } = render(MergeBranchModal, {
      props: { source: 'feature/x', target: 'main', onClose: vi.fn(), onMerge: vi.fn() },
    });
    await tick();
    const asked = () => globalThis.__postedMessages.filter(m => (m.data as { type?: string }).type === 'getSquashMergeMessage').length;
    expect(asked()).toBe(0);
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.color-select-btn')!);
    await fireEvent.click(Array.from(container.querySelectorAll<HTMLButtonElement>('.color-select-option'))
      .find(o => o.textContent?.toLowerCase().includes('squash'))!);
    await tick();
    expect(asked()).toBe(1);
  });

  it('selecting squash sets squash=true, noFf=false (mutually exclusive with no-ff)', async () => {
    const onMerge = vi.fn();
    const { container } = render(MergeBranchModal, {
      props: { source: 'feature/x', target: 'main', onClose: vi.fn(), onMerge },
    });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.color-select-btn')!);
    const squashOption = Array.from(container.querySelectorAll<HTMLButtonElement>('.color-select-option'))
      .find(o => o.textContent?.toLowerCase().includes('squash'));
    expect(squashOption).toBeDefined();
    await fireEvent.click(squashOption!);
    await tick();
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onMerge).toHaveBeenCalledWith({ noFf: false, squash: true, pushAfter: false, deleteSource: false });
  });

  it('forwards pushAfter flag to onMerge', async () => {
    const onMerge = vi.fn();
    const { container } = render(MergeBranchModal, {
      props: { source: 'feature/x', target: 'main', onClose: vi.fn(), onMerge },
    });
    await fireEvent.click(container.querySelector<HTMLInputElement>('input[type="checkbox"]')!);
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onMerge).toHaveBeenCalledWith({ noFf: false, squash: false, pushAfter: true, deleteSource: false });
  });

  it('hides the delete-source checkbox unless canDeleteSource is true', () => {
    const { container } = render(MergeBranchModal, {
      props: { source: 'feature/x', target: 'main', onClose: vi.fn(), onMerge: vi.fn() },
    });
    // Only the pushAfter checkbox is present by default.
    expect(container.querySelectorAll('input[type="checkbox"]')).toHaveLength(1);
  });

  it('forwards deleteSource flag when canDeleteSource is true', async () => {
    const onMerge = vi.fn();
    const { container } = render(MergeBranchModal, {
      props: { source: 'feature/x', target: 'main', canDeleteSource: true, onClose: vi.fn(), onMerge },
    });
    const boxes = container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    expect(boxes).toHaveLength(2);
    await fireEvent.click(boxes[1]!); // deleteSource is the second checkbox
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onMerge).toHaveBeenCalledWith({ noFf: false, squash: false, pushAfter: false, deleteSource: true });
  });

  it('shows a deletion warning only when deleteSource is checked', async () => {
    const { container } = render(MergeBranchModal, {
      props: { source: 'feature/x', target: 'main', canDeleteSource: true, onClose: vi.fn(), onMerge: vi.fn() },
    });
    const warnText = t('merge.deleteSourceWarning').replace(/<[^>]*>/g, '');
    const hasWarn = () => Array.from(container.querySelectorAll('[role="alert"]')).some(el => el.textContent?.includes(warnText));
    expect(hasWarn()).toBe(false);
    const boxes = container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    await fireEvent.click(boxes[1]!); // deleteSource
    await tick();
    expect(hasWarn()).toBe(true);
  });

  it('warning banner appears for conflict prediction with hasConflict=true', async () => {
    const { container } = render(MergeBranchModal, {
      props: { source: 'feature/x', target: 'main', onClose: vi.fn(), onMerge: vi.fn() },
    });
    const requestId = (globalThis.__postedMessages.find(m =>
      (m.data as { type: string }).type === 'predictConflicts',
    )!.data as { payload: { requestId: string } }).payload.requestId;

    postFromHost('conflictPrediction', { hasConflict: true, files: ['a.ts'], requestId });
    await tick();

    expect(container.querySelector('.modal-status.is-warning')).not.toBeNull();
    expect(container.querySelector('.modal-status .spinner')).toBeNull();
  });

  it('initializes pushAfter checkbox from defaultsStore', async () => {
    defaultsStore.current.merge = { mode: 'no-ff', pushAfter: true, deleteSource: false };
    const { container } = render(MergeBranchModal, {
      props: { source: 'feature/x', target: 'main', onClose: vi.fn(), onMerge: vi.fn() },
    });
    const pushAfterCheckbox = container.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(pushAfterCheckbox.checked).toBe(true);
  });

  it('hovering the conflict warning lists the predicted conflict files', async () => {
    const { container } = render(MergeBranchModal, {
      props: { source: 'feature/x', target: 'main', onClose: vi.fn(), onMerge: vi.fn() },
    });
    const requestId = (globalThis.__postedMessages.find(m =>
      (m.data as { type: string }).type === 'predictConflicts',
    )!.data as { payload: { requestId: string } }).payload.requestId;

    postFromHost('conflictPrediction', { hasConflict: true, files: ['src/a.ts', 'src/b.ts'], requestId });
    await tick();

    await fireEvent.mouseEnter(container.querySelector('.conflict-files-trigger')!);
    const items = container.querySelectorAll('.conflict-files-popover__item');
    expect(Array.from(items).map(i => i.textContent)).toEqual(['src/a.ts', 'src/b.ts']);
  });
});

/** Answer the latest request of `type` with `payload` (plus its requestId). */
async function reply(...args: Parameters<typeof replyToLatest>) {
  replyToLatest(...args);
  await tick();
}

function commitOf(hash: string, subject: string) {
  const who = { name: 'A', email: 'a@x', date: '2026-01-01T00:00:00Z' };
  return { hash, abbreviatedHash: hash.slice(0, 7), subject, body: '', parents: ['p'], refs: [], author: who, committer: who };
}

describe('MergeBranchModal commit list and squash message', () => {
  it('lists what merging the source into HEAD brings in', async () => {
    const { container } = render(MergeBranchModal, {
      props: { source: 'feature/x', target: 'main', onClose: vi.fn(), onMerge: vi.fn() },
    });
    const req = globalThis.__postedMessages.map(m => m.data as { type: string; payload: { range: unknown } })
      .find(m => m.type === 'getCommitRange');
    expect(req!.payload.range).toEqual({ kind: 'between', from: 'HEAD', to: 'feature/x' });
    await reply('getCommitRange', 'commitRangeData', { commits: [commitOf('aaaaaaaa', 'first')], total: 1 });
    expect(container.textContent).toContain('Commits to merge');
    expect(container.querySelector('.commit-list-subject')!.textContent).toBe('first');
  });

  it('squash edits the commit message, seeded with git\'s SQUASH_MSG, and sends it', async () => {
    defaultsStore.current.merge = { mode: 'squash', pushAfter: false, deleteSource: false };
    const onMerge = vi.fn();
    const { container } = render(MergeBranchModal, {
      props: { source: 'feature/x', target: 'main', onClose: vi.fn(), onMerge },
    });
    const gitMessage = 'Squashed commit of the following:\n\ncommit aaaaaaaa\n\n    first\n';
    await reply('getSquashMergeMessage', 'squashMergeMessageData', { message: gitMessage });
    expect(container.querySelector('textarea')).toBeNull(); // the list hasn't said there is anything to squash yet
    await reply('getCommitRange', 'commitRangeData', { commits: [commitOf('aaaaaaaa', 'first')], total: 1 });
    const textarea = container.querySelector<HTMLTextAreaElement>('textarea')!;
    expect(textarea.value).toBe(gitMessage);

    await fireEvent.input(textarea, { target: { value: '' } });
    expect(container.querySelector<HTMLButtonElement>('button.primary')!.disabled).toBe(true);
    await fireEvent.input(textarea, { target: { value: 'Add feature x' } });
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onMerge).toHaveBeenCalledWith(expect.objectContaining({ squash: true, message: 'Add feature x' }));
  });

  it('says there is nothing to merge, and a plain merge sends no message', async () => {
    const onMerge = vi.fn();
    const { container } = render(MergeBranchModal, {
      props: { source: 'feature/x', target: 'main', onClose: vi.fn(), onMerge },
    });
    await reply('getCommitRange', 'commitRangeData', { commits: [], total: 0 });
    expect(container.textContent).toContain('Nothing to merge');
    expect(container.querySelector('textarea')).toBeNull();
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onMerge.mock.calls[0][0].message).toBeUndefined();
  });
});
