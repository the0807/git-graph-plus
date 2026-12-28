<script lang="ts">
  import ModalWarning from '../common/ModalWarning.svelte';
  import Modal from '../common/Modal.svelte';
  import CommitRangeList from '../common/CommitRangeList.svelte';
  import { t, tHtml } from '../../lib/i18n/index.svelte';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import TagRemoteSelect from '../common/TagRemoteSelect.svelte';
  import { TagRemoteChoice } from '../../lib/tag-remote-choice.svelte';
  import type { TagRemotes } from '../../../../src/git/types';
  import { tagRef } from '../../../../src/git/ref-names';
  import { defaultsStore } from '../../lib/stores/defaults.svelte';

  interface Props {
    tagName: string;
    onClose: () => void;
    onDelete: (deleteRemote?: TagRemotes) => void;
  }

  let { tagName, onClose, onDelete }: Props = $props();
  let deleteRemoteChecked = $state(defaultsStore.current.deleteTag.deleteRemote);
  const choice = new TagRemoteChoice();
  const hasRemote = $derived(choice.names.length > 0);
  const deleteRemote = $derived(hasRemote && deleteRemoteChecked);
  /** Whether there are commits to lose: a list takes the wide size. */
  let listed = $state(false);
</script>

<Modal title={t('deleteTag.title')} {onClose} wide={listed}>
  <p class="modal-desc">{t('deleteTag.confirm')}</p>
  <div class="modal-context-card">
    <span use:tooltip={ifCut(tagName)} class="modal-pill modal-pill--danger"><i class="codicon codicon-tag"></i><span class="modal-pill-text">{tagName}</span></span>
  </div>
  <CommitRangeList range={{ kind: 'onlyOn', refs: [tagRef(tagName)] }} label={t('deleteTag.onlyHere')} onLoad={commits => { listed = !!commits?.length; }} />
  {#if deleteRemote}<TagRemoteSelect {choice} />{/if}
  {#if hasRemote}
    <div class="modal-form-group">
      <label class="modal-checkbox modal-checkbox--danger">
        <input type="checkbox" bind:checked={deleteRemoteChecked} />
        <span>{choice.remote === undefined ? t('deleteTag.deleteFromAll') : t('deleteTag.deleteFrom', { remote: choice.remote })}</span>
      </label>
    </div>
  {/if}
  <div class="modal-footer">
    {#if deleteRemote}
      <ModalWarning html={choice.remote === undefined ? tHtml('deleteTag.deleteFromAllWarning') : tHtml('deleteTag.deleteFromWarning', { remote: choice.remote })} />
    {/if}
    <div class="form-actions">
      <button onclick={onClose}>{t('common.cancel')}</button>
      <button class="danger-btn" onclick={() => onDelete(deleteRemote ? choice.payload : undefined)}>{t('sidebar.delete')}</button>
    </div>
  </div>
</Modal>
