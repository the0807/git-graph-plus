import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent, waitFor } from '@testing-library/svelte';
import { tick } from 'svelte';
import CheckoutCommitModal from '../CheckoutCommitModal.svelte';
import { branchStore } from '../../../lib/stores/branches.svelte';
import { defaultsStore } from '../../../lib/stores/defaults.svelte';
import { postFromHost, settle } from '../../../__tests__/host-reply';

// Helper: respond to the dirty-state request the modal fires on mount. The
// modal awaits this before rendering the dirty-handling radio group, so most
// tests must drive the response explicitly.
async function respondToDirtyCheck(dirty: boolean) {
  const posted = globalThis.__postedMessages.map(m => m.data) as Array<{ type: string; payload?: { requestId?: string } }>;
  const req = posted.find(p => p.type === 'checkDirty');
  if (!req) return;
  postFromHost('dirtyState', { requestId: req.payload!.requestId, dirty });
  // Let the reply travel through requestDirtyState's promise chain.
  await settle();
}

describe('CheckoutCommitModal — target selection', () => {
  it('passes the chosen branch to onCheckout when multiple linked branches exist', async () => {
    const onCheckout = vi.fn();
    const { container } = render(CheckoutCommitModal, {
      hash: 'abc1234',
      linkedBranches: ['feature/x', 'feature/y'],
      currentBranch: 'main',
      onCheckout, onClose: vi.fn(),
    });
    await respondToDirtyCheck(false);
    await tick();

    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    // Default selectedBranch = first item of (linkedBranches \ currentBranch).
    expect(onCheckout).toHaveBeenCalledWith('feature/x', {});
  });

  it('filters out the current branch from selectable branches', async () => {
    const onCheckout = vi.fn();
    const { container } = render(CheckoutCommitModal, {
      hash: 'abc1234',
      linkedBranches: ['main', 'develop'],
      currentBranch: 'main',
      onCheckout, onClose: vi.fn(),
    });
    await respondToDirtyCheck(false);
    await tick();

    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    // 'main' filtered out → selectedBranch = 'develop'.
    expect(onCheckout).toHaveBeenCalledWith('develop', {});
  });

  it('falls back to remote/branch ref when only linked remote branches exist', async () => {
    const onCheckout = vi.fn();
    const { container } = render(CheckoutCommitModal, {
      hash: 'abc1234',
      linkedBranches: [],
      linkedRemoteBranches: [{ remote: 'origin', name: 'feature/x' }],
      currentBranch: 'main',
      onCheckout, onClose: vi.fn(),
    });
    await respondToDirtyCheck(false);
    await tick();
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onCheckout).toHaveBeenCalledWith('origin/feature/x', {});
  });

  it('falls back to the commit hash (detached HEAD warning) when no branches link to it', async () => {
    const onCheckout = vi.fn();
    const { container } = render(CheckoutCommitModal, {
      hash: 'abc1234',
      linkedBranches: [],
      linkedRemoteBranches: [],
      currentBranch: 'main',
      onCheckout, onClose: vi.fn(),
    });
    await respondToDirtyCheck(false);
    await tick();
    expect(container.querySelector('.modal-warning')).not.toBeNull();
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onCheckout).toHaveBeenCalledWith('abc1234', {});
  });
});

describe('CheckoutCommitModal — defaults store', () => {
  it('initializes dirtyOption from defaultsStore.current.checkout.dirty', async () => {
    defaultsStore.current.checkout = { dirty: 'stash' };
    const { container } = render(CheckoutCommitModal, {
      hash: 'abc1234', linkedBranches: ['feature/x'], currentBranch: 'main',
      onCheckout: vi.fn(), onClose: vi.fn(),
    });
    await respondToDirtyCheck(true);
    await tick();
    const stashRadio = container.querySelector<HTMLInputElement>('input[type="radio"][value="stash"]')!;
    expect(stashRadio.checked).toBe(true);
  });
});

describe('CheckoutCommitModal — a branch behind its upstream', () => {
  const branch = (name: string, ahead: number, behind: number) => ({ name, current: false, hash: 'h', upstream: 'origin/develop', ahead, behind });
  const pills = (c: HTMLElement) => [...c.querySelectorAll('.modal-pill')].map(p => p.textContent);

  it('asks whether to bring the commits in, and says nothing of local changes where they stay', async () => {
    branchStore.branches = [branch('develop', 0, 2)];
    const onCheckout = vi.fn();
    const { container } = render(CheckoutCommitModal, { hash: 'abc1234', linkedBranches: ['develop'], currentBranch: 'main', onCheckout, onClose: vi.fn() });
    await respondToDirtyCheck(true);
    await tick();
    const button = container.querySelector<HTMLButtonElement>('button.primary')!;
    const pick = (value: string) => fireEvent.click(container.querySelector(`input[name="co-behind"][value="${value}"]`)!);
    await fireEvent.click(container.querySelector('input[value="stash"]')!);
    await fireEvent.click(button);
    expect(onCheckout).toHaveBeenLastCalledWith('develop', { localChanges: 'stash' }, 'fast-forward');
    expect(pills(container)).toEqual(['main', 'develop']);
    await pick('in-place');
    expect(pills(container)).toEqual(['origin/develop', 'develop']);
    expect(container.querySelector('input[name="co-dirty"]')).toBeNull();
    await fireEvent.click(button);
    expect(onCheckout).toHaveBeenLastCalledWith('develop', {}, 'in-place');
    await pick('checkout');
    await fireEvent.click(button);
    expect(onCheckout).toHaveBeenLastCalledWith('develop', { localChanges: 'stash' }, 'checkout');
    expect(button.textContent).toBe('Checkout');
  });

  it('does not ask for one that has commits of its own', async () => {
    branchStore.branches = [branch('diverged', 1, 2)];
    const { container } = render(CheckoutCommitModal, { hash: 'abc1234', linkedBranches: ['diverged'], currentBranch: 'main', onCheckout: vi.fn(), onClose: vi.fn() });
    await respondToDirtyCheck(false);
    expect(container.querySelector('input[name="co-behind"]')).toBeNull();
  });
});

describe('CheckoutCommitModal — dirty payload', () => {
  it.each([
    ['keep', 'primary', false], ['stash', 'primary', false], ['discard', 'danger-btn', true],
  ] as const)('sends localChanges: %s, with a warning only for discard', async (localChanges, button, warns) => {
    const onCheckout = vi.fn();
    const { container } = render(CheckoutCommitModal, {
      hash: 'abc1234', linkedBranches: ['feature/x'], currentBranch: 'main',
      onCheckout, onClose: vi.fn(),
    });
    await respondToDirtyCheck(true);
    await tick();
    await fireEvent.click(container.querySelector<HTMLInputElement>(`input[type="radio"][value="${localChanges}"]`)!);
    await tick();
    expect(container.querySelector('.modal-warning') !== null).toBe(warns);
    await fireEvent.click(container.querySelector<HTMLButtonElement>(`button.${button}`)!);
    expect(onCheckout).toHaveBeenCalledWith('feature/x', { localChanges });
  });

  it('switching branch via the ColorSelect dropdown propagates to onCheckout', async () => {
    const onCheckout = vi.fn();
    const { container } = render(CheckoutCommitModal, {
      hash: 'abc1234',
      linkedBranches: ['feature/x', 'feature/y', 'feature/z'],
      currentBranch: 'main',
      onCheckout, onClose: vi.fn(),
    });
    await respondToDirtyCheck(false);
    await tick();
    // Open the branch picker and pick "feature/z"
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.color-select-btn')!);
    const opts = container.querySelectorAll<HTMLButtonElement>('.color-select-option');
    const z = Array.from(opts).find(o => o.textContent?.includes('feature/z'))!;
    await fireEvent.click(z);
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onCheckout).toHaveBeenCalledWith('feature/z', {});
  });

  it('omits dirty payload entirely (empty object) when working tree is clean', async () => {
    const onCheckout = vi.fn();
    const { container } = render(CheckoutCommitModal, {
      hash: 'abc1234', linkedBranches: ['feature/x'], currentBranch: 'main',
      onCheckout, onClose: vi.fn(),
    });
    await respondToDirtyCheck(false);
    await tick();
    // No radio group rendered.
    expect(container.querySelector('input[type="radio"]')).toBeNull();
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onCheckout).toHaveBeenCalledWith('feature/x', {});
  });
});

describe('CheckoutCommitModal — what the user asked for', () => {
  it('preselects the branch the user asked to check out, not the commit\'s first one', async () => {
    const onCheckout = vi.fn();
    const { container } = render(CheckoutCommitModal, {
      hash: 'abc1234', linkedBranches: ['a', 'b'], currentBranch: 'main', preferredBranch: 'b',
      onCheckout, onClose: vi.fn(),
    });
    await respondToDirtyCheck(false);
    await tick();
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onCheckout).toHaveBeenCalledWith('b', {});
  });

  it('lets the user pick one of several remote branches', async () => {
    const onCheckout = vi.fn();
    const { container } = render(CheckoutCommitModal, {
      hash: 'abc1234',
      linkedRemoteBranches: [{ remote: 'origin', name: 'x' }, { remote: 'fork', name: 'y' }],
      onCheckout, onClose: vi.fn(),
    });
    await respondToDirtyCheck(false);
    await tick();
    await fireEvent.click(container.querySelector<HTMLButtonElement>('.color-select-btn')!);
    const fork = Array.from(container.querySelectorAll<HTMLButtonElement>('.color-select-option'))
      .find(o => o.textContent?.includes('fork/y'))!;
    await fireEvent.click(fork);
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onCheckout).toHaveBeenCalledWith('fork/y', {});
  });

  it('opens in its full size once it knows of local changes', async () => {
    const { container } = render(CheckoutCommitModal, { hash: 'abc1234', linkedBranches: ['feature'], currentBranch: 'main', onCheckout: vi.fn(), onClose: vi.fn() });
    const overlay = container.querySelector('.modal-overlay')!;
    expect(overlay.classList.contains('motion-hold')).toBe(true);
    await respondToDirtyCheck(true);
    await waitFor(() => expect(overlay.classList.contains('motion-hold')).toBe(false));
    expect(container.querySelector('input[name="co-dirty"]')).not.toBeNull();
  });

  it('cannot confirm before the host says whether the tree is dirty', async () => {
    const onCheckout = vi.fn();
    const { container } = render(CheckoutCommitModal, {
      hash: 'abc1234', linkedBranches: ['feature'], currentBranch: 'main', onCheckout, onClose: vi.fn(),
    });
    await tick();
    const button = container.querySelector<HTMLButtonElement>('button.primary')!;
    expect(button.disabled).toBe(true);
    await fireEvent.click(button);
    expect(onCheckout).not.toHaveBeenCalled();
  });
});
