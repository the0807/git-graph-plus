<script lang="ts">
  import { branchStore } from '../../../lib/stores/branches.svelte';
  import { modalStore } from '../../../lib/stores/modals.svelte';
  import { getVsCodeApi } from '../../../lib/vscode-api';
  import StashApplyModal from '../StashApplyModal.svelte';
  import StashBranchModal from '../StashBranchModal.svelte';
  import StashDropModal from '../StashDropModal.svelte';
  import StashRestoreModal from '../StashRestoreModal.svelte';
  import StashSaveModal from '../StashSaveModal.svelte';

  // Stashes.

  const vscode = getVsCodeApi();
</script>

{#if modalStore.stashDrop.show}
  <StashDropModal
    index={modalStore.stashDrop.index}
    message={modalStore.stashDrop.message}
    onClose={() => { modalStore.closeStashDrop(); }}
    onDrop={() => { const { hash } = modalStore.stashDrop; modalStore.closeStashDrop(); vscode.postMessage({ type: 'stashDrop', payload: { hash } }); }}
  />
{/if}

{#if modalStore.stashBranch.show}
  <StashBranchModal
    index={modalStore.stashBranch.index}
    message={modalStore.stashBranch.message}
    onClose={() => { modalStore.closeStashBranch(); }}
    onCreate={(name) => { const { hash } = modalStore.stashBranch; modalStore.closeStashBranch(); vscode.postMessage({ type: 'stashBranch', payload: { hash, name } }); }}
  />
{/if}

{#if modalStore.stashApply.show}
  <StashApplyModal
    index={modalStore.stashApply.index}
    message={modalStore.stashApply.message}
    drop={modalStore.stashApply.drop}
    targetBranch={branchStore.currentBranchLabel}
    onClose={() => { modalStore.closeStashApply(); }}
    onApply={() => { const { hash, drop } = modalStore.stashApply; modalStore.closeStashApply(); vscode.postMessage({ type: 'stashApply', payload: { hash, drop } }); }}
  />
{/if}

{#if modalStore.stashRestore.show}
  <StashRestoreModal
    index={modalStore.stashRestore.index}
    message={modalStore.stashRestore.message}
    paths={modalStore.stashRestore.paths}
    onClose={() => { modalStore.closeStashRestore(); }}
    onRestore={() => { const { hash, index, paths } = modalStore.stashRestore; const plainPaths = [...paths]; modalStore.closeStashRestore(); vscode.postMessage({ type: 'restoreStashFiles', payload: { hash, index, paths: plainPaths } }); }}
  />
{/if}

{#if modalStore.stashSave.show}
  <StashSaveModal
    onClose={() => { modalStore.closeStashSave(); }}
    onSave={(message, includeUntracked, keepIndex) => { modalStore.closeStashSave(); vscode.postMessage({ type: 'stashSave', payload: { message: message || undefined, includeUntracked, keepIndex } }); }}
  />
{/if}
