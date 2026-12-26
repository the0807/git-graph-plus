<script lang="ts">
  import { isSubmitEnter } from '../../lib/utils/submit-enter';
  import { newRemoteNameError } from '../../lib/utils/new-remote-name';
  import Modal from '../common/Modal.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { tooltip } from '../../lib/actions/tooltip';
  import { safeRemoteUrl } from '../../../../src/git/remote-address';
  import { addressText } from '../../lib/remote-address';
  import type { RemoteInfo } from '../../lib/types';

  interface Props {
    remotes: RemoteInfo[];
    onClose: () => void;
    onAdd: (name: string, url: string) => void;
    onRemove: (name: string) => void;
    onSetUrl: (name: string, url: string) => void;
    onOpenInBrowser: (name: string) => void;
  }

  let { remotes, onClose, onAdd, onRemove, onSetUrl, onOpenInBrowser }: Props = $props();

  // Any git host works (GitHub, GitLab, Bitbucket, self-hosted, ...): a remote
  // is just a name + URL, and auth goes through the user's git credentials.
  let newName = $state('');
  let newUrl = $state('');
  let editing = $state<string | null>(null);
  let editUrl = $state('');
  // The URL a saved edit replaces: the field closes once the remote has another
  // (not the typed one: git shows it rewritten by url.<base>.insteadOf), so a
  // refused URL keeps what was typed.
  let savedFrom = $state<string | null>(null);
  let confirmRemove = $state<string | null>(null);

  const trimmedName = $derived(newName.trim());
  // Caught here instead of surfacing git's raw error.
  const nameError = $derived(newRemoteNameError(newName, remotes));
  const canAdd = $derived(!!trimmedName && !!newUrl.trim() && !nameError);

  // The remote being added: the form clears once it shows up in `remotes`,
  // so a failed add (a bad URL, git refusing the name) keeps what was typed.
  let pendingAdd = $state<string | null>(null);

  function add() {
    if (!canAdd) return;
    pendingAdd = trimmedName;
    onAdd(trimmedName, newUrl.trim());
  }

  $effect(() => {
    if (pendingAdd && remotes.some(r => r.name === pendingAdd)) {
      pendingAdd = null;
      newName = '';
      newUrl = '';
    }
  });

  function startEdit(remote: RemoteInfo) {
    confirmRemove = null;
    editing = remote.name;
    editUrl = remote.fetchUrl;
    savedFrom = null;
  }

  function saveEdit(remote: RemoteInfo) {
    const url = editUrl.trim();
    if (!url || url === remote.fetchUrl) {
      editing = null;
      return;
    }
    savedFrom = remote.fetchUrl;
    onSetUrl(remote.name, url);
  }

  $effect(() => {
    const remote = remotes.find(r => r.name === editing);
    if (savedFrom !== null && remote?.fetchUrl !== savedFrom) {
      savedFrom = null;
      editing = null;
    }
  });
</script>

<Modal title={t('manageRemotes.title')} {onClose} wide>
  <p class="modal-desc">{t('manageRemotes.desc')}</p>

  {#if remotes.length === 0}
    <p class="remote-empty">{t('manageRemotes.empty')}</p>
  {:else}
    <ul class="remote-list">
      {#each remotes as remote (remote.name)}
        <li class="remote-row" data-remote={remote.name}>
          <i class="codicon codicon-cloud remote-icon"></i>
          <span class="remote-name" use:tooltip={remote.name}>{remote.name}</span>
          {#if editing === remote.name}
            <!-- svelte-ignore a11y_autofocus -->
            <input
              class="modal-input remote-edit-input"
              type="text"
              aria-label={t('addRemote.url')}
              bind:value={editUrl}
              autofocus
              onkeydown={(e) => {
                if (isSubmitEnter(e)) { e.preventDefault(); e.stopPropagation(); saveEdit(remote); }
                else if (e.key === 'Escape') { e.stopPropagation(); editing = null; }
              }}
            />
            <button class="remote-btn" onclick={() => saveEdit(remote)} aria-label={t('manageRemotes.save')} use:tooltip={t('manageRemotes.save')}>
              <i class="codicon codicon-check"></i>
            </button>
            <button class="remote-btn" onclick={() => { editing = null; }} aria-label={t('common.cancel')} use:tooltip={t('common.cancel')}>
              <i class="codicon codicon-close"></i>
            </button>
          {:else}
            <span class="remote-url" use:tooltip={addressText(remote)}>{safeRemoteUrl(remote.fetchUrl)}</span>
            {#if confirmRemove === remote.name}
              <button class="remote-btn remote-btn--danger remote-confirm" onclick={() => { confirmRemove = null; onRemove(remote.name); }}>
                {t('manageRemotes.confirmRemove')}
              </button>
              <button class="remote-btn" onclick={() => { confirmRemove = null; }} aria-label={t('common.cancel')} use:tooltip={t('common.cancel')}>
                <i class="codicon codicon-close"></i>
              </button>
            {:else}
              <button class="remote-btn" onclick={() => onOpenInBrowser(remote.name)} aria-label={t('manageRemotes.openInBrowser')} use:tooltip={t('manageRemotes.openInBrowser')}>
                <i class="codicon codicon-link-external"></i>
              </button>
              <button class="remote-btn" onclick={() => startEdit(remote)} aria-label={t('manageRemotes.editUrl')} use:tooltip={t('manageRemotes.editUrl')}>
                <i class="codicon codicon-edit"></i>
              </button>
              <button class="remote-btn remote-btn--danger" onclick={() => { editing = null; confirmRemove = remote.name; }} aria-label={t('manageRemotes.remove')} use:tooltip={t('manageRemotes.remove')}>
                <i class="codicon codicon-trash"></i>
              </button>
            {/if}
          {/if}
        </li>
      {/each}
    </ul>
  {/if}

  <div class="remote-add">
    <div class="modal-field-label">{t('manageRemotes.addSection')}</div>
    <div class="remote-add-row">
      <input
        class="modal-input remote-add-name"
        type="text"
        aria-label={t('addRemote.name')}
        placeholder={t('addRemote.name')}
        bind:value={newName}
        onkeydown={(e) => { if (isSubmitEnter(e)) { e.preventDefault(); e.stopPropagation(); add(); } }}
      />
      <input
        class="modal-input remote-add-url"
        type="text"
        aria-label={t('addRemote.url')}
        placeholder={t('addRemote.url')}
        bind:value={newUrl}
        onkeydown={(e) => { if (isSubmitEnter(e)) { e.preventDefault(); e.stopPropagation(); add(); } }}
      />
    </div>
    {#if nameError}
      <p class="remote-error" role="alert">{nameError}</p>
    {/if}
  </div>

  <div class="form-actions">
    <button onclick={onClose}>{t('common.close')}</button>
    <button class="primary" onclick={add} disabled={!canAdd}>{t('addRemote.add')}</button>
  </div>
</Modal>

<style>
  .remote-empty {
    color: var(--text-secondary);
    font-size: 12px;
    margin: 0 0 12px;
  }
  .remote-list {
    list-style: none;
    margin: 0 0 14px;
    padding: 0;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-box);
    max-height: 240px;
    overflow-y: auto;
  }
  .remote-row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 8px;
    min-height: 32px;
  }
  .remote-row + .remote-row {
    border-top: 1px solid var(--border-color);
  }
  .remote-icon {
    color: var(--text-secondary);
    flex-shrink: 0;
  }
  .remote-name {
    font-weight: 600;
    flex-shrink: 0;
    max-width: 140px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .remote-url {
    flex: 1;
    min-width: 0;
    color: var(--text-secondary);
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 12px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .remote-edit-input {
    flex: 1;
    min-width: 0;
  }
  .remote-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    min-width: 24px;
    height: 24px;
    padding: 0 4px;
    background: transparent;
    border: none;
    border-radius: var(--radius-small);
    color: var(--text-secondary);
    cursor: pointer;
    flex-shrink: 0;
  }
  .remote-btn:hover {
    background: var(--bg-hover);
    color: var(--text-primary);
  }
  .remote-btn--danger:hover,
  .remote-confirm {
    color: var(--vscode-errorForeground, #f14c4c);
  }
  .remote-confirm {
    font-size: 12px;
    padding: 0 8px;
  }
  .remote-add-row {
    display: flex;
    gap: 8px;
  }
  .remote-add-name {
    flex: 0 0 140px;
  }
  .remote-add-url {
    flex: 1;
    min-width: 0;
  }
  .remote-error {
    color: var(--vscode-errorForeground, #f14c4c);
    font-size: 12px;
    margin: 6px 0 0;
  }
</style>
