<script lang="ts">
  import { onMount } from 'svelte';
  import type { Snippet } from 'svelte';
  import { tooltip } from '../../lib/actions/tooltip';
  import { t } from '../../lib/i18n/index.svelte';

  interface Props {
    title: string;
    onClose: () => void;
    children: Snippet;
    /** The one wide size (760px) instead of the default 480px: modals that
     *  list commits or other long rows. Only these two widths exist, so
     *  modals stay consistent. */
    wide?: boolean;
    /** Lay the body out as a flex column so one child marked flex-shrink: 1
     *  (e.g. a long list with its own scroll) takes the height left over,
     *  instead of the list and the body both scrolling. */
    fillBody?: boolean;
  }

  let { title, onClose, children, wide = false, fillBody = false }: Props = $props();
  let dialogEl: HTMLDivElement | undefined = $state();
  let ready = $state(false);
  const titleId = $props.id();

  // Whatever had focus before the modal opened (a toolbar button, a graph row).
  // Read during component init, before any onMount moves focus into the dialog.
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  const FOCUSABLE = [
    'a[href]', 'button:not([disabled])', 'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])', 'textarea:not([disabled])', '[tabindex]:not([tabindex="-1"])',
  ].join(', ');

  function focusables(): HTMLElement[] {
    if (!dialogEl) return [];
    return [...dialogEl.querySelectorAll<HTMLElement>(FOCUSABLE)]
      .filter(el => !el.closest('[aria-hidden="true"], [hidden], [inert]'));
  }

  // Keep Tab / Shift+Tab cycling inside the dialog instead of escaping to the
  // graph or toolbar behind the overlay.
  function trapTab(e: KeyboardEvent) {
    const items = focusables();
    if (items.length === 0) { e.preventDefault(); dialogEl?.focus(); return; }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    const inside = active instanceof HTMLElement && dialogEl?.contains(active) && active !== dialogEl;
    if (e.shiftKey && (!inside || active === first)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (!inside || active === last)) { e.preventDefault(); first.focus(); }
  }

  onMount(() => {
    // Focus the dialog so keyboard input lands in it; a modal that wants a
    // specific field focused does so in its own onMount, which runs after this.
    dialogEl?.focus();

    // Delay enabling overlay click-to-close to prevent the opening click from immediately closing the modal
    requestAnimationFrame(() => { ready = true; });

    let closed = false;
    function handleEscape(e: KeyboardEvent) {
      // A control inside the dialog (an open dropdown, an inline editor) that
      // consumed this Esc marks it handled: close that, not the whole modal.
      if (e.key === 'Escape' && !closed && !e.defaultPrevented) { closed = true; onClose(); }
    }
    window.addEventListener('keydown', handleEscape);
    return () => {
      window.removeEventListener('keydown', handleEscape);
      // Hand focus back to where the user was, unless something else (e.g. a
      // modal opened next) has already taken it.
      const active = document.activeElement;
      const focusStillHere = !active || active === document.body || !!dialogEl?.contains(active);
      if (focusStillHere && opener?.isConnected) opener.focus({ preventScroll: true });
    };
  });

  // A drag between the dialog and the overlay (selecting an input's text past
  // the edge) ends in a click on their common parent, the overlay: not a click
  // outside, so the modal stays.
  let pressTouchedDialog = false;
  function trackPress(e: MouseEvent) {
    const inDialog = e.target !== e.currentTarget;
    pressTouchedDialog = e.type === 'mousedown' ? inDialog : pressTouchedDialog || inDialog;
  }

  function handleOverlayClick() {
    if (ready && !pressTouchedDialog) { onClose(); }
  }

  // Fallback Enter handler: if focus is still on the dialog (e.g. the primary button
  // was disabled at mount while conflict prediction loaded), Enter would otherwise
  // do nothing. Trigger the first non-disabled `.primary` button inside the modal.
  function handleDialogKeydown(e: KeyboardEvent) {
    if (e.key === 'Tab') { trapTab(e); return; }
    if (e.key !== 'Enter') { return; }
    const target = e.target as HTMLElement | null;
    // Don't hijack Enter from inputs/textareas/selects — they have their own behavior.
    if (target && ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(target.tagName)) { return; }
    const primary = dialogEl?.querySelector<HTMLButtonElement>('button.primary:not([disabled])');
    if (primary) {
      e.preventDefault();
      primary.click();
    }
  }
</script>

<div class="modal-overlay" onmousedown={trackPress} onmouseup={trackPress} onclick={handleOverlayClick} role="presentation">
  <div
    class="modal"
    bind:this={dialogEl}
    onclick={(e) => e.stopPropagation()}
    onkeydown={handleDialogKeydown}
    role="dialog"
    aria-modal="true"
    aria-labelledby={titleId}
    tabindex={-1}
    class:modal--wide={wide}
  >
    <div class="modal-header">
      <span class="modal-title" id={titleId}>{title}</span>
      <button class="modal-close" onclick={onClose} aria-label={t('common.close')} use:tooltip={t('common.closeEsc')}><i class="codicon codicon-close"></i></button>
    </div>
    <div class="modal-body" class:modal-body--fill={fillBody}>
      {@render children()}
    </div>
  </div>
</div>

<style>
  .modal-overlay {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.2);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 2000;
  }

  .modal {
    background: var(--vscode-editorWidget-background, var(--bg-secondary));
    border: 1px solid rgba(128, 128, 128, 0.3);
    border-radius: 8px;
    width: 480px;
    max-height: 80vh;
    display: flex;
    flex-direction: column;
    box-shadow: 0 12px 48px rgba(0, 0, 0, 0.6), 0 0 0 1px rgba(255, 255, 255, 0.05);
    outline: none;
  }

  .modal--wide {
    width: min(760px, 92vw);
  }

  :global(body:is(.vscode-light, .vscode-high-contrast-light)) .modal {
    box-shadow: 0 12px 48px rgba(0, 0, 0, 0.15), 0 0 0 1px rgba(0, 0, 0, 0.08);
  }

  .modal-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 14px 12px 14px 20px;
    border-bottom: 1px solid rgba(128, 128, 128, 0.2);
    flex-shrink: 0;
  }

  .modal-title {
    font-weight: 700;
    font-size: 15px;
  }

  .modal-close {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: transparent;
    color: var(--text-secondary);
    font-size: 14px;
    line-height: 1;
    padding: 4px 8px;
    border-radius: var(--radius-control);
  }

  .modal-close:hover {
    background: rgba(128, 128, 128, 0.2);
    color: var(--text-primary);
  }

  .modal-body {
    padding: 18px 20px;
    overflow-y: auto;
    flex: 1;
    min-height: 0;
  }

  .modal-body--fill {
    display: flex;
    flex-direction: column;
  }

  /* Low specificity so the child that should shrink can override it. */
  :global(.modal-body--fill > *) {
    flex-shrink: 0;
  }

  /* ── Shared modal classes (used by child modal components) ── */

  :global(.modal-desc) {
    font-size: inherit;
    color: var(--text-secondary);
    margin-bottom: 14px;
    line-height: 1.6;
    overflow-wrap: anywhere;
  }

  :global(.modal-emph--danger) { color: var(--status-danger); }
  :global(.modal-emph--info) { color: var(--status-info); }

  :global(.modal-context-card) {
    padding: 8px 12px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    margin-bottom: 14px;
    flex-wrap: nowrap;
    overflow: visible;
  }

  /* Mirrors the graph ref-badge: neutral fill + colored left accent bar
     (::before, clipped to the rounded corners via overflow). The bar color is
     --pill-color; tag/stash add a light tint like the graph's fixed-color refs.
     source(green)/target(blue) keep their colors to show operation direction. */
  :global(.modal-pill) {
    display: inline-flex;
    align-items: center;
    vertical-align: middle;
    gap: 3px;
    padding: 1px 7px 1px calc(var(--badge-bar-width, 4px) + 6px);
    border-radius: var(--radius-control);
    font-size: 12px;
    font-weight: normal;
    flex-shrink: 1;
    min-width: 0;
    max-width: 40%;
    position: relative;
    overflow: hidden;
    /* Dark theme defaults: neutral fill */
    background: rgba(255, 255, 255, 0.05);
    color: #fff;
    border: 1px solid rgba(255, 255, 255, 0.12);
  }

  :global(.modal-pill::before) {
    content: '';
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    width: var(--badge-bar-width, 4px);
    background: var(--pill-color);
  }

  :global(.modal-pill-text) {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
  }


  :global(.modal-pill .codicon[class*='codicon-']) {
    font-size: 12px;
    line-height: 1;
    flex-shrink: 0;
  }

  :global(.modal-pill--source) { --pill-color: var(--role-source); }
  :global(.modal-pill--target) { --pill-color: var(--role-target); }
  :global(.modal-pill--danger) { --pill-color: var(--status-danger); background: color-mix(in srgb, var(--status-danger) 18%, transparent); }
  :global(.modal-pill--tag)    { --pill-color: var(--role-tag); background: color-mix(in srgb, var(--role-tag) 20%, transparent); }
  :global(.modal-pill--stash)  { --pill-color: #888; background: color-mix(in srgb, #888 28%, transparent); }

  /* Light theme overrides */
  :global(body:is(.vscode-light, .vscode-high-contrast-light) .modal-pill) {
    background: rgba(0, 0, 0, 0.04);
    color: #000;
    border: 1px solid rgba(0, 0, 0, 0.15);
  }

  :global(body:is(.vscode-light, .vscode-high-contrast-light) .modal-pill--tag)    { background: color-mix(in srgb, var(--role-tag) 20%, #fff); }
  :global(body:is(.vscode-light, .vscode-high-contrast-light) .modal-pill--stash)  { background: color-mix(in srgb, #888 28%, #fff); }

  :global(.modal-arrow) {
    color: var(--text-secondary);
    flex-shrink: 0;
  }

  /* A block whatever the element (label, span or div), so the bottom margin
     parts every title from its field the same way. */
  :global(.modal-field-label) {
    display: block;
    font-size: 11px;
    color: var(--text-secondary);
    margin-bottom: 3px;
  }

  :global(.modal-input) {
    width: 100%;
    box-sizing: border-box;
    background: var(--input-bg);
    border: 1px solid var(--input-border, var(--border-color));
    border-radius: var(--radius-box);
    padding: 6px 10px;
    color: var(--input-fg);
    font-size: inherit;
    font-family: inherit;
    outline: none;
  }
  :global(.modal-input:focus) {
    border-color: var(--vscode-focusBorder, #007fd4);
  }
  /* A read-only list in a bordered box (commits, files): about six rows
     before it scrolls. Rows set their own alignment. */
  :global(.modal-list) {
    list-style: none;
    margin: 0 0 14px;
    padding: 0;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-box);
    max-height: calc(6 * 27px + 2px);
    overflow-x: hidden;
    overflow-y: auto;
  }
  :global(.modal-list-row) {
    display: flex;
    line-height: 18px;
    gap: 8px;
    min-width: 0;
    padding: 4px 10px;
  }
  :global(.modal-list-row + .modal-list-row) {
    border-top: 1px solid var(--border-color);
  }

  /* A commit/tag message box: monospace like git's own editor. */
  :global(.modal-message) {
    /* A textarea is inline-block and sits on the text baseline, which leaves a
       descender's worth of space under it: block drops that extra gap. */
    display: block;
    min-height: 9em;
    resize: vertical;
    font-family: var(--vscode-editor-font-family, monospace);
    overflow-y: auto;
  }

  :global(.modal-checkbox) {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: inherit;
    color: var(--text-secondary);
    cursor: pointer;
  }

  :global(.modal-checkbox input[type="checkbox"]) {
    appearance: none;
    width: 14px;
    height: 14px;
    border: 1px solid var(--text-secondary);
    border-radius: var(--radius-small);
    background: transparent;
    cursor: pointer;
    position: relative;
    flex-shrink: 0;
  }

  :global(.modal-checkbox input[type="checkbox"]:focus) {
    outline: none;
    border-color: var(--vscode-focusBorder, #007fd4);
  }

  :global(.modal-checkbox input[type="checkbox"]:checked) {
    background: var(--vscode-button-background, #0078d4);
    border-color: var(--vscode-button-background, #0078d4);
  }

  :global(.modal-checkbox input[type="checkbox"]:checked::after) {
    content: '';
    position: absolute;
    left: 50%;
    top: 50%;
    width: 4px;
    height: 8px;
    border: solid var(--vscode-button-foreground, #fff);
    border-width: 0 2px 2px 0;
    /* Center the rotated checkmark in the box; the extra -10% on Y compensates
       for the tick's optical centre sitting below its geometric centre. */
    transform: translate(-50%, -60%) rotate(45deg);
  }

  :global(.modal-checkbox--danger input[type="checkbox"]:checked) {
    background: var(--status-danger-bg);
    border-color: var(--status-danger-bg);
  }

  :global(.modal-checkbox--danger input[type="checkbox"]:checked::after) {
    border-color: #fff;
  }

  :global(.modal-radio) {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: inherit;
    color: var(--text-secondary);
    cursor: pointer;
    padding: 2px 0;
  }

  :global(.modal-radio input[type="radio"]) {
    appearance: none;
    width: 14px;
    height: 14px;
    border: 1px solid var(--text-secondary);
    border-radius: 50%;
    background: transparent;
    cursor: pointer;
    flex-shrink: 0;
    position: relative;
  }

  :global(.modal-radio input[type="radio"]:checked) {
    background: var(--vscode-button-background, #0078d4);
    border-color: var(--vscode-button-background, #0078d4);
  }

  :global(.modal-radio input[type="radio"]:checked::after) {
    content: '';
    position: absolute;
    top: 3px;
    left: 3px;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--vscode-button-foreground, #fff);
  }

  :global(.modal-warning) {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 10px;
    background: color-mix(in srgb, var(--status-warning) 8%, transparent);
    border: 1px solid color-mix(in srgb, var(--status-warning) 25%, transparent);
    border-radius: var(--radius-box);
    color: var(--status-warning);
    font-size: 11px;
    margin: 0 0 6px;
  }

  :global(.modal-warning.modal-warning--danger) {
    background: color-mix(in srgb, var(--status-danger) 8%, transparent);
    border-color: color-mix(in srgb, var(--status-danger) 25%, transparent);
    color: var(--status-danger);
  }

  /* A command named in a warning (`git push -u`). */
  :global(.modal-warning code) {
    font-family: var(--vscode-editor-font-family, monospace);
    background: var(--vscode-textCodeBlock-background, rgba(128,128,128,0.15));
    border-radius: var(--radius-small);
    padding: 1px 4px;
  }

  /* A status line next to the buttons: a check still running (spinner),
     a warning or an all-clear (conflict prediction, staged changes). */
  :global(.modal-status) {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: inherit;
    margin-right: auto;
    color: var(--text-secondary);
  }

  :global(.modal-status.is-warning) { color: var(--status-warning); }
  :global(.modal-status.is-success) { color: var(--status-success); }

  /* Slightly bolder success checkmark for status rows (no-conflict prediction,
     amend staged-included). */
  :global(.modal-status-check) {
    -webkit-text-stroke: 0.5px currentColor;
  }

  :global(.modal-form-group) {
    margin-bottom: 12px;
  }

  /* Checkboxes sit closer than other fields: 8px below the box above them (a
     context card, a list or an input), and 6px between two of them, whether
     in one group or in groups one after another (the more specific rule
     below wins over the box rule for a checkbox group). */
  :global(:is(.modal-context-card, .modal-list, .modal-form-group):has(+ .modal-form-group > .modal-checkbox:first-child)) {
    margin-bottom: 8px;
  }
  :global(.modal-checkbox + .modal-checkbox) {
    margin-top: 6px;
  }
  :global(.modal-form-group:has(> .modal-checkbox:last-child):has(+ .modal-form-group > .modal-checkbox:first-child)) {
    margin-bottom: 6px;
  }

  :global(.form-actions) {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 16px;
  }

  :global(.modal-form-group + .form-actions) {
    margin-top: 12px;
  }

  :global(.modal-warning + .form-actions) {
    margin-top: 6px;
  }

  :global(.modal-form-group:last-of-type) {
    margin-bottom: 0;
  }

  :global(.danger-btn) {
    background: var(--vscode-errorForeground, #f44336) !important;
    color: #fff !important;
  }

  :global(.modal-flag-badge) {
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 11px;
    padding: 1px 6px;
    background: var(--vscode-textCodeBlock-background, rgba(128, 128, 128, 0.1));
    border: 1px solid var(--vscode-editorWidget-border, rgba(128, 128, 128, 0.25));
    border-radius: var(--radius-control);
    color: var(--text-secondary);
    flex-shrink: 0;
    margin-left: 4px;
  }
</style>
