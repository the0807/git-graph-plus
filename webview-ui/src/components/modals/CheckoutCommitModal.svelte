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
  import { canFastForward, type BehindChoice } from '../../lib/checkout-flow';
  import { branchStore } from '../../lib/stores/branches.svelte';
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
    /** The remote branch that all of `linkedBranches` track, when that is why to pick one. */
    trackedRemote?: string;
    /** Whether the user already said what happens to local changes. */
    changesSettled?: boolean;
    /** Closes the modal too, as going on may open it again. */
    onCheckout: (ref: string, dirty: DirtyPayload, behind?: BehindChoice) => void;
    onClose: () => void;
  }

  const BEHIND_CHOICES = [
    { value: 'fast-forward', label: 'checkoutCommit.fastForward' },
    { value: 'in-place', label: 'fastForward.noCheckout' },
    { value: 'checkout', label: 'checkoutCommit.only' },
  ] as const;

  let { hash, linkedBranches = [], linkedRemoteBranches = [], currentBranch = '', preferredBranch = '', trackedRemote, changesSettled = false, onCheckout, onClose }: Props = $props();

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
  let dirty = $state<boolean | null>(untrack(() => changesSettled ? false : null));
  let dirtyOption = $state<LocalChangesChoice>(defaultsStore.current.checkout.dirty);

  onMount(() => {
    if (changesSettled) return;
    return watchDirtyState(d => { dirty = d; });
  });

  /** The branch to check out, when it can be fast-forwarded: that is asked here, not in a second modal. */
  const behindBranch = $derived.by(() => {
    const branch = selectedBranch ? branchStore.localBranches.find(b => b.name === selectedBranch) : undefined;
    return branch && canFastForward(branch) ? branch : undefined;
  });
  let behindChoice = $state<BehindChoice>('fast-forward');
  // Nothing is checked out, so local changes stay as they are.
  const inPlace = $derived(!!behindBranch && behindChoice === 'in-place');
  const ready = $derived(dirty !== null || inPlace);

  // Discarding can't be undone: a danger button, which Enter doesn't press.
  const discards = $derived(!!dirty && !inPlace && dirtyOption === 'discard');

  function confirm() {
    if (!ready) return;
    const payload = dirtyPayload(dirtyOption, !!dirty && !inPlace);
    if (behindBranch) {
      onCheckout(selectedBranch, payload, behindChoice);
    } else if (selectableBranches.length > 0) {
      onCheckout(selectedBranch, payload);
    } else if (remoteNames.length > 0) {
      onCheckout(selectedRemote, payload);
    } else {
      onCheckout(hash, payload);
    }
  }

  /** How far a branch is from the remote one it tracks, as in the sidebar: `↑1 ↓2`. */
  function aheadBehind(name: string): string | undefined {
    const branch = trackedRemote ? branchStore.localBranches.find(b => b.name === name) : undefined;
    return branch && [branch.ahead > 0 && `↑${branch.ahead}`, branch.behind > 0 && `↓${branch.behind}`].filter(Boolean).join(' ');
  }
</script>

<Modal title={t('checkoutCommit.title')} {onClose} wide={!!commitItem}>
  {#if trackedRemote}<p class="modal-desc">{t('checkoutCommit.tracking', { remote: trackedRemote })}</p>{/if}
  {#if selectableBranches.length > 0}
    <div class="modal-context-card">
      {#if inPlace && behindBranch?.upstream}
        <!-- The way the commits go; the current branch has no part in it. -->
        <span use:tooltip={remoteBranchTip(behindBranch.upstream)} class="modal-pill modal-pill--source"><i class="codicon codicon-cloud"></i><span class="modal-pill-text">{remoteBranchLabel(behindBranch.upstream)}</span></span>
        <i class="codicon codicon-arrow-right modal-arrow"></i>
      {:else if currentBranch}
        <span use:tooltip={ifCut(currentBranch)} class="modal-pill modal-pill--source"><i class="codicon codicon-git-branch"></i><span class="modal-pill-text">{currentBranch}</span></span>
        <i class="codicon codicon-arrow-right modal-arrow"></i>
      {/if}
      <span use:tooltip={ifCut(selectedBranch)} class="modal-pill modal-pill--target"><i class="codicon codicon-git-branch"></i><span class="modal-pill-text">{selectedBranch}</span></span>
    </div>
    {#if selectableBranches.length > 1}
      <div class="modal-form-group">
        <div class="modal-field-label" id="checkout-commit-select-branch-label">{t('checkoutCommit.selectBranch')}</div>
        <ColorSelect labelledby="checkout-commit-select-branch-label"
          showDot={false}
          options={selectableBranches.map(branch => ({
            value: branch,
            label: branch,
            color: '',
            icon: 'codicon-git-branch',
            hint: aheadBehind(branch),
          }))}
          value={selectedBranch}
          onChange={(v) => { selectedBranch = v; }}
        />
      </div>
    {/if}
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

  {#if behindBranch}
    <div class="modal-form-group" role="radiogroup" aria-labelledby="checkout-behind-label">
      <div class="modal-field-label" id="checkout-behind-label">{t('checkoutCommit.behind', { count: behindBranch.behind })}</div>
      {#each BEHIND_CHOICES as { value, label } (value)}
        <label class="modal-radio">
          <input type="radio" name="co-behind" {value} bind:group={behindChoice} />
          <span>{t(label)}</span>
        </label>
      {/each}
    </div>
  {/if}

  <!-- The modal opens with the choice below, not growing for it (modal-motion.ts). -->
  {#if dirty === null}<span class="motion-wait" hidden></span>{/if}
  {#if dirty && !inPlace}
    <DirtyChoice value={dirtyOption} onChange={(v) => { dirtyOption = v; }} name="co-dirty" allowKeep />
  {/if}

  <div class="form-actions">
    <button onclick={onClose}>{t('common.cancel')}</button>
    {#if selectableBranches.length === 0 && remoteNames.length > 0}
      {@const rb = linkedRemoteBranches[remoteNames.indexOf(selectedRemote)]}
      <button class={discards ? 'danger-btn' : 'primary'} disabled={!ready} onclick={confirm}>{t('checkoutCommit.checkoutRemote', { name: rb.name })}</button>
    {:else}
      <button class={discards ? 'danger-btn' : 'primary'} disabled={!ready} onclick={confirm}>{t('checkoutCommit.checkout')}</button>
    {/if}
  </div>
</Modal>
