<script lang="ts">
  import { splitUpstreamRef } from '../../../../src/git/upstream-ref';
  import Modal from '../common/Modal.svelte';
  import ColorSelect from '../common/ColorSelect.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { tooltip } from '../../lib/actions/tooltip';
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
  let selectedRemote = $state(parsed.remote || remoteNames[0] || 'origin');

  const remoteBranchesForRemote = $derived(
    branchStore.remoteBranches
      // b.remote, not a name prefix: `a/b/x` on remote `a/b` is not a branch
      // `b/x` of a remote `a`. The symbolic <remote>/HEAD is named just <remote>.
      .filter(b => b.remote === selectedRemote && b.name !== selectedRemote)
      .map(b => b.name.substring(selectedRemote.length + 1))
  );

  const remoteOptions = $derived(remoteNames.map(r => ({ value: r, label: r, color: '' })));

  // Worded like the Push modal's target. The name a new remote branch gets: the current upstream's (gone from the
  // remote), else the branch's own. A different name is a push, not this modal.
  // svelte-ignore state_referenced_locally
  const newBranchName = parsed.branch || branchName;
  const newBranchOffered = $derived(!!newBranchName && !remoteBranchesForRemote.includes(newBranchName));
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
    <span use:tooltip={branchName} class="modal-pill modal-pill--target"><i class="codicon codicon-git-branch"></i><span class="modal-pill-text">{branchName}</span></span>
    <i class="codicon codicon-arrow-both modal-arrow"></i>
    <span use:tooltip={`${selectedRemote}/${activeBranch || branchName}`} class="modal-pill modal-pill--source"><i class="codicon codicon-cloud"></i><span class="modal-pill-text">{selectedRemote}/{activeBranch || branchName}</span></span>
  </div>

  {#if remoteNames.length > 1}
    <div class="modal-form-group">
      <div class="modal-field-label">{t('setUpstream.remote')}</div>
      <ColorSelect
        options={remoteOptions}
        value={selectedRemote}
        onChange={(v) => { selectedRemote = v; }}
        showDot={false}
      />
    </div>
  {/if}

  <div class="modal-form-group">
    <div class="modal-field-label">{t('setUpstream.remoteBranch')}</div>
    <ColorSelect
      options={branchOptions}
      value={activeBranch}
      onChange={(v) => { chosenBranch = v; }}
      showDot={false}
    />
  </div>

  {#if activeBranch && !remoteBranchExists}
    <p class="notice">
      <i class="codicon codicon-info"></i>
      {t('setUpstream.willCreate.pre')}<code class="cmd">git push -u</code>{t('setUpstream.willCreate.post')}
    </p>
  {/if}

  <div class="form-actions">
    <button onclick={onClose}>{t('common.cancel')}</button>
    <button class="primary" onclick={handleSubmit} disabled={!activeBranch}>{t('setUpstream.set')}</button>
  </div>
</Modal>

<style>
  .notice {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: inherit;
    color: var(--text-secondary);
    margin: 0;
  }

  .cmd {
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 11px;
    background: var(--vscode-textCodeBlock-background, rgba(128,128,128,0.15));
    border-radius: var(--radius-small);
    padding: 1px 4px;
  }
</style>
