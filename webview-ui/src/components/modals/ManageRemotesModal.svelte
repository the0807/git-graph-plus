<script lang="ts">
  import { isSubmitEnter } from '../../lib/utils/submit-enter';
  import { newRemoteNameError } from '../../lib/utils/new-remote-name';
  import Modal from '../common/Modal.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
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

  /** The row shows the fetch address; one to push to is only told here. */
  const addressTip = (remote: RemoteInfo) => {
    const text = addressText(remote);
    return text === safeRemoteUrl(remote.fetchUrl) ? ifCut(text) : text;
  };

  // Any git host works (GitHub, GitLab, Bitbucket, self-hosted, ...): a remote
  // is just a name + URL, and auth goes through the user's git credentials.
  let newName = $state('');
  let newUrl = $state('');
  let editing = $state<string | null>(null);
  let editUrl = $state('');
  /** What an edit changes: the address in the config, not the one that
   *  url.<base>.insteadOf makes of it. */
  const configuredUrl = (remote: RemoteInfo) => remote.configuredUrl ?? remote.fetchUrl;
  // The URL a saved edit replaces: the field closes once the remote has
  // another, so a refused URL keeps what was typed.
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
    editUrl = configuredUrl(remote);
    savedFrom = null;
  }

  function saveEdit(remote: RemoteInfo) {
    const url = editUrl.trim();
    if (!url || url === configuredUrl(remote)) {
      editing = null;
      return;
    }
    savedFrom = configuredUrl(remote);
    onSetUrl(remote.name, url);
  }

  $effect(() => {
    const remote = remotes.find(r => r.name === editing);
    if (savedFrom !== null && (!remote || configuredUrl(remote) !== savedFrom)) {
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
          <span class="remote-name" use:tooltip={ifCut(remote.name)}>{remote.name}</span>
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
            <button class="remote-btn icon-btn" onclick={() => saveEdit(remote)} aria-label={t('manageRemotes.save')} use:tooltip={t('manageRemotes.save')}>
              <i class="codicon codicon-check"></i>
            </button>
            <button class="remote-btn icon-btn" onclick={() => { editing = null; }} aria-label={t('common.cancel')} use:tooltip={t('common.cancel')}>
              <i class="codicon codicon-close"></i>
            </button>
          {:else}
            <span class="remote-url" use:tooltip={addressTip(remote)}>{safeRemoteUrl(remote.fetchUrl)}</span>
            {#if confirmRemove === remote.name}
              <button class="remote-btn icon-btn remote-btn--danger remote-confirm" onclick={() => { confirmRemove = null; onRemove(remote.name); }}>
                {t('manageRemotes.confirmRemove')}
              </button>
              <button class="remote-btn icon-btn" onclick={() => { confirmRemove = null; }} aria-label={t('common.cancel')} use:tooltip={t('common.cancel')}>
                <i class="codicon codicon-close"></i>
              </button>
            {:else}
              <button class="remote-btn icon-btn" onclick={() => onOpenInBrowser(remote.name)} aria-label={t('manageRemotes.openInBrowser')} use:tooltip={t('manageRemotes.openInBrowser')}>
                <i class="codicon codicon-link-external"></i>
              </button>
              <button class="remote-btn icon-btn" onclick={() => startEdit(remote)} aria-label={t('manageRemotes.editUrl')} use:tooltip={t('manageRemotes.editUrl')}>
                <i class="codicon codicon-edit"></i>
              </button>
              <button class="remote-btn icon-btn remote-btn--danger" onclick={() => { editing = null; confirmRemove = remote.name; }} aria-label={t('manageRemotes.remove')} use:tooltip={t('manageRemotes.remove')}>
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
    font-size: var(--text-sm);
    margin: 0 0 1.2rem;
  }
  .remote-list {
    list-style: none;
    margin: 0 0 1.4rem;
    padding: 0;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-box);
    max-height: 24rem;
    overflow-y: auto;
  }
  .remote-row {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    padding: 0.6rem 0.8rem;
    min-height: 3.2rem;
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
    max-width: 14rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .remote-url {
    flex: 1;
    min-width: 0;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .remote-edit-input {
    flex: 1;
    min-width: 0;
  }
  /* Over the .icon-btn's own, which comes later. */
  .remote-row .remote-btn--danger:hover,
  .remote-row .remote-confirm {
    color: var(--status-danger);
  }
  .remote-confirm {
    font-size: var(--text-sm);
    padding: 0 0.8rem;
  }
  .remote-add-row {
    display: flex;
    gap: 0.8rem;
  }
  .remote-add-name {
    flex: 0 0 14rem;
  }
  .remote-add-url {
    flex: 1;
    min-width: 0;
  }
  .remote-error {
    color: var(--status-danger);
    font-size: var(--text-sm);
    margin: 0.6rem 0 0;
  }
</style>
