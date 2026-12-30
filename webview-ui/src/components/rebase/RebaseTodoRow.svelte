<script lang="ts">
  import { autoresize } from '../../lib/actions/autoresize';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { t } from '../../lib/i18n/index.svelte';
  import { rebaseActionInfo } from '../../lib/rebase-actions';
  import type { squashRoles, TodoEntry } from '../../lib/rebase-todos';
  import { shortHash } from '../../lib/utils/hash-abbrev.svelte';
  import CommitMeta from '../common/CommitMeta.svelte';

  // A commit in the rebase's list.

  interface Props {
    todo: TodoEntry;
    /** Its place in the list. */
    index: number;
    /** The message to reword or squash with. */
    newMessage: string | undefined;
    role: ReturnType<typeof squashRoles>[number];
    selected: boolean;
    dragging: boolean;
    /** Whether the menu of its actions is open. */
    menuOpen: boolean;
    onSelect: () => void;
    onOpenMenu: (badge: HTMLElement) => void;
    onPointerDown: (e: PointerEvent) => void;
  }

  let { todo, index, newMessage = $bindable(), role, selected, dragging, menuOpen, onSelect, onOpenMenu, onPointerDown }: Props = $props();

  const info = $derived(rebaseActionInfo(todo.action));
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  class="todo-item"
  class:dropped={todo.action === 'drop'}
  class:selected
  class:dragging
  onmousedown={onSelect}
  class:squash-target={role === 'squash-target'}
  class:squash-member={role === 'squash-member'}
  data-todo-index={index}
  onpointerdown={onPointerDown}
  role="listitem"
>
  <span class="drag-handle" use:tooltip={t('rebase.dragToReorder')}>
    <i class="codicon codicon-gripper"></i>
  </span>

  <div class="action-wrapper">
    <button
      class="action-badge"
      aria-haspopup="menu"
      aria-expanded={menuOpen}
      style="background: {info.color}"
      onclick={(e) => {
        e.stopPropagation();
        onOpenMenu(e.currentTarget);
      }}
      use:tooltip={t('rebase.clickToChangeAction')}
    >
      <i class="codicon codicon-{info.icon}"></i>
      {info.label}
      <i class="codicon codicon-chevron-down action-chevron motion-turn"></i>
    </button>
  </div>

  <div class="todo-content">
    <span class="todo-hash">{shortHash(todo.hash)}</span>
    {#if todo.action === 'reword' || role === 'squash-target'}
      <textarea
        class="todo-message-input"
        rows="1"
        placeholder={todo.action === 'reword' ? t('rebase.inlineDesc.reword') : t('rebase.inlineDesc.squash')}
        use:tooltip={newMessage === todo.subject ? '' : todo.subject}
        use:autoresize
        bind:value={newMessage}
      ></textarea>
    {:else}
      <span class="todo-subject truncate" class:dropped-text={todo.action === 'drop'} use:tooltip={ifCut(todo.subject)}>{todo.subject}</span>
      {#if todo.action !== 'pick'}
        <span class="action-inline-desc">{t(`rebase.action.${todo.action}`)}</span>
      {/if}
    {/if}
    <CommitMeta author={todo.author} authorEmail={todo.authorEmail} date={todo.date} />
  </div>
</div>

<style>
  /* Same row rhythm as CommitList (Cherry-pick / Squash / Revert): 4px 10px
     padding, ~26px rows. */
  .todo-item {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    padding: 0.4rem 1rem;
    border-bottom: 1px solid var(--border-color);
    /* Every row reserves the squash group's 3px bar, so marking a group does
       not shift its rows' content sideways. */
    border-left: 3px solid transparent;
    font-size: inherit;
    transition: opacity var(--motion-hover), background var(--motion-hover);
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
    background: var(--accent-soft);
    box-shadow: inset 0 0 0 2px var(--vscode-focusBorder, #007fd4);
    border-radius: var(--radius-control);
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

  .action-wrapper {
    position: relative;
    flex-shrink: 0;
  }

  .action-badge {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    padding: 1px 0.8rem;
    line-height: 1.6rem;
    border-radius: var(--radius-control);
    font-size: var(--text-xs);
    font-weight: 600;
    /* The theme background on a chart colour: dark text on dark themes'
       light chart colours, light text on light themes' dark ones. */
    color: var(--vscode-editor-background, #fff);
    border: none;
    cursor: pointer;
    /* One fixed width (fits REWORD / SQUASH with icon and chevron) so the
       SHA and subject start at the same x on every row. */
    width: 9.6rem;
    justify-content: flex-start;
    text-transform: uppercase;
    transition: filter var(--motion-hover);
  }

  .action-badge .codicon {
    font-size: var(--text-sm);
  }

  .action-badge:hover {
    filter: brightness(1.15);
  }

  .action-badge .action-chevron {
    font-size: 1.2rem;
    opacity: 0.7;
    margin-left: auto;
  }

  .todo-hash {
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: var(--text-xs);
    color: var(--text-secondary);
    flex-shrink: 0;
  }

  .todo-subject {
    flex: 1;
    min-width: 0;
  }

  /* Baseline-aligned like CommitList: the 11px SHA / meta sit on the
     subject's baseline instead of riding high. */
  .todo-content {
    display: flex;
    align-items: baseline;
    /* Same 18px line box as the action badge (16px + 2px padding), so the
       centered badge and the text line up. */
    line-height: 1.8rem;
    gap: 0.8rem;
    flex: 1;
    min-width: 0;
  }

  .todo-message-input {
    flex: 1;
    min-width: 0;
    /* autoresize sets an inline height from scrollHeight; a tall min-height
       would override it and leave a single line top-aligned in the box.
       Keep min-height in step with the one-line content + vertical padding. */
    min-height: 2.4rem;
    max-height: 16rem;
    padding: 0.4rem 0.6rem;
    background: var(--vscode-input-background, var(--bg-secondary));
    border: 1px solid var(--vscode-input-border, var(--border-color));
    border-radius: var(--radius-small);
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
    font-size: var(--text-xs);
    color: var(--text-secondary);
    white-space: nowrap;
    flex-shrink: 0;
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
    padding-left: 1.4rem;
    background: color-mix(in srgb, var(--status-attention) 4%, transparent);
  }

  .todo-item.squash-member:hover {
    background: color-mix(in srgb, var(--status-attention) 9%, transparent);
  }

  .dropped-text {
    text-decoration: line-through;
  }

  /* The copy under the pointer (PointerDrag). After the row's other states, and
     hardly see-through: it lies over rows of the same layout, whose text would
     mix with its own. */
  .todo-item:global(.drag-ghost) {
    /* Outside the modal its row is in. */
    --text-primary: var(--vscode-foreground);
    color: var(--text-primary);
    background: var(--vscode-editorWidget-background, var(--bg-secondary));
    opacity: 0.96;
    border-bottom: none;
    border-radius: var(--radius-control);
    box-shadow: var(--shadow-popup);
  }
</style>
