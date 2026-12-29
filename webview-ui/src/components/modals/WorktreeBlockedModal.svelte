<script lang="ts">
  import Modal from '../common/Modal.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { worktreeIcon } from '../../lib/ref-badge';

  interface Props {
    branchRef: string;
    displayPath: string;
    /** It is the main worktree that has the branch. */
    isMain: boolean;
    onClose: () => void;
    onCopyPath: () => void;
    onReveal: () => void;
    onOpenInNewWindow: () => void;
  }

  let { branchRef, displayPath, isMain, onClose, onCopyPath, onReveal, onOpenInNewWindow }: Props = $props();

  // The folder's own name stands out from where it is.
  const nameAt = $derived(Math.max(displayPath.lastIndexOf('/'), displayPath.lastIndexOf('\\')) + 1);
</script>

<Modal title={t('checkout.worktreeBlockedTitle')} {onClose}>
  <p class="modal-desc">{t(isMain ? 'checkout.worktreeBlockedMainDesc' : 'checkout.worktreeBlockedDesc')}</p>
  <div class="modal-context-card">
    <span use:tooltip={ifCut(branchRef)} class="modal-pill modal-pill--worktree"><i class="codicon codicon-{worktreeIcon({ isMain })}"></i><span class="modal-pill-text">{branchRef}</span></span>
  </div>
  <div class="worktree-folder">
    <i class="codicon codicon-folder"></i>
    <div class="folder-text">
      <div class="folder-name truncate" use:tooltip={ifCut(displayPath.slice(nameAt))}>{displayPath.slice(nameAt) || displayPath}</div>
      <div class="folder-path truncate" use:tooltip={ifCut(displayPath)}>{displayPath}</div>
    </div>
    <button class="icon-btn" aria-label={t('file.copyPath')} use:tooltip={t('file.copyPath')} onclick={onCopyPath}><i class="codicon codicon-copy"></i></button>
    <button class="icon-btn" aria-label={t('file.revealInExplorer')} use:tooltip={t('file.revealInExplorer')} onclick={onReveal}><i class="codicon codicon-folder-opened"></i></button>
  </div>
  <div class="form-actions">
    <button onclick={onClose}>{t('common.close')}</button>
    <button class="primary" onclick={onOpenInNewWindow}>{t('checkout.openInNewWindow')}</button>
  </div>
</Modal>

<style>
  .worktree-folder {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    margin-bottom: 1.4rem;
    padding: 0.8rem 0.8rem 0.8rem 1.2rem;
    border-radius: var(--radius-box);
    background: var(--fill-soft);
  }

  .worktree-folder > .codicon { color: var(--text-secondary); }

  .folder-text {
    flex: 1;
    min-width: 0;
    margin: 0 0.6rem;
    user-select: text;
  }

  .folder-name { font-weight: 600; }

  .folder-path {
    margin-top: 0.2rem;
    font-size: var(--text-sm);
    color: var(--text-secondary);
  }
</style>
