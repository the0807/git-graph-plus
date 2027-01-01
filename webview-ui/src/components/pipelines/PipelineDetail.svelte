<script lang="ts">
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import { failedJobs, goesOn, isActive } from '../../../../src/pipelines/status';
  import type { JobAction, PipelineJob, PipelineRun, PipelinesData } from '../../../../src/pipelines/types';
  import { DEFAULT_UI_PREFS, PIPELINE_LOG_RATIO } from '../../../../src/utils/ui-prefs';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { t } from '../../lib/i18n/index.svelte';
  import { neverRan } from '../../lib/job-wait';
  import { runTime, shownState } from '../../lib/pipeline-format';
  import { bannerSlide } from '../../lib/banner-slide';
  import { attemptMenu } from '../../lib/attempt-menu';
  import { layoutJobs } from '../../lib/pipeline-layout';
  import { ACTION_ICONS, headerActions, jobAction, rerunScopes, type ActionTarget, type HeaderAction } from '../../lib/pipeline-rerun';
  import { runTitle } from '../../lib/pipeline-title';
  import { showInGraph } from '../../lib/show-in-graph';
  import { modalStore } from '../../lib/stores/modals.svelte';
  import { dateFormatStore } from '../../lib/stores/date-format.svelte';
  import { pipelineStore } from '../../lib/stores/pipelines.svelte';
  import { uiPrefs } from '../../lib/stores/uiPrefs.svelte';
  import { shortHash } from '../../lib/utils/hash-abbrev.svelte';
  import { CommitPreview } from '../../lib/utils/commit-preview.svelte';
  import { onHostMessage } from '../../lib/utils/host-request';
  import { RunAttempts } from '../../lib/utils/run-attempts.svelte';
  import { followFullscreen } from '../../lib/utils/panel-resize-motion.svelte';
  import { RunDetail } from '../../lib/utils/run-detail.svelte';
  import { secondClock } from '../../lib/utils/second-clock.svelte';
  import { getVsCodeApi } from '../../lib/vscode-api';
  import CommitHoverCard from '../common/CommitHoverCard.svelte';
  import ContextMenu, { type MenuItem } from '../common/ContextMenu.svelte';
  import DetailsResizeHandle from '../layout/DetailsResizeHandle.svelte';
  import JobPanel from './JobPanel.svelte';
  import ListButton from './ListButton.svelte';
  import PipelineIcon from './PipelineIcon.svelte';
  import PipelineConnect from './PipelineConnect.svelte';
  import PipelineDiagram from './PipelineDiagram.svelte';
  import PipelineNotice from './PipelineNotice.svelte';
  import PipelineRef from './PipelineRef.svelte';

  // One run: a diagram of its jobs, and the log of one of them below. Its owner makes a new one
  // for another run.

  interface Props {
    data: Extract<PipelinesData, { state: 'ready' }>;
    run: PipelineRun;
    /** Go to the list this is in place of; null where that is beside it. */
    onBack: (() => void) | null;
  }

  let { data, run, onBack }: Props = $props();

  // svelte-ignore state_referenced_locally
  const detail = new RunDetail(data.remote ?? '', run.id);
  // svelte-ignore state_referenced_locally
  const attempts = new RunAttempts(data.remote ?? '', run.id);
  const preview = new CommitPreview();
  onMount(() => onHostMessage(msg => {
    if (msg.type === 'commitData') preview.receive(msg.payload.commit);
  }));
  onDestroy(() => {
    detail.cancel();
    attempts.cancel();
    preview.leave();
  });

  const job = $derived(detail.job);
  /** The run as it is shown: an earlier attempt went its own way, and is over. */
  const shownRun = $derived(detail.attempt ? { ...run, onHold: undefined, ...detail.attempt } : run);
  const active = $derived(detail.attempt === null && (goesOn(run) || detail.active));

  const clock = secondClock(() => active);

  // GitHub has a job's log only once it ends; without a login none is shown.
  const hasLog = $derived(job !== null && data.login === null && job.state !== 'pending' && !job.trigger && !neverRan(job, data.forge) && !(data.forge === 'github' && isActive(job.state)));

  // GitHub lists a job only once those it needs have ended.
  const mayGrow = $derived(data.forge === 'github' && detail.attempt === null && isActive(run.state) && detail.graph === null && !detail.loadingJobs);

  /** Whether what the jobs wait for stays unknown. */
  const inOrder = $derived(data.forge === 'github' && detail.graph === null && !mayGrow && !detail.loadingJobs && (detail.jobs?.length ?? 0) > 1);

  // As text: an answer with nothing new must not ask again.
  const standing = $derived(`${run.state} ${run.startedAt} ${run.finishedAt} ${data.login === null}`);
  $effect(() => {
    void standing;
    untrack(() => { if (!detail.attempt || !detail.jobs) detail.loadJobs(); });
  });
  const logKey = $derived(hasLog && job ? `${job.id} ${job.state} ${job.finishedAt}` : null);
  $effect(() => {
    void logKey;
    untrack(() => {
      if (hasLog && job) detail.loadLog(job.id);
      else detail.dropLog();
    });
  });

  // The host looked again: so does what is still going on here.
  let seen = pipelineStore.polls;
  $effect(() => {
    if (pipelineStore.polls === seen) return;
    seen = pipelineStore.polls;
    untrack(() => {
      if (!active) return;
      if (!detail.loadingJobs) detail.loadJobs();
      if (hasLog && job && !detail.loadingLog && (isActive(job.state) || detail.logFailed)) detail.loadLog(job.id);
    });
  });

  const diagram = $derived(layoutJobs(detail.jobs ?? [], detail.graph));
  let diagramEl: PipelineDiagram | undefined = $state();
  let panel: JobPanel | undefined = $state();
  let panelArea: HTMLElement | undefined = $state();
  let maximized = $state(false);
  followFullscreen(() => panelArea, () => maximized);

  /** Its run is picked with it: a newer one is not to take its place. */
  function pick(jobId: string) {
    pipelineStore.selectedRunId = run.id;
    detail.pick(jobId);
  }

  async function close() {
    const closed = job;
    const settle = diagramEl?.keepPlace();
    maximized = false;
    pipelineStore.selectedRunId = run.id;
    detail.close();
    await tick();
    if (closed) diagramEl?.focusJob(closed);
    settle?.();
  }

  // The jobs say what can be run again: GitHub does so with those that may fail too.
  const failed = $derived((data.forge === 'github' ? (detail.jobs ?? []).filter(({ state }) => state === 'failed') : failedJobs(detail.jobs ?? [])).length);
  const scopes = $derived(detail.jobs ? rerunScopes(data.forge, run, failed) : []);

  const canChange = $derived(data.mayChange && data.remote !== null && detail.attempt === null);
  const actions = $derived(canChange ? headerActions(data.forge, run, scopes, job) : []);
  const ACTION_LABELS = { rerun: 'rerunPipeline.rerun', cancel: 'common.cancel' } as const satisfies Record<HeaderAction, string>;
  /** Whether the host was asked for it: a job's own is told from its row. */
  const changes = (action: HeaderAction) => pipelineStore.changing === `${action}Pipeline`;
  let menu = $state.raw<{ action: HeaderAction; x: number; y: number; items: MenuItem[] } | null>(null);
  let attemptsAt = $state.raw<{ x: number; y: number } | null>(null);
  const attemptItems = $derived(attemptMenu(run, attempts.earlier, attempts.failed && t(`pipelines.problem.${attempts.failed}`, { host: data.host }), clock.now, attempt => detail.showAttempt(attempt)));

  function toggleAttempts(button: HTMLElement) {
    if (attemptsAt) {
      attemptsAt = null;
      return;
    }
    attempts.load(run.attempt ?? 1);
    const { left, bottom } = button.getBoundingClientRect();
    attemptsAt = { x: left, y: bottom + 2 };
  }

  function changeJob({ id, name }: PipelineJob, action: JobAction) {
    if (data.remote !== null) modalStore.openChangeJob({ remote: data.remote, forge: data.forge, run, job: { id, name }, action });
  }

  /** Open the modal that confirms it. */
  function start(action: HeaderAction, target: ActionTarget) {
    const { remote, forge } = data;
    if (remote === null) return;
    if (target === 'Job') {
      if (job) changeJob(job, action);
    } else if (action === 'cancel') modalStore.openCancelPipeline(remote, run);
    else modalStore.openRerunPipeline({ remote, forge, run, scopes, failed, total: detail.jobs?.length ?? 0 });
  }

  function toggleMenu(action: HeaderAction, targets: ActionTarget[], button: HTMLElement) {
    if (menu?.action === action) {
      menu = null;
      return;
    }
    const { right, bottom } = button.getBoundingClientRect();
    const shown = job;
    menu = {
      action, x: right, y: bottom + 2,
      items: targets.map(target => ({
        label: t(`${action}${target}.title`),
        detail: target === 'Job' ? shown?.name : undefined,
        icon: ACTION_ICONS[action],
        // The job it names, though another may be shown by now.
        action: () => { if (target === 'Job' && shown) changeJob(shown, action); else start(action, target); },
      })),
    };
  }

  const openUrl = (url: string) => getVsCodeApi().postMessage({ type: 'openExternalUrl', payload: { url } });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="pipeline-detail" onkeydown={(e) => panel?.onkeydown(e)}>
  <div class="detail-header">
    {#if onBack}<div class="to-list"><ListButton action="back" onclick={onBack} /></div>{/if}
    <div class="heading">
      <div class="title">
        <PipelineIcon state={shownState(shownRun)} />
        {#if run.name}<span class="run-name truncate" use:tooltip={ifCut(run.name)}>{run.name}</span>{/if}
        <span class:secondary={!!run.name}>#{run.number}</span>
        <PipelineRef {run} />
        {#if run.attempt}
          <button
            class="labelled attempt"
            aria-haspopup="menu"
            aria-expanded={attemptsAt !== null}
            onmousedown={(e) => { if (attemptsAt) e.stopPropagation(); /* As with the others: the click closes it. */ }}
            onclick={(e) => toggleAttempts(e.currentTarget)}
          >
            <i class="codicon codicon-history"></i>
            {t('pipelines.attempt', { number: shownRun.attempt ?? run.attempt })}
            <i class="codicon codicon-chevron-down menu-arrow motion-turn"></i>
          </button>
        {/if}
      </div>
      {#if runTitle(run)}<div class="commit-title truncate" use:tooltip={ifCut(runTitle(run))}>{runTitle(run)}</div>{/if}
      <div class="facts">
        <span class="state {shownState(shownRun)}">{t(`pipelines.state.${shownState(shownRun)}`)}</span>
        {#if runTime(shownRun, clock.now)}<span class="time">{runTime(shownRun, clock.now)}</span>{/if}
        <span use:tooltip={dateFormatStore.long(shownRun.startedAt)}>{dateFormatStore.relative(shownRun.startedAt)}</span>
        {#if run.actor}<span class="truncate" use:tooltip={ifCut(run.actor)}>{run.actor}</span>{/if}
        <button
          class="commit"
          onmouseenter={(e) => preview.enter(e, run.hash)}
          onmouseleave={preview.leave}
          onclick={() => { preview.leave(); showInGraph(run.hash); }}
        >{shortHash(run.hash)}</button>
      </div>
    </div>
    {#each actions as { action, targets } (action)}
      {@const open = menu?.action === action}
      <button
        class="labelled"
        disabled={pipelineStore.changing !== null}
        aria-busy={changes(action)}
        use:tooltip={targets.length === 1 && targets[0] === 'Job' ? job?.name : undefined}
        aria-haspopup={targets.length > 1 ? 'menu' : undefined}
        aria-expanded={targets.length > 1 ? open : undefined}
        onmousedown={(e) => { if (open) e.stopPropagation(); /* The click closes it; the menu would first, and the click open it again. */ }}
        onclick={(e) => { if (targets.length > 1) toggleMenu(action, targets, e.currentTarget); else start(action, targets[0]); }}
      >
        {#if changes(action)}<span class="spinner"></span>{:else}<i class="codicon codicon-{ACTION_ICONS[action]}"></i>{/if}
        {targets.length > 1 ? t(ACTION_LABELS[action]) : t(`${action}${targets[0]}.title`)}
        {#if targets.length > 1}<i class="codicon codicon-chevron-down menu-arrow motion-turn"></i>{/if}
      </button>
    {/each}
    <button class="icon-btn" aria-label={t('pipelines.openInBrowser')} use:tooltip={t('pipelines.openInBrowser')} onclick={() => openUrl(shownRun.url)}><i class="codicon codicon-link-external"></i></button>
  </div>

  {#if detail.attempt}
    <div class="earlier" role="status" transition:bannerSlide>
      <i class="codicon codicon-history"></i>
      <span>{t('pipelines.earlierAttempt')}</span>
      <button onclick={() => detail.showAttempt(null)}>{t('pipelines.showLatestAttempt')}</button>
    </div>
  {/if}

  <div class="detail-body">
    {#if detail.jobs === null && detail.jobsFailed}
      <PipelineNotice problem={{ text: t(`pipelines.problem.${detail.jobsFailed}`, { host: data.host }), retry: () => detail.loadJobs(), asking: detail.loadingJobs }} />
    {:else if detail.jobs === null}
      <div class="empty-state motion-wait"><span class="spinner"></span> {t('common.loading')}</div>
    {:else if detail.jobs.length === 0}
      <PipelineNotice>{t('pipelines.noJobs')}</PipelineNotice>
    {:else if detail.needsLogin && data.login}
      <PipelineConnect host={data.host} webUrl={run.url} login={data.login} missing="jobs" />
    {:else}
      <div class="diagram-area" class:own-height={job && uiPrefs.pipelineLogRatio === null} class:behind={job && maximized}>
        <PipelineDiagram
          bind:this={diagramEl}
          {diagram}
          shown={job}
          now={clock.now}
          actionOf={other => (canChange ? jobAction(data.forge, run, other) : null)}
          changing={pipelineStore.changing !== null}
          onPick={pick}
          onAction={changeJob}
        />
        {#if mayGrow}<div class="later-note">{t('pipelines.laterJobs')}</div>{:else if inOrder}<div class="later-note">{t('pipelines.inOrder')}</div>{/if}
      </div>
      {#if job}
        {#if !maximized}
          <DetailsResizeHandle
            bind:ratio={uiPrefs.pipelineLogRatio}
            {...PIPELINE_LOG_RATIO}
            initial={DEFAULT_UI_PREFS.pipelineLogRatio}
            label={t('pipelines.resizeLog')}
            onEnd={() => uiPrefs.set({ pipelineLogRatio: uiPrefs.pipelineLogRatio })}
          />
        {/if}
        <div class="panel-area" bind:this={panelArea} style={maximized || uiPrefs.pipelineLogRatio === null ? '' : `flex: 0 0 ${uiPrefs.pipelineLogRatio * 100}%;`}>
          <JobPanel bind:this={panel} {data} {run} {detail} {job} {hasLog} {canChange} now={clock.now} {maximized} onPick={pick} onChangeJob={changeJob} onMaximize={(on) => { maximized = on; }} onClose={() => void close()} />
        </div>
      {/if}
    {/if}
  </div>
</div>

<!-- Out of the container above, which older browsers place it in. -->
{#if menu}<ContextMenu x={menu.x} y={menu.y} items={menu.items} compact alignRight onClose={() => { menu = null; }} />{/if}
{#if attemptsAt}<ContextMenu x={attemptsAt.x} y={attemptsAt.y} items={attemptItems} compact onClose={() => { attemptsAt = null; }} />{/if}
{#if preview.shown}<CommitHoverCard commit={preview.shown.commit} at={preview.shown.at} onClose={preview.leave} />{/if}

<style>
  .pipeline-detail {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    container-type: inline-size;
  }

  .detail-header {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    padding: 1rem var(--gutter);
    border-bottom: 1px solid var(--border-color);
  }

  /* Where the button above the list was. */
  .to-list { align-self: flex-start; margin: -0.3rem 0 0 0.2rem; }

  .heading { flex: 1; min-width: 0; padding-left: 2.4rem; }

  .title {
    display: flex;
    align-items: center;
    gap: 0.6rem;
  }

  /* Before the name, with the lines below in line with it. */
  .title > :global(.pipeline-icon) { margin: 0 0.2rem 0 -2.4rem; }

  .run-name { font-weight: 600; }
  .secondary { color: var(--text-secondary); }
  .time { font-variant-numeric: tabular-nums; }

  .commit-title { margin-top: 0.3rem; }

  .facts {
    display: flex;
    min-width: 0;
    margin-top: 0.4rem;
    font-size: var(--text-sm);
    white-space: nowrap;
    color: var(--text-secondary);
  }

  .facts > :global(* + *)::before {
    content: '·';
    display: inline-block;
    margin: 0 0.5rem;
    color: var(--text-secondary);
  }

  .state { font-weight: 600; }
  .state.failed { color: var(--status-danger); }
  .state.passed { color: var(--status-success); }
  :is(.state.running, .state.pending, .state.approval) { color: var(--status-warning); }

  .commit {
    padding: 0;
    background: transparent;
    color: var(--vscode-textLink-foreground, var(--status-info));
    font-family: var(--vscode-editor-font-family, monospace);
  }

  .commit:hover { text-decoration: underline; }

  .detail-body {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }

  .diagram-area {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .diagram-area > :global(.diagram) { flex: 0 1 auto; }

  /* What a small run doesn't need is for its log, and half of it in any case. */
  .diagram-area.own-height { flex: 0 1 auto; }
  .own-height ~ .panel-area { min-height: 50%; }
  .diagram-area.behind { display: none; }

  .later-note {
    flex-shrink: 0;
    padding: 0.6rem var(--gutter);
    color: var(--text-secondary);
    font-size: var(--text-sm);
    text-align: center;
  }

  .panel-area {
    position: relative;
    flex: 1;
    min-height: 0;
    display: flex;
    overflow: hidden;
  }

  .labelled {
    flex-shrink: 0;
    white-space: nowrap;
    display: inline-flex;
    align-items: center;
    gap: 0.6rem;
  }

  .menu-arrow { font-size: 1.2rem; }

  .attempt {
    gap: 0.4rem;
    padding: 0.1rem 0.7rem;
    font-size: var(--text-sm);
  }

  .earlier {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    padding: 0.5rem var(--gutter);
    color: var(--text-secondary);
    border-bottom: 1px solid var(--border-color);
  }

  .earlier button { margin-left: auto; flex-shrink: 0; }
</style>
