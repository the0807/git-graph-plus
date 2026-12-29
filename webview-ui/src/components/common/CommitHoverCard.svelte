<script lang="ts">
  import { fadeOnChange } from '../../lib/actions/fade-on-change';
  import { fullMessage } from '../../../../src/git/commit-message';
  import { parseInlineMarkdown, parsePreview, withoutHeadingMarks } from '../../lib/inline-markdown';
  import { leaveCopy } from '../../lib/leave-copy';
  import { hasMarkdown } from '../../lib/markdown-detect';
  import { shortHash } from '../../lib/utils/hash-abbrev.svelte';
  import { dateFormatStore } from '../../lib/stores/date-format.svelte';
  import type { Commit } from '../../lib/types';
  import { displayName } from '../../lib/utils/github-login';
  import { branchStore } from '../../lib/stores/branches.svelte';
  import { avatarStore } from '../../lib/stores/avatars.svelte';
  import { graphColorsStore } from '../../lib/stores/graph-colors.svelte';
  import { detailRefBadges, refKey } from '../../lib/ref-badge';
  import InlineMarkdown from './InlineMarkdown.svelte';
  import RefBadge from './RefBadge.svelte';

  interface Props {
    commit: Commit;
    /** Where the hash it is about is. */
    at: DOMRect;
    onClose: () => void;
  }

  let { commit, at, onClose }: Props = $props();
  let cardEl: HTMLDivElement | undefined = $state();

  const MAX_REFS = 4;
  const allRefs = $derived(detailRefBadges(
    commit.refs ?? [],
    name => branchStore.localBranches.find(b => b.name === name)?.upstream,
    branchStore.defaultBranches,
  ));
  const shownRefs = $derived(allRefs.slice(0, MAX_REFS));
  // Branch badges in the commit's graph lane color, as the graph draws them.
  const laneColor = $derived(graphColorsStore.laneColorOf(commit.hash));

  // First lines of the message body (clamped to 3 lines in CSS).
  const bodyPreview = $derived((commit.body ?? '').trim());
  // As the details panel shows it by default.
  const asMarkdown = $derived(hasMarkdown(fullMessage(commit)));

  const GAP = 6;
  const MARGIN = 10;
  let left = $state(0);
  let top = $state(0);
  let above = $state(false);

  // Under the hash, or over it where there is no room, and inside the window.
  $effect(() => {
    if (!cardEl) return;
    const { width, height } = cardEl.getBoundingClientRect();
    above = at.bottom + GAP + height > window.innerHeight - MARGIN;
    left = Math.max(MARGIN, Math.min(at.left, window.innerWidth - width - MARGIN));
    top = Math.max(MARGIN, above ? at.top - GAP - height : at.bottom + GAP);
  });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="commit-hover-card card-surface motion-popup"
  class:motion-up={above}
  out:leaveCopy
  bind:this={cardEl}
  style="left: {left}px; top: {top}px;"
  onmouseleave={onClose}
>
  <div class="card-header">
    <div class="author-row">
      {#if avatarStore.enabled}
        <img class="avatar" src={avatarStore.url(commit.author.email)} alt="" use:fadeOnChange={avatarStore.has(commit.author.email)} />
      {/if}
      <div class="author-meta">
        <div class="name-line">
          <span class="author-name">{displayName(commit.author.name, commit.author.email)}</span>
          <span class="author-email">&lt;{commit.author.email}&gt;</span>
        </div>
        <div class="date-line">
          <span class="commit-date">{dateFormatStore.long(commit.author.date)}</span>
          <span class="dot">·</span>
          <span class="commit-relative">{dateFormatStore.relative(commit.author.date)}</span>
          <span class="dot">·</span>
          <span class="commit-hash">{commit.abbreviatedHash || shortHash(commit.hash)}</span>
        </div>
      </div>
    </div>
  </div>
  {#if shownRefs.length > 0}
    <div class="ref-line">
      {#each shownRefs as { ref, cloudUpstream } (refKey(ref))}
        <RefBadge {ref} {laneColor} {cloudUpstream} />
      {/each}
      {#if allRefs.length > MAX_REFS}
        <span class="ref-more">+{allRefs.length - MAX_REFS}</span>
      {/if}
    </div>
  {/if}
  <div class="card-body">
    <div class="commit-subject">{#if asMarkdown}<InlineMarkdown nodes={parseInlineMarkdown(withoutHeadingMarks(commit.subject))} plain />{:else}{commit.subject}{/if}</div>
    {#if bodyPreview}
      <div class="commit-body">{#if asMarkdown}{#each parsePreview(bodyPreview) as { heading, nodes }, i}{i > 0 ? '\n' : ''}<span class:heading><InlineMarkdown {nodes} plain /></span>{/each}{:else}{bodyPreview}{/if}</div>
    {/if}
  </div>
</div>

<style>
  .commit-hover-card {
    position: fixed;
    z-index: 2000;
    padding: 1.2rem;
    /* Never wider than the viewport: the details panel can be narrower than 320px. */
    min-width: min(32rem, calc(100vw - 2rem));
    max-width: min(48rem, calc(100vw - 2rem));
    box-sizing: border-box;
    font-size: var(--text-base);
    pointer-events: auto;
  }

  .author-row {
    display: flex;
    align-items: flex-start;
    gap: 1rem;
    margin-bottom: 1.2rem;
  }

  .avatar {
    width: 2.8rem;
    height: 2.8rem;
    border-radius: 50%;
  }

  .author-meta {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    min-width: 0;
  }

  .name-line {
    display: flex;
    align-items: baseline;
    gap: 0.6rem;
    flex-wrap: wrap;
  }

  .author-name {
    font-weight: 600;
    color: var(--text-primary);
  }

  .author-email {
    font-size: 0.9em;
    overflow-wrap: anywhere;
    color: var(--text-secondary);
    opacity: 0.7;
  }

  .date-line {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.6rem;
    color: var(--text-secondary);
    font-size: 0.9em;
  }

  .dot {
    opacity: 0.4;
  }

  .commit-hash {
    font-family: var(--vscode-editor-font-family, monospace);
    opacity: 0.6;
    background: var(--fill-soft);
    padding: 0 0.4rem;
    border-radius: var(--radius-small);
  }

  .commit-subject {
    font-weight: 600;
    line-height: 1.5;
    word-break: break-word;
    color: var(--text-primary);
    border-top: 1px solid var(--border-color);
    padding-top: 1rem;
  }

  /* Larger than the lines around it, not than the commit's title. */
  .commit-body .heading {
    font-weight: 600;
    font-size: calc(1em / 0.92);
  }

  .commit-body {
    margin-top: 0.6rem;
    color: var(--text-secondary);
    font-size: 0.92em;
    line-height: 1.45;
    white-space: pre-line;
    overflow-wrap: anywhere;
    display: -webkit-box;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .ref-line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem;
    margin: -0.4rem 0 1rem;
  }

  /* Hover card size; the look is the shared .ref-badge (shared.css). */
  .ref-line :global(.ref-badge) {
    font-size: 0.85em;
  }

  .ref-more {
    font-size: 0.85em;
    color: var(--text-secondary);
  }
</style>
