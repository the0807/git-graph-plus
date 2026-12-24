import { openInteractiveRebase } from './commit-context-menu';
import { rebaseAfterCheckoutStep } from './rebase-after-checkout';
import { modalStore } from './stores/modals.svelte';
import { uiStore } from './stores/ui.svelte';
import { onHostMessage } from './utils/host-request';

/**
 * After the target branch is checked out (with any stash), HEAD is the branch
 * tip; open the editor with the held base so getRebaseCommits(base)→base..HEAD
 * resolves correctly.
 * `onDone` runs once the editor opens or the rebase is given up; the returned
 * cleanup stops listening.
 */
export function resumeRebaseAfterCheckout(onDone: () => void): () => void {
  return onHostMessage(msg => {
    const resumeBase = modalStore.rebaseAfterCheckout;
    if (!resumeBase) { return; }
    const step = rebaseAfterCheckoutStep(msg);
    if (step === 'open') {
      modalStore.rebaseAfterCheckout = null;
      openInteractiveRebase(resumeBase);
      onDone();
    } else if (step === 'cancel') {
      modalStore.rebaseAfterCheckout = null;
      uiStore.exitMultiSelect();
      onDone();
    }
  });
}
