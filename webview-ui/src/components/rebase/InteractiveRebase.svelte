<script lang="ts">
  import ModalWarning from '../common/ModalWarning.svelte';
  import { onHostMessage, requestFromHost } from '../../lib/utils/host-request';
  import { REBASE_COMMITS_TIMEOUT_MS } from '../../lib/interactive-rebase';
  import type { ExtensionMessage } from '../../lib/vscode-api';
  import { shortHash } from '../../lib/utils/hash-abbrev.svelte';
  import { onMount, tick, untrack } from 'svelte';
  import { getVsCodeApi } from '../../lib/vscode-api';
  import { t } from '../../lib/i18n/index.svelte';
  import type { Commit } from '../../lib/types';
  import Modal from '../common/Modal.svelte';
  import CommitMeta from '../common/CommitMeta.svelte';
  import { tooltip } from '../../lib/actions/tooltip';
  import { applyAutosquash, hasAutosquashTargets } from '../../lib/autosquash';
  import { requestDirtyState } from '../../lib/utils/dirty-check';

  interface Props {
    /** null = rebase from the root commit (`git rebase -i --root`). */
    base: string | null;
    branchName?: string;
    baseSubject?: string;
    onClose: () => void;
  }

  let { base, branchName = 'HEAD', onClose }: Props = $props();

  const vscode = getVsCodeApi();

  interface TodoEntry {
    action: 'pick' | 'squash' | 'fixup' | 'reword' | 'edit' | 'drop';
    hash: string;
    subject: string;
    body: string;
    author?: string;
    authorEmail?: string;
    /** Author date (ISO string). */
    date?: string;
    newMessage?: string;
    /** From an `amend!` commit: replaces the group's message (git `fixup -C`). */
    amendMessage?: string;
  }

  let todos = $state<TodoEntry[]>([]);
  let initialOrder = $state<string[]>([]);
  let loading = $state(true);
  // The commits couldn't be read (git failed or the host didn't answer).
  let loadFailed = $state(false);
  let dragIndex = $state<number | null>(null);
  // Row targeted by keyboard shortcuts. Highlighted via the `selected` class.
  let selectedIndex = $state(0);
  let showActionMenu = $state<number | null>(null);
  let dropdownPos = $state<{ x: number; y: number }>({ x: 0, y: 0 });

  const ACTIONS: Array<{ value: TodoEntry['action']; icon: string; label: string; color: string }> = [
    { value: 'pick', icon: 'check', label: 'Pick', color: 'var(--action-green)' },
    { value: 'reword', icon: 'edit', label: 'Reword', color: 'var(--action-blue)' },
    { value: 'edit', icon: 'debug-pause', label: 'Edit', color: 'var(--action-purple)' },
    { value: 'squash', icon: 'fold', label: 'Squash', color: 'var(--action-orange)' },
    { value: 'fixup', icon: 'fold-down', label: 'Fixup', color: 'var(--action-orange)' },
    { value: 'drop', icon: 'trash', label: 'Drop', color: 'var(--action-red)' },
  ];

  const dropCount = $derived(todos.filter(t => t.action === 'drop').length);

  const orderChanged = $derived(
    todos.length === initialOrder.length &&
    todos.some((t, i) => t.hash !== initialOrder[i])
  );

  const hasChanges = $derived(todos.some(t => t.action !== 'pick') || orderChanged);

  // Tracked uncommitted changes make `git rebase -i` refuse to start (#131).
  // Autostash is checked by default: unchecked, the rebase cannot run at all.
  let dirty = $state(false);
  let autostash = $state(true);
  let starting = false;
  const blocked = $derived(dirty && !autostash);
  const startTooltip = $derived(!hasChanges ? t('rebase.noChanges') : blocked ? t('rebase.dirtyBlockedTooltip') : '');

  // Only the newest check may update `dirty`, so a slow older answer cannot
  // overwrite a newer one. A failed check counts as clean: git still refuses
  // a dirty rebase and reports it.
  let dirtySeq = 0;
  async function refreshDirty(): Promise<void> {
    const seq = ++dirtySeq;
    const result = await requestDirtyState().catch(() => false);
    if (seq === dirtySeq) dirty = result;
  }

  // Original, freshly-loaded todo list (all `pick`, source order). Kept so the
  // autosquash toggle can restore it without re-fetching.
  let originalTodos = $state<TodoEntry[]>([]);
  let autosquashOn = $state(false);
  const canAutosquash = $derived(hasAutosquashTargets(originalTodos));

  // Rebuild the rendered list from the untouched `originalTodos` snapshot.
  function rebuildTodos(on: boolean) {
    autosquashOn = on;
    todos = on
      ? applyAutosquash(originalTodos)
      : originalTodos.map(t => ({ ...t }));
  }

  const squashGroups = $derived(todos.map((todo, i) => {
    const isSquashLike = (entry?: TodoEntry) => entry?.action === 'squash' || entry?.action === 'fixup';
    if (isSquashLike(todo)) return 'squash-member';
    if (isSquashLike(todos[i + 1])) return 'squash-target';
    return 'none';
  }));

  function autoresize(node: HTMLTextAreaElement) {
    function resize() {
      node.style.height = 'auto';
      // box-sizing is border-box, and scrollHeight leaves the border out: add
      // it, or a single line is 2px short and shows a scrollbar.
      const border = node.offsetHeight - node.clientHeight;
      const wanted = node.scrollHeight + border;
      node.style.height = wanted + 'px';
      // Scroll only once the text outgrows max-height.
      const max = parseFloat(getComputedStyle(node).maxHeight);
      node.style.overflowY = Number.isFinite(max) && wanted > max ? 'auto' : 'hidden';
    }
    // Defer initial resize until after value binding is applied
    tick().then(resize);
    node.addEventListener('input', resize);
    return {
      destroy() { node.removeEventListener('input', resize); },
      update() { tick().then(resize); },
    };
  }

  function fullMessage(todo: TodoEntry): string {
    return todo.body ? `${todo.subject}\n\n${todo.body}` : todo.subject;
  }

  function squashGroupMessage(startIndex: number): string {
    let parts: string[] = [];
    let i = startIndex;
    parts.push(fullMessage(todos[i]));
    i++;
    while (i < todos.length && (todos[i].action === 'squash' || todos[i].action === 'fixup')) {
      if (todos[i].action === 'squash') {
        parts.push(fullMessage(todos[i]));
      } else if (todos[i].amendMessage) {
        // amend! (git `fixup -C`): its message replaces everything so far.
        parts = [todos[i].amendMessage!];
      }
      i++;
    }
    return parts.join('\n\n');
  }

  /** Fingerprint of a squash group — changes when members or their actions change. */
  function squashFingerprint(startIndex: number): string {
    let i = startIndex;
    let fp = todos[i].hash;
    i++;
    while (i < todos.length && (todos[i].action === 'squash' || todos[i].action === 'fixup')) {
      fp += '|' + todos[i].hash + ':' + todos[i].action;
      i++;
    }
    return fp;
  }

  // Keyed by the squash-target's commit hash, not its list index: a drag
  // reorder moves a group to a different index, and an index-keyed map would
  // then compare against whatever group used to sit there and wrongly "reset"
  // the user's manually edited combined message. The hash is stable across
  // reordering, so the edit survives unless the group's composition changes.
  const groupPrints = $state<Record<string, string>>({});

  $effect.pre(() => {
    // Re-run when the list shape changes…
    void todos;
    void squashGroups;
    // …but don't track the writes below, or mutating todos[i].newMessage here
    // would re-trigger this same effect (read→write→read) and, when the whole
    // list is replaced on an autosquash toggle, spin into an update-depth loop
    // that wedges the component (only native controls keep working).
    untrack(() => {
      let i = 0;
      while (i < todos.length) {
        const todo = todos[i];
        const role = squashGroups[i];
        if (role === 'squash-target') {
          const fp = squashFingerprint(i);
          if (groupPrints[todo.hash] !== fp) {
            // Group composition changed — reset to new combined message
            groupPrints[todo.hash] = fp;
            todos[i].newMessage = squashGroupMessage(i);
          } else if (todo.newMessage === undefined) {
            // First time — initialize
            todos[i].newMessage = squashGroupMessage(i);
          }
          // Clear message on squash members
          i++;
          while (i < todos.length && (todos[i].action === 'squash' || todos[i].action === 'fixup')) {
            todos[i].newMessage = undefined;
            i++;
          }
          continue;
        }
        if (todo.action !== 'reword' && todo.newMessage !== undefined) {
          todos[i].newMessage = undefined;
        }
        i++;
      }
    });
  });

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
      initialOrder = commits.map((c: Commit) => c.hash);
      // Snapshot for autosquash input / source-order restore (never rendered,
      // never mutated).
      originalTodos = picks;
      loading = false;
      // Autosquash is on by default when fixup!/squash! commits are present;
      // the modal is a preview, so nothing is applied until "Start Rebase".
      rebuildTodos(hasAutosquashTargets(picks));
    }, () => { loading = false; loadFailed = true; });
    void refreshDirty();

    function handleClickOutside() {
      showActionMenu = null;
    }
    window.addEventListener('click', handleClickOutside);
    window.addEventListener('keydown', handleKeydown);

    return () => {
      stopListening();
      req.cancel();
      window.removeEventListener('click', handleClickOutside);
      window.removeEventListener('keydown', handleKeydown);
    };
  });

  function setAction(index: number, action: TodoEntry['action']) {
    todos[index].action = action;
    if (action === 'reword') {
      todos[index].newMessage = fullMessage(todos[index]);
    } else {
      todos[index].newMessage = undefined;
    }
    showActionMenu = null;
  }

  function moveUp(index: number) {
    if (index <= 0) return;
    const item = todos.splice(index, 1)[0];
    todos.splice(index - 1, 0, item);
    todos = [...todos];
    guardFirstItem();
  }

  function moveDown(index: number) {
    if (index >= todos.length - 1) return;
    const item = todos.splice(index, 1)[0];
    todos.splice(index + 1, 0, item);
    todos = [...todos];
    guardFirstItem();
  }

  // The selection follows the dragged row, as it does for Shift+↑/↓.
  function handleDragStart(index: number) {
    dragIndex = index;
    selectedIndex = index;
  }

  function handleDragOver(e: DragEvent, index: number) {
    e.preventDefault();
    if (dragIndex === null || dragIndex === index) return;
    const item = todos.splice(dragIndex, 1)[0];
    todos.splice(index, 0, item);
    todos = [...todos];
    dragIndex = index;
    selectedIndex = index;
    guardFirstItem();
  }

  function handleDragEnd() {
    dragIndex = null;
  }

  function guardFirstItem() {
    const first = todos[0];
    if (first && (first.action === 'squash' || first.action === 'fixup')) {
      todos[0] = { ...first, action: 'pick', newMessage: undefined };
    }
  }

  async function execute() {
    if (starting || !hasChanges || blocked) return;
    starting = true;
    // Re-check right before starting: the last refresh may predate the click.
    await refreshDirty();
    if (blocked) { starting = false; return; }
    const allTodos = todos.map(t => ({
      action: t.action,
      hash: t.hash,
      subject: t.subject,
      message: t.newMessage,
    }));
    vscode.postMessage({
      type: 'interactiveRebase',
      payload: { base, todos: allTodos, ...(dirty && autostash ? { autostash: true } : {}) },
    });
    onClose();
  }

  function getActionInfo(action: TodoEntry['action']) {
    return ACTIONS.find(a => a.value === action) ?? ACTIONS[0];
  }

  // Single-key shortcuts → rebase action for the selected row.
  const ACTION_KEYS: Record<string, TodoEntry['action']> = {
    p: 'pick', r: 'reword', e: 'edit', s: 'squash', f: 'fixup', d: 'drop',
  };

  function clampSelection() {
    if (selectedIndex < 0) selectedIndex = 0;
    if (selectedIndex > todos.length - 1) selectedIndex = todos.length - 1;
  }

  function handleKeydown(e: KeyboardEvent) {
    if (loading || todos.length === 0) return;

    // Ctrl/Cmd+Enter starts the rebase, even while editing a message.
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      if (hasChanges) { e.preventDefault(); void execute(); }
      return;
    }

    // Don't hijack typing inside the reword/squash message editors.
    const target = e.target as HTMLElement | null;
    if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

    clampSelection();

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (e.shiftKey) {
        moveDown(selectedIndex);
        selectedIndex = Math.min(selectedIndex + 1, todos.length - 1);
      } else {
        selectedIndex = Math.min(selectedIndex + 1, todos.length - 1);
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (e.shiftKey) {
        moveUp(selectedIndex);
        selectedIndex = Math.max(selectedIndex - 1, 0);
      } else {
        selectedIndex = Math.max(selectedIndex - 1, 0);
      }
      return;
    }

    const action = ACTION_KEYS[e.key.toLowerCase()];
    if (action) {
      // squash/fixup can't apply to the first (oldest) row.
      if (selectedIndex === 0 && (action === 'squash' || action === 'fixup')) return;
      e.preventDefault();
      setAction(selectedIndex, action);
    }
  }
</script>

<Modal title={t('rebase.title')} {onClose} wide fillBody>
  {#if loading}
    <div class="rebase-loading"><span class="spinner"></span> {t('common.loadingCommits')}</div>
  {:else if loadFailed}
    <div class="rebase-empty">{t('common.commitsUnavailable')}</div>
  {:else if todos.length === 0}
    <div class="rebase-empty">{t('rebase.noCommits')}</div>
  {:else}
    <p class="modal-desc">{t('rebase.desc')}</p>
    <div class="modal-context-card">
      <span use:tooltip={branchName} class="modal-pill modal-pill--source"><i class="codicon codicon-git-branch"></i><span class="modal-pill-text">{branchName}</span></span>
      <i class="codicon codicon-arrow-right" style="color: var(--text-secondary);"></i>
      <span use:tooltip={base ?? t('rebase.rootBaseTooltip')} class="modal-pill modal-pill--target"><i class="codicon codicon-git-commit"></i><span class="modal-pill-text">{base ? shortHash(base) : t('rebase.rootBase')}</span></span>
    </div>
    <div class="rebase-header">
      <span class="rebase-count">{todos.length === 1 ? t('common.commitCountOne') : t('common.commitCount', { count: String(todos.length) })}</span>
      <span class="rebase-hint">{t('rebase.instructions')}</span>
      <span class="rebase-kbd-hint" use:tooltip={t('rebase.keyboardHint')}>
        <i class="codicon codicon-keyboard"></i>
      </span>
    </div>

    {#if canAutosquash}
      <label class="autosquash-row">
        <span class="autosquash-switch">
          <input
            type="checkbox"
            role="switch"
            bind:checked={autosquashOn}
            oninput={(e) => rebuildTodos(e.currentTarget.checked)}
          />
          <span class="autosquash-slider"></span>
        </span>
        <span class="autosquash-text">
          <span class="autosquash-label">{t('rebase.autosquash')}</span>
          <span class="autosquash-desc">{t('rebase.autosquashHint')}</span>
        </span>
      </label>
    {/if}

    <div class="todo-list" class:drag-active={dragIndex !== null} role="list">
      {#each todos as todo, index (todo.hash)}
        {@const info = getActionInfo(todo.action)}
        {@const groupRole = squashGroups[index]}
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
        <div
          class="todo-item"
          class:dropped={todo.action === 'drop'}
          class:selected={selectedIndex === index}
          class:dragging={dragIndex === index}
          onmousedown={() => { selectedIndex = index; }}
          class:squash-target={groupRole === 'squash-target'}
          class:squash-member={groupRole === 'squash-member'}
          draggable="true"
          ondragstart={() => handleDragStart(index)}
          ondragover={(e) => handleDragOver(e, index)}
          ondragend={handleDragEnd}
          role="listitem"
        >
          <span class="drag-handle" use:tooltip={t('rebase.dragToReorder')}>
            <i class="codicon codicon-gripper"></i>
          </span>

          <div class="action-wrapper">
            <button
              class="action-badge"
              style="background: {info.color}"
              onclick={(e) => {
                e.stopPropagation();
                if (showActionMenu === index) { showActionMenu = null; return; }
                const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                dropdownPos = { x: rect.left, y: rect.bottom + 2 };
                showActionMenu = index;
              }}
              use:tooltip={t('rebase.clickToChangeAction')}
            >
              <i class="codicon codicon-{info.icon}"></i>
              {info.label}
              <i class="codicon codicon-chevron-down action-chevron"></i>
            </button>
          </div>

          <div class="todo-content">
            <span class="todo-hash">{shortHash(todo.hash)}</span>
            {#if todo.action === 'reword' || groupRole === 'squash-target'}
              <textarea
                class="todo-message-input"
                rows="1"
                placeholder={todo.action === 'reword' ? t('rebase.inlineDesc.reword') : t('rebase.inlineDesc.squash')}
                use:tooltip={todo.subject}
                use:autoresize
                bind:value={todos[index].newMessage}
              ></textarea>
            {:else}
              <span class="todo-subject truncate" class:dropped-text={todo.action === 'drop'} use:tooltip={todo.subject}>{todo.subject}</span>
              {#if todo.action !== 'pick'}
                <span class="action-inline-desc">{t(`rebase.action.${todo.action}`)}</span>
              {/if}
            {/if}
            <CommitMeta author={todo.author} authorEmail={todo.authorEmail} date={todo.date} />
          </div>
        </div>
      {/each}

    </div>

    {#if showActionMenu !== null}
      {@const activeAction = todos[showActionMenu]?.action}
      {@const isFirst = showActionMenu === 0}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="action-dropdown" style="left: {dropdownPos.x}px; top: {dropdownPos.y}px;" onclick={(e) => e.stopPropagation()} onkeydown={() => {}}>
        {#each ACTIONS as act}
          {@const disabled = isFirst && (act.value === 'squash' || act.value === 'fixup')}
          <button
            class="action-option"
            class:active={activeAction === act.value}
            {disabled}
            use:tooltip={disabled ? t('rebase.cannotSquashFirst') : ''}
            onclick={() => !disabled && setAction(showActionMenu!, act.value)}
          >
            <i class="codicon codicon-{act.icon}" style="color: {disabled ? 'var(--text-secondary)' : act.color}"></i>
            <span>{act.label}</span>
            <span class="action-desc">{t(`rebase.action.${act.value}`)}</span>
          </button>
        {/each}
      </div>
    {/if}

    {#if dropCount > 0}
      <div class="rebase-warning">
        <i class="codicon codicon-warning"></i>
        <span>{t('rebase.dropWarning', { count: String(dropCount) })}</span>
      </div>
    {/if}

    {#if dirty}
      <div class="modal-form-group rebase-autostash">
        <label class="modal-checkbox">
          <input type="checkbox" bind:checked={autostash} />
          <span>{t('rebase.autostash')}</span>
          <span class="modal-flag-badge">--autostash</span>
        </label>
      </div>
      <ModalWarning text={autostash ? t('rebase.dirtyAutostash') : t('rebase.dirtyBlocked')} class="rebase-dirty-warning" />
    {/if}

    <div class="form-actions">
      <button onclick={onClose}>{t('common.cancel')}</button>
      <button
        class="primary"
        disabled={!hasChanges || blocked}
        use:tooltip={startTooltip}
        onclick={() => { void execute(); }}
      >{t('rebase.start')}</button>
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
    background: var(--bg-secondary);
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

  /* The body is a flex column (no margin collapsing): keep the usual 6px gap
     to the buttons that `.modal-warning + .form-actions` gives. */
  :global(.rebase-dirty-warning) {
    margin-bottom: 0;
  }

  /* Same gap below the todo list as the context card leaves in other modals. */
  .rebase-autostash {
    margin-top: 14px;
  }

  .autosquash-row {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 10px;
    margin-bottom: 10px;
    border: 1px solid var(--border-color);
    border-radius: 6px;
    background: var(--bg-secondary);
    cursor: pointer;
    user-select: none;
  }

  .autosquash-text {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
  }

  .autosquash-label {
    font-size: 12px;
    font-weight: 600;
    color: var(--text-primary);
  }

  .autosquash-desc {
    font-size: 11px;
    color: var(--text-secondary);
  }

  /* Sliding on/off switch: hidden checkbox + a slider span (pseudo-elements
     don't render on <input>, so the thumb lives on the span). */
  .autosquash-switch {
    position: relative;
    display: inline-block;
    flex-shrink: 0;
    width: 30px;
    height: 16px;
  }

  .autosquash-switch input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    margin: 0;
    opacity: 0;
    cursor: pointer;
    z-index: 1;
  }

  .autosquash-slider {
    position: absolute;
    inset: 0;
    border-radius: 8px;
    background: var(--border-color);
    transition: background 0.15s ease;
    pointer-events: none;
  }

  .autosquash-slider::after {
    content: '';
    position: absolute;
    top: 2px;
    left: 2px;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: #fff;
    transition: transform 0.15s ease;
  }

  .autosquash-switch input:checked + .autosquash-slider {
    background: var(--vscode-button-background, #0e639c);
  }

  .autosquash-switch input:checked + .autosquash-slider::after {
    transform: translateX(14px);
  }

  .autosquash-switch input:focus-visible + .autosquash-slider {
    outline: 1px solid var(--vscode-focusBorder, #007fd4);
    outline-offset: 1px;
  }

  /* Takes whatever height the modal (max 80vh) has left, so only the list
     scrolls; below ~4 rows the modal body scrolls instead. */
  .todo-list {
    flex-shrink: 1;
    min-height: 120px;
    overflow-y: auto;
    border: 1px solid var(--border-color);
    border-radius: 6px;
  }

  /* Same row rhythm as CommitList (Cherry-pick / Squash / Revert): 4px 10px
     padding, ~26px rows. */
  .todo-item {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 10px;
    border-bottom: 1px solid var(--border-color);
    /* Every row reserves the squash group's 3px bar, so marking a group does
       not shift its rows' content sideways. */
    border-left: 3px solid transparent;
    font-size: inherit;
    transition: opacity 0.15s;
  }

  .todo-item:last-child {
    border-bottom: none;
  }

  .todo-item:hover {
    background: var(--bg-hover);
  }

  .todo-item.dropped {
    opacity: 0.5;
  }

  .todo-item.selected {
    background: var(--vscode-list-activeSelectionBackground, rgba(0, 127, 212, 0.18));
    box-shadow: inset 2px 0 0 var(--vscode-focusBorder, #007fd4);
  }

  .todo-item.dragging {
    opacity: 0.7;
    background: rgba(0, 127, 212, 0.08);
    box-shadow: inset 0 0 0 2px var(--vscode-focusBorder, #007fd4);
    border-radius: 4px;
  }

  .drag-handle {
    cursor: grab;
    opacity: 0.45;
    font-size: inherit;
    user-select: none;
    flex-shrink: 0;
  }

  .drag-handle:hover {
    opacity: 0.8;
  }

  .todo-list.drag-active {
    cursor: grabbing;
  }

  .todo-list.drag-active .drag-handle {
    cursor: grabbing;
  }

  .action-wrapper {
    position: relative;
    flex-shrink: 0;
  }

  .action-badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 1px 8px;
    line-height: 16px;
    border-radius: 4px;
    font-size: 10px;
    font-weight: 600;
    /* The theme background on a chart colour: dark text on dark themes'
       light chart colours, light text on light themes' dark ones. */
    color: var(--vscode-editor-background, #fff);
    border: none;
    cursor: pointer;
    /* One fixed width (fits REWORD / SQUASH with icon and chevron) so the
       SHA and subject start at the same x on every row. */
    width: 96px;
    justify-content: flex-start;
    text-transform: uppercase;
  }

  .action-badge .codicon {
    font-size: 12px;
  }

  .action-badge:hover {
    filter: brightness(1.15);
  }

  .action-badge .action-chevron {
    font-size: 10px;
    opacity: 0.7;
    margin-left: auto;
  }

  .action-dropdown {
    position: fixed;
    z-index: 3000;
    background: var(--vscode-menu-background, var(--bg-secondary));
    border: 1px solid var(--vscode-menu-border, var(--border-color));
    border-radius: 6px;
    padding: 4px;
    min-width: 200px;
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
    font-size: var(--vscode-font-size, 13px);
  }

  .action-option {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 5px 8px;
    border: none;
    border-radius: 4px;
    background: transparent;
    color: var(--text-primary);
    font-size: 11px;
    cursor: pointer;
    text-align: left;
  }

  .action-option:hover {
    background: var(--bg-hover);
  }

  .action-option.active {
    background: var(--bg-selected);
  }

  .action-desc {
    color: var(--text-secondary);
    font-size: 10px;
    margin-left: auto;
  }

  .todo-hash {
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 11px;
    color: var(--text-secondary);
    flex-shrink: 0;
  }

  .todo-subject {
    flex: 1;
    min-width: 0;
  }

  .rebase-warning {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 10px;
    background: color-mix(in srgb, var(--status-danger) 8%, transparent);
    border: 1px solid color-mix(in srgb, var(--status-danger) 25%, transparent);
    border-radius: 5px;
    color: var(--status-danger);
    font-size: 11px;
    margin-top: 10px;
  }


  :global(body.vscode-light) .rebase-warning {
    background: rgba(183, 28, 28, 0.06);
    border-color: rgba(183, 28, 28, 0.2);
    color: var(--status-danger);
  }

  .form-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 12px;
  }

  /* Baseline-aligned like CommitList: the 11px SHA / meta sit on the
     subject's baseline instead of riding high. */
  .todo-content {
    display: flex;
    align-items: baseline;
    /* Same 18px line box as the action badge (16px + 2px padding), so the
       centered badge and the text line up. */
    line-height: 18px;
    gap: 8px;
    flex: 1;
    min-width: 0;
  }

  .todo-message-input {
    flex: 1;
    min-width: 0;
    /* autoresize sets an inline height from scrollHeight; a tall min-height
       would override it and leave a single line top-aligned in the box.
       Keep min-height in step with the one-line content + vertical padding. */
    min-height: 24px;
    max-height: 160px;
    padding: 4px 6px;
    background: var(--vscode-input-background, var(--bg-secondary));
    border: 1px solid var(--vscode-input-border, var(--border-color));
    border-radius: 3px;
    color: var(--vscode-input-foreground, var(--text-primary));
    font-size: inherit;
    font-family: inherit;
    line-height: 1.3;
    resize: none;
    overflow-y: hidden; /* autoresize turns it on past max-height */
    outline: none;
  }

  .todo-message-input:focus {
    border-color: var(--vscode-focusBorder, #007fd4);
  }

  .action-inline-desc {
    font-size: 10px;
    color: var(--text-secondary);
    white-space: nowrap;
    flex-shrink: 0;
    opacity: 0.8;
  }

  .todo-item.squash-target {
    border-left-color: var(--status-attention);
    background: color-mix(in srgb, var(--status-attention) 4%, transparent);
  }

  .todo-item.squash-target:hover {
    background: color-mix(in srgb, var(--status-attention) 9%, transparent);
  }

  .todo-item.squash-member {
    border-left-color: var(--status-attention);
    padding-left: 14px;
    background: color-mix(in srgb, var(--status-attention) 4%, transparent);
  }

  .todo-item.squash-member:hover {
    background: color-mix(in srgb, var(--status-attention) 9%, transparent);
  }

  .dropped-text {
    text-decoration: line-through;
  }

  .action-option[disabled] {
    opacity: 0.35;
    cursor: not-allowed;
  }
</style>
