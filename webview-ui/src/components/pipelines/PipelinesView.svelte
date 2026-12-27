<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import type { LoginOffer, PipelinesData } from '../../../../src/pipelines/types';
  import { DEFAULT_UI_PREFS, PIPELINE_LIST_WIDTH } from '../../../../src/utils/ui-prefs';
  import { t } from '../../lib/i18n/index.svelte';
  import { problemText } from '../../lib/pipeline-problem';
  import { runTitle } from '../../lib/pipeline-title';
  import { pipelineStore } from '../../lib/stores/pipelines.svelte';
  import { uiStore } from '../../lib/stores/ui.svelte';
  import { uiPrefs } from '../../lib/stores/uiPrefs.svelte';
  import { isNearBottom } from '../../lib/utils/auto-load';
  import { onHostMessage } from '../../lib/utils/host-request';
  import { PipelineFilter } from '../../lib/utils/pipeline-filter.svelte';
  import { PipelineSearch } from '../../lib/utils/pipeline-search.svelte';
  import { slideWidth } from '../../lib/utils/panel-resize-motion.svelte';
  import { afterTick } from '../../lib/utils/surface';
  import { getVsCodeApi } from '../../lib/vscode-api';
  import ColumnResizeHandle from '../common/ColumnResizeHandle.svelte';
  import LoadMoreButton from '../common/LoadMoreButton.svelte';
  import ListButton from './ListButton.svelte';
  import PipelineConnect from './PipelineConnect.svelte';
  import PipelineDetail from './PipelineDetail.svelte';
  import PipelineFilterBar from './PipelineFilterBar.svelte';
  import PipelineList from './PipelineList.svelte';
  import { rem, scaled } from '../../lib/ui-scale.svelte';

  /** Below this the list and a run don't fit side by side. */
  const NARROW = 700;
  /** The filters fit on one line with their names and counts. */
  const NAMED_FILTERS = 400;
  /** What a run keeps beside the list. */
  const RUN_WIDTH = 320;

  const vscode = getVsCodeApi();
  const filter = new PipelineFilter();
  const search = new PipelineSearch();

  const data = $derived(pipelineStore.data);
  const runs = $derived(data?.state === 'ready' ? data.runs : []);
  const loaded = $derived(search.with(runs));
  const shownRuns = $derived(filter.apply(loaded, runTitle));

  // As text: a list with nothing new must not ask again. Without older runs than
  // the list has, there are no others to find.
  // A text takes many requests, too many without a login.
  const looksFor = $derived(data?.state === 'ready' && data.hasMore && data.remote !== null ? filter.wanted(data.login === null) : null);
  const wanted = $derived(looksFor && JSON.stringify([data?.remote, looksFor]));
  $effect(() => {
    void wanted;
    untrack(() => {
      if (looksFor && data?.remote) search.start(data.remote, looksFor);
      else search.stop();
    });
  });
  $effect(() => {
    void runs;
    untrack(() => search.learn(runs));
  });
  const hasMore = $derived(wanted === null ? data?.state === 'ready' && data.hasMore : search.hasMore);

  // The host says when the rest of the first page is here.
  const filling = $derived(data?.state === 'ready' && data.coveredFrom !== undefined && !data.problem);

  // The newest run is shown until the user picks one. It stays when a newer
  // one comes in, as they may be reading its log.
  let newest = $state<string | null>(null);
  $effect(() => {
    if (!runs.some(run => run.id === newest)) newest = runs[0]?.id ?? null;
  });
  const selected = $derived(runs.find(run => run.id === pipelineStore.selectedRunId) ?? search.get(pipelineStore.selectedRunId) ?? runs.find(run => run.id === newest) ?? null);

  let width = $state(0);
  const narrow = $derived(width > 0 && width < scaled(NARROW));
  const barWidth = $derived(narrow || runs.length === 0 ? width : Math.min(scaled(uiPrefs.pipelineListWidth), width - scaled(RUN_WIDTH)));
  const compact = $derived(width > 0 && barWidth < scaled(NAMED_FILTERS));
  // In a narrow view: whether the run shows instead of the list.
  let runOpen = $state(pipelineStore.selectedRunId !== null);

  const listShown = $derived(!selected || (narrow ? !runOpen : !uiPrefs.pipelineListFolded));

  // Until the host answers, with runs or an error.
  let asking = $state(false);
  $effect(() => {
    void data;
    asking = false;
  });

  onMount(() => {
    vscode.postMessage({ type: 'setPipelinesInView', payload: { inView: true } });
    const stopListening = onHostMessage(msg => {
      if (msg.type === 'error' && msg.payload.source === 'getPipelines') asking = false;
      if (msg.type === 'repoChanged' && msg.payload.what === 'repo') {
        filter.reset();
        search.clear();
        runOpen = false;
      }
    });
    return () => {
      stopListening();
      search.cancel();
      vscode.postMessage({ type: 'setPipelinesInView', payload: { inView: false } });
    };
  });

  function loadMore() {
    if (wanted === null) ask({ more: true });
    else search.more();
  }

  function ask(payload: { remote?: string; more?: boolean }) {
    asking = true;
    vscode.postMessage({ type: 'getPipelines', payload });
  }

  // Loading more then would put runs above the one just shown.
  let revealing = false;

  function reveal(row: Element) {
    const pane = row.closest('.list-pane');
    const before = pane?.scrollTop;
    row.scrollIntoView({ block: 'nearest' });
    // Otherwise no scroll event follows, and the user's next one counts.
    if (pane?.scrollTop !== before) revealing = true;
  }

  /** Older runs as the end of the list nears, under the graph's setting. */
  function autoLoad(e: Event) {
    const { scrollTop, clientHeight, scrollHeight } = e.currentTarget as HTMLElement;
    if (revealing) {
      revealing = false;
      return;
    }
    // Without a login GitHub takes only 60 requests an hour.
    if (!uiStore.autoLoadHistory || asking || search.loading || data?.state !== 'ready' || !hasMore || data.problem || search.problem || data.login) return;
    if (isNearBottom(scrollTop, clientHeight, scrollHeight)) loadMore();
  }

  function select(runId: string) {
    pipelineStore.selectedRunId = runId;
    runOpen = true;
    // The row pressed is gone with the list.
    if (narrow) afterTick(() => view?.querySelector<HTMLElement>('.to-list .list-btn')?.focus());
  }

  let view: HTMLDivElement | undefined = $state();

  async function toggleList() {
    if (narrow) {
      runOpen = false;
      afterTick(() => view?.querySelector<HTMLElement>('.list-side .run.selected')?.focus());
      return;
    }
    const column = () => view?.querySelector<HTMLElement>(listShown ? '.list-side' : '.list-rail');
    const width = column()?.offsetWidth ?? 0;
    uiPrefs.setPipelineListFolded(listShown);
    // The button pressed is gone; the other one is in its place.
    await tick();
    const shown = column();
    if (!shown) return;
    slideWidth(shown, width);
    shown.querySelector<HTMLElement>('.list-btn')?.focus();
  }

  function pickRemote(remote: string) {
    filter.reset();
    search.clear();
    pipelineStore.selectedRunId = null;
    runOpen = false;
    ask({ remote });
  }

</script>

{#snippet checkAgain()}
  <button class="labelled" disabled={asking} onclick={() => ask({})}>
    {#if asking}<span class="spinner"></span>{:else}<i class="codicon codicon-refresh"></i>{/if} {t('pipelines.checkAgain')}
  </button>
{/snippet}

{#snippet signIn(login: LoginOffer | null)}
  {#if login?.canSignIn}
    <button class="labelled" onclick={() => vscode.postMessage({ type: 'connectPipelines', payload: { how: 'sign-in' } })}>
      <i class="codicon codicon-github"></i> {t('pipelines.signInGithub')}
    </button>
  {/if}
{/snippet}

{#snippet filterBar(shown: PipelinesData, onFold: (() => void) | null)}
  <PipelineFilterBar {filter} runs={loaded} shownCount={shownRuns.length} {compact} forge={shown.state === 'ready' ? shown.forge : null} remotes={shown.remotes} remote={shown.remote} onPickRemote={pickRemote} {onFold} />
{/snippet}

<div class="pipelines-view" bind:this={view} bind:clientWidth={width}>
  <!-- No run to have it beside, but another remote to pick. -->
  {#if data && runs.length === 0 && data.remotes.length > 1}
    {@render filterBar(data, null)}
  {/if}

  {#if !data}
    <div class="empty-state motion-wait"><span class="spinner"></span> {t('common.loading')}</div>
  {:else if data.state === 'no-remote'}
    <div class="empty-state motion-content">{t('pipelines.noRemote')}</div>
  {:else if data.state === 'unsupported'}
    <div class="empty-state column motion-content">
      <div>{t('pipelines.unsupported', { host: data.host })}</div>
      <div>{t('pipelines.unsupportedHint')}</div>
    </div>
  {:else if data.state === 'disconnected'}
    <PipelineConnect host={data.host} webUrl={data.webUrl} login={data.login} />
  {:else}
    {@const { problem } = data}
    {#if problem && runs.length > 0}
      <div class="note" role="status">
        <i class="codicon codicon-warning"></i>
        <span>{problemText(problem, data.host)}</span>
        {@render signIn(data.login)}
        {@render checkAgain()}
      </div>
    {:else if data.login && runs.length > 0}
      <div class="note">
        <i class="codicon codicon-info"></i>
        <span>{t('pipelines.publicNote')}</span>
        {@render signIn(data.login)}
      </div>
    {/if}

    {#if runs.length === 0}
      <div class="empty-state column motion-content">
        <div>{problem ? problemText(problem, data.host) : t('pipelines.none')}</div>
        {#if problem}{@render signIn(data.login)}{/if}
        {@render checkAgain()}
      </div>
    {:else}
      <div class="split motion-content">
        {#if selected && !narrow && !listShown}
          <div class="list-rail">
            <div class="rail-button"><ListButton action="show" onclick={() => void toggleList()} /></div>
            <div class="list-pane" onscroll={autoLoad}>
              <PipelineList compact runs={shownRuns} selectedId={pipelineStore.opening ? null : selected.id} onSelect={select} onReveal={reveal} />
            </div>
          </div>
        {/if}
        <!-- Only hidden, to be scrolled as it was when it is back. -->
        <div class="list-side" hidden={!listShown} class:alone={narrow} style={narrow ? '' : `width: ${rem(uiPrefs.pipelineListWidth)}; max-width: calc(100% - ${rem(RUN_WIDTH)});`}>
          {@render filterBar(data, narrow ? null : () => void toggleList())}
          <div class="list-pane" onscroll={autoLoad}>
            {#if shownRuns.length === 0}
              {#if !search.loading && !filling}
                <!-- Some of what a text can be in shows only once a run is here. -->
                <div class="no-matches">{hasMore ? t('pipelines.noLoadedMatches', { count: loaded.length }) : t('pipelines.noMatches')}</div>
              {/if}
            {:else}
              <PipelineList focusOnly={narrow} runs={shownRuns} selectedId={pipelineStore.opening || !listShown ? null : selected?.id ?? null} onSelect={select} onReveal={reveal} />
            {/if}
            <!-- Older runs may match the filter: they must stay reachable. -->
            {#if search.problem}
              <div class="search-problem" role="status">{problemText(search.problem, data.host)}</div>
            {/if}
            {#if hasMore || filling || search.loading || search.problem}
              <LoadMoreButton label={t(search.loading || filling ? 'pipelines.searching' : 'pipelines.loadMore')} loading={asking || filling || search.loading} onclick={loadMore} />
            {/if}
          </div>
        </div>
        {#if !narrow && listShown}
          <ColumnResizeHandle
            bind:width={uiPrefs.pipelineListWidth}
            initial={DEFAULT_UI_PREFS.pipelineListWidth}
            {...PIPELINE_LIST_WIDTH}
            column="left"
            label={t('pipelines.resizeList')}
            onEnd={() => uiPrefs.setPipelineListWidth(uiPrefs.pipelineListWidth)}
          />
        {/if}
        {#if selected && (!narrow || runOpen)}
          {#if pipelineStore.opening}
            <div class="empty-state motion-wait"><span class="spinner"></span> {t('common.loading')}</div>
          {:else}{#key `${data.webUrl} ${selected.id}`}
            <PipelineDetail {data} run={selected} onBack={narrow ? () => void toggleList() : null} />
          {/key}{/if}
        {/if}
      </div>
    {/if}
  {/if}
</div>

<style>
  .pipelines-view {
    height: 100%;
    display: flex;
    flex-direction: column;
  }

  .column {
    flex-direction: column;
    padding: 2rem;
    text-align: center;
  }

  .note {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    padding: 0.5rem var(--gutter);
    color: var(--text-secondary);
    border-bottom: 1px solid var(--border-color);
  }

  .note span + button { margin-left: auto; }

  .labelled {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    flex-shrink: 0;
  }

  .split {
    flex: 1;
    min-height: 0;
    display: flex;
  }

  .list-side:not([hidden]) {
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
  }

  /* What is left of the folded list. */
  .list-rail {
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    width: 6rem;
    background: var(--bg-secondary);
    border-right: 1px solid var(--border-color);
  }

  /* In line with the icons below. */
  .rail-button { display: flex; justify-content: center; padding: 0.7rem 0; }
  /* A scrollbar would take a good part of it. */
  .list-rail .list-pane { scrollbar-width: none; }

  .list-side.alone:not([hidden]) { flex: 1; }

  .list-pane {
    flex: 1;
    min-height: 0;
    overflow: auto;
  }

  .no-matches, .search-problem {
    padding: 3.2rem;
    text-align: center;
    color: var(--text-secondary);
  }
</style>
