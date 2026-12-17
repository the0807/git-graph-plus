<script lang="ts">
  import { suppressTooltips } from '../../lib/actions/tooltip';

  interface Option {
    value: string;
    label: string;
    color: string;
    /** Markup, rendered with {@html}: build it with tHtml(). */
    warning?: string;
    flag?: string;
    icon?: string;
  }

  interface Props {
    options: Option[];
    value: string;
    onChange: (value: string) => void;
    showDot?: boolean;
  }

  let { options, value, onChange, showDot = true }: Props = $props();

  let open = $state(false);
  let btnEl: HTMLButtonElement | undefined = $state();
  let dropdownStyle = $state('');

  // Callers can momentarily pass an empty options array — e.g., a parent
  // component that opens a modal before its store data lands, or a teardown
  // race where the source list is cleared while the dropdown is still
  // unmounting. Fall back to a placeholder so the template can render without
  // crashing on `current.icon` / `current.label`.
  let current = $derived(
    options.find(o => o.value === value)
      ?? options[0]
      ?? { value: '', label: '', color: '' }
  );

  function toggle() {
    if (open) {
      open = false;
      return;
    }
    if (btnEl) {
      const rect = btnEl.getBoundingClientRect();
      dropdownStyle = `position: fixed; top: ${rect.bottom + 2}px; left: ${rect.left}px; width: ${rect.width}px;`;
    }
    open = true;
  }

  function select(v: string) {
    onChange(v);
    open = false;
  }

  function handleClickOutside(e: MouseEvent) {
    const target = e.target as HTMLElement;
    if (!target.closest('.color-select')) {
      open = false;
    }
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

  // A click outside the webview (VS Code's editor, sidebar, ...) never
  // arrives as a click here; the window losing focus closes the dropdown,
  // like dismissOutside does for the other dropdowns.
  function handleBlur() {
    open = false;
  }

  $effect(() => {
    if (open) {
      window.addEventListener('keydown', handleEscape, true);
      window.addEventListener('click', handleClickOutside, true);
      window.addEventListener('blur', handleBlur);
      // The dropdown (z-index 2100) sits below hover tooltips (z-index 9999);
      // suppress them while it's open so a stray hover can't cover it.
      const releaseTooltips = suppressTooltips();
      return () => {
        window.removeEventListener('keydown', handleEscape, true);
        window.removeEventListener('click', handleClickOutside, true);
        window.removeEventListener('blur', handleBlur);
        releaseTooltips();
      };
    }
  });
</script>

<div class="color-select" class:open>
  <!-- Hidden sizer: renders all options to establish max width -->
  <div class="color-select-sizer" aria-hidden="true">
    {#each options as opt}
      <span class="sizer-item">
        {#if showDot}<span class="dot" style="background: transparent"></span>{/if}
        {#if opt.icon}<i class="codicon {opt.icon} option-icon"></i>{/if}
        <span>{opt.label}</span>
        {#if opt.flag}<span class="flag-badge">{opt.flag}</span>{/if}
        <i class="codicon codicon-chevron-down chevron"></i>
      </span>
    {/each}
  </div>
  <button class="color-select-btn" bind:this={btnEl} onclick={(e) => { e.stopPropagation(); toggle(); }}>
    {#if showDot}<span class="dot" style="background: {current.color}"></span>{/if}
    {#if current.icon}<i class="codicon {current.icon} option-icon"></i>{/if}
    <span class="label">{current.label}</span>
    {#if current.flag}<span class="flag-badge">{current.flag}</span>{/if}
    <i class="codicon codicon-chevron-down chevron"></i>
  </button>
  {#if open}
    <div class="color-select-dropdown" style={dropdownStyle}>
      {#each options as opt}
        <button
          class="color-select-option"
          class:selected={opt.value === value}
          onclick={(e) => { e.stopPropagation(); select(opt.value); }}
        >
          {#if showDot}<span class="dot" style="background: {opt.color}"></span>{/if}
          {#if opt.icon}<i class="codicon {opt.icon} option-icon"></i>{/if}
          <span>{opt.label}</span>
          {#if opt.flag}<span class="flag-badge">{opt.flag}</span>{/if}
          {#if opt.warning}<i class="codicon codicon-warning warning-icon"></i>{/if}
        </button>
      {/each}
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
    gap: 6px;
    padding: 5px 8px;
    font-size: inherit;
    white-space: nowrap;
  }

  .color-select-btn {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    padding: 5px 8px;
    background: var(--input-bg);
    color: var(--input-fg);
    border: 1px solid var(--input-border, var(--border-color));
    border-radius: var(--radius-box);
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
    font-size: 10px;
    opacity: 0.6;
    flex-shrink: 0;
    transition: transform 0.15s;
  }

  .open .chevron {
    transform: rotate(180deg);
  }

  .dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .option-icon {
    flex-shrink: 0;
    opacity: 0.8;
  }

  .color-select-dropdown {
    background: var(--vscode-editorWidget-background, var(--bg-secondary));
    border: 1px solid var(--vscode-editorWidget-border, var(--border-color));
    border-radius: var(--radius-box);
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.4);
    z-index: 2100;
    max-height: 240px;
    overflow-y: auto;
    overflow-x: hidden;
  }

  .color-select-option {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    padding: 6px 8px;
    background: transparent;
    color: var(--text-primary);
    border: none;
    border-radius: 0;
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
    gap: 6px;
    margin-top: 6px;
    padding: 5px 8px;
    background: color-mix(in srgb, var(--status-warning) 10%, transparent);
    border: 1px solid color-mix(in srgb, var(--status-warning) 30%, transparent);
    border-radius: var(--radius-box);
    color: var(--status-warning);
    font-size: 11px;
    line-height: 1.3;
  }

  .flag-badge {
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 11px;
    padding: 1px 6px;
    background: var(--vscode-textCodeBlock-background, rgba(128, 128, 128, 0.1));
    border: 1px solid var(--vscode-editorWidget-border, rgba(128, 128, 128, 0.25));
    border-radius: var(--radius-control);
    color: var(--text-secondary);
    flex-shrink: 0;
  }

  /* ---- Light theme overrides ---- */

</style>
