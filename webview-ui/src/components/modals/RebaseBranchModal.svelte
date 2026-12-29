<script lang="ts">
  import ModalWarning from '../common/ModalWarning.svelte';
  import { onMount } from 'svelte';
  import { predictConflicts, type ConflictPrediction } from '../../lib/utils/conflict-prediction';
  import Modal from '../common/Modal.svelte';
  import CommitRangeList from '../common/CommitRangeList.svelte';
  import ConflictStatus from './ConflictStatus.svelte';
  import { t, tHtml } from '../../lib/i18n/index.svelte';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { defaultsStore } from '../../lib/stores/defaults.svelte';
  import { refPill } from '../../lib/ref-pill';

  interface Props {
    branch: string;
    onto: string;
    onClose: () => void;
    onRebase: (options: { autostash: boolean; pushAfter: boolean }) => void;
  }

  let { branch, onto, onClose, onRebase }: Props = $props();
  const branchPill = $derived(refPill(branch));
  const ontoPill = $derived(refPill(onto));
  let autostash = $state(defaultsStore.current.rebase.autostash);
  let pushAfter = $state(defaultsStore.current.rebase.pushAfter);
  let rebaseBtn: HTMLButtonElement | undefined = $state();

  let conflictPrediction = $state<ConflictPrediction | null>(null);

  onMount(() => {
    rebaseBtn?.focus();
    return predictConflicts(requestId => ({ type: 'predictConflicts', payload: { ours: 'HEAD', theirs: onto, mode: 'rebase', requestId } }), p => { conflictPrediction = p; });
  });

  /** Whether there are commits to list: a list takes the wide size. */
  let listed = $state(false);
</script>

<Modal title={t('rebaseBranch.title')} {onClose} wide={listed}>
  <p class="modal-desc">{t('rebaseBranch.desc')}</p>
  <div class="modal-context-card">
    <span use:tooltip={branchPill.tip ?? ifCut(branchPill.label)} class="modal-pill modal-pill--source"><i class="codicon codicon-{branchPill.icon}"></i><span class="modal-pill-text">{branchPill.label}</span></span>
    <i class="codicon codicon-arrow-right modal-arrow"></i>
    <span use:tooltip={ontoPill.tip ?? ifCut(ontoPill.label)} class="modal-pill modal-pill--target"><i class="codicon codicon-{ontoPill.icon}"></i><span class="modal-pill-text">{ontoPill.label}</span></span>
  </div>
  <CommitRangeList range={{ kind: 'rebase', onto, branch: 'HEAD' }} label={t('rebaseBranch.commits')} emptyText={t('rebase.noCommits')} onLoad={commits => { listed = !!commits?.length; }} />
  <div class="modal-form-group">
    <label class="modal-checkbox">
      <input type="checkbox" bind:checked={autostash} />
      <span>{t('rebase.autostash')}</span>
      <span class="modal-flag-badge">--autostash</span>
    </label>
  </div>
  <div class="modal-form-group">
    <label class="modal-checkbox">
      <input type="checkbox" bind:checked={pushAfter} />
      <span>{t('rebase.pushAfter')}</span>
      <span class="modal-flag-badge">--force-with-lease</span>
      <span class="modal-flag-badge">--force-if-includes</span>
    </label>
  </div>
  <div class="modal-footer">
    {#if pushAfter}
      <ModalWarning html={tHtml('rebase.pushAfterWarning')} />
    {/if}
    <div class="form-actions">
      <ConflictStatus prediction={conflictPrediction} operation="rebase" />
      <button onclick={onClose}>{t('common.cancel')}</button>
      <button class="primary" bind:this={rebaseBtn} onclick={() => onRebase({ autostash, pushAfter })}>{t('rebaseBranch.rebase')}</button>
    </div>
  </div>
</Modal>

