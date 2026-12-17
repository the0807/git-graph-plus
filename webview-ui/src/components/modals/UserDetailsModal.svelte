<script lang="ts">
  import ModalWarning from '../common/ModalWarning.svelte';
  import { requestFromHost } from '../../lib/utils/host-request';
  import { onMount } from 'svelte';
  import Modal from '../common/Modal.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { tooltip } from '../../lib/actions/tooltip';
  import { avatarStore } from '../../lib/stores/avatars.svelte';
  import type { UserDetails, UserIdentity, UserConfigScope } from '../../lib/types';

  interface Props {
    onClose: () => void;
    onSave: (scope: UserConfigScope, name: string, email: string) => void;
    onRemove: (scope: UserConfigScope) => void;
  }

  let { onClose, onSave, onRemove }: Props = $props();


  let details = $state<UserDetails | null>(null);
  // The identities couldn't be read (git failed or the host didn't answer).
  let loadFailed = $state(false);
  const USER_DETAILS_TIMEOUT_MS = 30_000;
  let scope = $state<UserConfigScope>('local');
  let name = $state('');
  let email = $state('');
  let confirmRemove = $state(false);
  let nameInput: HTMLInputElement | undefined = $state();

  const hasAny = (id: UserIdentity) => id.name !== null || id.email !== null;

  // Fields always mirror the selected scope, so what is shown is exactly what
  // Save overwrites and Remove deletes — never a value from the other scope.
  function selectScope(s: UserConfigScope) {
    scope = s;
    confirmRemove = false;
    name = details?.[s].name ?? '';
    email = details?.[s].email ?? '';
  }

  onMount(() => {
    const req = requestFromHost('userDetailsData', requestId => ({ type: 'getUserDetails', payload: { requestId } }), USER_DETAILS_TIMEOUT_MS);
    req.promise.then(({ details: read }) => {
      if (!read) { loadFailed = true; return; }
      details = read;
      // Always open on local: changing every repository's identity should be
      // a deliberate switch to global, never the default a quick save hits.
      selectScope('local');
      requestAnimationFrame(() => nameInput?.focus());
    }, () => { loadFailed = true; });
    return req.cancel;
  });

  const trimmedName = $derived(name.trim());
  const trimmedEmail = $derived(email.trim());
  const scopeValues = $derived(details?.[scope] ?? { name: null, email: null });
  const scopeHasValue = $derived(hasAny(scopeValues));
  const localOverrides = $derived(scope === 'global' && !!details && hasAny(details.local));
  const flagLike = $derived(trimmedName.startsWith('-') || trimmedEmail.startsWith('-'));
  // git accepts any string, so an odd-looking email only warns, never blocks.
  const emailLooksOff = $derived(!!trimmedEmail && !/^[^\s@]+@[^\s@]+$/.test(trimmedEmail));
  const changed = $derived(trimmedName !== (scopeValues.name ?? '') || trimmedEmail !== (scopeValues.email ?? ''));
  const canSave = $derived(!!details && !!trimmedName && !!trimmedEmail && !flagLike && changed);

  const effective = $derived(details?.effective ?? { name: null, email: null });
  // Which scope(s) the effective values come from. Neither matching means a
  // system-level config or an include supplies them.
  const effectiveSource = $derived.by(() => {
    if (!details || !hasAny(effective)) return null;
    const from = (key: 'name' | 'email') => {
      const v = effective[key];
      if (v === null) return null;
      if (details!.local[key] === v) return 'local';
      if (details!.global[key] === v) return 'global';
      return 'other';
    };
    const sources = new Set([from('name'), from('email')].filter(Boolean));
    if (sources.has('other')) return t('userDetails.sourceOther');
    return [...sources].map(s => (s === 'local' ? t('userDetails.sourceLocal') : t('userDetails.sourceGlobal'))).join(' + ');
  });

  const scopes: Array<{ value: UserConfigScope; icon: string; title: string; flag: string }> = $derived([
    { value: 'local', icon: 'codicon-repo', title: t('userDetails.scopeLocal'), flag: '--local' },
    { value: 'global', icon: 'codicon-globe', title: t('userDetails.scopeGlobal'), flag: '--global' },
  ]);

  function summary(id: UserIdentity): string | null {
    if (!hasAny(id)) return null;
    return id.name ?? id.email;
  }

  function save() {
    if (!canSave) return;
    onSave(scope, trimmedName, trimmedEmail);
    onClose();
  }

  function remove() {
    if (!confirmRemove) { confirmRemove = true; return; }
    onRemove(scope);
    onClose();
  }

  function onKeydown(e: KeyboardEvent) {
    if (e.key === 'Enter') { e.preventDefault(); save(); }
  }

  function onScopeKeydown(e: KeyboardEvent) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const next: UserConfigScope = scope === 'local' ? 'global' : 'local';
    selectScope(next);
    (e.currentTarget as HTMLElement).querySelector<HTMLButtonElement>(`[data-scope="${next}"]`)?.focus();
  }
</script>

<Modal title={t('userDetails.title')} {onClose}>
  <p class="modal-desc">{t('userDetails.desc')}</p>

  {#if loadFailed}
    <p class="modal-desc">{t('common.loadFailed')}</p>
  {:else if !details}
    <p class="ud-loading"><span class="ud-spinner"></span>{t('userDetails.loading')}</p>
  {:else}
    <div class="ud-identity" class:unset={!hasAny(effective)}>
      {#if avatarStore.enabled && effective.email}
        <img class="ud-avatar" src={avatarStore.url(effective.email)} alt="" />
      {:else}
        <span class="ud-avatar ud-avatar--icon"><i class="codicon codicon-account"></i></span>
      {/if}
      <div class="ud-identity-text">
        <div class="ud-identity-caption">{t('userDetails.effective')}</div>
        {#if hasAny(effective)}
          <div class="ud-identity-name" use:tooltip={effective.name ?? ''}>{effective.name ?? t('userDetails.noName')}</div>
          <div class="ud-identity-email" use:tooltip={effective.email ?? ''}>{effective.email ?? t('userDetails.noEmail')}</div>
        {:else}
          <div class="ud-identity-name">{t('userDetails.notSet')}</div>
          <div class="ud-identity-email">{t('userDetails.notSetHint')}</div>
        {/if}
      </div>
      {#if effectiveSource}
        <span class="ud-source">{effectiveSource}</span>
      {/if}
    </div>

    <div class="modal-form-group">
      <div class="modal-field-label" id="ud-scope-label">{t('userDetails.scope')}</div>
      <!-- svelte-ignore a11y_interactive_supports_focus -->
      <div class="ud-scopes" role="radiogroup" aria-labelledby="ud-scope-label" onkeydown={onScopeKeydown}>
        {#each scopes as s (s.value)}
          {@const value = summary(details[s.value])}
          <button
            type="button"
            class="ud-scope"
            class:selected={scope === s.value}
            role="radio"
            aria-checked={scope === s.value}
            tabindex={scope === s.value ? 0 : -1}
            data-scope={s.value}
            onclick={() => selectScope(s.value)}
          >
            <span class="ud-scope-head">
              <i class="codicon {s.icon}"></i>
              <span class="ud-scope-title">{s.title}</span>
              <span class="modal-flag-badge ud-scope-flag">{s.flag}</span>
            </span>
            <span class="ud-scope-value" class:unset={!value}>{value ?? t('userDetails.notSet')}</span>
          </button>
        {/each}
      </div>
    </div>

    <div class="modal-form-group">
      <label class="modal-field-label" for="user-details-name">{t('userDetails.name')}</label>
      <input
        class="modal-input"
        id="user-details-name"
        type="text"
        bind:this={nameInput}
        bind:value={name}
        onkeydown={onKeydown}
        placeholder={t('userDetails.namePlaceholder')}
        autocomplete="off"
        spellcheck="false"
      />
    </div>
    <div class="modal-form-group">
      <label class="modal-field-label" for="user-details-email">{t('userDetails.email')}</label>
      <input
        class="modal-input"
        id="user-details-email"
        type="email"
        bind:value={email}
        onkeydown={onKeydown}
        placeholder="you@example.com"
        autocomplete="off"
        spellcheck="false"
      />
    </div>

    {#if localOverrides}
      <ModalWarning text={t('userDetails.localOverrides')} icon="info" role="status" />
    {/if}
    {#if flagLike}
      <ModalWarning text={t('userDetails.invalid')} />
    {:else if emailLooksOff}
      <ModalWarning text={t('userDetails.emailLooksOff')} role="status" />
    {/if}

    <div class="form-actions">
      {#if scopeHasValue}
        <button class="ud-remove" class:confirm={confirmRemove} onclick={remove} onblur={() => { confirmRemove = false; }}>
          <i class="codicon codicon-trash"></i>
          {confirmRemove
            ? t('userDetails.confirmRemove')
            : scope === 'local' ? t('userDetails.removeLocal') : t('userDetails.removeGlobal')}
        </button>
      {/if}
      <div class="ud-spacer"></div>
      <button onclick={onClose}>{t('common.cancel')}</button>
      <button class="primary" onclick={save} disabled={!canSave}>{t('userDetails.save')}</button>
    </div>
  {/if}
</Modal>

<style>
  .ud-loading {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--text-secondary);
    margin: 0;
  }

  .ud-spinner {
    width: 12px;
    height: 12px;
    border: 2px solid var(--text-secondary);
    border-top-color: transparent;
    border-radius: 50%;
    animation: ud-spin 0.8s linear infinite;
  }

  @keyframes ud-spin {
    to { transform: rotate(360deg); }
  }

  /* Current identity: what the next commit will record. */
  .ud-identity {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 12px;
    margin-bottom: 16px;
    background: var(--bg-secondary);
    border-radius: var(--radius-box);
    min-width: 0;
  }

  .ud-avatar {
    width: 36px;
    height: 36px;
    border-radius: 50%;
    flex-shrink: 0;
    object-fit: cover;
    background: rgba(128, 128, 128, 0.15);
  }

  .ud-avatar--icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--text-secondary);
  }

  .ud-avatar--icon .codicon {
    font-size: 20px;
  }

  .ud-identity-text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .ud-identity-caption {
    font-size: 11px;
    color: var(--text-secondary);
  }

  .ud-identity-name,
  .ud-identity-email {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .ud-identity-name {
    font-weight: 600;
    color: var(--text-primary);
  }

  .ud-identity-email {
    color: var(--text-secondary);
  }

  .ud-identity.unset .ud-identity-name {
    font-weight: normal;
    font-style: italic;
    color: var(--text-secondary);
  }

  .ud-source {
    flex-shrink: 0;
    font-size: 11px;
    padding: 1px 8px;
    border-radius: 10px;
    background: rgba(128, 128, 128, 0.15);
    color: var(--text-secondary);
  }

  /* Scope picker: two cards, each previewing what that scope holds. */
  .ud-scopes {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }

  .ud-scope {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 4px;
    min-width: 0;
    padding: 8px 10px;
    text-align: left;
    font-size: inherit;
    font-weight: normal;
    color: var(--text-primary);
    background: transparent;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-box);
    cursor: pointer;
  }

  .ud-scope:hover:not(.selected) {
    background: var(--bg-hover);
  }

  .ud-scope.selected {
    border-color: var(--vscode-focusBorder, #007fd4);
    background: color-mix(in srgb, var(--vscode-focusBorder, #007fd4) 10%, transparent);
  }

  .ud-scope-head {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }

  .ud-scope-head .codicon {
    font-size: 14px;
    flex-shrink: 0;
  }

  .ud-scope-title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .ud-scope-flag {
    flex-shrink: 0;
  }

  .ud-scope-value {
    padding-left: 20px;
    font-size: 11px;
    color: var(--text-secondary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .ud-scope-value.unset {
    font-style: italic;
    opacity: 0.8;
  }

  /* Destructive but secondary: quiet until confirming. */
  .ud-remove {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    background: transparent;
    color: var(--vscode-errorForeground, #f44336);
  }

  .ud-remove:hover {
    background: color-mix(in srgb, var(--vscode-errorForeground, #f44336) 12%, transparent);
  }

  .ud-remove.confirm {
    background: var(--vscode-errorForeground, #f44336);
    color: #fff;
  }

  .ud-spacer {
    flex: 1;
  }
</style>
