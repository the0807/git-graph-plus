<script lang="ts">
  import Modal from '../common/Modal.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';

  interface Props {
    branchRef: string;
    displayPath: string;
    onClose: () => void;
    onOpenInNewWindow: () => void;
  }

  let { branchRef, displayPath, onClose, onOpenInNewWindow }: Props = $props();
</script>

<Modal title={t('checkout.worktreeBlockedTitle')} {onClose}>
  <p class="modal-desc">{t('checkout.worktreeBlockedDesc')}</p>
  <div class="modal-context-card">
    <span use:tooltip={ifCut(branchRef)} class="modal-pill modal-pill--target"><i class="codicon codicon-git-branch"></i><span class="modal-pill-text">{branchRef}</span></span>
  </div>
  <div class="modal-context-card">
    <i class="codicon codicon-worktree worktree-icon"></i>
    <span class="worktree-path">{displayPath}</span>
  </div>
  <div class="form-actions">
    <button onclick={onClose}>{t('common.close')}</button>
    <button class="primary" onclick={onOpenInNewWindow}>{t('checkout.openInNewWindow')}</button>
  </div>
</Modal>

<style>
  .worktree-icon {
    color: var(--text-secondary);
  }
  .worktree-path {
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: var(--text-sm);
    color: var(--text-secondary);
    word-break: break-all;
  }
</style>
