<script lang="ts">
  import Modal from '../common/Modal.svelte';
  import { t, tHtml } from '../../lib/i18n/index.svelte';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { stashLabel } from '../../../../src/git/ref-names';

  interface Props {
    index: number;
    message: string;
    paths: string[];
    onClose: () => void;
    onRestore: () => void;
  }

  let { index, message, paths, onClose, onRestore }: Props = $props();
  const label = $derived(stashLabel({ index, message }));
</script>

<Modal title={t('stashRestore.title')} {onClose}>
  <p class="modal-desc">{@html tHtml('stashRestore.desc')}</p>
  <div class="modal-context-card">
    <span use:tooltip={ifCut(label)} class="modal-pill modal-pill--stash"><i class="codicon codicon-archive"></i><span class="modal-pill-text">{label}</span></span>
  </div>
  <div class="modal-field-label">{t('stashRestore.files')}</div>
  <ul class="modal-list">
    {#each paths as p}
      <li class="modal-list-row restore-file-row" use:tooltip={ifCut(p)}><i class="codicon codicon-file"></i><span class="restore-file-name">{p}</span></li>
    {/each}
  </ul>
  <div class="form-actions">
    <button onclick={onClose}>{t('common.cancel')}</button>
    <!-- Overwrites working-tree files: a danger button, which Enter doesn't press. -->
    <button class="danger-btn" onclick={onRestore}>{t('stashRestore.restore')}</button>
  </div>
</Modal>

<style>
  .restore-file-row {
    align-items: center;
  }
  .restore-file-row .codicon {
    color: var(--text-secondary);
    flex-shrink: 0;
  }
  .restore-file-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
