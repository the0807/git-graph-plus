<script lang="ts">
  import { startRef } from '../../../lib/start-ref';
  import { modalStore } from '../../../lib/stores/modals.svelte';
  import { getVsCodeApi } from '../../../lib/vscode-api';
  import AddWorktreeModal from '../AddWorktreeModal.svelte';
  import RemoveWorktreeModal from '../RemoveWorktreeModal.svelte';
  import WorktreeBlockedModal from '../WorktreeBlockedModal.svelte';

  // Worktrees.

  const vscode = getVsCodeApi();
</script>

{#if modalStore.addWorktree.show}
  <AddWorktreeModal
    defaultPath={modalStore.addWorktree.defaultPath}
    startPoint={modalStore.addWorktree.startPoint}
    onClose={() => { modalStore.closeAddWorktree(); }}
    onAdd={(path, branch, newBranch) => { modalStore.closeAddWorktree(); vscode.postMessage({ type: 'worktreeAdd', payload: { path, branch: branch && newBranch ? startRef(branch) : branch, newBranch } }); }}
  />
{/if}

{#if modalStore.removeWorktree.show}
  <RemoveWorktreeModal
    path={modalStore.removeWorktree.path}
    branch={modalStore.removeWorktree.branch}
    onClose={() => { modalStore.closeRemoveWorktree(); }}
    onRemove={(deleteBranch, forceDeleteBranch) => { const { path, branch } = modalStore.removeWorktree; modalStore.closeRemoveWorktree(); vscode.postMessage({ type: 'worktreeRemove', payload: { path, deleteBranch: deleteBranch ? branch : undefined, forceDeleteBranch } }); }}
  />
{/if}

{#if modalStore.worktreeBlocked.show}
  <WorktreeBlockedModal
    branches={modalStore.worktreeBlocked.branches}
    onCopyPath={(path) => { vscode.postMessage({ type: 'copyToClipboard', payload: { text: path } }); }}
    onReveal={(path) => { vscode.postMessage({ type: 'revealWorktree', payload: { path } }); }}
    onClose={() => { modalStore.closeWorktreeBlocked(); }}
    onOpenInNewWindow={(path) => {
      modalStore.closeWorktreeBlocked();
      vscode.postMessage({ type: 'openWorktreeInNewWindow', payload: { path } });
    }}
  />
{/if}
