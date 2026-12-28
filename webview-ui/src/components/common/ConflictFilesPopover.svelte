<script lang="ts">
  import { onMount, type Snippet } from 'svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { leaveCopy } from '../../lib/leave-copy';
  import FileIcon from './FileIcon.svelte';

  interface Props {
    files: string[];
    children: Snippet;
  }

  let { files, children }: Props = $props();

  /** A click pins the list: it stays when the mouse leaves. */
  let shown = $state<'no' | 'hovered' | 'pinned'>('no');
  const open = $derived(shown !== 'no');
  let triggerEl: HTMLSpanElement | undefined = $state();
  let popoverEl: HTMLDivElement | undefined = $state();
  let closeTimer: ReturnType<typeof setTimeout> | null = null;

  // Fixed-positioned panel; coordinates derived from the trigger rect.
  let posX = $state(0);
  let posY = $state(0);
  let above = $state(false);

  function clearCloseTimer() {
    if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
  }

  // Small grace period so the cursor can travel from the trigger to the
  // popover (e.g. to scroll a long list) without it closing underneath.
  function scheduleClose() {
    clearCloseTimer();
    if (shown === 'pinned') return;
    closeTimer = setTimeout(close, 150);
  }

  function close() {
    clearCloseTimer();
    shown = 'no';
  }

  function show() {
    if (files.length === 0) { return; }
    clearCloseTimer();
    if (!open) shown = 'hovered';
  }

  function togglePin() {
    if (files.length === 0) return;
    clearCloseTimer();
    shown = shown === 'pinned' ? 'no' : 'pinned';
  }

  // A click in the list or beside it takes the focus to nothing, which is no
  // reason to close a pinned one; Tab takes it to something else.
  function handleBlur(e: FocusEvent) {
    if (e.relatedTarget) close();
    else scheduleClose();
  }

  // A button's keys: Enter and Space toggle the list (focus already opened
  // it, so this is how a keyboard user closes and reopens it); Esc closes it
  // without also closing the modal around it.
  function handleKeydown(e: KeyboardEvent) {
    if (files.length === 0) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (open) close();
      else show();
    } else if (e.key === 'Escape' && open) {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  }

  // Position below the trigger once the panel is measurable; flip above when
  // there isn't room below. Runs after the panel mounts.
  $effect(() => {
    if (!open || !popoverEl || !triggerEl) { return; }
    const trect = triggerEl.getBoundingClientRect();
    const prect = popoverEl.getBoundingClientRect();
    const GAP = 6;
    let x = trect.left;
    let y = trect.bottom + GAP;
    above = y + prect.height > window.innerHeight - 4;
    if (above) { y = trect.top - prect.height - GAP; }
    if (x + prect.width > window.innerWidth - 4) { x = window.innerWidth - prect.width - 4; }
    posX = Math.max(4, x);
    posY = Math.max(4, y);
  });

  onMount(() => {
    const onBlur = close;
    const onMouseDown = (e: MouseEvent) => {
      const at = e.target as Node;
      if (open && !triggerEl?.contains(at) && !popoverEl?.contains(at)) close();
    };
    // Esc closes just the popover. Capture phase, before the enclosing
    // Modal's listener; preventDefault tells the Modal the key was handled.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !open) return;
      e.preventDefault();
      e.stopPropagation();
      close();
    };
    window.addEventListener('mousedown', onMouseDown, true);
    window.addEventListener('blur', onBlur);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('mousedown', onMouseDown, true);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('keydown', onKey, true);
      clearCloseTimer();
    };
  });
</script>

<!-- Focus opens it too, so the file list is reachable from the keyboard. -->
<!-- The role is conditional (no files, no button), which the check can't see. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<span
  class="conflict-files-trigger"
  bind:this={triggerEl}
  tabindex={files.length > 0 ? 0 : undefined}
  role={files.length > 0 ? 'button' : undefined}
  aria-expanded={files.length > 0 ? open : undefined}
  onmouseenter={show}
  onmouseleave={scheduleClose}
  onclick={togglePin}
  onfocus={show}
  onblur={handleBlur}
  onkeydown={handleKeydown}
>
  {@render children()}
</span>

{#if open && files.length > 0}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="conflict-files-popover card-surface motion-popup"
    class:motion-up={above}
    out:leaveCopy
    bind:this={popoverEl}
    style="left: {posX}px; top: {posY}px;"
    onmouseenter={clearCloseTimer}
    onmouseleave={scheduleClose}
  >
    <div class="conflict-files-popover__header">
      {t('conflict.predictedFilesTitle')}
    </div>
    <ul class="conflict-files-popover__list">
      {#each files as file (file)}
        {@const name = file.lastIndexOf('/') + 1}
        <li class="conflict-files-popover__item" use:tooltip={ifCut(file)}>
          <FileIcon path={file} />
          <span class="file-name truncate">{file.slice(name)}</span>
          {#if name > 0}<span class="file-dir truncate">{file.slice(0, name - 1)}</span>{/if}
        </li>
      {/each}
    </ul>
  </div>
{/if}

<style>
  .conflict-files-trigger {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
  }

  /* There is a list to open. */
  .conflict-files-trigger[role] { cursor: pointer; }
  /* Its text, not the icon before it. */
  .conflict-files-trigger[role] > :global(span) {
    text-decoration: underline dotted;
    text-underline-offset: 0.3rem;
  }

  .conflict-files-popover {
    position: fixed;
    z-index: 2100;
    padding: 0.8rem 1rem;
    min-width: 22rem;
    max-width: 42rem;
    font-size: var(--text-base);
    color: var(--text-primary);
    pointer-events: auto;
  }

  .conflict-files-popover__header {
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--text-secondary);
    margin-bottom: 0.6rem;
    padding-bottom: 0.5rem;
    border-bottom: 1px solid var(--border-color);
  }

  .conflict-files-popover__list {
    list-style: none;
    margin: 0;
    padding: 0;
    max-height: 20rem;
    overflow-y: auto;
  }

  /* As a row of the Changes tab's list. */
  .conflict-files-popover__item {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    min-height: 2.4rem;
  }

  .file-name { min-width: 0; }

  .file-dir {
    /* Only the room the name leaves: a shrinking one would cut the name too. */
    flex: 1 1 0;
    min-width: 0;
    font-size: 0.9em;
    color: var(--text-secondary);
  }
</style>
