<script lang="ts">
  // The author or committer of the commit in the details panel.
  import { fadeOnChange } from '../../lib/actions/fade-on-change';
  import { arrivalFade } from '../../lib/arrival-fade';
  import { t } from '../../lib/i18n/index.svelte';
  import { avatarStore } from '../../lib/stores/avatars.svelte';
  import { dateFormatStore } from '../../lib/stores/date-format.svelte';
  import type { Commit, CommitSignature } from '../../lib/types';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { displayName, personTooltip } from '../../lib/utils/github-login';

  interface Props {
    label: string;
    person: Commit['author'];
    /** Shown as a glyph after the name. */
    signature?: CommitSignature | null;
  }

  let { label, person, signature = null }: Props = $props();
</script>

<div class="info-column">
  <div class="info-label">{label}</div>
  <div class="person-info">
    {#if avatarStore.enabled}
      <img class="avatar-lg" src={avatarStore.url(person.email)} alt="" use:fadeOnChange={avatarStore.has(person.email)} />
    {/if}
    <div class="person-details">
      <div class="person-name">
        <span class="person-id" use:tooltip={ifCut(personTooltip(person.name, person.email))}>
          <span class="truncate">{displayName(person.name, person.email)}</span>
          <span class="person-email truncate">&lt;{person.email}&gt;</span>
        </span>
        {#if signature && signature.status !== 'none'}
          <i
            class="codicon codicon-{signature.status === 'good' ? 'pass' : 'question'} sig-glyph sig-glyph-{signature.status}"
            in:arrivalFade
            role="img"
            aria-label={signature.status === 'good' ? t('signature.verified') : t('signature.unverified')}
            use:tooltip={signature.status === 'good' ? t('signature.verified') : t('signature.unverified')}
          ></i>
        {/if}
      </div>
      <div class="person-date">{dateFormatStore.longWithRelative(person.date)}</div>
    </div>
  </div>
</div>

<style>
  .info-column {
    flex: 1 1 18rem;
    min-width: 0;
  }

  .info-label {
    font-size: var(--text-sm);
    color: var(--text-secondary);
    margin-bottom: 0.4rem;
  }

  .person-info {
    display: flex;
    align-items: flex-start;
    gap: 0.8rem;
  }

  .avatar-lg {
    width: 2.8em;
    height: 2.8em;
    border-radius: 50%;
    flex-shrink: 0;
    border: 1px solid var(--border-color);
  }

  .person-details {
    min-width: 0;
    display: flex;
    flex-direction: column;
    justify-content: center;
    height: 2.8em;
  }

  .person-name,
  .person-id {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    min-width: 0;
  }

  .person-name {
    font-weight: 600;
    line-height: 1.2;
  }

  .person-id > .truncate { min-width: 0; }

  .person-email {
    /* Gives way before the name does. */
    flex-shrink: 1000;
    font-weight: 400;
    font-size: 0.92em;
    color: var(--text-secondary);
  }

  .person-date {
    font-size: 0.92em;
    color: var(--text-secondary);
    margin-top: 0.2rem;
  }

  .sig-glyph {
    flex-shrink: 0;
    font-size: 0.95em;
  }

  .sig-glyph-good {
    color: var(--status-success);
  }

  .sig-glyph-unverified {
    color: var(--status-warning);
  }
</style>
