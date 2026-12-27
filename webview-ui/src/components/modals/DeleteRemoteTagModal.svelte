<script lang="ts">
  import Modal from '../common/Modal.svelte';
  import { t, tHtml } from '../../lib/i18n/index.svelte';
  import TagRemoteSelect from '../common/TagRemoteSelect.svelte';
  import { TagRemoteChoice } from '../../lib/tag-remote-choice.svelte';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';

  interface Props {
    tagName: string;
    onClose: () => void;
    /** Without a remote, from all of them. */
    onDelete: (remote?: string) => void;
  }

  let { tagName, onClose, onDelete }: Props = $props();
  const choice = new TagRemoteChoice();
</script>

<Modal title={t('deleteRemoteTag.title')} {onClose}>
  <p class="modal-desc">{@html choice.remote === undefined ? tHtml('deleteRemoteTag.confirmAll') : tHtml('deleteRemoteTag.confirm', { remote: choice.remote })}</p>
  <div class="modal-context-card">
    <span use:tooltip={ifCut(tagName)} class="modal-pill modal-pill--danger"><i class="codicon codicon-tag"></i><span class="modal-pill-text">{tagName}</span></span>
  </div>
  <TagRemoteSelect {choice} />
  <div class="form-actions">
    <button onclick={onClose}>{t('common.cancel')}</button>
    <button class="danger-btn" onclick={() => onDelete(choice.remote)}>{t('sidebar.delete')}</button>
  </div>
</Modal>
