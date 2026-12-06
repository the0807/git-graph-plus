<script lang="ts">
  import { onMount } from 'svelte';
  import Modal from '../common/Modal.svelte';
  import ConflictFilesPopover from '../common/ConflictFilesPopover.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { tooltip } from '../../lib/actions/tooltip';
  import { getVsCodeApi } from '../../lib/vscode-api';
  import { defaultsStore } from '../../lib/stores/defaults.svelte';

  export interface CherryPickCommit { hash: string; abbreviatedHash: string; subject: string }

  interface Props {
    /** Commits to apply, ordered oldest→newest (the order git replays them). */
    commits: CherryPickCommit[];
    branch: string;
    onClose: () => void;
    onCherryPick: (options: { noCommit: boolean; pushAfter: boolean }) => void;
  }

  let { commits, branch, onClose, onCherryPick }: Props = $props();
  // Display newest→oldest to match the graph's top-down ordering.
  const displayCommits = $derived([...commits].reverse());
  let noCommit = $state(defaultsStore.current.cherryPick.noCommit);
  let pushAfter = $state(defaultsStore.current.cherryPick.pushAfter);
  let cherryPickBtn: HTMLButtonElement | undefined = $state();
  let conflictPrediction = $state<{ hasConflict: boolean; files: string[] } | null>(null);

  onMount(() => {
    cherryPickBtn?.focus();
    const vscode = getVsCodeApi();
    const requestId = `cp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    // Replayed in order like `git cherry-pick a b c`, so a commit building on
    // an earlier selected one isn't flagged.
    vscode.postMessage({ type: 'predictCherryPickConflicts', payload: { commits: commits.map(c => c.hash), requestId } });
    // Bound the wait. If the backend can't compute a prediction (e.g. the
    // merge-tree call fails), no `conflictPrediction` message will arrive
    // and the spinner would otherwise spin forever. After 5s, fall back to
    // "no conflict known" so the user can still proceed.
    const timeoutId = window.setTimeout(() => {
      if (conflictPrediction === null) {
        conflictPrediction = { hasConflict: false, files: [] };
      }
      window.removeEventListener('message', handler);
    }, 5000);
    const handler = (event: MessageEvent) => {
      if (event.data.type !== 'conflictPrediction') { return; }
      // Reject stale responses from prior mounts (modal closed and reopened before reply arrived).
      if (event.data.payload?.requestId !== requestId) { return; }
      conflictPrediction = event.data.payload;
      window.clearTimeout(timeoutId);
      window.removeEventListener('message', handler);
    };
    window.addEventListener('message', handler);
    return () => {
      window.clearTimeout(timeoutId);
      window.removeEventListener('message', handler);
    };
  });
</script>

<Modal title={t('cherryPick.title')} {onClose}>
  <p class="modal-desc">{commits.length > 1 ? t('cherryPick.descMultiple') : t('cherryPick.desc')}</p>
  <div class="modal-context-card">
    {#if commits.length > 1}
      <span class="modal-pill modal-pill--target"><i class="codicon codicon-git-commit"></i><span class="modal-pill-text">{t('cherryPick.commitCount', { count: String(commits.length) })}</span></span>
    {:else}
      <span use:tooltip={commits[0]?.hash} class="modal-pill modal-pill--target"><i class="codicon codicon-git-commit"></i><span class="modal-pill-text">{commits[0]?.abbreviatedHash}</span></span>
    {/if}
    <i class="codicon codicon-arrow-right" style="color: var(--text-secondary);"></i>
    <span use:tooltip={branch} class="modal-pill modal-pill--source"><i class="codicon codicon-git-branch"></i><span class="modal-pill-text">{branch}</span></span>
  </div>
  <!-- Same list as the Squash modal: short SHA + subject, newest first. -->
  <div class="cp-commit-list">
    {#each displayCommits as c (c.hash)}
      <div class="cp-commit-row">
        <span use:tooltip={c.hash} class="modal-pill modal-pill--target">
          <i class="codicon codicon-git-commit"></i>
          <span class="modal-pill-text">{c.abbreviatedHash}</span>
        </span>
        <span class="cp-commit-subject" use:tooltip={c.subject}>{c.subject}</span>
      </div>
    {/each}
  </div>
  <div class="modal-form-group">
    <label class="modal-checkbox">
      <input type="checkbox" bind:checked={noCommit} />
      <span>{t('cherryPick.noCommit')}</span>
    </label>
  </div>
  {#if !noCommit}
    <div class="modal-form-group">
      <label class="modal-checkbox">
        <input type="checkbox" bind:checked={pushAfter} />
        <span>{t('cherryPick.pushAfter')}</span>
      </label>
    </div>
  {/if}
  <div class="form-actions">
    <div class="conflict-status" class:is-warning={conflictPrediction?.hasConflict} class:is-success={conflictPrediction !== null && !conflictPrediction?.hasConflict}>
      {#if conflictPrediction === null}
        <span class="spinner"></span>
        <span>{t('cherryPick.checkingConflicts')}</span>
      {:else if conflictPrediction.hasConflict}
        <ConflictFilesPopover files={conflictPrediction.files}>
          <i class="codicon codicon-warning"></i>
          <span>{t('cherryPick.conflictWarning', { count: String(conflictPrediction.files.length) })}</span>
        </ConflictFilesPopover>
      {:else}
        <i class="codicon codicon-check modal-status-check"></i>
        <span>{t('cherryPick.noConflict')}</span>
      {/if}
    </div>
    <button onclick={onClose}>{t('common.cancel')}</button>
    <button class="primary" bind:this={cherryPickBtn} onclick={() => onCherryPick({ noCommit, pushAfter: !noCommit && pushAfter })}>{t('cherryPick.cherryPick')}</button>
  </div>
</Modal>

<style>
  .cp-commit-list {
    display: flex;
    flex-direction: column;
    gap: 4px;
    max-height: 9em;
    overflow-y: auto;
    margin-bottom: 12px;
  }
  .cp-commit-row {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .cp-commit-subject {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-secondary);
  }
  .conflict-status {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: inherit;
    margin-right: auto;
    color: var(--text-secondary);
  }

  .conflict-status.is-warning { color: var(--status-warning); }
  .conflict-status.is-success { color: var(--status-success); }
</style>
