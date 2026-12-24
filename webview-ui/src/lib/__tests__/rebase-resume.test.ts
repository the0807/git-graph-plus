import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { postFromHost, settle } from '../../__tests__/host-reply';
import { resumeRebaseAfterCheckout } from '../rebase-resume';
import { modalStore } from '../stores/modals.svelte';

describe('resumeRebaseAfterCheckout', () => {
  const onDone = vi.fn();
  let stop: () => void;
  beforeEach(() => { onDone.mockClear(); stop = resumeRebaseAfterCheckout(onDone); });
  afterEach(() => stop());

  it('opens the editor on the held base once the branch is checked out', async () => {
    modalStore.rebaseAfterCheckout = 'base1';
    postFromHost('operationComplete', { operation: 'checkout' });
    await settle();
    expect(modalStore.interactiveRebase).toMatchObject({ show: true, base: 'base1' });
    expect(modalStore.rebaseAfterCheckout).toBeNull();
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('gives the rebase up when the checkout failed', async () => {
    modalStore.rebaseAfterCheckout = 'base1';
    postFromHost('error', { message: 'x', source: 'checkout' });
    await settle();
    expect(modalStore.interactiveRebase.show).toBe(false);
    expect(modalStore.rebaseAfterCheckout).toBeNull();
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('leaves a checkout nobody waits for alone', async () => {
    postFromHost('operationComplete', { operation: 'checkout' });
    await settle();
    expect(modalStore.interactiveRebase.show).toBe(false);
    expect(onDone).not.toHaveBeenCalled();
  });
});
