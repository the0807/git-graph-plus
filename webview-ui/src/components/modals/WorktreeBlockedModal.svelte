<script lang="ts">
  import { untrack } from 'svelte';
  import ColorSelect from '../common/ColorSelect.svelte';
  import Modal from '../common/Modal.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { worktreeIcon } from '../../lib/ref-badge';
  import type { BranchInWorktree } from '../../lib/stores/modals.svelte';

  interface Props {
    /** At least one. Of several, the user picks which to open. */
    branches: BranchInWorktree[];
    onClose: () => void;
    onCopyPath: (path: string) => void;
    onReveal: (path: string) => void;
    onOpenInNewWindow: (path: string) => void;
  }

  let { branches, onClose, onCopyPath, onReveal, onOpenInNewWindow }: Props = $props();

  let picked = $state(untrack(() => branches[0].ref));
  const { ref, path, displayPath, isMain } = $derived(branches.find(b => b.ref === picked) ?? branches[0]);

  // The folder's own name stands out from where it is.
  const nameAt = $derived(Math.max(displayPath.lastIndexOf('/'), displayPath.lastIndexOf('\\')) + 1);
</script>

<Modal title={t('checkout.worktreeBlockedTitle')} {onClose}>
  <p class="modal-desc">{t(isMain ? 'checkout.worktreeBlockedMainDesc' : 'checkout.worktreeBlockedDesc')}</p>
  <div class="modal-context-card">
    <span use:tooltip={ifCut(ref)} class="modal-pill modal-pill--worktree"><i class="codicon codicon-{worktreeIcon({ isMain })}"></i><span class="modal-pill-text">{ref}</span></span>
  </div>
  {#if branches.length > 1}
    <div class="modal-form-group">
      <div class="modal-field-label" id="worktree-blocked-branch-label">{t('checkoutCommit.selectBranch')}</div>
      <ColorSelect labelledby="worktree-blocked-branch-label"
        showDot={false}
        options={branches.map(b => ({ value: b.ref, label: b.ref, color: '', icon: `codicon-${worktreeIcon(b)}` }))}
        value={picked}
        onChange={(v) => { picked = v; }}
      />
    </div>
  {/if}
  <div class="worktree-folder">
    <i class="codicon codicon-folder"></i>
    <div class="folder-text">
      <div class="folder-name truncate" use:tooltip={ifCut(displayPath.slice(nameAt))}>{displayPath.slice(nameAt) || displayPath}</div>
      <div class="folder-path truncate" use:tooltip={ifCut(displayPath)}>{displayPath}</div>
    </div>
    <button class="icon-btn" aria-label={t('file.copyPath')} use:tooltip={t('file.copyPath')} onclick={() => onCopyPath(path)}><i class="codicon codicon-copy"></i></button>
    <button class="icon-btn" aria-label={t('file.revealInExplorer')} use:tooltip={t('file.revealInExplorer')} onclick={() => onReveal(path)}><i class="codicon codicon-folder-opened"></i></button>
  </div>
  <div class="form-actions">
    <button onclick={onClose}>{t('common.close')}</button>
    <button class="primary" onclick={() => onOpenInNewWindow(path)}>{t('checkout.openInNewWindow')}</button>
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
