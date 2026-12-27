<script lang="ts">
  import { isSubmitEnter } from '../../lib/utils/submit-enter';
  import { isCommitHash } from '../../lib/utils/git-ref';
  import ModalWarning from '../common/ModalWarning.svelte';
  import { shortHash } from '../../lib/utils/hash-abbrev.svelte';
  import { onMount } from 'svelte';
  import Modal from '../common/Modal.svelte';
  import CommitList from '../common/CommitList.svelte';
  import { commitListItem } from '../../lib/utils/commit-list-item';
  import { t } from '../../lib/i18n/index.svelte';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { newTagNameError } from '../../lib/utils/new-branch-name';
  import TagRemoteSelect from '../common/TagRemoteSelect.svelte';
  import { TagRemoteChoice } from '../../lib/tag-remote-choice.svelte';
  import TagPushBranchSelect from '../common/TagPushBranchSelect.svelte';
  import TagPushCommits from '../common/TagPushCommits.svelte';
  import TagPushWarning from '../common/TagPushWarning.svelte';
  import { TagPushPlan } from '../../lib/tag-push-plan.svelte';
  import type { TagPush } from '../../../../src/git/types';
  import { defaultsStore } from '../../lib/stores/defaults.svelte';

  interface Props {
    startPoint: string;
    onClose: () => void;
    onCreate: (name: string, message: string, startPoint: string, push?: TagPush) => void;
  }

  let { startPoint, onClose, onCreate }: Props = $props();
  let name = $state('');
  let message = $state('');
  let pushChecked = $state(defaultsStore.current.createTag.push);
  const choice = new TagRemoteChoice();
  const push = $derived(pushChecked && choice.names.length > 0);

  const plan = new TagPushPlan(() => ({
    commit: startPoint.trim() || 'HEAD', remotes: push ? choice.targets : [], remote: choice.remote,
  }));
  let nameInput: HTMLInputElement | undefined = $state();
  const isStartPointHash = $derived(isCommitHash(startPoint));
  const commitItem = $derived(commitListItem(startPoint));
  const nameError = $derived(newTagNameError(name));

  onMount(() => { nameInput?.focus(); });

  function handleSubmit() {
    const trimmed = name.trim();
    if (!trimmed || nameError) { return; }
    onCreate(trimmed, message.trim(), startPoint.trim() || 'HEAD', push ? plan.payload : undefined);
  }
</script>

<Modal title={t('createTag.title')} {onClose} wide={!!commitItem}>
  <p class="modal-desc">{t('createTag.desc')}</p>
  <div class="modal-context-card">
    <span use:tooltip={isStartPointHash ? startPoint : ifCut(startPoint)} class="modal-pill modal-pill--source"><i class="codicon {isStartPointHash ? 'codicon-git-commit' : 'codicon-git-branch'}"></i><span class="modal-pill-text">{isStartPointHash ? shortHash(startPoint) : startPoint}</span></span>
    <i class="codicon codicon-arrow-right modal-arrow"></i>
    <span use:tooltip={ifCut(name.trim() || '...')} class="modal-pill modal-pill--tag"><i class="codicon codicon-tag"></i><span class="modal-pill-text">{name.trim() || '...'}</span></span>
  </div>
  {#if commitItem}<CommitList commits={[commitItem]} label={t('createTag.commit')} />{/if}
  {#if push}<TagRemoteSelect {choice} />{/if}
  <TagPushBranchSelect {plan} />
  <div class="modal-form-group">
    <label class="modal-field-label" for="create-tag-name">{t('createTag.name')}</label>
    <input
      class="modal-input"
      id="create-tag-name"
      type="text"
      bind:this={nameInput}
      bind:value={name}
      placeholder={t('createTag.namePlaceholder')}
      onkeydown={(e) => { if (isSubmitEnter(e)) handleSubmit(); }}
    />
  </div>
  <div class="modal-form-group">
    <label class="modal-field-label" for="create-tag-message">{t('createTag.message')}</label>
    <textarea
      class="modal-input modal-message tag-message"
      id="create-tag-message"
      bind:value={message}
      placeholder={t('createTag.messagePlaceholder')}
      rows="4"
    ></textarea>
  </div>
  {#if choice.names.length > 0}
    <div class="modal-form-group">
      <label class="modal-checkbox">
        <input type="checkbox" bind:checked={pushChecked} />
        <span>{choice.remote === undefined ? t('createTag.pushToAll') : t('createTag.pushTo', { remote: choice.remote })}</span>
      </label>
    </div>
  {/if}
  <TagPushCommits {plan} />
  <div class="modal-footer">
    {#if nameError}
      <ModalWarning text={nameError} />
    {/if}
    <TagPushWarning {plan} />
    <div class="form-actions">
      <button onclick={onClose}>{t('common.cancel')}</button>
      <button class="primary" onclick={handleSubmit} disabled={!name.trim() || !!nameError}>{push ? t('createTag.createAndPush') : t('createTag.create')}</button>
    </div>
  </div>
</Modal>

<style>
  /* A tag message is usually a line or two: keep the box at its four rows. */
  .tag-message {
    min-height: 0;
  }
</style>
