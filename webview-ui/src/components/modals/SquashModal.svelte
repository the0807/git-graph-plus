<script lang="ts">
  import ModalWarning from '../common/ModalWarning.svelte';
  import { toCommitListItem } from '../../lib/utils/commit-list-item';
  import { requestFromHost } from '../../lib/utils/host-request';
  import { REBASE_COMMITS_TIMEOUT_MS } from '../../lib/interactive-rebase';
  import { untrack, onMount } from 'svelte';
  import Modal from '../common/Modal.svelte';
  import CommitList from '../common/CommitList.svelte';
  import { t, tHtml } from '../../lib/i18n/index.svelte';
  import { getVsCodeApi } from '../../lib/vscode-api';
  import type { Commit } from '../../lib/types';
  import { buildDefaultSquashMessage, buildSquashTodos } from '../../lib/utils/squash';

  interface Props {
    /** Selected commits ordered oldest→newest (from getSquashChain). */
    chain: Commit[];
    /** Parent of the oldest selected commit — the rebase base. */
    base: string;
    /** True when any selected commit is already on the upstream. */
    hasPushedCommits: boolean;
    onClose: () => void;
  }

  let { chain, base, hasPushedCommits, onClose }: Props = $props();

  const vscode = getVsCodeApi();

  // The modal remounts per open, so capturing the initial combined message once
  // is intentional (untrack documents that to svelte-check).
  let editedMessage = $state(untrack(() => buildDefaultSquashMessage(chain)));

  // The full base..HEAD range; needed because `rebase -i base` replays every
  // commit in that range, so commits newer than the selection must be kept as
  // `pick`. Fetched on mount so it is ready by the time the user confirms.
  let rebaseCommits = $state<Commit[] | null>(null);

  const canSquash = $derived(rebaseCommits !== null && editedMessage.trim().length > 0);

  // The list couldn't be read (git failed or the host didn't answer).
  let loadFailed = $state(false);

  onMount(() => {
    const req = requestFromHost('rebaseCommitsData', requestId => ({ type: 'getRebaseCommits', payload: { base, requestId } }), REBASE_COMMITS_TIMEOUT_MS);
    req.promise.then(({ commits, failed }) => {
      if (failed) loadFailed = true;
      else rebaseCommits = commits;
    }, () => { loadFailed = true; });
    return req.cancel;
  });

  function submit() {
    if (!canSquash || !rebaseCommits) return;
    const selectedHashes = chain.map(c => c.hash);
    const todos = buildSquashTodos(rebaseCommits, selectedHashes, chain[0].hash, editedMessage);
    vscode.postMessage({ type: 'interactiveRebase', payload: { base, todos, squashCount: chain.length } });
    onClose();
  }
</script>

<Modal title={t('squash.title')} {onClose} wide>
  <p class="modal-desc">{t('squash.description', { count: String(chain.length) })}</p>
  <!-- N commits (source) → 1 commit (target). -->
  <div class="modal-context-card">
    <span class="modal-pill modal-pill--source"><i class="codicon codicon-git-commit"></i><span class="modal-pill-text">{t('common.commitCount', { count: String(chain.length) })}</span></span>
    <i class="codicon codicon-arrow-right" style="color: var(--text-secondary);"></i>
    <span class="modal-pill modal-pill--target"><i class="codicon codicon-git-commit"></i><span class="modal-pill-text">{t('common.commitCountOne')}</span></span>
  </div>

  <CommitList commits={[...chain].reverse().map(toCommitListItem)} label={t('squash.commits')} />

  <div class="modal-form-group">
    <label class="modal-field-label" for="squash-message">{t('squash.message')}</label>
    <textarea
      id="squash-message"
      class="modal-input squash-textarea"
      rows="8"
      bind:value={editedMessage}
    ></textarea>
  </div>

  {#if hasPushedCommits}
    <ModalWarning html={tHtml('squash.pushedWarning')} />
  {/if}

  <div class="form-actions">
    {#if loadFailed}
      <div class="squash-status">{t('common.commitsUnavailable')}</div>
    {:else if rebaseCommits === null}
      <div class="squash-status">
        <span class="spinner"></span>
        <span>{t('common.loadingCommits')}</span>
      </div>
    {/if}
    <button onclick={onClose}>{t('common.cancel')}</button>
    <button class="primary" onclick={submit} disabled={!canSquash}>{t('squash.squash')}</button>
  </div>
</Modal>

<style>
  .squash-textarea {
    width: 100%;
    min-height: 9em;
    resize: vertical;
    font-family: var(--vscode-editor-font-family, monospace);
    overflow-y: auto;
  }

  .squash-status {
    display: flex;
    align-items: center;
    gap: 5px;
    color: var(--text-secondary);
    margin-right: auto;
  }
</style>
