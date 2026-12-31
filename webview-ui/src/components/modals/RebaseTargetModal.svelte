<script lang="ts">
  import ModalWarning from '../common/ModalWarning.svelte';
  import { onMount, tick, untrack } from 'svelte';
  import Modal from '../common/Modal.svelte';
  import ColorSelect from '../common/ColorSelect.svelte';
  import DirtyChoice from '../common/DirtyChoice.svelte';
  import { watchDirtyState } from '../../lib/utils/dirty-check';
  import { t, tHtml } from '../../lib/i18n/index.svelte';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { defaultsStore } from '../../lib/stores/defaults.svelte';
  import { dirtyPayload, type DirtyPayload } from '../../lib/utils/dirty-payload';
  import type { LocalChangesChoice } from '../../../../src/utils/modal-defaults';

  interface Props {
    branches: string[];
    currentBranch: string;
    onConfirm: (branch: string, payload: DirtyPayload) => void;
    onClose: () => void;
  }

  let { branches, currentBranch, onConfirm, onClose }: Props = $props();

  // The modal mounts fresh per open with a fixed `branches` list, so capturing
  // the initial value is intentional (untrack documents that to svelte-check).
  let selectedBranch = $state(untrack(() => branches[0] ?? ''));
  const isShared = $derived(branches.length > 1);

  // null until the host says whether the tree is dirty (see CheckoutCommitModal).
  let dirty = $state<boolean | null>(null);
  let option = $state<LocalChangesChoice>(defaultsStore.current.checkout.dirty === 'discard' ? 'discard' : 'stash');
  let confirmBtn: HTMLButtonElement | undefined = $state();

  onMount(() => {
    return watchDirtyState(d => {
      dirty = d;
      // Focus once the button is enabled (a disabled one can't take it), and
      // never a discard button, so Enter can't throw the changes away.
      if (d && option === 'discard') return;
      tick().then(() => confirmBtn?.focus()).catch(() => { /* tick doesn't reject; nothing to undo */ });
    });
  });

  function confirm() {
    if (dirty === null) return;
    onConfirm(selectedBranch, dirtyPayload(option, dirty));
    onClose();
  }
</script>

<Modal title={t('rebaseTarget.title')} {onClose}>
  <p class="modal-desc">{t('rebaseTarget.desc')}</p>
  <div class="modal-context-card">
    {#if currentBranch}
      <span use:tooltip={ifCut(currentBranch)} class="modal-pill modal-pill--source"><i class="codicon codicon-git-branch"></i><span class="modal-pill-text">{currentBranch}</span></span>
      <i class="codicon codicon-arrow-right modal-arrow"></i>
    {/if}
    <span use:tooltip={ifCut(selectedBranch)} class="modal-pill modal-pill--target"><i class="codicon codicon-git-branch"></i><span class="modal-pill-text">{selectedBranch}</span></span>
  </div>

  {#if branches.length > 1}
    <div class="modal-form-group">
      <div class="modal-field-label" id="rebase-target-select-branch-label">{t('rebaseTarget.selectBranch')}</div>
      <ColorSelect labelledby="rebase-target-select-branch-label"
        showDot={false}
        options={branches.map(b => ({ value: b, label: b, color: '', icon: 'codicon-git-branch' }))}
        value={selectedBranch}
        onChange={(v) => { selectedBranch = v; }}
      />
    </div>
  {/if}

  <!-- The modal opens with the choice below, not growing for it (modal-motion.ts). -->
  {#if dirty === null}<span class="motion-wait" hidden></span>{/if}
  {#if dirty}
    <DirtyChoice value={option} onChange={(v) => { option = v; }} name="rebase-target-dirty" />
  {/if}

  <div class="modal-footer">
    {#if isShared}
      <ModalWarning html={tHtml('rebaseTarget.sharedWarning')} />
    {/if}

    <div class="form-actions">
      <button onclick={onClose}>{t('common.cancel')}</button>
      <button class={dirty && option === 'discard' ? 'danger-btn' : 'primary'} bind:this={confirmBtn} disabled={dirty === null} onclick={confirm}>{t('rebaseTarget.checkout')}</button>
    </div>
  </div>
</Modal>
