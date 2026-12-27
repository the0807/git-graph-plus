<script lang="ts">
  import { onMount } from 'svelte';
  import { foldsIn } from '../../../../src/git/squash-groups';
  import { tooltip } from '../../lib/actions/tooltip';
  import { t } from '../../lib/i18n/index.svelte';
  import { leaveCopy } from '../../lib/leave-copy';
  import { menuItemForKey } from '../../lib/menu-keys';
  import { REBASE_ACTIONS } from '../../lib/rebase-actions';
  import type { TodoEntry } from '../../lib/rebase-todos';
  import { clampToViewport } from '../../lib/utils/clamp-to-viewport';

  // The actions for a row, under its badge.

  interface Props {
    active: TodoEntry['action'] | undefined;
    /** Whether the row has a kept commit above to fold into. */
    foldable: boolean;
    /** The badge that opened the menu: focus goes back to it on Esc. */
    opener: HTMLElement;
    onPick: (action: TodoEntry['action']) => void;
    onClose: () => void;
  }

  let { active, foldable, opener, onPick, onClose }: Props = $props();

  let menuEl = $state<HTMLDivElement>();
  // svelte-ignore state_referenced_locally
  const badge = opener.getBoundingClientRect();
  let pos = $state({ x: badge.left, y: badge.bottom + 2 });

  // Kept on screen, with focus on the row's current action so the arrow keys
  // can move from it.
  onMount(() => {
    if (!menuEl) return;
    pos = clampToViewport(pos.x, pos.y, menuEl.getBoundingClientRect(), { width: window.innerWidth, height: window.innerHeight });
    (menuEl.querySelector<HTMLElement>('.action-option.active:not(:disabled)') ?? options()[0])?.focus();
    // Placed on the screen, not in the list: once the list scrolls it would
    // point at another row.
    const onScroll = (e: Event) => { if (!(e.target instanceof Node && menuEl?.contains(e.target))) onClose(); };
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onClose);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onClose);
    };
  });

  function options(): HTMLElement[] {
    return [...(menuEl?.querySelectorAll<HTMLElement>('.action-option:not(:disabled)') ?? [])];
  }

  // Menu keys: ↑/↓ (wrapping), Home/End, Esc closes back to the badge.
  // Stopped here so the list's own ↑/↓ and action letters don't also fire.
  function handleKeydown(e: KeyboardEvent) {
    const next = menuItemForKey(e.key, options(), document.activeElement as HTMLElement | null);
    if (e.key === 'Escape') {
      // Before closing, which takes the opener away.
      opener.focus();
      onClose();
    } else if (!next) return;
    e.preventDefault();
    e.stopPropagation();
    next?.focus();
  }
</script>

<div class="action-dropdown menu-surface motion-popup" out:leaveCopy role="menu" tabindex="-1" bind:this={menuEl} style="left: {pos.x}px; top: {pos.y}px;" onclick={(e) => e.stopPropagation()} onkeydown={handleKeydown}>
  {#each REBASE_ACTIONS as act}
    {@const disabled = !foldable && foldsIn(act.value)}
    <button
      class="action-option menu-row"
      role="menuitem"
      class:active={active === act.value}
      {disabled}
      use:tooltip={disabled ? t('rebase.cannotSquashFirst') : ''}
      onclick={() => !disabled && onPick(act.value)}
    >
      <i class="codicon codicon-{act.icon}" style="color: {disabled ? 'var(--text-secondary)' : act.color}"></i>
      <span>{act.label}</span>
      <span class="action-desc">{t(`rebase.action.${act.value}`)}</span>
    </button>
  {/each}
</div>

<style>
  .action-dropdown {
    position: fixed;
    z-index: 3000;
    min-width: 22rem;
    /* A short panel scrolls the menu rather than cutting it off. */
    max-height: calc(100vh - 0.8rem);
    overflow-y: auto;
  }

  .action-option.active:not(:hover, :focus-visible) {
    background: var(--fill);
  }

  .action-desc {
    color: inherit;
    opacity: 0.7;
    font-size: var(--text-sm);
    margin-left: auto;
  }
</style>
