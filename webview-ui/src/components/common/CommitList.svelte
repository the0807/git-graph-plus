<script lang="ts">
  import type { Snippet } from 'svelte';
  import { fmtCount } from '../../lib/utils/format-count';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import CommitMeta from './CommitMeta.svelte';
  import type { CommitListItem } from '../../lib/utils/commit-list-item';

  interface Props {
    /** Rendered as given (callers pass newest first, like the graph). */
    commits: CommitListItem[];
    /** How many there are in all, when `commits` are only the first of them. */
    total?: number;
    /** What the commits are to the operation ("Commits to push"), shown above the list. */
    label?: string;
    /** The modal waited for them: they fade in. */
    arriving?: boolean;
    onscroll?: (e: UIEvent & { currentTarget: HTMLElement }) => void;
    /** The last row, below the commits (to load more). */
    end?: Snippet;
  }

  let { commits, total = commits.length, label, arriving = false, onscroll, end }: Props = $props();
</script>

<!-- Read-only commit summary for modals (Cherry-pick, Squash). Styled after
     the Interactive Rebase list: bordered box, muted mono SHA, subject in the
     primary color, author and date at the right. -->
{#if label}
  <!-- A block, so the label's bottom margin parts it from the list. -->
  <div class="modal-field-label" class:motion-content={arriving}>{label}{#if total > 1}<span class="commit-list-count count-pill">{fmtCount(total)}</span>{/if}</div>
{/if}
<ul class="modal-list" class:motion-content={arriving} {onscroll}>
  {#each commits as c (c.hash)}
    <li class="modal-list-row commit-list-row">
      <span class="commit-list-hash" use:tooltip={c.hash}>{c.abbreviatedHash}</span>
      <span class="commit-list-subject" use:tooltip={ifCut(c.subject)}>{c.subject}</span>
      <CommitMeta author={c.author} authorEmail={c.authorEmail} date={c.date} />
    </li>
  {/each}
  {#if end}<li class="commit-list-end">{@render end()}</li>{/if}
</ul>

<style>
  .commit-list-count { margin-left: 0.5rem; }

  .commit-list-end { border-top: 1px solid var(--border-color); }

  .commit-list-row {
    /* The SHA and meta are 11px, the subject is the body size: align the
       text baselines (centering the boxes leaves the smaller text riding
       high). No fixed row height: baseline alignment shifts the smaller
       boxes down, and a fixed height let them overflow the row, which made
       the list scroll even with one row. */
    align-items: baseline;
  }

  .commit-list-hash {
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: var(--text-xs);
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
