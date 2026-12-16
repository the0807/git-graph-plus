<script lang="ts">
  import { tooltip } from '../../lib/actions/tooltip';
  import CommitMeta from './CommitMeta.svelte';

  export interface CommitListItem {
    hash: string;
    abbreviatedHash: string;
    subject: string;
    author?: string;
    authorEmail?: string;
    /** Author date (ISO string); shown per the user's date settings. */
    date?: string;
  }

  interface Props {
    /** Rendered as given (callers pass newest first, like the graph). */
    commits: CommitListItem[];
    /** What the commits are to the operation ("Commits to push"), shown above the list. */
    label?: string;
  }

  let { commits, label }: Props = $props();
</script>

<!-- Read-only commit summary for modals (Cherry-pick, Squash). Styled after
     the Interactive Rebase list: bordered box, muted mono SHA, subject in the
     primary color, author and date at the right. -->
{#if label}
  <!-- A block, so the label's bottom margin parts it from the list. -->
  <div class="modal-field-label">{label}</div>
{/if}
<ul class="commit-list">
  {#each commits as c (c.hash)}
    <li class="commit-list-row">
      <span class="commit-list-hash" use:tooltip={c.hash}>{c.abbreviatedHash}</span>
      <span class="commit-list-subject" use:tooltip={c.subject}>{c.subject}</span>
      <CommitMeta author={c.author} authorEmail={c.authorEmail} date={c.date} />
    </li>
  {/each}
</ul>

<style>
  .commit-list {
    list-style: none;
    margin: 0 0 14px;
    padding: 0;
    border: 1px solid var(--border-color);
    border-radius: 6px;
    /* About six rows before scrolling. */
    max-height: calc(6 * 27px + 2px);
    overflow-x: hidden;
    overflow-y: auto;
  }

  .commit-list-row {
    display: flex;
    /* The SHA and meta are 11px, the subject is the body size: align the
       text baselines (centering the boxes leaves the smaller text riding
       high). No fixed row height: baseline alignment shifts the smaller
       boxes down, and a fixed height let them overflow the row, which made
       the list scroll even with one row. */
    align-items: baseline;
    line-height: 18px;
    gap: 8px;
    min-width: 0;
    padding: 4px 10px;
  }

  .commit-list-row + .commit-list-row {
    border-top: 1px solid var(--border-color);
  }

  .commit-list-hash {
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 11px;
    color: var(--text-secondary);
    flex-shrink: 0;
  }

  .commit-list-subject {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
