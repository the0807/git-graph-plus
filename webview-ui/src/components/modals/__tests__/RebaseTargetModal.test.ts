import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, fireEvent, cleanup } from '@testing-library/svelte';
import { tick } from 'svelte';
import RebaseTargetModal from '../RebaseTargetModal.svelte';
import { i18n } from '../../../lib/i18n/index.svelte';
import { postFromHost } from '../../../__tests__/host-reply';

/** Answer the dirty-state request the modal sends on mount. */
async function answerDirty(dirty: boolean) {
  const req = (globalThis.__postedMessages.map(m => m.data) as Array<{ type: string; payload?: { requestId?: string } }>)
    .findLast(p => p.type === 'checkDirty');
  postFromHost('dirtyState', { requestId: req!.payload!.requestId, dirty });
  await new Promise(resolve => setTimeout(resolve, 0));
  await tick();
}

beforeEach(() => { i18n.setLocale('en'); });
afterEach(() => cleanup());

describe('RebaseTargetModal', () => {
  it('shows no branch picker and no shared warning for a single candidate', async () => {
    const { container } = render(RebaseTargetModal, {
      branches: ['feature'], currentBranch: 'main',
      onConfirm: vi.fn(), onClose: vi.fn(),
    });
    await tick();
    expect(container.textContent).not.toContain('Select branch to rebase');
    expect(container.textContent).not.toContain('belong to multiple branches');
  });

  it('shows the branch picker and shared-history warning for multiple candidates', async () => {
    const { container } = render(RebaseTargetModal, {
      branches: ['feature', 'hotfix'], currentBranch: 'main',
      onConfirm: vi.fn(), onClose: vi.fn(),
    });
    await tick();
    expect(container.textContent).toContain('Select branch to rebase');
    expect(container.textContent).toContain('belong to multiple branches');
  });

  it('confirms with the selected branch and empty payload on a clean tree', async () => {
    const onConfirm = vi.fn();
    const { container } = render(RebaseTargetModal, {
      branches: ['feature'], currentBranch: 'main',
      onConfirm, onClose: vi.fn(),
    });
    await tick();
    const button = container.querySelector<HTMLButtonElement>('button.primary')!;
    // Not before the host says whether the tree is dirty.
    expect(button.disabled).toBe(true);
    await answerDirty(false);
    // Title and button both read "Checkout"; click the primary confirm button.
    await fireEvent.click(button);
    expect(onConfirm).toHaveBeenCalledWith('feature', {});
  });
});
