<script lang="ts">
  import { toCommitListItem } from '../../lib/utils/commit-list-item';
  import { untrack } from 'svelte';
  import CommitList from './CommitList.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { heldValue } from '../../lib/utils/held-value.svelte';
  import { requestFromHost } from '../../lib/utils/host-request';
  import type { Commit, CommitRange } from '../../lib/types';

  interface Props {
    /** The commits to list; null lists nothing (e.g. no target picked yet). */
    range: CommitRange | null;
    /** What the commits are to the operation ("Commits to push"). */
    label: string;
    /** Shown when the range is empty; without it an empty range shows nothing,
     *  and loading takes no room in an open modal unless it lasts. */
    emptyText?: string;
    /** Called with the loaded commits (newest first), or null when they
     *  couldn't be read (git failed or the host didn't answer in time). */
    onLoad?: (commits: Commit[] | null) => void;
  }

  let { range, label, emptyText, onLoad }: Props = $props();

  const COMMIT_RANGE_TIMEOUT_MS = 30_000;
  /** As long as `.motion-wait` hides a loading sign. */
  const SLOW_MS = 200;

  // The listed commits (newest first, capped by the host) and their full
  // count; null while loading, 'failed' when they couldn't be read.
  let loaded = $state<{ commits: Commit[]; total: number } | 'failed' | null>(null);
  // An option can change the range: the modal would close up and grow again if
  // the list went while the next one is read.
  const shown = heldValue(() => loaded);
  let slow = $state(false);
  // The modal waits for this one, to open in its full size (modal-motion.ts).
  let opening = $state(untrack(() => range !== null));
  // Re-request only when the range really changes, not on every new object.
  const rangeKey = $derived(range ? JSON.stringify(range) : '');

  $effect(() => {
    const key = rangeKey;
    if (!key) { loaded = null; return; }
    const r = untrack(() => range)!;
    loaded = null;
    slow = false;
    const slowTimer = setTimeout(() => { slow = true; }, SLOW_MS);
    const req = requestFromHost('commitRangeData', requestId => ({ type: 'getCommitRange', payload: { range: r, requestId } }), COMMIT_RANGE_TIMEOUT_MS);
    req.promise.then(({ commits, total, failed }) => {
      loaded = failed ? 'failed' : { commits, total };
      opening = false;
      onLoad?.(failed ? null : commits);
    }, () => {
      // Timed out: stop the spinner rather than spin forever.
      loaded = 'failed';
      opening = false;
      onLoad?.(null);
    });
    return () => { clearTimeout(slowTimer); req.cancel(); };
  });
</script>

{#if range}
  {@const list = shown.current}
  {#if list === null}
    {#if emptyText || opening || slow}
      <p class="modal-desc commit-range-loading {emptyText || opening ? 'motion-wait' : 'motion-content'}"><span class="spinner"></span>{t('common.loadingCommits')}</p>
    {/if}
  {:else if list === 'failed'}
    <!-- Unknown, not empty: say so rather than "nothing to push". -->
    <p class="modal-desc motion-content">{t('common.commitsUnavailable')}</p>
  {:else if list.commits.length > 0}
    <CommitList commits={list.commits.map(toCommitListItem)} {label} arriving />
    {#if list.total > list.commits.length}
      <p class="modal-desc motion-content">{t('common.moreCommits', { count: String(list.total - list.commits.length) })}</p>
    {/if}
  {:else if emptyText}
    <p class="modal-desc motion-content">{emptyText}</p>
  {/if}
{/if}

<style>
  .commit-range-loading {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
</style>
