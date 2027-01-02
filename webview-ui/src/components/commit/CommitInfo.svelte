<script lang="ts">
  // The Commit tab's header: author/committer, refs, SHA, signature, parents
  // and the message.
  import type { Commit, CommitSignature } from '../../lib/types';
  import { getVsCodeApi } from '../../lib/vscode-api';
  import { branchStore } from '../../lib/stores/branches.svelte';
  import { uiStore } from '../../lib/stores/ui.svelte';
  import { graphColorsStore } from '../../lib/stores/graph-colors.svelte';
  import { shortHash } from '../../lib/utils/hash-abbrev.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { fmtCount } from '../../lib/utils/format-count';
  import { signerDisplay } from '../../lib/signer-display';
  import { showInGraph } from '../../lib/show-in-graph';
  import { requestOf, wantRequest } from '../../lib/branch-request';
  import { detailRefBadges, refKey } from '../../lib/ref-badge';
  import { tooltip } from '../../lib/actions/tooltip';
  import LineCounts from '../common/LineCounts.svelte';
  import RefBadge from '../common/RefBadge.svelte';
  import SignatureIcon from '../common/SignatureIcon.svelte';
  import CommitMessage, { type MessageOverride } from './CommitMessage.svelte';
  import CommitPerson from './CommitPerson.svelte';

  interface Props {
    commit: Commit;
    signature: CommitSignature | null;
    /** The files changed and their lines, each null while it is read; left out where the files stand beside this. */
    changed?: { files: number | null; lines: { added: number; deleted: number } | null };
    /** Owned by the details panel, so the choice survives a tab switch. */
    messageOverride: MessageOverride | null;
    onParentEnter: (e: Event, hash: string) => void;
    onParentLeave: () => void;
  }

  let { commit, signature, changed, messageOverride = $bindable(), onParentEnter, onParentLeave }: Props = $props();

  const vscode = getVsCodeApi();
  const shownRefs = $derived(detailRefBadges(
    commit.refs,
    name => branchStore.localBranches.find(b => b.name === name)?.upstream,
    branchStore,
  ));
  // Its row may not have been in view, as one opened by a link.
  $effect(() => {
    const gone = shownRefs.map(({ ref }) => wantRequest(ref, commit.hash));
    return () => { for (const leave of gone) leave(); };
  });
  // Branch badges in the commit's graph lane color, as the graph draws them.
  const laneColor = $derived(graphColorsStore.laneColorOf(commit.hash));
</script>

<div class="info-section">
  <div class="info-columns">
    <CommitPerson label={t('details.author')} person={commit.author} />
    <CommitPerson label={t('details.committer')} person={commit.committer} />
  </div>

  <!-- Refs, SHA, Parents -->
  <div class="meta-rows">
    {#if shownRefs.length > 0}
      <div class="meta-row">
        <span class="meta-label">{t('details.refs')}</span>
        <span class="meta-value refs">
          {#each shownRefs as { ref, cloud } (refKey(ref))}
            <RefBadge {ref} {laneColor} {cloud} request={requestOf(ref, commit.hash)} />
          {/each}
        </span>
      </div>
    {/if}
    <div class="meta-row">
      <span class="meta-label">{t('details.sha')}</span>
      <span class="meta-value mono">{commit.hash}
        <span class="copy-btns">
          <button
            class="copy-btn icon-btn"
            onclick={() => vscode.postMessage({ type: 'copyToClipboard', payload: { text: commit.hash } })}
            aria-label={t('details.copyFullSha')}
            use:tooltip={t('details.copyFullSha')}
          >
            <i class="codicon codicon-copy"></i>
          </button>
          <button
            class="copy-btn icon-btn"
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
      <div class="meta-row">
        <span class="meta-label">{t('details.signature')}</span>
        <span class="meta-value sig-value">
          <SignatureIcon status={signature.status} />
          <!-- A good one says so with its signer; the others may have none to name. -->
          {#if signature.status !== 'good'}<span class="sig-status">{t(signature.status === 'bad' ? 'signature.bad' : 'signature.unverified')}</span>{/if}
          {#if who || signature.keyId}
            <span class="sig-detail">
              {#if who}{who}{/if}{#if signature.keyId}{@const keyLabel = t(signature.keyId.startsWith('SHA256:') ? 'details.sshKey' : 'details.gpgKeyId')}{#if who}{' ' /* a bare space here would be trimmed */}{/if}({keyLabel}: <span class="mono">{signature.keyId}</span>){/if}
            </span>
          {/if}
        </span>
      </div>
    {/if}
    {#if commit.parents.length > 0}
      <div class="meta-row">
        <span class="meta-label">{t('details.parents')}</span>
        <span class="meta-value mono">
          {#each commit.parents as parent}
            <button
              class="parent-link"
              onmouseenter={(e) => onParentEnter(e, parent)}
              onmouseleave={onParentLeave}
              onfocus={(e) => { if (e.currentTarget.matches(':focus-visible')) onParentEnter(e, parent); }}
              onblur={onParentLeave}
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
    {#if changed}
      <!-- There from the start, so that the message stays where it is as the numbers come. -->
      <div class="meta-row changed-row">
        <span class="meta-label">{t('details.changes')}</span>
        <span class="meta-value">
          {#if changed.files !== null}{t('details.fileCount', { count: fmtCount(changed.files) })}{:else}&nbsp;{/if}
          {#if changed.lines}<LineCounts {...changed.lines} />{/if}
        </span>
      </div>
    {/if}
  </div>
</div>

<CommitMessage {commit} bind:messageOverride />

<style>
  .info-section {
    display: flex;
    flex-direction: column;
    gap: 1.2rem;
  }

  .info-columns {
    display: flex;
    flex-wrap: wrap;
    gap: 1rem 2.4rem;
    margin-bottom: 0.2rem;
  }

  /* ── Meta rows ── */
  .meta-rows {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .meta-row {
    display: flex;
    align-items: baseline;
    gap: 1.2rem;
  }

  .meta-label {
    width: 7.2rem;
    flex-shrink: 0;
    font-size: var(--text-sm);
    color: var(--text-secondary);
  }

  .meta-value {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 0.4rem;
    flex-wrap: wrap;
    overflow-wrap: anywhere;
  }

  .mono {
    font-family: var(--vscode-editor-font-family, monospace);
  }

  /* The icon stays on the first line of a long signer. */
  .sig-value {
    align-items: baseline;
    flex-wrap: nowrap;
    gap: 0.6rem;
  }

  .sig-value > :global(.sig-icon) {
    font-size: 0.95em;
    align-self: flex-start;
    line-height: inherit;
  }

  .sig-status {
    flex-shrink: 0;
    font-size: var(--text-sm);
  }

  .sig-detail {
    font-size: var(--text-sm);
    color: var(--text-secondary);
  }

  .changed-row .meta-value { gap: 0.8rem; }

  .copy-btns {
    display: inline-flex;
    margin-left: 0.2rem;
    align-items: center;
  }

  .copy-btn {
    min-width: 2rem;
    height: 1.8rem;
    padding: 0 0.2rem;
  }

  .copy-btn i {
    font-size: 1.4rem;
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

  /* As far apart as in the graph. */
  .refs { gap: 0.5rem; }
</style>
