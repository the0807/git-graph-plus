<script lang="ts">
  import Modal from '../common/Modal.svelte';
  import WorktreeFolder from './WorktreeFolder.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { remoteBranchLabel, remoteBranchTip } from '../../lib/remote-address';
  import { worktreeIcon } from '../../lib/ref-badge';
  import type { BranchInWorktree } from '../../lib/stores/modals.svelte';
  import { defaultsStore } from '../../lib/stores/defaults.svelte';

  interface Props {
    upstream: string;
    /** The branch to pull into: the current one, or that of `worktree`. */
    branch: string;
    /** The other worktree that has the branch: it is fast-forwarded there. */
    worktree?: BranchInWorktree;
    onClose: () => void;
    onPull: (options: { rebase: boolean; stash: boolean }) => void;
  }

  let { upstream, branch, worktree, onClose, onPull }: Props = $props();
  let rebase = $state(defaultsStore.current.pull.rebase);
  let stash = $state(defaultsStore.current.pull.stash);
</script>

<Modal title={t('pull.title')} {onClose}>
  <p class="modal-desc">{worktree ? t('pull.descWorktree') : t('pull.desc')}</p>
  <div class="modal-context-card">
    <span use:tooltip={remoteBranchTip(upstream)} class="modal-pill modal-pill--source"><i class="codicon codicon-cloud"></i><span class="modal-pill-text">{remoteBranchLabel(upstream)}</span></span>
    <i class="codicon codicon-arrow-right modal-arrow"></i>
    <span use:tooltip={ifCut(branch)} class="modal-pill modal-pill--target"><i class="codicon codicon-{worktree ? worktreeIcon(worktree) : 'git-branch'}"></i><span class="modal-pill-text">{branch}</span></span>
  </div>
  {#if worktree}
    <WorktreeFolder displayPath={worktree.displayPath} />
  {:else}
    <div class="modal-form-group">
      <label class="modal-checkbox">
        <input type="checkbox" bind:checked={rebase} />
        <span>{t('pull.rebase')}</span>
        <span class="modal-flag-badge">--rebase</span>
      </label>
    </div>
    <div class="modal-form-group">
      <label class="modal-checkbox">
        <input type="checkbox" bind:checked={stash} />
        <span>{t('pull.stash')}</span>
        <span class="modal-flag-badge">--autostash</span>
      </label>
    </div>
  {/if}
  <div class="form-actions">
    <button onclick={onClose}>{t('common.cancel')}</button>
    <button class="primary" onclick={() => onPull({ rebase, stash })}>{t('pull.pull')}</button>
  </div>
</Modal>
