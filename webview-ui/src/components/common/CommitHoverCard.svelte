<script lang="ts">
  import { shortHash } from '../../lib/utils/hash-abbrev.svelte';
  import { dateFormatStore } from '../../lib/stores/date-format.svelte';
  import type { Commit } from '../../lib/types';
  import { displayName } from '../../lib/utils/github-login';
  import { avatarStore } from '../../lib/stores/avatars.svelte';

  interface Props {
    commit: Commit;
    x: number;
    y: number;
    onClose: () => void;
  }

  let { commit, x, y, onClose }: Props = $props();
  let cardEl: HTMLDivElement | undefined = $state();

  const MAX_REFS = 4;
  const REF_ORDER: Record<string, number> = { head: 0, branch: 1, 'remote-branch': 2, tag: 3 };
  const refName = (r: Commit['refs'][number]) => r.type === 'remote-branch' ? `${r.remote}/${r.name}` : r.name;

  // Same refs and order as the details panel's Refs row.
  const allRefs = $derived(
    (commit.refs ?? [])
      .filter(r => r.type !== 'stash' && r.type !== 'working-dir' && !(r.type === 'remote-branch' && r.name === 'HEAD'))
      .sort((a, b) => ((REF_ORDER[a.type] ?? 4) - (REF_ORDER[b.type] ?? 4)) || refName(a).localeCompare(refName(b))),
  );
  const shownRefs = $derived(allRefs.slice(0, MAX_REFS));

  // First lines of the message body (clamped to 3 lines in CSS).
  const bodyPreview = $derived((commit.body ?? '').trim());

  function formatFullDate(dateStr: string): string {
    return dateFormatStore.long(dateStr);
  }

  // Keep within viewport
  // svelte-ignore state_referenced_locally
  let adjustedX = $state(x);
  // svelte-ignore state_referenced_locally
  let adjustedY = $state(y);

  $effect(() => {
    if (cardEl) {
      const rect = cardEl.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const OFFSET_X = 10;
      const OFFSET_Y = 15;

      let nextX = x + OFFSET_X;
      let nextY = y + OFFSET_Y;

      if (nextX + rect.width > vw - 10) nextX = x - rect.width - OFFSET_X;
      if (nextY + rect.height > vh - 10) nextY = y - rect.height - OFFSET_Y;

      adjustedX = Math.max(10, nextX);
      adjustedY = Math.max(10, nextY);
    }
  });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="commit-hover-card"
  bind:this={cardEl}
  style="left: {adjustedX}px; top: {adjustedY}px;"
  onmouseleave={onClose}
>
  <div class="card-header">
    <div class="author-row">
      {#if avatarStore.enabled}
        <img class="avatar" src={avatarStore.url(commit.author.email)} alt="" />
      {/if}
      <div class="author-meta">
        <div class="name-line">
          <span class="author-name">{displayName(commit.author.name, commit.author.email)}</span>
          <span class="author-email">&lt;{commit.author.email}&gt;</span>
        </div>
        <div class="date-line">
          <span class="commit-date">{formatFullDate(commit.author.date)}</span>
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
      {#each shownRefs as ref}
        <span
          class="ref-badge"
          class:badge-fixed={ref.type === 'tag'}
          class:badge-head={ref.type === 'head'}
          style="--badge-color: {ref.type === 'tag' ? '#f0c040' : '#63b0f4'};"
        >
          {#if ref.type === 'remote-branch'}<i class="codicon codicon-cloud ref-icon"></i>{:else if ref.type === 'tag'}<i class="codicon codicon-tag ref-icon"></i>{/if}
          <span class="ref-name">{refName(ref)}</span>
        </span>
      {/each}
      {#if allRefs.length > MAX_REFS}
        <span class="ref-more">+{allRefs.length - MAX_REFS}</span>
      {/if}
    </div>
  {/if}
  <div class="card-body">
    <div class="commit-subject">{commit.subject}</div>
    {#if bodyPreview}<div class="commit-body">{bodyPreview}</div>{/if}
  </div>
</div>

<style>
  .commit-hover-card {
    position: fixed;
    z-index: 2000;
    background: var(--vscode-editorWidget-background, var(--bg-secondary));
    border: 1px solid var(--vscode-editorWidget-border, var(--border-color));
    border-radius: 6px;
    padding: 12px;
    /* Never wider than the viewport: the details panel can be narrower than 320px. */
    min-width: min(320px, calc(100vw - 20px));
    max-width: min(480px, calc(100vw - 20px));
    box-sizing: border-box;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.45);
    font-size: var(--vscode-font-size, 13px);
    pointer-events: auto;
    transition: transform 0.1s ease-out, opacity 0.1s ease-out;
  }

  :global(body.vscode-light) .commit-hover-card {
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.12);
  }

  .author-row {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    margin-bottom: 12px;
  }

  .avatar {
    width: 28px;
    height: 28px;
    border-radius: 50%;
  }

  .author-meta {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .name-line {
    display: flex;
    align-items: baseline;
    gap: 6px;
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
    gap: 6px;
    color: var(--text-secondary);
    font-size: 0.9em;
  }

  .dot {
    opacity: 0.4;
  }

  .commit-hash {
    font-family: var(--vscode-editor-font-family, monospace);
    opacity: 0.6;
    background: rgba(128, 128, 128, 0.1);
    padding: 0 4px;
    border-radius: 3px;
  }

  .commit-subject {
    font-weight: 500;
    line-height: 1.5;
    word-break: break-word;
    color: var(--text-primary);
    border-top: 1px solid var(--border-color);
    padding-top: 10px;
  }

  .commit-body {
    margin-top: 6px;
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
    gap: 4px;
    margin: -4px 0 10px;
  }

  /* Same look as the details panel's Refs row (CommitDetails .ref-badge):
     neutral fill + colored left bar, tinted for tags, bold for HEAD. */
  .ref-badge {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    max-width: 100%;
    padding: 1px 6px 1px calc(var(--badge-bar-width, 4px) + 6px);
    border-radius: 4px;
    font-size: 0.85em;
    line-height: 1.4;
    white-space: nowrap;
    overflow: hidden;
    background: rgba(255, 255, 255, 0.05);
    color: #fff;
    border: 1px solid rgba(255, 255, 255, 0.12);
  }

  .ref-badge::before {
    content: '';
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    width: var(--badge-bar-width, 4px);
    background: var(--badge-color);
  }

  .ref-badge.badge-fixed { background: color-mix(in srgb, var(--badge-color) 20%, transparent); }
  .ref-badge.badge-head { background: color-mix(in srgb, var(--badge-color) 55%, transparent); font-weight: 600; }

  :global(body.vscode-light) .ref-badge {
    background: rgba(0, 0, 0, 0.04);
    color: #000;
    border: 1px solid rgba(0, 0, 0, 0.15);
  }
  :global(body.vscode-light) .ref-badge.badge-fixed { background: color-mix(in srgb, var(--badge-color) 20%, #fff); }
  :global(body.vscode-light) .ref-badge.badge-head { background: color-mix(in srgb, var(--badge-color) 70%, #fff); }

  :global(body.vscode-high-contrast) .ref-badge {
    background: transparent;
    color: var(--vscode-strongForeground, var(--vscode-foreground, #fff));
    border: 1px solid var(--badge-color);
  }

  .ref-name {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .ref-icon {
    font-size: 1em;
    flex-shrink: 0;
    line-height: 1;
  }

  .ref-more {
    font-size: 0.85em;
    color: var(--text-secondary);
  }
</style>
