<script lang="ts">
  import { untrack } from 'svelte';
  import Modal from '../common/Modal.svelte';
  import CommitRangeList from '../common/CommitRangeList.svelte';
  import WorktreeFolder from './WorktreeFolder.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { remoteBranchLabel, remoteBranchTip } from '../../lib/remote-address';
  import { worktreeIcon } from '../../lib/ref-badge';
  import type { BranchInWorktree } from '../../lib/stores/modals.svelte';
  import { headRef, REMOTES_PREFIX } from '../../../../src/git/ref-names';

  interface Props {
    localBranch: string;
    remote: string;
    /** Whether the local branch is the one currently checked out. */
    isCurrentBranch: boolean;
    /** Opened on the way to a checkout: start with checkout on. */
    checkout?: boolean;
    /** The other worktree that has the branch: it is fast-forwarded there. */
    worktree?: BranchInWorktree;
    onClose: () => void;
    onConfirm: (noCheckout: boolean) => void;
  }

  let { localBranch, remote, isCurrentBranch, checkout = false, worktree, onClose, onConfirm }: Props = $props();

  // A non-current branch is updated in place (no checkout) unless the user
  // asked to check it out. The modal is remounted each time it opens, so
  // capturing the initial prop values is correct.
  let noCheckout = $state(untrack(() => !!worktree || (!isCurrentBranch && !checkout)));

  const title = $derived(noCheckout || isCurrentBranch ? t('fastForward.titleNoCheckout') : t('fastForward.title'));
  const desc = $derived(worktree ? t('fastForward.descWorktree')
    : isCurrentBranch ? t('fastForward.descCurrent')
    : noCheckout ? t('fastForward.descNoCheckout') : t('fastForward.desc'));

  /** Whether there are commits to list: a list takes the wide size. */
  let listed = $state(false);
</script>

<Modal {title} {onClose} wide={listed}>
  <p class="modal-desc">{desc}</p>
  <div class="modal-context-card">
    <span use:tooltip={remoteBranchTip(remote)} class="modal-pill modal-pill--source"><i class="codicon codicon-cloud"></i><span class="modal-pill-text">{remoteBranchLabel(remote)}</span></span>
    <i class="codicon codicon-arrow-right modal-arrow"></i>
    <span use:tooltip={ifCut(localBranch)} class="modal-pill modal-pill--target"><i class="codicon codicon-{worktree ? worktreeIcon(worktree) : 'git-branch'}"></i><span class="modal-pill-text">{localBranch}</span></span>
  </div>
  {#if worktree}
    <WorktreeFolder displayPath={worktree.displayPath} />
  {/if}
  <CommitRangeList range={{ kind: 'between', from: headRef(localBranch), to: REMOTES_PREFIX + remote }} label={t('fastForward.commits')} onLoad={commits => { listed = !!commits?.length; }} />
  {#if !isCurrentBranch && !worktree}
    <div class="modal-form-group">
      <label class="modal-checkbox">
        <input type="checkbox" bind:checked={noCheckout} />
        <span>{t('fastForward.noCheckout')}</span>
      </label>
    </div>
  {/if}
  <div class="form-actions">
    <button onclick={onClose}>{t('common.cancel')}</button>
    <button class="primary" onclick={() => onConfirm(noCheckout)}>{title}</button>
  </div>
</Modal>
