<script lang="ts">
  import { splitUpstreamRef } from '../../../../src/git/upstream-ref';
  import Modal from '../common/Modal.svelte';
  import ColorSelect from '../common/ColorSelect.svelte';
  import { t, tHtml } from '../../lib/i18n/index.svelte';
  import ModalWarning from '../common/ModalWarning.svelte';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { remoteBranchLabel, remoteOptions, withRemoteAddress } from '../../lib/remote-address';
  import { branchStore } from '../../lib/stores/branches.svelte';

  interface Props {
    branchName: string;
    currentUpstream?: string;
    onClose: () => void;
    onSet: (remote: string, remoteBranch: string, createRemote: boolean) => void;
  }

  let { branchName, currentUpstream = '', onClose, onSet }: Props = $props();

  const remoteNames = $derived([...new Set(branchStore.remotes.map(r => r.name))]);

  // svelte-ignore state_referenced_locally
  const parsed = splitUpstreamRef(currentUpstream, remoteNames);
  // svelte-ignore state_referenced_locally
  let selectedRemote = $state(
    remoteNames.includes(parsed.remote) ? parsed.remote : branchStore.defaultRemote ?? '');

  const remoteBranchesForRemote = $derived(
    branchStore.remoteBranches
      // b.remote, not a name prefix: `a/b/x` on remote `a/b` is not a branch
      // `b/x` of a remote `a`.
      .filter(b => b.remote === selectedRemote)
      .map(b => b.name.substring(selectedRemote.length + 1))
  );

  // The name a new remote branch gets: the current upstream's (gone from the
  // remote), else the branch's own. A different name is a push, not this modal.
  // svelte-ignore state_referenced_locally
  const newBranchName = parsed.branch || branchName;
  const newBranchOffered = $derived(!!newBranchName && !remoteBranchesForRemote.includes(newBranchName));
  // The new one is worded like the Push modal's target.
  const branchOptions = $derived([
    ...(newBranchOffered
      ? [{ value: newBranchName, label: t('push.new', { target: `${selectedRemote}/${newBranchName}` }), color: '' }]
      : []),
    ...remoteBranchesForRemote.map(b => ({ value: b, label: `${selectedRemote}/${b}`, color: '' })),
  ]);

  let chosenBranch = $state(newBranchName);
  // A choice the newly picked remote lacks falls back to the first option.
  const activeBranch = $derived(
    branchOptions.some(o => o.value === chosenBranch) ? chosenBranch : (branchOptions[0]?.value ?? '')
  );
  const remoteBranchExists = $derived(remoteBranchesForRemote.includes(activeBranch));

  function handleSubmit() {
    if (selectedRemote && activeBranch) {
      onSet(selectedRemote, activeBranch, !remoteBranchExists);
    }
  }
</script>

<Modal title={t('setUpstream.title')} {onClose}>
  <p class="modal-desc">{t('setUpstream.desc', { branch: branchName })}</p>
  <div class="modal-context-card">
    <span use:tooltip={ifCut(branchName)} class="modal-pill modal-pill--target"><i class="codicon codicon-git-branch"></i><span class="modal-pill-text">{branchName}</span></span>
    <i class="codicon codicon-arrow-both modal-arrow"></i>
    <span use:tooltip={withRemoteAddress(`${selectedRemote}/${activeBranch || branchName}`, selectedRemote)} class="modal-pill modal-pill--source"><i class="codicon codicon-cloud"></i><span class="modal-pill-text">{remoteBranchLabel(`${selectedRemote}/${activeBranch || branchName}`)}</span></span>
  </div>

  {#if remoteNames.length > 1}
    <div class="modal-form-group">
      <div class="modal-field-label" id="set-upstream-remote-label">{t('setUpstream.remote')}</div>
      <ColorSelect labelledby="set-upstream-remote-label"
        options={remoteOptions(remoteNames)}
        value={selectedRemote}
        onChange={(v) => { selectedRemote = v; }}
        showDot={false}
      />
    </div>
  {/if}

  <div class="modal-form-group">
    <div class="modal-field-label" id="set-upstream-remote-branch-label">{t('setUpstream.remoteBranch')}</div>
    <ColorSelect labelledby="set-upstream-remote-branch-label"
      options={branchOptions}
      value={activeBranch}
      onChange={(v) => { chosenBranch = v; }}
      showDot={false}
    />
  </div>

  <div class="modal-footer">
    {#if activeBranch && !remoteBranchExists}
      <ModalWarning html={tHtml('setUpstream.willCreate')} icon="info" role="status" />
    {/if}

    <div class="form-actions">
      <button onclick={onClose}>{t('common.cancel')}</button>
      <button class="primary" onclick={handleSubmit} disabled={!activeBranch}>{t('setUpstream.set')}</button>
    </div>
  </div>
</Modal>

