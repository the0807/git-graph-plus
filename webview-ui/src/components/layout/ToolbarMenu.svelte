<script lang="ts">
  import type { Snippet } from 'svelte';
  import { dismissOutside } from '../../lib/actions/dismiss-outside';
  import { leaveCopy } from '../../lib/leave-copy';
  import { menuItemForKey } from '../../lib/menu-keys';
  import type { Dropdown } from '../../lib/utils/dropdown.svelte';

  // A toolbar button with a menu under it. Items are `.flow-dropdown-item`
  // buttons, `.flow-dropdown-separator` between groups.

  interface Props {
    dropdown: Dropdown;
    kind: 'flow' | 'more';
    trigger: Snippet;
    children: Snippet;
  }

  let { dropdown, kind, trigger, children }: Props = $props();

  // Menu keys, also from the button that opened it: ↑/↓, Home/End, → into a
  // flyout and ← back. Stopped here so the graph's own arrows don't also fire.
  function handleKeydown(e: KeyboardEvent & { currentTarget: HTMLElement }) {
    if (!dropdown.open) return;
    const active = document.activeElement as HTMLElement | null;
    const flyout = active?.closest('.flow-submenu') ?? null;
    const items = [...e.currentTarget.querySelectorAll<HTMLElement>('button.flow-dropdown-item:not(:disabled)')]
      .filter(item => item.closest('.flow-submenu') === flyout);
    const wrapper = active?.closest('.flow-submenu-wrapper');
    const next = e.key === 'ArrowRight' && !flyout ? wrapper?.querySelector<HTMLElement>('.flow-submenu button')
      : e.key === 'ArrowLeft' && flyout ? wrapper?.querySelector<HTMLElement>('.flow-submenu-trigger')
      : menuItemForKey(e.key, items, active);
    if (!next) return;
    e.preventDefault();
    e.stopPropagation();
    next.focus();
  }
</script>

<svelte:window onkeydown={dropdown.onkeydown} />

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="{kind}-wrapper" onkeydown={handleKeydown} use:dismissOutside={dropdown.open ? dropdown.close : null}>
  {@render trigger()}
  {#if dropdown.open}
    <div class="flow-dropdown menu-surface motion-popup" out:leaveCopy class:more-dropdown={kind === 'more'} role={kind === 'more' ? 'menu' : undefined}>
      {@render children()}
    </div>
  {/if}
</div>

<style>
  .flow-wrapper,
  .more-wrapper {
    position: relative;
  }

  .flow-dropdown {
    position: absolute;
    top: 100%;
    right: 0;
    margin-top: 0.4rem;
    width: max-content;
    min-width: 18rem;
    max-width: min(42rem, calc(100vw - 2.8rem));
    z-index: 100;
  }

  /* From the button, a wide menu would begin off screen: it ends where the
     toolbar does instead (.toolbar-right). */
  @container page (max-width: 52rem) {
    .flow-wrapper, .more-wrapper { position: static; }
  }
</style>
