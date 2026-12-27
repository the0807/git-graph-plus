<script lang="ts">
  import { fadeOnChange } from '../../lib/actions/fade-on-change';
  import { isSubmitEnter } from '../../lib/utils/submit-enter';
  import ModalWarning from '../common/ModalWarning.svelte';
  import { requestFromHost } from '../../lib/utils/host-request';
  import { onMount } from 'svelte';
  import Modal from '../common/Modal.svelte';
  import ChoiceCards, { type ChoiceCard } from '../common/ChoiceCards.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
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

  // Each scope's card previews what it holds.
  const scopeCards = $derived.by((): ChoiceCard<UserConfigScope>[] => {
    const card = (value: UserConfigScope, icon: string, title: string, flag: string): ChoiceCard<UserConfigScope> => {
      const held = details ? summary(details[value]) : null;
      return { value, icon, title, flag, detail: held ?? t('userDetails.notSet'), detailMuted: !held };
    };
    return [
      card('local', 'codicon-repo', t('userDetails.scopeLocal'), '--local'),
      card('global', 'codicon-globe', t('userDetails.scopeGlobal'), '--global'),
    ];
  });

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
    if (isSubmitEnter(e)) { e.preventDefault(); save(); }
  }

</script>

<Modal title={t('userDetails.title')} {onClose}>
  <p class="modal-desc">{t('userDetails.desc')}</p>

  {#if loadFailed}
    <p class="modal-desc motion-content">{t('common.loadFailed')}</p>
  {:else if !details}
    <p class="ud-loading motion-wait"><span class="spinner"></span>{t('common.loading')}</p>
  {:else}
    <div class="ud-identity motion-content" class:unset={!hasAny(effective)}>
      {#if avatarStore.enabled && effective.email}
        <img class="ud-avatar" src={avatarStore.url(effective.email)} alt="" use:fadeOnChange={avatarStore.has(effective.email)} />
      {:else}
        <span class="ud-avatar ud-avatar--icon"><i class="codicon codicon-account"></i></span>
      {/if}
      <div class="ud-identity-text">
        <div class="ud-identity-caption">{t('userDetails.effective')}</div>
        {#if hasAny(effective)}
          <div class="ud-identity-name" use:tooltip={ifCut(effective.name ?? '')}>{effective.name ?? t('userDetails.noName')}</div>
          <div class="ud-identity-email" use:tooltip={ifCut(effective.email ?? '')}>{effective.email ?? t('userDetails.noEmail')}</div>
        {:else}
          <div class="ud-identity-name">{t('userDetails.notSet')}</div>
          <div class="ud-identity-email">{t('userDetails.notSetHint')}</div>
        {/if}
      </div>
      {#if effectiveSource}
        <span class="ud-source">{effectiveSource}</span>
      {/if}
    </div>

    <div class="modal-form-group motion-content">
      <div class="modal-field-label" id="ud-scope-label">{t('userDetails.scope')}</div>
      <ChoiceCards options={scopeCards} value={scope} onChange={selectScope} labelledby="ud-scope-label" />
    </div>

    <div class="modal-form-group motion-content">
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
    <div class="modal-form-group motion-content">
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

    <div class="modal-footer motion-content">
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
    </div>
  {/if}
</Modal>

<style>
  .ud-loading {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    color: var(--text-secondary);
    margin: 0;
  }

  /* Current identity: what the next commit will record. */
  .ud-identity {
    display: flex;
    align-items: center;
    gap: 1.2rem;
    margin-bottom: 1.6rem;
    min-width: 0;
  }

  .ud-avatar {
    width: 3.6rem;
    height: 3.6rem;
    border-radius: 50%;
    flex-shrink: 0;
    object-fit: cover;
    background: var(--fill);
  }

  .ud-avatar--icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--text-secondary);
  }

  .ud-avatar--icon .codicon {
    font-size: 2rem;
  }

  .ud-identity-text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .ud-identity-caption {
    font-size: var(--text-xs);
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
    font-size: var(--text-xs);
    padding: 1px 0.8rem;
    border-radius: var(--radius-pill);
    background: var(--fill);
    color: var(--text-secondary);
  }

  /* Destructive but secondary: quiet until confirming. */
  .ud-remove {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    background: transparent;
    color: var(--status-danger);
  }

  .ud-remove:hover {
    background: color-mix(in srgb, var(--status-danger) 12%, transparent);
  }

  .ud-remove.confirm {
    background: var(--button-danger-bg);
    color: #fff;
  }

  .ud-remove.confirm:hover { background: var(--button-danger-hover-bg); }

  .ud-spacer {
    flex: 1;
  }
</style>
