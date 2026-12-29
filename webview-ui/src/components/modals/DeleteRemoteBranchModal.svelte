<script lang="ts">
  import Modal from '../common/Modal.svelte';
  import CommitRangeList from '../common/CommitRangeList.svelte';
  import { t, tHtml } from '../../lib/i18n/index.svelte';
  import { tooltip } from '../../lib/actions/tooltip';
  import { remoteBranchLabel, withRemoteAddress } from '../../lib/remote-address';
  import { remoteBranchRef } from '../../../../src/git/ref-names';

  interface Props {
    remote: string;
    branchName: string;
    onClose: () => void;
    onDelete: () => void;
  }

  let { remote, branchName, onClose, onDelete }: Props = $props();
  /** Whether there are commits to lose: a list takes the wide size. */
  let listed = $state(false);
</script>

<Modal title={t('deleteRemoteBranch.title')} {onClose} wide={listed}>
  <p class="modal-desc">{@html tHtml('deleteRemoteBranch.confirm')}</p>
  <div class="modal-context-card">
    <span use:tooltip={withRemoteAddress(`${remote}/${branchName}`, remote)} class="modal-pill modal-pill--danger"><i class="codicon codicon-cloud"></i><span class="modal-pill-text">{remoteBranchLabel(`${remote}/${branchName}`)}</span></span>
  </div>
  <CommitRangeList range={{ kind: 'onlyOn', refs: [remoteBranchRef(remote, branchName)] }} label={t('deleteBranch.onlyHere')} onLoad={commits => { listed = !!commits?.length; }} />
  <div class="form-actions">
    <button onclick={onClose}>{t('common.cancel')}</button>
    <button class="danger-btn" onclick={onDelete}>{t('sidebar.delete')}</button>
  </div>
</Modal>
