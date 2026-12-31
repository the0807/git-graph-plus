<script lang="ts">
  import { onDestroy, onMount, untrack } from 'svelte';
  import { failedJobs, goesOn, isActive } from '../../../../src/pipelines/status';
  import type { JobAction, PipelineJob, PipelineRun, PipelinesData } from '../../../../src/pipelines/types';
  import { DEFAULT_UI_PREFS, PIPELINE_JOBS_WIDTH } from '../../../../src/utils/ui-prefs';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { t } from '../../lib/i18n/index.svelte';
  import { elapsed, runTime, shownState } from '../../lib/pipeline-format';
  import { bannerSlide } from '../../lib/banner-slide';
  import { attemptMenu } from '../../lib/attempt-menu';
  import { stepLines } from '../../lib/log-steps';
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
  import { RunDetail } from '../../lib/utils/run-detail.svelte';
  import { secondClock } from '../../lib/utils/second-clock.svelte';
  import { getVsCodeApi } from '../../lib/vscode-api';
  import ColumnResizeHandle from '../common/ColumnResizeHandle.svelte';
  import CommitHoverCard from '../common/CommitHoverCard.svelte';
  import ContextMenu, { type MenuItem } from '../common/ContextMenu.svelte';
  import JobLog from './JobLog.svelte';
  import PipelineConnect from './PipelineConnect.svelte';
  import ListButton from './ListButton.svelte';
  import PipelineIcon from './PipelineIcon.svelte';
  import PipelineJobs from './PipelineJobs.svelte';
  import PipelineRef from './PipelineRef.svelte';
  import { rem } from '../../lib/ui-scale.svelte';

  // One run: its jobs, and the log of one of them. Its owner makes a new one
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
  const step = $derived(job?.steps.find(s => s.state === 'running'));
  /** The run as it is shown: an earlier attempt went its own way, and is over. */
  const shownRun = $derived(detail.attempt ? { ...run, onHold: undefined, ...detail.attempt } : run);
  const active = $derived(detail.attempt === null && (goesOn(run) || detail.active));

  const clock = secondClock(() => active);

  // GitHub has a job's log only once it ends; without a login none is shown.
  const hasLog = $derived(job !== null && data.login === null && job.state !== 'pending' && !(data.forge === 'github' && isActive(job.state)));

  // GitHub lists a job only once those it needs have ended.
  const mayGrow = $derived(data.forge === 'github' && detail.attempt === null && isActive(run.state) && detail.jobs !== null);

  // As text: an answer with nothing new must not ask again.
  const standing = $derived(`${run.state} ${run.startedAt} ${run.finishedAt}`);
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

  const starts = $derived(job && detail.log ? stepLines(job.steps, detail.log.marks, detail.log.truncated) : []);
  let jobLog: JobLog | undefined = $state();
  let gone = $state<{ jobId: string; step: number } | null>(null);
  const pickedStep = $derived(gone && gone.jobId === job?.id ? gone.step : null);

  /** Its run is picked with it: a newer one is not to take its place. */
  function pick(jobId: string) {
    pipelineStore.selectedRunId = run.id;
    detail.pick(jobId);
  }

  function onPick(jobId: string) {
    gone = null;
    pick(jobId);
  }

  function onPickStep(jobId: string, step: number) {
    gone = { jobId, step };
    // The log of another job goes there once it is here.
    if (jobId === job?.id) jobLog?.showStep(step);
    else pick(jobId);
  }

  // The jobs say what can be run again.
  const failed = $derived(failedJobs(detail.jobs ?? []).length);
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

{#snippet failure(text: string, retry: (() => void) | null, asking: boolean)}
  <div class="wait" role="status">
    <i class="codicon codicon-warning"></i>
    <div>{text}</div>
    {#if retry}<button class="labelled" disabled={asking} aria-busy={asking} onclick={retry}>{#if asking}<span class="spinner"></span>{:else}<i class="codicon codicon-refresh"></i>{/if} {t('pipelines.checkAgain')}</button>{/if}
  </div>
{/snippet}

<div class="pipeline-detail">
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

  <div class="detail-body" style="--jobs-width: {rem(uiPrefs.pipelineJobsWidth)};">
    {#if detail.jobs === null && detail.jobsFailed}
      {@render failure(t(`pipelines.problem.${detail.jobsFailed}`, { host: data.host }), () => detail.loadJobs(), detail.loadingJobs)}
    {:else if detail.jobs !== null && job === null}
      <div class="wait">{t('pipelines.noJobs')}</div>
    {:else}
      <!-- Its column is there before the jobs are, so nothing moves aside for them. -->
      {#key detail.jobs === null}
        <PipelineJobs jobs={detail.jobs ?? []} shown={job?.id ?? null} now={clock.now} {onPick} stepLines={starts} {pickedStep} {onPickStep}
          actionOf={other => (canChange ? jobAction(data.forge, run, other) : null)}
          changing={pipelineStore.changing !== null}
          onAction={changeJob}
          {mayGrow}
        />
      {/key}
      <ColumnResizeHandle
        bind:width={uiPrefs.pipelineJobsWidth}
        initial={DEFAULT_UI_PREFS.pipelineJobsWidth}
        {...PIPELINE_JOBS_WIDTH}
        column="left"
        label={t('pipelines.resizeJobs')}
        onEnd={() => uiPrefs.set({ pipelineJobsWidth: uiPrefs.pipelineJobsWidth })}
      />
      {#if job && data.login}
        <PipelineConnect host={data.host} webUrl={job.url || run.url} login={data.login} forLog />
      {:else if job?.state === 'pending'}
        <div class="wait">
          <PipelineIcon state={shownState(job)} />
          {#if !job.onHold}
            <div>{t('pipelines.notStarted')}</div>
          {:else if job.onHold === 'manual'}
            <div>{t('pipelines.manualJob')}</div>
            {#if canChange && jobAction(data.forge, run, job) === 'start'}
              <button class="labelled primary" disabled={pipelineStore.changing !== null} onclick={() => changeJob(job, 'start')}><i class="codicon codicon-{ACTION_ICONS.start}"></i> {t('startJob.title')}</button>
            {/if}
          {:else}
            <div>{t('pipelines.needsApproval')}</div>
            <button class="labelled" onclick={() => openUrl(run.url)}><i class="codicon codicon-link-external"></i> {t('pipelines.openInBrowser')}</button>
          {/if}
        </div>
      {:else if job && !hasLog}
        <div class="wait">
          <PipelineIcon state="running" />
          <div><strong>{step?.name ?? job.name}</strong> · {t('pipelines.state.running')} {elapsed(step ?? job, clock.now)}</div>
          <div class="secondary">{t('pipelines.logAfterEnd')}</div>
          <button class="labelled" onclick={() => openUrl(job.url)}><i class="codicon codicon-link-external"></i> {t('pipelines.liveInBrowser')}</button>
        </div>
      {:else if job && detail.log}
        {#key job.id}
          <JobLog bind:this={jobLog} log={detail.log} name={job.name} state={job.state} steps={job.steps} {starts} {pickedStep} now={clock.now} />
        {/key}
      {:else if job && detail.logFailed}
        {@render failure(detail.logFailed === 'not-found' ? t('pipelines.noLog') : t(`pipelines.problem.${detail.logFailed}`, { host: data.host }), detail.logFailed === 'expired' ? null : () => detail.loadLog(job.id), detail.loadingLog)}
      {:else}
        <!-- For the jobs, then for the log: one spinner, which stays in its place. -->
        <div class="empty-state wait motion-wait"><span class="spinner"></span> {t('common.loading')}</div>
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
  :is(.state.running, .state.approval) { color: var(--status-warning); }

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
  }

  .wait {
    flex: 1;
    align-self: center;
    max-width: 42rem;
    margin: 0 auto;
    padding: 2rem;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 1rem;
    text-align: center;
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

  /* No room for the jobs beside the log. */
  @container (max-width: 48rem) {
    .detail-body { flex-direction: column; }

    .detail-body :global(.jobs) {
      width: auto;
      max-width: none;
      max-height: 40%;
      border-bottom: 1px solid var(--border-color);
    }

    /* No jobs yet: a strip above the log would only grow. */
    .detail-body :global(.jobs:empty) { display: none; }

    .detail-body :global(.resize-handle) { display: none; }
  }
</style>
