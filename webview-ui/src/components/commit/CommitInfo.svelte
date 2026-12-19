<script lang="ts" module>
  import { fullMessage } from '../../../../src/git/commit-message';
  /** Plain text instead of Markdown (or back) for one commit's message. */
  export interface MessageOverride { hash: string; mode: 'markdown' | 'plain' }
</script>

<script lang="ts">
  // The Commit tab's header: author/committer, refs, SHA, signature, parents
  // and the message.
  import type { Commit, CommitSignature } from '../../lib/types';
  import { getVsCodeApi } from '../../lib/vscode-api';
  import { uiStore } from '../../lib/stores/ui.svelte';
  import { dateFormatStore } from '../../lib/stores/date-format.svelte';
  import { graphColorsStore } from '../../lib/stores/graph-colors.svelte';
  import { avatarStore } from '../../lib/stores/avatars.svelte';
  import { shortHash } from '../../lib/utils/hash-abbrev.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { displayName } from '../../lib/utils/github-login';
  import { signerDisplay } from '../../lib/signer-display';
  import { showInGraph } from '../../lib/show-in-graph';
  import { detailRefs } from '../../lib/ref-badge';
  import { hasMarkdown } from '../../lib/markdown-detect';
  import { tooltip } from '../../lib/actions/tooltip';
  import RefBadge from '../common/RefBadge.svelte';
  import LinkifiedText from '../common/LinkifiedText.svelte';
  import Markdown from '../common/Markdown.svelte';

  interface Props {
    commit: Commit;
    signature: CommitSignature | null;
    /** Owned by the details panel, so the choice survives a tab switch. */
    messageOverride: MessageOverride | null;
    onParentEnter: (e: MouseEvent, hash: string) => void;
    onParentLeave: () => void;
  }

  let { commit, signature, messageOverride = $bindable(), onParentEnter, onParentLeave }: Props = $props();

  const vscode = getVsCodeApi();
  const shownRefs = $derived(detailRefs(commit.refs));
  // Branch badges in the commit's graph lane color, as the graph draws them.
  const laneColor = $derived(graphColorsStore.laneColorOf(commit.hash));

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

<div class="info-section">
  <div class="info-columns">
    <!-- Author -->
    <div class="info-column">
      <div class="info-label">{t('details.author')}</div>
      <div class="person-info">
        {#if avatarStore.enabled}
          <img class="avatar-lg" src={avatarStore.url(commit.author.email)} alt="" />
        {/if}
        <div class="person-details">
          <div class="person-name">
            {displayName(commit.author.name, commit.author.email)}
            <span class="person-email">&lt;{commit.author.email}&gt;</span>
            {#if signature && signature.status !== 'none'}
              <i
                class="codicon codicon-{signature.status === 'good' ? 'pass' : 'question'} sig-glyph sig-glyph-{signature.status}"
                use:tooltip={signature.status === 'good' ? t('signature.verified') : t('signature.unverified')}
              ></i>
            {/if}
          </div>
          <div class="person-date">{dateFormatStore.longWithRelative(commit.author.date)}</div>
        </div>
      </div>
    </div>
    <!-- Committer (Only show if different from author) -->
    {#if commit.author.email !== commit.committer.email || commit.author.name !== commit.committer.name}
      <div class="info-column">
        <div class="info-label">{t('details.committer')}</div>
        <div class="person-info">
          {#if avatarStore.enabled}
            <img class="avatar-lg" src={avatarStore.url(commit.committer.email)} alt="" />
          {/if}
          <div class="person-details">
            <div class="person-name">
              {displayName(commit.committer.name, commit.committer.email)}
              <span class="person-email">&lt;{commit.committer.email}&gt;</span>
            </div>
            <div class="person-date">{dateFormatStore.longWithRelative(commit.committer.date)}</div>
          </div>
        </div>
      </div>
    {/if}
  </div>

  <!-- Refs, SHA, Parents -->
  <div class="meta-rows">
    {#if shownRefs.length > 0}
      <div class="meta-row">
        <span class="meta-label">{t('details.refs')}</span>
        <span class="meta-value">
          {#each shownRefs as ref}
            <RefBadge {ref} {laneColor} />
          {/each}
        </span>
      </div>
    {/if}
    <div class="meta-row">
      <span class="meta-label">{t('details.sha')}</span>
      <span class="meta-value mono">{commit.hash}
        <span class="copy-btns">
          <button
            class="copy-btn"
            onclick={() => vscode.postMessage({ type: 'copyToClipboard', payload: { text: commit.hash } })}
            aria-label={t('details.copyFullSha')}
            use:tooltip={t('details.copyFullSha')}
          >
            <i class="codicon codicon-copy"></i>
          </button>
          <button
            class="copy-btn"
            onclick={() => vscode.postMessage({ type: 'copyToClipboard', payload: { text: commit.abbreviatedHash } })}
            aria-label={t('details.copyShortSha')}
            use:tooltip={t('details.copyShortSha')}
          >
            <i class="codicon codicon-git-commit"></i>
          </button>
        </span>
      </span>
    </div>
    {#if signature && signature.status !== 'none'}
      {@const who = signerDisplay(signature, commit)}
      {#if who || signature.keyId}
        <div class="meta-row">
          <span class="meta-label">{t('details.signature')}</span>
          <span class="meta-value sig-value">
            <span class="sig-detail">
              {#if who}{who}{/if}{#if signature.keyId}{@const keyLabel = t(signature.keyId.startsWith('SHA256:') ? 'details.sshKey' : 'details.gpgKeyId')}{#if who}{' ' /* a bare space here would be trimmed */}{/if}({keyLabel}: <span class="mono">{signature.keyId}</span>){/if}
            </span>
          </span>
        </div>
      {/if}
    {/if}
    {#if commit.parents.length > 0}
      <div class="meta-row">
        <span class="meta-label">{t('details.parents')}</span>
        <span class="meta-value mono">
          {#each commit.parents as parent, i}
            {#if i > 0}, {/if}
            <button
              class="parent-link"
              onmouseenter={(e) => onParentEnter(e, parent)}
              onmouseleave={onParentLeave}
              onclick={() => {
                onParentLeave();
                // Select it in the graph and scroll there, unhiding a
                // folded parent (#95) or fetching one outside the window.
                // The graph keeps this commit's row marked to come back to.
                uiStore.noteJump(commit.hash, parent);
                showInGraph(parent);
              }}
            >{shortHash(parent)}</button>
          {/each}
        </span>
      </div>
    {/if}
  </div>
</div>

<!-- Commit message -->
<div class="message-section">
  {#if messageHasMarkdown}
    <div class="message-view-toggle">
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

<style>
  .info-section {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .info-columns {
    display: flex;
    gap: 20px;
    margin-bottom: 4px;
  }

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

  /* ── Meta rows ── */
  .meta-rows {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 0 5px; /* slight horizontal padding for alignment */
  }

  .meta-row {
    display: flex;
    align-items: baseline;
    gap: 12px;
  }

  .meta-label {
    width: 70px;
    flex-shrink: 0;
    font-size: 0.85em;
    font-weight: 700;
    color: var(--text-secondary);
    opacity: 0.8;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .meta-value {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 4px;
    flex-wrap: wrap;
  }

  .mono {
    font-family: var(--vscode-editor-font-family, monospace);
  }

  .sig-value {
    gap: 8px;
  }

  .sig-detail {
    font-size: 0.85em;
    color: var(--text-secondary);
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

  .copy-btns {
    display: inline-flex;
    gap: 2px;
    margin-left: 4px;
    align-items: center;
  }

  .copy-btn {
    background: transparent;
    border: none;
    color: var(--text-secondary);
    cursor: pointer;
    padding: 2px;
    border-radius: 3px;
    display: inline-flex;
    align-items: center;
    opacity: 0.6;
    transition: opacity 0.1s, background 0.1s;
  }

  .copy-btn:hover {
    opacity: 1;
    background: rgba(128, 128, 128, 0.2);
  }

  .copy-btn i {
    font-size: 1.1em;
  }

  .parent-link {
    background: transparent;
    color: var(--vscode-textLink-foreground, #3794ff);
    border: none;
    cursor: pointer;
    font-family: var(--vscode-editor-font-family, monospace);
    padding: 0;
  }

  .parent-link:hover {
    text-decoration: underline;
  }

  /* Details size; the look is the shared .ref-badge (global.css). */
  .meta-value :global(.ref-badge) {
    font-size: 0.9em;
    margin-right: 6px;
  }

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
  .message-view-toggle button.active {
    background: var(--vscode-button-secondaryBackground, var(--vscode-toolbar-activeBackground));
    color: var(--vscode-foreground);
  }
  .message-markdown {
    font-size: var(--vscode-font-size, 13px);
    line-height: 1.5;
  }
</style>
