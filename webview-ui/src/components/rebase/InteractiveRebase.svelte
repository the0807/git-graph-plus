<script lang="ts">
  import { onMount } from 'svelte';
  import { tooltip } from '../../lib/actions/tooltip';
  import { t } from '../../lib/i18n/index.svelte';
  import { REBASE_COMMITS_TIMEOUT_MS } from '../../lib/interactive-rebase';
  import { canFold, type TodoEntry } from '../../lib/rebase-todos';
  import type { Commit } from '../../lib/types';
  import { requestDirtyState } from '../../lib/utils/dirty-check';
  import { shortHash } from '../../lib/utils/hash-abbrev.svelte';
  import { onHostMessage, requestFromHost } from '../../lib/utils/host-request';
  import { RebasePlan } from '../../lib/utils/rebase-plan.svelte';
  import { RebaseRowDrag } from '../../lib/utils/rebase-row-drag';
  import { followReorder } from '../../lib/utils/reorder-motion.svelte';
  import { isSubmitEnter } from '../../lib/utils/submit-enter';
  import { surfaceFailure } from '../../lib/utils/surface';
  import { getVsCodeApi, type ExtensionMessage } from '../../lib/vscode-api';
  import Modal from '../common/Modal.svelte';
  import ModalWarning from '../common/ModalWarning.svelte';
  import AutosquashSwitch from './AutosquashSwitch.svelte';
  import RebaseActionMenu from './RebaseActionMenu.svelte';
  import RebaseTodoRow from './RebaseTodoRow.svelte';

  interface Props {
    /** null = rebase from the root commit (`git rebase -i --root`). */
    base: string | null;
    branchName?: string;
    onClose: () => void;
  }

  let { base, branchName = 'HEAD', onClose }: Props = $props();

  const vscode = getVsCodeApi();

  const plan = new RebasePlan();
  let list = $state<HTMLElement>();
  const rowDrag = new RebaseRowDrag(plan, () => list);
  followReorder({
    list: () => list,
    ids: () => plan.todos.map(todo => todo.hash),
    still: () => (plan.dragIndex === null ? null : plan.todos[plan.dragIndex].hash),
  });
  let loading = $state(true);
  // The commits couldn't be read (git failed or the host didn't answer).
  let loadFailed = $state(false);
  // The row whose actions are open, and the badge that opened them.
  let menu = $state.raw<{ index: number; opener: HTMLElement } | null>(null);

  // Tracked uncommitted changes make `git rebase -i` refuse to start (#131).
  // Autostash is checked by default: unchecked, the rebase cannot run at all.
  let dirty = $state(false);
  let autostash = $state(true);
  let starting = false;
  let closed = false;
  const blocked = $derived(dirty && !autostash);
  const startTooltip = $derived(!plan.hasChanges ? t('rebase.noChanges') : blocked ? t('rebase.dirtyBlockedTooltip') : '');

  // Only the newest check may update `dirty`, so a slow older answer cannot
  // overwrite a newer one. A failed check counts as clean: git still refuses
  // a dirty rebase and reports it.
  let dirtySeq = 0;
  // Never rejects (a failed check reads as clean), so callers can `void` it.
  async function refreshDirty(): Promise<void> {
    const seq = ++dirtySeq;
    const result = await requestDirtyState().catch(() => false);
    if (seq === dirtySeq) dirty = result;
  }

  onMount(() => {
    function handleMessage(msg: ExtensionMessage) {
      // The panel refreshes the graph after any working-tree change (logData)
      // or ref change such as a commit or stash (fullRefresh), so changes made
      // elsewhere update the warning live.
      if (msg?.type === 'logData' || msg?.type === 'fullRefresh') { void refreshDirty(); return; }
    }
    const stopListening = onHostMessage(handleMessage);
    const req = requestFromHost('rebaseCommitsData', requestId => ({ type: 'getRebaseCommits', payload: { base, requestId } }), REBASE_COMMITS_TIMEOUT_MS);
    req.promise.then(({ commits, failed }) => {
      if (failed) { loading = false; loadFailed = true; return; }
      const picks: TodoEntry[] = commits.map((c: Commit) => ({
        action: 'pick' as const,
        hash: c.hash,
        subject: c.subject,
        body: c.body,
        author: c.author?.name,
        authorEmail: c.author?.email,
        date: c.author?.date,
      }));
      loading = false;
      plan.load(picks);
    }, () => { loading = false; loadFailed = true; });
    void refreshDirty();

    function handleClickOutside() {
      menu = null;
    }
    window.addEventListener('click', handleClickOutside);
    window.addEventListener('keydown', handleKeydown);

    return () => {
      closed = true;
      rowDrag.end();
      stopListening();
      req.cancel();
      window.removeEventListener('click', handleClickOutside);
      window.removeEventListener('keydown', handleKeydown);
    };
  });

  async function execute() {
    if (starting || !plan.hasChanges || blocked) return;
    starting = true;
    // Re-check right before starting: the last refresh may predate the click.
    await refreshDirty();
    // Cancelled while the check ran.
    if (closed) return;
    if (blocked) { starting = false; return; }
    const todos = plan.todos.map(t => ({
      action: t.action,
      hash: t.hash,
      subject: t.subject,
      message: t.newMessage,
    }));
    vscode.postMessage({
      type: 'interactiveRebase',
      payload: { base, todos, ...(dirty && autostash ? { autostash: true } : {}) },
    });
    onClose();
  }

  function handleKeydown(e: KeyboardEvent) {
    if (loading || plan.todos.length === 0) return;

    // Ctrl/Cmd+Enter starts the rebase, even while editing a message.
    if (isSubmitEnter(e) && (e.ctrlKey || e.metaKey)) {
      if (plan.hasChanges) { e.preventDefault(); surfaceFailure(execute()); }
      return;
    }

    // Don't hijack typing inside the reword/squash message editors.
    const target = e.target as HTMLElement | null;
    if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

    if (plan.handleKey(e)) menu = null;
  }
</script>

<Modal title={t('rebase.title')} {onClose} wide fillBody>
  {#if loading}
    <div class="rebase-loading motion-wait"><span class="spinner"></span> {t('common.loadingCommits')}</div>
  {:else if loadFailed}
    <div class="rebase-empty motion-content">{t('common.commitsUnavailable')}</div>
  {:else if plan.todos.length === 0}
    <div class="rebase-empty motion-content">{t('rebase.noCommits')}</div>
  {:else}
    <p class="modal-desc motion-content">{t('rebase.desc')}</p>
    <div class="modal-context-card motion-content">
      <span use:tooltip={branchName} class="modal-pill modal-pill--source"><i class="codicon codicon-git-branch"></i><span class="modal-pill-text">{branchName}</span></span>
      <i class="codicon codicon-arrow-right modal-arrow"></i>
      <span use:tooltip={base ?? t('rebase.rootBaseTooltip')} class="modal-pill modal-pill--target"><i class="codicon codicon-git-commit"></i><span class="modal-pill-text">{base ? shortHash(base) : t('rebase.rootBase')}</span></span>
    </div>
    <div class="rebase-header motion-content">
      <span class="rebase-count">{plan.todos.length === 1 ? t('common.commitCountOne') : t('common.commitCount', { count: String(plan.todos.length) })}</span>
      <span class="rebase-hint">{t('rebase.instructions')}</span>
      <span class="rebase-kbd-hint" use:tooltip={t('rebase.keyboardHint')}>
        <i class="codicon codicon-keyboard"></i>
      </span>
    </div>

    {#if plan.canAutosquash}
      <AutosquashSwitch checked={plan.autosquash} onChange={(on) => plan.setAutosquash(on)} />
    {/if}

    <div class="todo-list motion-content" bind:this={list} role="list">
      {#each plan.todos as todo, index (todo.hash)}
        <RebaseTodoRow
          {todo}
          {index}
          bind:newMessage={plan.todos[index].newMessage}
          role={plan.squashGroups[index]}
          selected={plan.selectedIndex === index}
          dragging={plan.dragIndex === index}
          onSelect={() => { plan.selectedIndex = index; }}
          onOpenMenu={(opener) => { menu = menu?.index === index ? null : { index, opener }; }}
          onPointerDown={(e) => rowDrag.pointerDown(e, index)}
        />
      {/each}
    </div>

    {#if menu}
      {@const { index, opener } = menu}
      {#key index}
        <RebaseActionMenu
          active={plan.todos[index]?.action}
          foldable={canFold(plan.todos, index)}
          {opener}
          onPick={(action) => { plan.setAction(index, action); menu = null; }}
          onClose={() => { menu = null; }}
        />
      {/key}
    {/if}

    <div class="modal-footer motion-content">
      {#if plan.dropCount > 0}
        <ModalWarning text={t('rebase.dropWarning', { count: String(plan.dropCount) })} tone="danger" class="rebase-drop-warning" />
      {/if}

      {#if dirty}
        <div class="modal-form-group rebase-autostash">
          <label class="modal-checkbox">
            <input type="checkbox" bind:checked={autostash} />
            <span>{t('rebase.autostash')}</span>
            <span class="modal-flag-badge">--autostash</span>
          </label>
        </div>
        <ModalWarning text={autostash ? t('rebase.dirtyAutostash') : t('rebase.dirtyBlocked')} />
      {/if}

      <div class="form-actions">
        <button onclick={onClose}>{t('common.cancel')}</button>
        <button
          class="primary"
          disabled={!plan.hasChanges || blocked}
          use:tooltip={startTooltip}
          onclick={() => { surfaceFailure(execute()); }}
        >{t('rebase.start')}</button>
      </div>
    </div>
  {/if}
</Modal>

<style>
  .rebase-loading, .rebase-empty {
    padding: 24px;
    text-align: center;
    color: var(--text-secondary);
    font-size: inherit;
  }

  .rebase-header {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 10px;
  }

  .rebase-count {
    font-size: 11px;
    font-weight: 600;
    color: var(--text-primary);
    background: rgba(128, 128, 128, 0.15);
    padding: 2px 8px;
    border-radius: 10px;
  }

  .rebase-hint {
    font-size: 11px;
    color: var(--text-secondary);
  }

  .rebase-kbd-hint {
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    color: var(--text-secondary);
    cursor: help;
  }

  .rebase-kbd-hint .codicon {
    font-size: 14px;
  }

  /* Same gap below the todo list as the context card leaves in other modals. */
  .rebase-autostash {
    margin-top: 14px;
  }

  /* Takes whatever height the modal (max 80vh) has left, so only the list
     scrolls; below ~4 rows the modal body scrolls instead. */
  .todo-list {
    /* Its rows' offsets are read from it (rebase-row-drag.ts). */
    position: relative;
    flex-shrink: 1;
    min-height: 120px;
    overflow-y: auto;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-box);
  }

  :global(.rebase-drop-warning) {
    margin-top: 10px;
  }

  /* The shared .form-actions, a little closer to the list above. */
  .form-actions {
    margin-top: 12px;
  }
</style>
