<script lang="ts" module>
  /** Plain text instead of Markdown (or back) for one commit's message. */
  export interface MessageOverride { hash: string; mode: 'markdown' | 'plain' }
</script>

<script lang="ts">
  import { fadeOnChange } from '../../lib/actions/fade-on-change';
  import { slideMark } from '../../lib/actions/slide-mark';
  import { fullMessage } from '../../../../src/git/commit-message';
  import { t } from '../../lib/i18n/index.svelte';
  import { hasMarkdown } from '../../lib/markdown-detect';
  import type { Commit } from '../../lib/types';
  import LinkifiedText from '../common/LinkifiedText.svelte';
  import Markdown from '../common/Markdown.svelte';

  interface Props {
    commit: Commit;
    /** Owned by the details panel, so the choice survives a tab switch. */
    messageOverride: MessageOverride | null;
  }

  let { commit, messageOverride = $bindable() }: Props = $props();

  // Commit message rendering: auto-detect Markdown per commit. When the message
  // has no Markdown we show plain text with no toggle. When it does, we default
  // to Markdown and let the user switch to plain — that choice applies only
  // while viewing this commit (keyed by hash), so navigating re-detects.
  const messageText = $derived(fullMessage(commit));
  const messageHasMarkdown = $derived(hasMarkdown(messageText));
  const messageMode = $derived<'markdown' | 'plain'>(
    messageOverride && messageOverride.hash === commit.hash ? messageOverride.mode : 'markdown',
  );
</script>

<div class="message-section">
  {#if messageHasMarkdown}
    <div class="message-view-toggle segmented pick-one" use:slideMark={messageMode}>
      <button
        class:active={messageMode === 'markdown'}
        aria-pressed={messageMode === 'markdown'}
        onclick={() => { messageOverride = { hash: commit.hash, mode: 'markdown' }; }}
      >{t('details.viewMarkdown')}</button>
      <button
        class:active={messageMode === 'plain'}
        aria-pressed={messageMode === 'plain'}
        onclick={() => { messageOverride = { hash: commit.hash, mode: 'plain' }; }}
      >{t('details.viewPlain')}</button>
    </div>
  {/if}
  <!-- Only for the switch above: another commit's message fades in with the whole tab. -->
  <div use:fadeOnChange={messageOverride && `${messageOverride.hash} ${messageOverride.mode}`}>
    {#if messageHasMarkdown && messageMode === 'markdown'}
      <div class="message-markdown">
        <Markdown text={messageText} />
      </div>
    {:else}
      <div class="message-subject"><LinkifiedText text={commit.subject} /></div>
      {#if commit.body}
        <div class="message-body"><LinkifiedText text={commit.body} /></div>
      {/if}
    {/if}
  </div>
</div>

<style>
  /* ── Message ── */
  .message-section {
    margin-top: 1.2rem;
    padding: 1rem 1.2rem;
    border-radius: var(--radius-box);
    background: var(--fill-soft);
  }

  .message-subject {
    font-weight: 600;
    font-size: var(--text-lg);
    line-height: 1.4;
    overflow-wrap: anywhere;
  }

  .message-body {
    color: var(--text-primary);
    white-space: pre-wrap;
    line-height: 1.5;
    margin-top: 0.8rem;
    overflow-wrap: anywhere;
    font-family: var(--vscode-editor-font-family, monospace);
  }

  .message-view-toggle {
    margin-bottom: 0.8rem;
  }

  .message-markdown {
    font-size: var(--text-base);
    line-height: 1.5;
  }
</style>
