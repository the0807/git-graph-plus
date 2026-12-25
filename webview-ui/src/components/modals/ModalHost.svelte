<script lang="ts">
  import { modalStore } from '../../lib/stores/modals.svelte';
  import type { FlowConfig, OperationType } from '../../lib/types';
  import { getVsCodeApi } from '../../lib/vscode-api';
  import AbortConfirmModal from './AbortConfirmModal.svelte';
  import UserDetailsModal from './UserDetailsModal.svelte';
  import BranchModals from './host/BranchModals.svelte';
  import CommitModals from './host/CommitModals.svelte';
  import FlowModals from './host/FlowModals.svelte';
  import PipelineModals from './host/PipelineModals.svelte';
  import RemoteModals from './host/RemoteModals.svelte';
  import StashModals from './host/StashModals.svelte';
  import TagModals from './host/TagModals.svelte';
  import WorktreeModals from './host/WorktreeModals.svelte';

  // Every modal opened through modalStore, rendered once for the whole
  // webview: here and in the groups under host/. App.svelte mounts this;
  // components open modals via modalStore.

  interface Props {
    /** git-flow's branch names and prefixes; the flow start/finish modals need it. */
    flowConfig: FlowConfig | null;
    /** Abort the paused operation once confirmed (App tracks it as pending). */
    onAbortOperation?: (operation: OperationType) => void;
  }
  let { flowConfig, onAbortOperation = () => {} }: Props = $props();

  const vscode = getVsCodeApi();
</script>

<BranchModals />
<CommitModals />
<TagModals />
<StashModals />
<RemoteModals />
<PipelineModals />
<WorktreeModals />
<FlowModals {flowConfig} />

{#if modalStore.userDetails.show}
  <UserDetailsModal
    onClose={() => { modalStore.closeUserDetails(); }}
    onSave={(scope, name, email) => { vscode.postMessage({ type: 'setUserDetails', payload: { scope, name, email } }); }}
    onRemove={(scope) => { vscode.postMessage({ type: 'removeUserDetails', payload: { scope } }); }}
  />
{/if}

{#if modalStore.abortConfirm.show}
  {@const { operation } = modalStore.abortConfirm}
  <AbortConfirmModal
    {operation}
    onClose={() => { modalStore.closeAbortConfirm(); }}
    onConfirm={() => { modalStore.closeAbortConfirm(); onAbortOperation(operation); }}
  />
{/if}
