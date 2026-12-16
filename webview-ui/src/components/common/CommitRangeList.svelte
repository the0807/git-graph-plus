<script lang="ts">
  import { untrack } from 'svelte';
  import CommitList from './CommitList.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { requestFromHost } from '../../lib/utils/host-request';
  import type { Commit, CommitRange } from '../../lib/types';

  interface Props {
    /** The commits to list; null lists nothing (e.g. no target picked yet). */
    range: CommitRange | null;
    /** What the commits are to the operation ("Commits to push"). */
    label: string;
    /** Shown when the range is empty; without it an empty range shows nothing. */
    emptyText?: string;
    /** Called with the loaded commits (newest first), or null when they
     *  couldn't be read (git failed or the host didn't answer in time). */
    onLoad?: (commits: Commit[] | null) => void;
  }

  let { range, label, emptyText, onLoad }: Props = $props();

  const COMMIT_RANGE_TIMEOUT_MS = 30_000;

  // The listed commits (newest first, capped by the host) and their full
  // count; null while loading, 'failed' when they couldn't be read.
  let loaded = $state<{ commits: Commit[]; total: number } | 'failed' | null>(null);
  // Re-request only when the range really changes, not on every new object.
  const rangeKey = $derived(range ? JSON.stringify(range) : '');

  $effect(() => {
    const key = rangeKey;
    if (!key) { loaded = null; return; }
    const r = untrack(() => range)!;
    loaded = null;
    const req = requestFromHost('commitRangeData', requestId => ({ type: 'getCommitRange', payload: { range: r, requestId } }), COMMIT_RANGE_TIMEOUT_MS);
    req.promise.then(({ commits, total, failed }) => {
      loaded = failed ? 'failed' : { commits, total };
      onLoad?.(failed ? null : commits);
    }, () => {
      // Timed out: stop the spinner rather than spin forever.
      loaded = 'failed';
      onLoad?.(null);
    });
    return req.cancel;
  });
</script>

{#if range}
  {#if loaded === null}
    <p class="modal-desc commit-range-loading"><span class="spinner"></span>{t('squash.loading')}</p>
  {:else if loaded === 'failed'}
    <!-- Unknown, not empty: say so rather than "nothing to push". -->
    <p class="modal-desc">{t('common.commitsUnavailable')}</p>
  {:else if loaded.commits.length > 0}
    <span class="modal-field-label">{label}</span>
    <CommitList commits={loaded.commits.map(c => ({
      hash: c.hash, abbreviatedHash: c.abbreviatedHash, subject: c.subject, author: c.author.name, date: c.author.date,
    }))} />
    {#if loaded.total > loaded.commits.length}
      <p class="modal-desc">{t('common.moreCommits', { count: String(loaded.total - loaded.commits.length) })}</p>
    {/if}
  {:else if emptyText}
    <p class="modal-desc">{emptyText}</p>
  {/if}
{/if}

<style>
  .commit-range-loading {
    display: flex;
    align-items: center;
    gap: 5px;
  }
</style>
