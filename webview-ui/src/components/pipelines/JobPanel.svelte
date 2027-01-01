<script lang="ts">
  import { untrack } from 'svelte';
  import type { JobAction, PipelineJob, PipelineRun, PipelinesData } from '../../../../src/pipelines/types';
  import { ifCut, tooltip } from '../../lib/actions/tooltip';
  import { jobAttemptMenu } from '../../lib/attempt-menu';
  import { t } from '../../lib/i18n/index.svelte';
  import { neverRan, waitText } from '../../lib/job-wait';
  import { leaveCopy } from '../../lib/leave-copy';
  import { jobTime, shownState } from '../../lib/pipeline-format';
  import { ACTION_ICONS, jobAction } from '../../lib/pipeline-rerun';
  import { modalStore } from '../../lib/stores/modals.svelte';
  import { pipelineStore } from '../../lib/stores/pipelines.svelte';
  import { LogView } from '../../lib/utils/log-view.svelte';
  import type { RunDetail } from '../../lib/utils/run-detail.svelte';
  import { isShortcutKey } from '../../lib/utils/shortcut-key';
  import { getVsCodeApi } from '../../lib/vscode-api';
  import ContextMenu from '../common/ContextMenu.svelte';
  import JobLog from './JobLog.svelte';
  import LogToolbar from './LogToolbar.svelte';
  import PipelineConnect from './PipelineConnect.svelte';
  import PipelineIcon from './PipelineIcon.svelte';
  import PipelineNotice from './PipelineNotice.svelte';

  // Below the diagram: the log of the job picked there, or why there is none.

  interface Props {
    data: Extract<PipelinesData, { state: 'ready' }>;
    run: PipelineRun;
    detail: RunDetail;
    job: PipelineJob;
    /** Whether the log of the job can be read. */
    hasLog: boolean;
    canChange: boolean;
    now: number;
    maximized: boolean;
    onPick: (jobId: string) => void;
    onChangeJob: (job: PipelineJob, action: JobAction) => void;
    onMaximize: (maximized: boolean) => void;
    onClose: () => void;
  }

  let { data, run, detail, job, hasLog, canChange, now, maximized, onPick, onChangeJob, onMaximize, onClose }: Props = $props();

  // How the log is looked at goes with its job: a poll leaves it alone.
  const jobId = $derived(job.id);
  const view = $derived.by(() => { void jobId; return untrack(() => new LogView(() => ({ log: detail.log, job }))); });

  /** All the times it ran, the latest first (GitLab). */
  const latest = $derived(detail.jobs?.find(({ id, earlier }) => id === job.id || earlier?.some(before => before.id === job.id)) ?? job);
  const earlier = $derived(latest.earlier ?? []);
  const attempt = $derived(latest.id === job.id ? earlier.length + 1 : earlier.length - earlier.findIndex(({ id }) => id === job.id));
  let attemptsAt = $state.raw<{ x: number; y: number } | null>(null);

  const runningSteps = $derived(!hasLog && !data.login && job.state === 'running' && job.steps.length > 0);

  let panel: HTMLElement | undefined = $state();
  let log: JobLog | undefined = $state();
  let toolbar: LogToolbar | undefined = $state();

  const openUrl = (url: string) => getVsCodeApi().postMessage({ type: 'openExternalUrl', payload: { url } });

  function toggleAttempts(button: HTMLElement) {
    const { left, bottom } = button.getBoundingClientRect();
    attemptsAt = attemptsAt ? null : { x: left, y: bottom + 2 };
  }

  /** Whatever in the run's view has the focus. */
  export function onkeydown(e: KeyboardEvent) {
    if (e.defaultPrevented || modalStore.anyOpen) return;
    if (e.key === 'Escape' && !attemptsAt) {
      e.preventDefault();
      if (maximized) onMaximize(false);
      else onClose();
    } else if ((e.ctrlKey || e.metaKey) && isShortcutKey(e, 'f') && toolbar && e.target instanceof Node && panel?.contains(e.target)) {
      e.preventDefault();
      toolbar.focusSearch();
    }
  }

  /** For `in:`, which knows an opened panel from one that comes with its view. */
  function riseIn(node: HTMLElement): { duration: number } {
    node.classList.add('motion-enter');
    return { duration: 0 };
  }
</script>

<div class="job-panel motion-panel" role="region" aria-label={job.name} bind:this={panel} in:riseIn out:leaveCopy>
  <div class="panel-head">
    <PipelineIcon state={shownState(job)} />
    <span class="job-name truncate" use:tooltip={ifCut(job.name)}>{job.name}</span>
    {#if jobTime(job, now)}<span class="time">{jobTime(job, now)}</span>{/if}
    {#if earlier.length > 0}
      <button
        class="attempt"
        aria-haspopup="menu"
        aria-expanded={attemptsAt !== null}
        onmousedown={(e) => { if (attemptsAt) e.stopPropagation(); /* The click closes it; the menu would first, and the click open it again. */ }}
        onclick={(e) => toggleAttempts(e.currentTarget)}
      >
        <i class="codicon codicon-history"></i>
        {t('pipelines.attempt', { number: attempt })}
        <i class="codicon codicon-chevron-down motion-turn"></i>
      </button>
    {/if}
    <span class="space"></span>
    {#if hasLog && detail.log}{#key view}<LogToolbar bind:this={toolbar} {view} topLine={() => log?.topLine() ?? 0} />{/key}{/if}
    <div class="panel-actions">
      <button class="icon-btn" aria-label={t(maximized ? 'details.restore' : 'details.fullscreen')} use:tooltip={t(maximized ? 'details.restore' : 'details.fullscreen')} onclick={() => onMaximize(!maximized)}><i class="codicon codicon-chevron-{maximized ? 'down' : 'up'}"></i></button>
      <button class="icon-btn" aria-label={t('common.close')} use:tooltip={t('common.close')} onclick={onClose}><i class="codicon codicon-close"></i></button>
    </div>
  </div>

  {#if neverRan(job, data.forge)}
    <PipelineNotice>
      <PipelineIcon state="canceled" decorative />
      <div>{t(job.skipped ? 'pipelines.jobSkipped' : 'pipelines.jobCanceled')}</div>
    </PipelineNotice>
  {:else if job.state === 'pending'}
    <PipelineNotice>
      <PipelineIcon state={shownState(job)} />
      {#if !job.onHold}
        <div>{t(waitText(job, detail.jobs ?? []))}</div>
      {:else if job.onHold === 'manual'}
        <div>{t('pipelines.manualJob')}</div>
        {#if canChange && jobAction(data.forge, run, job) === 'start'}
          <button class="primary" disabled={pipelineStore.changing !== null} onclick={() => onChangeJob(job, 'start')}><i class="codicon codicon-{ACTION_ICONS.start}"></i> {t('startJob.title')}</button>
        {:else if job.trigger}
          <button onclick={() => openUrl(run.url)}><i class="codicon codicon-link-external"></i> {t('pipelines.openInBrowser')}</button>
        {/if}
      {:else}
        <div>{t('pipelines.needsApproval')}</div>
        <button onclick={() => openUrl(run.url)}><i class="codicon codicon-link-external"></i> {t('pipelines.openInBrowser')}</button>
      {/if}
    </PipelineNotice>
  {:else if job.trigger}
    <PipelineNotice>
      <PipelineIcon state={shownState(job)} />
      <div>{t('pipelines.startsPipeline')}</div>
      <button onclick={() => openUrl(job.trigger?.url ?? run.url)}><i class="codicon codicon-link-external"></i> {t('pipelines.openInBrowser')}</button>
    </PipelineNotice>
  {:else if data.login}
    <PipelineConnect host={data.host} webUrl={job.url || run.url} login={data.login} missing="log" />
  {:else if !hasLog}
    <div class="running">
      <PipelineIcon state="running" />
      <span>{t('pipelines.logAfterEnd')}</span>
      <button onclick={() => openUrl(job.url)}><i class="codicon codicon-link-external"></i> {t('pipelines.liveInBrowser')}</button>
    </div>
    {#if runningSteps}<JobLog {view} name={job.name} {now} />{/if}
  {:else if detail.log}
    {#if detail.log.truncated}
      <div class="truncated"><i class="codicon codicon-info"></i> {t('pipelines.truncated')}</div>
    {/if}
    {#key view}<div class="log-body motion-content"><JobLog bind:this={log} {view} name={job.name} {now} /></div>{/key}
  {:else if detail.logFailed}
    <PipelineNotice problem={{
      text: detail.logFailed === 'not-found' ? t('pipelines.noLog') : t(`pipelines.problem.${detail.logFailed}`, { host: data.host }),
      retry: detail.logFailed === 'expired' ? null : () => detail.loadLog(job.id),
      asking: detail.loadingLog,
    }} />
  {:else}
    <div class="empty-state motion-wait"><span class="spinner"></span> {t('common.loading')}</div>
  {/if}
</div>

{#if attemptsAt}<ContextMenu x={attemptsAt.x} y={attemptsAt.y} items={jobAttemptMenu(latest, now, onPick)} compact onClose={() => { attemptsAt = null; }} />{/if}

<style>
  .job-panel {
    flex: 1;
    /* A long line of the log scrolls within it. */
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    background: var(--bg-primary);
  }

  .panel-head {
    display: flex;
    align-items: center;
    gap: 0.4rem 0.8rem;
    min-height: 4.4rem;
    padding: 0.6rem 0.8rem 0.6rem var(--gutter);
    border-block: 1px solid var(--border-color);
  }

  .job-name { flex: 0 1 auto; min-width: 8rem; font-weight: 600; }
  .time { color: var(--text-secondary); font-size: var(--text-sm); font-variant-numeric: tabular-nums; }
  .space { flex: 1; }
  .panel-actions { display: flex; flex-shrink: 0; }

  .attempt {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.1rem 0.7rem;
    font-size: var(--text-sm);
    white-space: nowrap;
  }

  .attempt > .motion-turn { font-size: 1.2rem; }

  .log-body { flex: 1; min-height: 0; display: flex; }

  /* The search and the errors go below the rest. */
  @container (max-width: 80rem) {
    .panel-head { flex-wrap: wrap; }
    .job-name { max-width: calc(100% - 24rem); }
  }

  .truncated, .running {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    padding: 0.6rem var(--gutter);
    color: var(--text-secondary);
    font-size: var(--text-sm);
    border-bottom: 1px solid var(--border-color);
  }

  .running > button {
    margin-left: auto;
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    gap: 0.6rem;
  }
</style>
