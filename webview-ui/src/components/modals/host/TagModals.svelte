<script lang="ts">
  import { branchStore } from '../../../lib/stores/branches.svelte';
  import { modalStore } from '../../../lib/stores/modals.svelte';
  import { getVsCodeApi } from '../../../lib/vscode-api';
  import CreateTagModal from '../CreateTagModal.svelte';
  import DeleteRemoteTagModal from '../DeleteRemoteTagModal.svelte';
  import DeleteTagModal from '../DeleteTagModal.svelte';
  import PushTagModal from '../PushTagModal.svelte';
  import TagDetailsModal from '../TagDetailsModal.svelte';

  // Tags.

  const vscode = getVsCodeApi();
</script>

{#if modalStore.deleteTag.show}
  <DeleteTagModal
    tagName={modalStore.deleteTag.name}
    hasRemote={branchStore.remotes.length > 0}
    onClose={() => { modalStore.closeDeleteTag(); }}
    onDelete={(deleteRemote) => { const name = modalStore.deleteTag.name; modalStore.closeDeleteTag(); vscode.postMessage({ type: 'deleteTag', payload: { name, deleteRemote } }); }}
  />
{/if}

{#if modalStore.createTag.show}
  <CreateTagModal
    startPoint={modalStore.createTag.ref}
    onClose={() => { modalStore.closeCreateTag(); }}
    onCreate={(name, message, startPoint, push) => { modalStore.closeCreateTag(); vscode.postMessage({ type: 'createTag', payload: { name, ref: startPoint, message: message || undefined, push } }); }}
  />
{/if}

{#if modalStore.pushTag.show}
  <PushTagModal
    tagName={modalStore.pushTag.tagName}
    remotes={branchStore.remotes}
    initialRemote={modalStore.pushTag.remote}
    onClose={() => { modalStore.closePushTag(); }}
    onPush={(remote) => {
      const name = modalStore.pushTag.tagName;
      modalStore.closePushTag();
      if (name === null) vscode.postMessage({ type: 'pushAllTags', payload: { remote } });
      else vscode.postMessage({ type: 'pushTag', payload: { name, remote } });
    }}
  />
{/if}

{#if modalStore.tagDetails.show}
  <TagDetailsModal
    name={modalStore.tagDetails.name}
    message={modalStore.tagDetails.message}
    onClose={() => { modalStore.closeTagDetails(); }}
  />
{/if}

{#if modalStore.deleteRemoteTag.show}
  <DeleteRemoteTagModal
    tagName={modalStore.deleteRemoteTag.tagName}
    onClose={() => { modalStore.closeDeleteRemoteTag(); }}
    onDelete={() => { const name = modalStore.deleteRemoteTag.tagName; modalStore.closeDeleteRemoteTag(); vscode.postMessage({ type: 'deleteRemoteTag', payload: { name } }); }}
  />
{/if}
