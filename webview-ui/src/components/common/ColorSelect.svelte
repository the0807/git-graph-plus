<script lang="ts" generics="V extends string">
  import { ifCut, suppressTooltips, tooltip } from '../../lib/actions/tooltip';
  import { dismissOutside } from '../../lib/actions/dismiss-outside';
  import { leaveCopy } from '../../lib/leave-copy';
  import { afterTick } from '../../lib/utils/surface';
  import { isSubmitEnter } from '../../lib/utils/submit-enter';
  import { BRANCH_MENU_LIMIT, filterBranchesByName } from '../../lib/branch-menu';
  import BranchMenuMore from './BranchMenuMore.svelte';
  import BranchMenuSearch from './BranchMenuSearch.svelte';
  import { scaled } from '../../lib/ui-scale.svelte';

  interface Option {
    value: V;
    label: string;
    color: string;
    /** Markup, rendered with {@html}: build it with tHtml(). */
    warning?: string;
    flag?: string;
    /** Dimmed text at the end of the line. */
    hint?: string;
    icon?: string;
  }

  interface Props {
    options: Option[];
    value: V;
    onChange: (value: V) => void;
    showDot?: boolean;
    /** The id of the field's title. */
    labelledby?: string;
  }

  let { options, value, onChange, showDot = true, labelledby }: Props = $props();
  const buttonId = $props.id();

  let open = $state(false);
  let btnEl: HTMLButtonElement | undefined = $state();
  let rootEl: HTMLDivElement | undefined = $state();
  let dropdownStyle = $state('');
  let above = $state(false);

  // Callers can momentarily pass an empty options array — e.g., a parent
  // component that opens a modal before its store data lands, or a teardown
  // race where the source list is cleared while the dropdown is still
  // unmounting. Fall back to a placeholder so the template can render without
  // crashing on `current.icon` / `current.label`.
  let current = $derived<Omit<Option, 'value'>>(
    options.find(o => o.value === value)
      ?? options[0]
      ?? { label: '', color: '' }
  );

  // The sizer keeps the button as wide as its widest option. Text length stands
  // in for width, so only the longest few are drawn: a repository can have
  // thousands of branches to pick from.
  const SIZER_OPTIONS = 20;
  const textLength = (o: Option) => o.label.length + (o.flag?.length ?? 0) + (o.hint?.length ?? 0);
  const widestOptions = $derived(
    options.length <= SIZER_OPTIONS ? options : [...options].sort((a, b) => textLength(b) - textLength(a)).slice(0, SIZER_OPTIONS)
  );

  // A list too long to draw whole gets the search box of the branch menus. The
  // chosen option comes first there, as it may be past the ones drawn.
  let query = $state('');
  const searchable = $derived(options.length > BRANCH_MENU_LIMIT);
  const matches = $derived.by(() => {
    if (!open || !searchable) return options;
    const chosen = options.filter(o => o.value === value);
    const named = [...chosen, ...options.filter(o => o.value !== value)].map(option => ({ name: option.label, option }));
    return filterBranchesByName(named, query).map(m => m.option);
  });

  /** The dropdown's height cap (`max-height` below). */
  const DROPDOWN_MAX_HEIGHT = 240;

  function toggle() {
    if (open) {
      open = false;
      return;
    }
    if (btnEl) {
      // Below the button, or above it when the space below is short and
      // there is more above, so the list never runs off the window.
      const rect = btnEl.getBoundingClientRect();
      const below = window.innerHeight - rect.bottom;
      above = below < scaled(DROPDOWN_MAX_HEIGHT) && rect.top > below;
      const vertical = above
        ? `bottom: ${window.innerHeight - rect.top + 2}px`
        : `top: ${rect.bottom + 2}px`;
      dropdownStyle = `position: fixed; ${vertical}; left: ${rect.left}px; width: ${rect.width}px;`;
    }
    query = '';
    open = true;
    if (searchable) afterTick(() => rootEl?.querySelector<HTMLInputElement>('.menu-search-input')?.focus());
  }

  function select(v: V) {
    onChange(v);
    open = false;
  }

  const close = () => { open = false; };

  // Arrow keys, as in a native select: on the button they open the list at
  // the chosen option; in the list they move between options (Home/End to
  // the ends). Enter or Space on an option picks it (it is a button).
  function optionEls(): HTMLButtonElement[] {
    return [...(rootEl?.querySelectorAll<HTMLButtonElement>('.color-select-option') ?? [])];
  }
  function focusOption(index: number) {
    const els = optionEls();
    els[Math.max(0, Math.min(index, els.length - 1))]?.focus();
  }
  function handleButtonKeydown(e: KeyboardEvent) {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    if (!open) toggle();
    if (searchable) return;
    const chosen = options.findIndex(o => o.value === value);
    afterTick(() => focusOption(chosen));
  }
  function handleListKeydown(e: KeyboardEvent) {
    if (e.target instanceof HTMLInputElement) {
      // In the search box Home and End move the caret, and Enter takes the first match.
      if (e.key === 'Home' || e.key === 'End') return;
      if (isSubmitEnter(e)) {
        e.preventDefault();
        e.stopPropagation();
        if (matches.length > 0) select(matches[0].value);
        btnEl?.focus();
        return;
      }
    }
    const els = optionEls();
    const at = els.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === 'ArrowDown' ? at + 1
      : e.key === 'ArrowUp' ? at - 1
      : e.key === 'Home' ? 0
      : e.key === 'End' ? els.length - 1
      : null;
    if (next === null) return;
    e.preventDefault();
    focusOption(next);
  }

  // The dropdown is fixed at the button's position: a scroll of the modal
  // body would leave it behind, so it closes, as the context menu does.
  function handleScroll(e: Event) {
    if (rootEl && e.target instanceof Node && rootEl.contains(e.target)) return;
    open = false;
  }

  // Esc closes just the dropdown. Capture phase so it runs before the
  // enclosing Modal's window listener; preventDefault tells the Modal the key
  // was handled, so it stays open.
  function handleEscape(e: KeyboardEvent) {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    open = false;
    btnEl?.focus();
  }

  $effect(() => {
    if (open) {
      window.addEventListener('keydown', handleEscape, true);
      window.addEventListener('scroll', handleScroll, true);
      // The dropdown (z-index 2100) sits below hover tooltips (z-index 9999);
      // suppress them while it's open so a stray hover can't cover it.
      const releaseTooltips = suppressTooltips();
      return () => {
        window.removeEventListener('keydown', handleEscape, true);
        window.removeEventListener('scroll', handleScroll, true);
        releaseTooltips();
      };
    }
  });
</script>

<!-- Outside press, wheel or window blur closes it; a press on another
     ColorSelect is outside this one, so only one is open at a time. -->
<div class="color-select" bind:this={rootEl} use:dismissOutside={open ? close : null}>
  <!-- Hidden sizer: renders the widest options to establish max width -->
  <div class="color-select-sizer" aria-hidden="true">
    {#each widestOptions as opt}
      <span class="sizer-item">
        {#if showDot}<span class="dot" style="background: transparent"></span>{/if}
        {#if opt.icon}<i class="codicon {opt.icon} option-icon"></i>{/if}
        <span>{opt.label}</span>
        {#if opt.flag}<span class="modal-flag-badge">{opt.flag}</span>{/if}
        {#if opt.hint}<span class="option-hint">{opt.hint}</span>{/if}
        <i class="codicon codicon-chevron-down chevron motion-turn"></i>
      </span>
    {/each}
  </div>
  <button class="color-select-btn" id={buttonId} aria-labelledby={labelledby && `${labelledby} ${buttonId}`} bind:this={btnEl} use:tooltip={ifCut([current.label, current.hint].filter(Boolean).join(' - '))} aria-haspopup="listbox" aria-expanded={open} onclick={(e) => { e.stopPropagation(); toggle(); }} onkeydown={handleButtonKeydown}>
    {#if showDot}<span class="dot" style="background: {current.color}"></span>{/if}
    {#if current.icon}<i class="codicon {current.icon} option-icon"></i>{/if}
    <span class="label" class:hinted={current.hint}>{current.label}</span>
    {#if current.flag}<span class="modal-flag-badge">{current.flag}</span>{/if}
    {#if current.hint}<span class="option-hint">{current.hint}</span>{/if}
    <i class="codicon codicon-chevron-down chevron motion-turn"></i>
  </button>
  {#if open}
    <div class="color-select-dropdown card-surface motion-popup" class:motion-up={above} out:leaveCopy style={dropdownStyle} role="listbox" aria-labelledby={labelledby} tabindex="-1" onkeydown={handleListKeydown}>
      {#if searchable}<BranchMenuSearch bind:value={query} />{/if}
      {#each matches.slice(0, BRANCH_MENU_LIMIT) as opt}
        <button
          class="color-select-option"
          role="option"
          aria-selected={opt.value === value}
          class:selected={opt.value === value}
          onclick={(e) => { e.stopPropagation(); select(opt.value); }}
        >
          {#if showDot}<span class="dot" style="background: {opt.color}"></span>{/if}
          {#if opt.icon}<i class="codicon {opt.icon} option-icon"></i>{/if}
          <!-- A title: tooltips are off while the list is open. -->
          <span class="truncate" class:hinted={opt.hint} title={opt.label}>{opt.label}</span>
          {#if opt.flag}<span class="modal-flag-badge">{opt.flag}</span>{/if}
          {#if opt.hint}<span class="option-hint">{opt.hint}</span>{/if}
          {#if opt.warning}<i class="codicon codicon-warning warning-icon"></i>{/if}
        </button>
      {/each}
      <BranchMenuMore total={matches.length} />
    </div>
  {/if}
  {#if current.warning}
    <div class="warning-message">
      <i class="codicon codicon-warning"></i>
      <span>{@html current.warning}</span>
    </div>
  {/if}
</div>

<style>
  .color-select {
    position: relative;
    min-width: 0;
  }

  .color-select-sizer {
    height: 0;
    overflow: hidden;
    visibility: hidden;
  }

  .sizer-item {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    padding: 0.5rem 0.8rem;
    font-size: inherit;
    white-space: nowrap;
  }

  .color-select-btn {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    width: 100%;
    padding: 0.5rem 0.8rem;
    background: var(--input-bg);
    color: var(--input-fg);
    border: 1px solid var(--input-border, var(--border-color));
    border-radius: var(--radius-control);
    font-size: inherit;
    font-family: inherit;
    cursor: pointer;
    text-align: left;
  }

  .color-select-btn:hover {
    border-color: var(--vscode-focusBorder, #007fd4);
  }

  .label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .chevron {
    font-size: 1.2rem;
    opacity: 0.6;
    flex-shrink: 0;
  }

  .dot {
    width: 1rem;
    height: 1rem;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .option-icon {
    flex-shrink: 0;
    opacity: 0.8;
  }

  .color-select-dropdown {
    z-index: 2100;
    max-height: 24rem;
    padding: 0.4rem;
    overflow-y: auto;
    overflow-x: hidden;
  }

  .color-select-option {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    width: 100%;
    padding: 0.6rem 0.8rem;
    background: transparent;
    color: var(--text-primary);
    border: none;
    border-radius: var(--radius-small);
    font-size: inherit;
    font-family: inherit;
    cursor: pointer;
    text-align: left;
  }

  .color-select-option:hover {
    background: var(--bg-hover);
  }

  .color-select-option.selected {
    font-weight: 600;
    background: var(--bg-selected);
    color: var(--text-selected);
    /* High contrast themes have no selection background. */
    outline: 1px solid var(--vscode-contrastActiveBorder, transparent);
    outline-offset: -1px;
  }

  .color-select-option:focus-visible {
    outline: 1px solid var(--accent);
    outline-offset: -1px;
  }

  .color-select-option.selected .modal-flag-badge {
    background: var(--fill-strong);
    color: inherit;
  }

  .hinted {
    flex: 0 0 auto;
    max-width: 60%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .option-hint {
    margin-left: auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 0.9em;
    font-weight: normal;
    opacity: 0.7;
  }

  .warning-icon {
    margin-left: auto;
    color: var(--status-warning);
    font-size: inherit;
    flex-shrink: 0;
  }

  .warning-message {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    margin-top: 0.6rem;
    padding: 0.5rem 0.8rem;
    background: color-mix(in srgb, var(--status-warning) 10%, transparent);
    border: 1px solid color-mix(in srgb, var(--status-warning) 30%, transparent);
    border-radius: var(--radius-box);
    color: var(--status-warning);
    font-size: var(--text-xs);
    line-height: 1.3;
  }

  /* The modals' flag badge (Modal.svelte); the row's gap spaces it here. */
  .color-select :global(.modal-flag-badge) {
    margin-left: 0;
  }
</style>
