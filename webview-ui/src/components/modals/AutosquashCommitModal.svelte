<script lang="ts">
  import type { ExtensionMessage } from '../../lib/vscode-api';
  import { onMount } from 'svelte';
  import Modal from '../common/Modal.svelte';
  import CommitList from '../common/CommitList.svelte';
  import { commitListItem } from '../../lib/utils/commit-list-item';
  import { t } from '../../lib/i18n/index.svelte';
  import { tooltip } from '../../lib/actions/tooltip';
  import { getVsCodeApi } from '../../lib/vscode-api';
  import { shortenRef } from '../../lib/utils/git-ref';

  interface Props {
    /** Whether to create a `fixup!`, `squash!` or `amend!` marker commit. */
    mode: 'fixup' | 'squash' | 'amend';
    /** Target commit hash the marker is attached to. */
    commit: string;
    /** Target commit subject — used to preview the generated message. */
    subject: string;
    /** amend mode: the target's full message, used to prefill the new message. */
    message?: string;
    onClose: () => void;
    /** amend mode passes the trimmed new message; fixup/squash pass nothing. */
    onConfirm: (message?: string) => void;
  }

  let { mode, commit, subject, message, onClose, onConfirm }: Props = $props();
  const commitItem = $derived(commitListItem(commit));

  const isAmend = $derived(mode === 'amend');
  // amend mode: the new message, prefilled with the target's current one.
  // Line endings are normalised (textarea values are always LF) so a CRLF
  // message edited back to the same text still counts as unchanged. Writable
  // $derived: user edits override it, a new target re-prefills it.
  const normalize = (s: string) => s.replace(/\r\n?/g, '\n').trim();
  const originalMessage = $derived(normalize(message ?? subject));
  let newMessage = $derived(originalMessage);
  const trimmedMessage = $derived(normalize(newMessage));
  let messageInput = $state<HTMLTextAreaElement | undefined>();

  // The message git generates for `commit --fixup|--squash`: the target's subject
  // line prefixed with `fixup! ` / `squash! `. This mirrors git's behaviour for a
  // normal target. If the target is itself already a `fixup!`/`squash!` commit, git
  // strips the prefix back to the original subject; the preview shows the common
  // case and may differ in that edge case.
  const prefix = $derived(mode === 'fixup' ? 'fixup!' : mode === 'squash' ? 'squash!' : 'amend!');
  // amend! carries the new message after the marker line, like git writes it.
  const previewMessage = $derived(isAmend && trimmedMessage
    ? `${prefix} ${subject}\n\n${trimmedMessage}`
    : `${prefix} ${subject}`);

  // Live count of staged files (what the marker commit captures). Refreshes
  // whenever the index changes — e.g. the user stages/unstages in the SCM view
  // we opened alongside this modal.
  let stagedCount = $state<number | null>(null);
  onMount(() => {
    if (isAmend) messageInput?.focus();
    const vscode = getVsCodeApi();
    const request = () => vscode.postMessage({ type: 'getUncommittedDiff' });
    const handler = (event: MessageEvent<ExtensionMessage>) => {
      const msg = event.data;
      if (msg?.type === 'uncommittedDiffData') {
        stagedCount = (msg.payload?.staged ?? []).length;
      } else if (msg?.type === 'repoChanged') {
        request();
      }
    };
    window.addEventListener('message', handler);
    request();
    return () => window.removeEventListener('message', handler);
  });

  // amend! may be message-only (nothing staged), but then the message must change.
  const canConfirm = $derived(isAmend
    ? stagedCount !== null && trimmedMessage !== '' && (stagedCount > 0 || trimmedMessage !== originalMessage)
    : (stagedCount ?? 0) > 0);
  const title = $derived(t(mode === 'fixup' ? 'fixup.title' : mode === 'squash' ? 'autosquash.title' : 'amendFixup.title'));
  const desc = $derived(t(mode === 'fixup' ? 'fixup.desc' : mode === 'squash' ? 'autosquash.desc' : 'amendFixup.desc'));
  const confirmLabel = $derived(t('autosquash.button'));
</script>

<Modal {title} {onClose} wide={!!commitItem}>
  <p class="modal-desc">{desc}</p>
  <div class="modal-context-card">
    <span use:tooltip={commit} class="modal-pill modal-pill--target">
      <i class="codicon codicon-git-commit"></i>
      <span class="modal-pill-text">{shortenRef(commit)}</span>
    </span>
  </div>
  {#if commitItem}<CommitList commits={[commitItem]} />{/if}

  {#if isAmend}
    <div class="modal-form-group">
      <label class="modal-field-label" for="amend-fixup-message">{t('amend.message')}</label>
      <textarea
        id="amend-fixup-message"
        class="modal-input amend-message"
        rows="8"
        bind:this={messageInput}
        bind:value={newMessage}
      ></textarea>
    </div>
  {/if}

  <div class="preview">
    <span class="preview-label">{t('autosquash.preview')}:</span>
    <div class="preview-message">{previewMessage}</div>
  </div>

  <div class="form-actions">
    <div
      class="staged-status"
      class:is-warning={stagedCount === 0 && !isAmend}
      class:is-success={(stagedCount ?? 0) > 0}
    >
      {#if stagedCount === null}
        <span class="spinner"></span>
        <span>{t('fixup.checkingStaged')}</span>
      {:else if stagedCount === 0 && isAmend}
        <i class="codicon codicon-edit"></i>
        <span>{t('amendFixup.messageOnly')}</span>
      {:else if stagedCount === 0}
        <i class="codicon codicon-warning"></i>
        <span>{t('fixup.stagedNone')}</span>
      {:else}
        <i class="codicon codicon-check modal-status-check"></i>
        <span>{t('fixup.stagedIncluded', { count: String(stagedCount) })}</span>
      {/if}
    </div>
    <button onclick={onClose}>{t('common.cancel')}</button>
    <button class="primary" onclick={() => (isAmend ? onConfirm(trimmedMessage) : onConfirm())} disabled={!canConfirm}>{confirmLabel}</button>
  </div>
</Modal>

<style>
  .preview {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-top: 10px;
  }
  .preview-label {
    color: var(--text-secondary);
    font-size: inherit;
  }
  .preview-message {
    max-height: 120px;
    overflow-y: auto;
    padding: 6px 8px;
    border-radius: 4px;
    background: var(--vscode-textCodeBlock-background, rgba(127, 127, 127, 0.12));
    border: 1px solid var(--border, rgba(127, 127, 127, 0.2));
    font-family: var(--vscode-editor-font-family, monospace);
    white-space: pre-wrap;
    word-break: break-word;
  }
  .amend-message {
    width: 100%;
    min-height: 9em;
    resize: vertical;
    font-family: var(--vscode-editor-font-family, monospace);
    overflow-y: auto;
  }
  .staged-status {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: inherit;
    color: var(--text-secondary);
    margin-right: auto;
  }
  .staged-status.is-warning { color: var(--status-warning); }
  .staged-status.is-success { color: var(--status-success); }
</style>
