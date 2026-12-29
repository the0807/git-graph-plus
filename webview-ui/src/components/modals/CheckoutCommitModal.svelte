<script lang="ts">
  import DirtyChoice from '../common/DirtyChoice.svelte';
  import { remoteBranchName } from '../../lib/ref-badge';
  import ModalWarning from '../common/ModalWarning.svelte';
  import { shortHash } from '../../lib/utils/hash-abbrev.svelte';
  import { tagNameOf } from '../../../../src/git/ref-names';
  import { onMount, untrack } from 'svelte';
  import Modal from '../common/Modal.svelte';
  import CommitList from '../common/CommitList.svelte';
  import { commitListItem } from '../../lib/utils/commit-list-item';
  import ColorSelect from '../common/ColorSelect.svelte';
  import { watchDirtyState } from '../../lib/utils/dirty-check';
  import { isCommitHash } from '../../lib/utils/git-ref';
  import { t } from '../../lib/i18n/index.svelte';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { remoteBranchLabel, remoteBranchOptions, remoteBranchTip } from '../../lib/remote-address';
  import { defaultsStore } from '../../lib/stores/defaults.svelte';
  import { dirtyPayload, type DirtyPayload } from '../../lib/utils/dirty-payload';
  import type { LocalChangesChoice } from '../../../../src/utils/modal-defaults';

  interface Props {
    hash: string;
    linkedBranches?: string[];
    linkedRemoteBranches?: { remote: string; name: string }[];
    currentBranch?: string;
    /** The branch the user asked for, preselected when it is one of them. */
    preferredBranch?: string;
    onCheckout: (ref: string, dirty: DirtyPayload) => void;
    onClose: () => void;
  }

  let { hash, linkedBranches = [], linkedRemoteBranches = [], currentBranch = '', preferredBranch = '', onCheckout, onClose }: Props = $props();

  const selectableBranches = untrack(() => linkedBranches.filter(b => b !== currentBranch));
  let selectedBranch = $state(untrack(() =>
    selectableBranches.includes(preferredBranch) ? preferredBranch : selectableBranches[0] ?? ''));
  const remoteNames = untrack(() => linkedRemoteBranches.map(remoteBranchName));
  let selectedRemote = $state(remoteNames[0] ?? '');
  // The detached case (no branch to pick) shows the commit as a CommitList row.
  const commitItem = $derived(
    selectableBranches.length === 0 && linkedRemoteBranches.length === 0 ? commitListItem(hash) : null,
  );

  // null until the host says whether the tree is dirty: confirming before
  // that would check out without handling local changes.
  let dirty = $state<boolean | null>(null);
  let dirtyOption = $state<LocalChangesChoice>(defaultsStore.current.checkout.dirty);

  onMount(() => {
    return watchDirtyState(d => { dirty = d; });
  });
  // Discarding can't be undone: a danger button, which Enter doesn't press.
  const discards = $derived(!!dirty && dirtyOption === 'discard');

  function confirm() {
    if (dirty === null) return;
    const payload = dirtyPayload(dirtyOption, dirty);
    if (selectableBranches.length > 0) {
      onCheckout(selectedBranch, payload);
    } else if (remoteNames.length > 0) {
      onCheckout(selectedRemote, payload);
    } else {
      onCheckout(hash, payload);
    }
    onClose();
  }
</script>

<Modal title={t('checkoutCommit.title')} {onClose} wide={!!commitItem}>
  {#if selectableBranches.length > 1}
    <div class="modal-context-card">
      {#if currentBranch}
        <span use:tooltip={ifCut(currentBranch)} class="modal-pill modal-pill--source"><i class="codicon codicon-git-branch"></i><span class="modal-pill-text">{currentBranch}</span></span>
        <i class="codicon codicon-arrow-right modal-arrow"></i>
      {/if}
      <span use:tooltip={ifCut(selectedBranch)} class="modal-pill modal-pill--target"><i class="codicon codicon-git-branch"></i><span class="modal-pill-text">{selectedBranch}</span></span>
    </div>
    <div class="modal-form-group">
      <div class="modal-field-label" id="checkout-commit-select-branch-label">{t('checkoutCommit.selectBranch')}</div>
      <ColorSelect labelledby="checkout-commit-select-branch-label"
        showDot={false}
        options={selectableBranches.map(branch => ({
          value: branch,
          label: branch,
          color: '',
          icon: 'codicon-git-branch',
        }))}
        value={selectedBranch}
        onChange={(v) => { selectedBranch = v; }}
      />
    </div>
  {:else if selectableBranches.length === 1}
    <div class="modal-context-card">
      {#if currentBranch}
        <span use:tooltip={ifCut(currentBranch)} class="modal-pill modal-pill--source"><i class="codicon codicon-git-branch"></i><span class="modal-pill-text">{currentBranch}</span></span>
        <i class="codicon codicon-arrow-right modal-arrow"></i>
      {/if}
      <span use:tooltip={ifCut(selectableBranches[0])} class="modal-pill modal-pill--target"><i class="codicon codicon-git-branch"></i><span class="modal-pill-text">{selectableBranches[0]}</span></span>
    </div>
  {:else if remoteNames.length > 0}
    <div class="modal-context-card">
      <span use:tooltip={remoteBranchTip(selectedRemote)} class="modal-pill modal-pill--target"><i class="codicon codicon-cloud"></i><span class="modal-pill-text">{remoteBranchLabel(selectedRemote)}</span></span>
    </div>
    {#if remoteNames.length > 1}
      <div class="modal-form-group">
        <div class="modal-field-label" id="checkout-commit-select-branch-label">{t('checkoutCommit.selectBranch')}</div>
        <ColorSelect labelledby="checkout-commit-select-branch-label"
          showDot={false}
          options={remoteBranchOptions(remoteNames)}
          value={selectedRemote}
          onChange={(v) => { selectedRemote = v; }}
        />
      </div>
    {/if}
  {:else}
    {@const isHash = isCommitHash(hash)}
    {@const tag = tagNameOf(hash)}
    <div class="modal-context-card">
      <span use:tooltip={tag ?? hash} class="modal-pill modal-pill--target">
        <i class="codicon {isHash ? 'codicon-git-commit' : tag !== null ? 'codicon-tag' : 'codicon-git-branch'}"></i>
        <span class="modal-pill-text">{isHash ? shortHash(hash) : tag ?? hash}</span>
      </span>
    </div>
    {#if commitItem}<CommitList commits={[commitItem]} label={t('checkoutCommit.commit')} />{/if}
    <ModalWarning text={t('checkoutCommit.detachedWarning')} />
  {/if}

  {#if dirty}
    <DirtyChoice value={dirtyOption} onChange={(v) => { dirtyOption = v; }} name="co-dirty" allowKeep />
  {/if}

  <div class="form-actions">
    <button onclick={onClose}>{t('common.cancel')}</button>
    {#if selectableBranches.length === 0 && remoteNames.length > 0}
      {@const rb = linkedRemoteBranches[remoteNames.indexOf(selectedRemote)]}
      <button class={discards ? 'danger-btn' : 'primary'} disabled={dirty === null} onclick={confirm}>{t('checkoutCommit.checkoutRemote', { name: rb.name })}</button>
    {:else}
      <button class={discards ? 'danger-btn' : 'primary'} disabled={dirty === null} onclick={confirm}>{t('checkoutCommit.checkout')}</button>
    {/if}
  </div>
</Modal>
