import { describe, it, expect, vi } from 'vitest';
import { answerDirty, postFromHost, replyToLatest, settle } from '../../../__tests__/host-reply';
import { render, fireEvent } from '@testing-library/svelte';
import { tick } from 'svelte';
import SquashModal from '../SquashModal.svelte';
import type { Commit } from '../../../lib/types';

function mkCommit(hash: string, parents: string[], subject: string, body = ''): Commit {
  return {
    hash,
    abbreviatedHash: hash.slice(0, 7),
    author: { name: 'a', email: 'a@b.c', date: '2024-01-01' },
    committer: { name: 'a', email: 'a@b.c', date: '2024-01-01' },
    subject,
    body,
    parents,
    refs: [],
  };
}

// chain oldest→newest: a → b, base = a^ = "r"
const chain = [mkCommit('a', ['r'], 'first'), mkCommit('b', ['a'], 'second')];

async function deliverRebaseCommits() {
  replyToLatest('getRebaseCommits', 'rebaseCommitsData', { commits: chain });
  await settle();
}

describe('SquashModal', () => {
  it('pre-fills the message with the combined commit messages oldest→newest', () => {
    const { container } = render(SquashModal, {
      chain, base: 'r', hasPushedCommits: false, onClose: vi.fn(), onSquash: vi.fn(),
    });
    const textarea = container.querySelector<HTMLTextAreaElement>('textarea')!;
    expect(textarea.value).toBe('first\n\nsecond');
  });

  it('requests the base..HEAD range on mount', () => {
    render(SquashModal, { chain, base: 'r', hasPushedCommits: false, onClose: vi.fn(), onSquash: vi.fn() });
    const posted = globalThis.__postedMessages.map(m => m.data) as Array<{ type: string; payload?: Record<string, unknown> }>;
    const req = posted.find(p => p.type === 'getRebaseCommits');
    expect(req?.payload?.base).toBe('r');
  });

  it('shows the force-push warning only when commits are already pushed', async () => {
    const { container, rerender } = render(SquashModal, {
      chain, base: 'r', hasPushedCommits: false, onClose: vi.fn(), onSquash: vi.fn(),
    });
    expect(container.querySelector('.modal-warning')).toBeNull();
    await rerender({ chain, base: 'r', hasPushedCommits: true, onClose: vi.fn(), onSquash: vi.fn() });
    expect(container.querySelector('.modal-warning')).not.toBeNull();
  });

  it('keeps the squash button disabled until the rebase range arrives', async () => {
    const { container } = render(SquashModal, {
      chain, base: 'r', hasPushedCommits: false, onClose: vi.fn(), onSquash: vi.fn(),
    });
    const btn = container.querySelector<HTMLButtonElement>('button.primary')!;
    expect(btn.disabled).toBe(true);
    await deliverRebaseCommits();
    await tick();
    expect(btn.disabled).toBe(false);
  });

  it('hands over the todos: the oldest as pick (+message), the rest as fixup', async () => {
    const onSquash = vi.fn();
    const { container } = render(SquashModal, {
      chain, base: 'r', hasPushedCommits: false, onClose: vi.fn(), onSquash,
    });
    await deliverRebaseCommits();
    await tick();

    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    await answerDirty(false);

    expect(onSquash).toHaveBeenCalledWith([
      { action: 'pick', hash: 'a', subject: 'first', message: 'first\n\nsecond' },
      { action: 'fixup', hash: 'b', subject: 'second' },
    ], {});
  });

  it('shows N commits → 1 commit in the context card, with no branch badge', () => {
    const { container } = render(SquashModal, {
      chain, base: 'r', hasPushedCommits: false, onClose: vi.fn(), onSquash: vi.fn(),
    });
    const card = container.querySelector('.modal-context-card')!;
    expect(card.querySelector('.codicon-git-branch')).toBeNull();
    expect(card.textContent).toContain(`${chain.length} commits`);
    expect(card.textContent).toContain('1 commit');
  });
});

describe('SquashModal - uncommitted changes', () => {
  // `git rebase -i` refuses to start on them, and the squash is one.
  async function setup(dirtyOnMount: boolean) {
    const onSquash = vi.fn();
    const { container, unmount } = render(SquashModal, { chain, base: 'r', hasPushedCommits: false, onClose: vi.fn(), onSquash });
    await deliverRebaseCommits();
    await answerDirty(dirtyOnMount);
    const checkbox = () => container.querySelector<HTMLInputElement>('.modal-checkbox input[type="checkbox"]');
    const squash = container.querySelector<HTMLButtonElement>('button.primary')!;
    return { container, unmount, onSquash, checkbox, squash };
  }

  it('offers autostash, ticked, and says what happens to the changes', async () => {
    const { container, checkbox, squash } = await setup(true);
    expect(checkbox()?.checked).toBe(true);
    expect(container.querySelector('.modal-warning')?.textContent).toContain('stashed before the rebase');
    expect(squash.disabled).toBe(false);
  });

  it('says nothing on a clean tree', async () => {
    const { container, checkbox } = await setup(false);
    expect(checkbox()).toBeNull();
    expect(container.querySelector('.modal-warning')).toBeNull();
  });

  it('squashes with autostash', async () => {
    const { onSquash, squash } = await setup(true);
    await fireEvent.click(squash);
    await answerDirty(true);
    expect(onSquash).toHaveBeenCalledWith(expect.any(Array), { autostash: true });
  });

  it('cannot squash with autostash unticked', async () => {
    const { container, checkbox, squash } = await setup(true);
    await fireEvent.click(checkbox()!);
    expect(squash.disabled).toBe(true);
    expect(container.querySelector('.modal-warning')?.textContent).toContain('Commit or stash them');
  });

  it('follows changes made while it is open', async () => {
    const { checkbox } = await setup(true);
    expect(checkbox()).not.toBeNull();
    postFromHost('logData', { commits: [], hasMore: false, currentLimit: 100 });
    await answerDirty(false);
    expect(checkbox()).toBeNull();
  });

  it('looks again at the click, for changes made since', async () => {
    const { onSquash, squash } = await setup(false);
    await fireEvent.click(squash);
    expect(onSquash).not.toHaveBeenCalled();
    await answerDirty(true);
    expect(onSquash).toHaveBeenCalledExactlyOnceWith(expect.any(Array), { autostash: true });
  });

  it('squashes once for two clicks', async () => {
    const { onSquash, squash } = await setup(false);
    await fireEvent.click(squash);
    await fireEvent.click(squash);
    await answerDirty(false);
    expect(onSquash).toHaveBeenCalledOnce();
  });

  it('does nothing when closed while it looked', async () => {
    const { onSquash, squash, unmount } = await setup(false);
    await fireEvent.click(squash);
    unmount();
    await answerDirty(false);
    expect(onSquash).not.toHaveBeenCalled();
  });
});
