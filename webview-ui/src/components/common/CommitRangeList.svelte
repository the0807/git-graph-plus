<script lang="ts">
  import { toCommitListItem } from '../../lib/utils/commit-list-item';
  import { untrack } from 'svelte';
  import CommitList from './CommitList.svelte';
  import LoadMoreButton from './LoadMoreButton.svelte';
  import { t } from '../../lib/i18n/index.svelte';
  import { heldValue } from '../../lib/utils/held-value.svelte';
  import { requestFromHost, type HostRequest, type ResponsePayload } from '../../lib/utils/host-request';
  import { isNearBottom } from '../../lib/utils/auto-load';
  import { uiStore } from '../../lib/stores/ui.svelte';
  import type { Commit, CommitRange, CommitRangeEnd } from '../../lib/types';

  interface Props {
    /** The commits to list; null lists nothing (e.g. no target picked yet). */
    range: CommitRange | null;
    /** What the commits are to the operation ("Commits to push"). */
    label: string;
    /** Shown when the range is empty; without it an empty range shows nothing,
     *  and loading takes no room in an open modal unless it lasts. */
    emptyText?: string;
    /** Called with the first commits (newest first), or null when they
     *  couldn't be read (git failed or the host didn't answer in time). */
    onLoad?: (commits: Commit[] | null) => void;
  }

  let { range, label, emptyText, onLoad }: Props = $props();

  const COMMIT_RANGE_TIMEOUT_MS = 30_000;
  /** As long as `.motion-wait` hides a loading sign. */
  const SLOW_MS = 200;

  // The commits listed so far (newest first) and how many there are in all;
  // null while loading, 'failed' when they couldn't be read.
  let loaded = $state.raw<{ commits: Commit[]; total: number } | 'failed' | null>(null);
  // An option can change the range: the modal would close up and grow again if
  // the list went while the next one is read.
  const shown = heldValue(() => loaded);
  let slow = $state(false);
  // The commits after those: read as the end of the list nears.
  let more = $state<'idle' | 'loading' | 'failed'>('idle');
  let moreRequest: HostRequest<ResponsePayload<'commitRangeData'>> | null = null;
  // The modal waits for this one, to open in its full size (modal-motion.ts).
  let opening = $state(untrack(() => range !== null));
  // Re-request only when the range really changes, not on every new object.
  const rangeKey = $derived(range ? JSON.stringify(range) : '');

  const ask = (range: CommitRange, after?: CommitRangeEnd) =>
    requestFromHost('commitRangeData', requestId => ({ type: 'getCommitRange', payload: { range, after, requestId } }), COMMIT_RANGE_TIMEOUT_MS);

  function loadMore() {
    const list = loaded;
    if (!range || list === null || list === 'failed' || more === 'loading') return;
    more = 'loading';
    moreRequest = ask(range, { hash: list.commits[list.commits.length - 1].hash, count: list.commits.length });
    moreRequest.promise.then(({ commits, total, failed, restarted }) => {
      more = failed ? 'failed' : 'idle';
      if (failed) return;
      loaded = { commits: restarted ? commits : [...list.commits, ...commits], total };
      if (restarted) onLoad?.(commits);
    }, () => { more = 'failed'; });
  }

  /** Under the graph's setting. After a failure only the button tries again. */
  function autoLoad({ currentTarget: { scrollTop, clientHeight, scrollHeight } }: UIEvent & { currentTarget: HTMLElement }) {
    if (!uiStore.autoLoadHistory || more !== 'idle' || loaded === null || loaded === 'failed' || loaded.total <= loaded.commits.length) return;
    if (isNearBottom(scrollTop, clientHeight, scrollHeight)) loadMore();
  }

  $effect(() => {
    const key = rangeKey;
    if (!key) { loaded = null; return; }
    const r = untrack(() => range)!;
    loaded = null;
    slow = false;
    more = 'idle';
    const slowTimer = setTimeout(() => { slow = true; }, SLOW_MS);
    const req = ask(r);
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
    return () => { clearTimeout(slowTimer); req.cancel(); moreRequest?.cancel(); };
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
    {#snippet end()}
      {#if more === 'failed'}<p class="commit-range-failed">{t('common.commitsUnavailable')}</p>{/if}
      <LoadMoreButton label={t(more === 'loading' ? 'common.loadingCommits' : 'graph.loadMore')} loading={more === 'loading'} onclick={loadMore} />
    {/snippet}
    <CommitList commits={list.commits.map(toCommitListItem)} total={list.total} {label} arriving onscroll={autoLoad} end={list.total > list.commits.length ? end : undefined} />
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

  .commit-range-failed {
    padding-top: 1rem;
    text-align: center;
    color: var(--text-secondary);
  }
</style>
