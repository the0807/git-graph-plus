import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/svelte';
import { tick } from 'svelte';
import CheckoutCommitModal from '../CheckoutCommitModal.svelte';
import { i18n } from '../../../lib/i18n/index.svelte';
import { defaultsStore } from '../../../lib/stores/defaults.svelte';
import { DEFAULT_MODAL_DEFAULTS } from '../../../lib/defaults-shape';
import { postFromHost } from '../../../__tests__/host-reply';

beforeEach(() => { i18n.setLocale('en'); });
afterEach(() => { defaultsStore.current = structuredClone(DEFAULT_MODAL_DEFAULTS); });

// Helper: respond to the dirty-state request the modal fires on mount. The
// modal awaits this before rendering the dirty-handling radio group, so most
// tests must drive the response explicitly.
async function respondToDirtyCheck(dirty: boolean) {
  const posted = globalThis.__postedMessages.map(m => m.data) as Array<{ type: string; payload?: { requestId?: string } }>;
  const req = posted.find(p => p.type === 'checkDirty');
  if (!req) return;
  postFromHost('dirtyState', { requestId: req.payload!.requestId, dirty });
  // Let the reply travel through requestDirtyState's promise chain.
  await new Promise(resolve => setTimeout(resolve, 0));
}

describe('CheckoutCommitModal — target selection', () => {
  it('passes the chosen branch to onCheckout when multiple linked branches exist', async () => {
    const onCheckout = vi.fn();
    const onClose = vi.fn();
    const { container } = render(CheckoutCommitModal, {
      hash: 'abc1234',
      linkedBranches: ['feature/x', 'feature/y'],
      currentBranch: 'main',
      onCheckout, onClose,
    });
    await respondToDirtyCheck(false);
    await tick();

    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    // Default selectedBranch = first item of (linkedBranches \ currentBranch).
    expect(onCheckout).toHaveBeenCalledWith('feature/x', {});
    expect(onClose).toHaveBeenCalledTimes(1);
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

describe('CheckoutCommitModal — dirty payload', () => {
  it('"keep" sends localChanges: keep', async () => {
    const onCheckout = vi.fn();
    const { container } = render(CheckoutCommitModal, {
      hash: 'abc1234', linkedBranches: ['feature/x'], currentBranch: 'main',
      onCheckout, onClose: vi.fn(),
    });
    await respondToDirtyCheck(true);
    await tick();
    // 'keep' is the initial radio value, so just submit.
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onCheckout).toHaveBeenCalledWith('feature/x', { localChanges: 'keep' });
  });

  it('"stash" sends localChanges: stash', async () => {
    const onCheckout = vi.fn();
    const { container } = render(CheckoutCommitModal, {
      hash: 'abc1234', linkedBranches: ['feature/x'], currentBranch: 'main',
      onCheckout, onClose: vi.fn(),
    });
    await respondToDirtyCheck(true);
    await tick();
    const stash = container.querySelector<HTMLInputElement>('input[type="radio"][value="stash"]')!;
    await fireEvent.click(stash);
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.primary')!);
    expect(onCheckout).toHaveBeenCalledWith('feature/x', { localChanges: 'stash' });
  });

  it('"discard" sends localChanges: discard and shows the destructive warning', async () => {
    const onCheckout = vi.fn();
    const { container } = render(CheckoutCommitModal, {
      hash: 'abc1234', linkedBranches: ['feature/x'], currentBranch: 'main',
      onCheckout, onClose: vi.fn(),
    });
    await respondToDirtyCheck(true);
    await tick();
    const discard = container.querySelector<HTMLInputElement>('input[type="radio"][value="discard"]')!;
    await fireEvent.click(discard);
    await tick();
    expect(container.querySelector('.modal-warning')).not.toBeNull();
    await fireEvent.click(container.querySelector<HTMLButtonElement>('button.danger-btn')!);
    expect(onCheckout).toHaveBeenCalledWith('feature/x', { localChanges: 'discard' });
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
