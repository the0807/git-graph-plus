<script lang="ts">
  import { untrack } from 'svelte';
  import ColorSelect from '../common/ColorSelect.svelte';
  import Modal from '../common/Modal.svelte';
  import WorktreeFolder from './WorktreeFolder.svelte';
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
  <WorktreeFolder {displayPath} onCopyPath={() => onCopyPath(path)} onReveal={() => onReveal(path)} />
  <div class="form-actions">
    <button onclick={onClose}>{t('common.close')}</button>
    <button class="primary" onclick={() => onOpenInNewWindow(path)}>{t('checkout.openInNewWindow')}</button>
  </div>
</Modal>
