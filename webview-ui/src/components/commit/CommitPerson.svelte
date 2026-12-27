<script lang="ts">
  // The author or committer of the commit in the details panel.
  import { fadeOnChange } from '../../lib/actions/fade-on-change';
  import { arrivalFade } from '../../lib/arrival-fade';
  import { t } from '../../lib/i18n/index.svelte';
  import { avatarStore } from '../../lib/stores/avatars.svelte';
  import { dateFormatStore } from '../../lib/stores/date-format.svelte';
  import type { Commit, CommitSignature } from '../../lib/types';
  import { tooltip } from '../../lib/actions/tooltip';
  import { displayName } from '../../lib/utils/github-login';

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
        {displayName(person.name, person.email)}
        <span class="person-email">&lt;{person.email}&gt;</span>
        {#if signature && signature.status !== 'none'}
          <i
            class="codicon codicon-{signature.status === 'good' ? 'pass' : 'question'} sig-glyph sig-glyph-{signature.status}"
            in:arrivalFade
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
    flex: 1;
    min-width: 0;
  }

  .info-label {
    font-size: 0.85em;
    font-weight: 700;
    letter-spacing: 0.05em;
    color: var(--text-secondary);
    margin-bottom: 4px;
    opacity: 0.8;
    text-transform: uppercase;
  }

  .person-info {
    display: flex;
    align-items: flex-start;
    gap: 8px;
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

  .person-name {
    font-weight: 600;
    line-height: 1.2;
    display: flex;
    align-items: center;
    gap: 6px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .person-email {
    font-weight: 400;
    color: var(--text-secondary);
    font-size: 0.92em;
    opacity: 0.7;
  }

  .person-date {
    font-size: 0.92em;
    color: var(--text-secondary);
    margin-top: 2px;
    opacity: 0.8;
  }

  /* Inline status glyph shown right after the author email. The single space
     between the email span and this icon comes from the markup whitespace, so
     no extra left margin (which would read as a double space). */
  .sig-glyph {
    font-size: 0.95em;
    vertical-align: middle;
  }

  .sig-glyph-good {
    color: var(--vscode-testing-iconPassed, #4caf50);
  }

  .sig-glyph-unverified {
    color: var(--vscode-editorWarning-foreground, #d7a000);
  }
</style>
