<script lang="ts">
  import { onMount } from 'svelte';
  import type { Snippet } from 'svelte';
  import { footerHeight } from '../../lib/actions/footer-height';
  import { modalMotion } from '../../lib/actions/modal-motion';
  import { tooltip } from '../../lib/actions/tooltip';
  import { t } from '../../lib/i18n/index.svelte';
  import { leaveCopy } from '../../lib/leave-copy';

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

<div class="modal-overlay motion-overlay" out:leaveCopy|global onmousedown={trackPress} onmouseup={trackPress} onclick={handleOverlayClick} role="presentation">
  <div
    class="modal motion-dialog"
    bind:this={dialogEl}
    use:modalMotion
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
    <div class="modal-body" class:modal-body--fill={fillBody} use:footerHeight>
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
    position: relative;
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

  /* Not positioned: the buttons are placed on the dialog (modal.css), below it. */
  .modal-body {
    padding: 18px 20px;
    margin-bottom: var(--modal-footer-height, 0);
    overflow-y: auto;
    flex: 1;
    min-height: 0;
  }

  .modal-body:has(:global(.form-actions)) {
    padding-bottom: 0;
  }

  /* The gap above the buttons is their own. */
  .modal-body > :global(:has(+ :is(.modal-footer, .form-actions))) {
    margin-bottom: 0;
  }

  .modal-body--fill {
    display: flex;
    flex-direction: column;
  }

  /* Low specificity so the child that should shrink can override it. */
  :global(.modal-body--fill > *) {
    flex-shrink: 0;
  }
</style>
