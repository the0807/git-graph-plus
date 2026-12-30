<script lang="ts">
  import ModalWarning from '../common/ModalWarning.svelte';
  import RebaseAutostashChoice from '../common/RebaseAutostashChoice.svelte';
  import { toCommitListItem } from '../../lib/utils/commit-list-item';
  import { requestFromHost } from '../../lib/utils/host-request';
  import { REBASE_COMMITS_TIMEOUT_MS } from '../../lib/interactive-rebase';
  import { untrack, onMount } from 'svelte';
  import Modal from '../common/Modal.svelte';
  import CommitList from '../common/CommitList.svelte';
  import { t, tHtml } from '../../lib/i18n/index.svelte';
  import type { Commit } from '../../lib/types';
  import { RebaseAutostash } from '../../lib/utils/rebase-autostash.svelte';
  import { surfaceFailure } from '../../lib/utils/surface';
  import { buildDefaultSquashMessage, buildSquashTodos, type SquashTodo } from '../../lib/utils/squash';

  interface Props {
    /** Selected commits ordered oldest→newest (from getSquashChain). */
    chain: Commit[];
    /** Parent of the oldest selected commit — the rebase base. */
    base: string;
    /** True when any selected commit is already on the upstream. */
    hasPushedCommits: boolean;
    onClose: () => void;
    /** The rebase todos that fold the selection into its oldest commit, and what
     *  the rebase does with uncommitted changes. */
    onSquash: (todos: SquashTodo[], options: { autostash?: true }) => void;
  }

  let { chain, base, hasPushedCommits, onClose, onSquash }: Props = $props();

  // The modal remounts per open, so capturing the initial combined message once
  // is intentional (untrack documents that to svelte-check).
  let editedMessage = $state(untrack(() => buildDefaultSquashMessage(chain)));

  // The full base..HEAD range; needed because `rebase -i base` replays every
  // commit in that range, so commits newer than the selection must be kept as
  // `pick`. Fetched on mount so it is ready by the time the user confirms.
  let rebaseCommits = $state<Commit[] | null>(null);

  const changes = new RebaseAutostash();
  let starting = false;
  let closed = false;

  const canSquash = $derived(rebaseCommits !== null && editedMessage.trim().length > 0 && !changes.blocked);

  // The list couldn't be read (git failed or the host didn't answer).
  let loadFailed = $state(false);

  onMount(() => {
    const stopWatching = changes.watch();
    const req = requestFromHost('rebaseCommitsData', requestId => ({ type: 'getRebaseCommits', payload: { base, requestId } }), REBASE_COMMITS_TIMEOUT_MS);
    req.promise.then(({ commits, failed }) => {
      if (failed) loadFailed = true;
      else rebaseCommits = commits;
    }, () => { loadFailed = true; });
    return () => {
      closed = true;
      stopWatching();
      req.cancel();
    };
  });

  async function submit() {
    if (starting || !canSquash || !rebaseCommits) return;
    starting = true;
    // Check again right before starting: the last answer may predate the click.
    await changes.refresh();
    if (closed) return;
    if (!canSquash) { starting = false; return; }
    const selectedHashes = chain.map(c => c.hash);
    const todos = buildSquashTodos(rebaseCommits, selectedHashes, chain[0].hash, editedMessage);
    onSquash(todos, changes.payload);
  }
</script>

<Modal title={t('squash.title')} {onClose} wide>
  <p class="modal-desc">{t('squash.description', { count: String(chain.length) })}</p>
  <!-- N commits (source) → 1 commit (target). -->
  <div class="modal-context-card">
    <span class="modal-pill modal-pill--source"><i class="codicon codicon-git-commit"></i><span class="modal-pill-text">{t('common.commitCount', { count: String(chain.length) })}</span></span>
    <i class="codicon codicon-arrow-right modal-arrow"></i>
    <span class="modal-pill modal-pill--target"><i class="codicon codicon-git-commit"></i><span class="modal-pill-text">{t('common.commitCountOne')}</span></span>
  </div>

  <CommitList commits={[...chain].reverse().map(toCommitListItem)} label={t('squash.commits')} />

  <div class="modal-form-group">
    <label class="modal-field-label" for="squash-message">{t('squash.message')}</label>
    <textarea
      id="squash-message"
      class="modal-input modal-message"
      rows="8"
      bind:value={editedMessage}
    ></textarea>
  </div>

  <div class="modal-footer">
    {#if hasPushedCommits}
      <ModalWarning html={tHtml('squash.pushedWarning')} />
    {/if}

    <RebaseAutostashChoice {changes} />

    <div class="form-actions">
      {#if loadFailed}
        <div class="modal-status">{t('common.commitsUnavailable')}</div>
      {:else if rebaseCommits === null}
        <div class="modal-status motion-wait">
          <span class="spinner"></span>
          <span>{t('common.loadingCommits')}</span>
        </div>
      {/if}
      <button onclick={onClose}>{t('common.cancel')}</button>
      <button class="primary" onclick={() => { surfaceFailure(submit()); }} disabled={!canSquash}>{t('squash.squash')}</button>
    </div>
  </div>
</Modal>
