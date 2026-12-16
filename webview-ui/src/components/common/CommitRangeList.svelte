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
    /** Called with the loaded commits (newest first), [] on failure. */
    onLoad?: (commits: Commit[]) => void;
  }

  let { range, label, emptyText, onLoad }: Props = $props();

  const COMMIT_RANGE_TIMEOUT_MS = 30_000;

  // The listed commits (newest first, capped by the host) and their full
  // count; null while loading.
  let loaded = $state<{ commits: Commit[]; total: number } | null>(null);
  // Re-request only when the range really changes, not on every new object.
  const rangeKey = $derived(range ? JSON.stringify(range) : '');

  $effect(() => {
    const key = rangeKey;
    if (!key) { loaded = null; return; }
    const r = untrack(() => range)!;
    loaded = null;
    const req = requestFromHost('commitRangeData', requestId => ({ type: 'getCommitRange', payload: { range: r, requestId } }), COMMIT_RANGE_TIMEOUT_MS);
    req.promise.then(({ commits, total }) => {
      loaded = { commits, total };
      onLoad?.(commits);
    }, () => {
      // Timed out: list nothing rather than spin forever.
      loaded = { commits: [], total: 0 };
      onLoad?.([]);
    });
    return req.cancel;
  });
</script>

{#if range}
  {#if loaded === null}
    <p class="modal-desc commit-range-loading"><span class="spinner"></span>{t('squash.loading')}</p>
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
