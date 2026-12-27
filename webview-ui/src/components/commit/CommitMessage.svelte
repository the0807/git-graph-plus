<script lang="ts" module>
  /** Plain text instead of Markdown (or back) for one commit's message. */
  export interface MessageOverride { hash: string; mode: 'markdown' | 'plain' }
</script>

<script lang="ts">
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
    <div class="message-view-toggle pick-one" use:slideMark={messageMode}>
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
  {#if messageHasMarkdown && messageMode === 'markdown'}
    <div class="message-markdown motion-content">
      <Markdown text={messageText} />
    </div>
  {:else}
    <div class="message-subject motion-content"><LinkifiedText text={commit.subject} /></div>
    {#if commit.body}
      <div class="message-body motion-content"><LinkifiedText text={commit.body} /></div>
    {/if}
  {/if}
</div>

<style>
  /* ── Message ── */
  .message-section {
    margin-top: 8px;
    background: rgba(128, 128, 128, 0.05);
    padding: 10px 12px;
    border-radius: 6px;
    border: 1px solid rgba(128, 128, 128, 0.1);
  }

  :global(body:is(.vscode-light, .vscode-high-contrast-light)) .message-section {
    background: rgba(0, 0, 0, 0.03);
    border-color: rgba(0, 0, 0, 0.08);
  }

  .message-subject {
    font-weight: 700;
    font-size: 1.05em;
    line-height: 1.4;
  }

  .message-body {
    color: var(--text-primary);
    white-space: pre-wrap;
    line-height: 1.5;
    margin-top: 6px;
    font-family: var(--vscode-editor-font-family, monospace);
  }

  .message-view-toggle {
    --mark-bg: var(--vscode-button-secondaryBackground, var(--vscode-toolbar-activeBackground));
    --mark-fg: var(--vscode-foreground);
    display: flex;
    gap: 2px;
    margin-bottom: 8px;
  }

  .message-view-toggle button {
    padding: 2px 8px;
    font-size: 11px;
    border: 1px solid var(--vscode-panel-border);
    background: transparent;
    color: var(--vscode-descriptionForeground);
    cursor: pointer;
    border-radius: 3px;
  }

  .message-markdown {
    font-size: var(--vscode-font-size, 13px);
    line-height: 1.5;
  }
</style>
