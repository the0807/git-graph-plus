import { afterEach, describe, it, expect, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { run } from '../../../../../src/pipelines/__tests__/run-fixture';
import type { JobLogText, PipelineJob, PipelineRun, PipelinesData } from '../../../../../src/pipelines/types';
import { postFromHost, replyToLatest, settle } from '../../../__tests__/host-reply';
import { ready } from '../../../__tests__/pipelines-fixture';
import { applyStoreMessage } from '../../../lib/store-messages';
import { pipelineStore } from '../../../lib/stores/pipelines.svelte';
import { uiStore } from '../../../lib/stores/ui.svelte';
import ModalHost from '../../modals/ModalHost.svelte';
import PipelineDetail from '../PipelineDetail.svelte';

type Ready = Extract<PipelinesData, { state: 'ready' }>;
const of = (type: string) => globalThis.__postedMessages.map(m => m.data as { type: string; payload: Record<string, string> }).filter(m => m.type === type).map(m => m.payload);
const job = (id: string, change: Partial<PipelineJob> = {}): PipelineJob => ({
  id, name: `job ${id}`, stage: null, state: 'passed', allowFailure: false, queuedAt: null, startedAt: '2026-01-01T00:00:00Z', finishedAt: '2026-01-01T00:01:00Z',
  url: `https://github.com/o/r/job/${id}`, steps: [], ...change,
});
const RUNNING = { state: 'running', finishedAt: null } as const;
const log = (...lines: string[]): JobLogText => ({ lines, truncated: false, errors: [], markedErrors: [], marks: [] });

async function show(shown: PipelineRun, jobs: PipelineJob[], change: Partial<Ready> = {}) {
  const view = render(PipelineDetail, { data: ready([shown], change), run: shown, onBack: null });
  await answerJobs(jobs);
  return { ...view, text: () => view.container.textContent!.replace(/\s+/g, ' ') };
}
async function answerJobs(jobs: PipelineJob[]) {
  replyToLatest('getPipelineJobs', 'pipelineJobs', { jobs });
  await settle();
}
async function answerLog(text: JobLogText) {
  replyToLatest('getJobLog', 'jobLog', { log: text });
  await settle();
}
const poll = async () => { pipelineStore.polls++; await tick(); };
const lines = (container: HTMLElement) => [...container.querySelectorAll('.log-line .text')].map(l => l.textContent);

afterEach(() => { uiStore.animations = true; pipelineStore.pickedAttempt = null; pipelineStore.pickedJob = null; });

describe('PipelineDetail', () => {
  it('has the column of the jobs, and one spinner beside it, before they are here', async () => {
    const shown = run(1);
    const { container } = render(PipelineDetail, { data: ready([shown]), run: shown, onBack: null });
    const spinner = container.querySelector('.spinner');
    expect(container.querySelector('.jobs')).not.toBeNull();
    expect(container.querySelector('.jobs ~ .wait')!.contains(spinner)).toBe(true);
    await answerJobs([job('1')]);
    expect(container.querySelectorAll('.job')).toHaveLength(1);
    expect(container.querySelector('.spinner')).toBe(spinner);
  });

  it('makes the job list wider, and keeps that', async () => {
    const { container, getByRole } = await show(run(1), [job('1')]);
    const width = () => container.querySelector<HTMLElement>('.detail-body')!.style.getPropertyValue('--jobs-width');
    expect(width()).toBe('28rem');
    await fireEvent.keyDown(getByRole('separator', { name: 'Resize the job list' }), { key: 'ArrowRight' });
    expect(width()).toBe('30rem');
    expect(of('setUiPref')).toEqual([{ pipelineJobsWidth: 300 }]);
  });

  it('opens on a log when only a manual job is left', async () => {
    await show(run(1), [job('1'), job('2', { state: 'pending', finishedAt: null })]);
    expect(of('getJobLog').map(p => p.jobId)).toEqual(['1']);
  });

  it('looks for jobs again only while something goes on by itself', async () => {
    const asked = () => of('getPipelineJobs').length;
    const manual = job('2', { state: 'pending', onHold: 'manual', finishedAt: null });
    const done = await show(run(1), [job('1'), manual]);
    await poll();
    expect(asked()).toBe(1);
    done.unmount();
    await show(run(1, RUNNING), [job('1'), manual]);
    await poll();
    expect(asked()).toBe(3);
  });

  it('says that later jobs are still to come only while a GitHub run goes on', async () => {
    const note = 'Jobs that depend on others appear once those finish.';
    const shown = run(1, RUNNING);
    const { rerender, text } = await show(shown, [job('1', RUNNING)]);
    expect(text()).toContain(note);
    await rerender({ data: ready([run(1)]), run: run(1) });
    expect(text()).not.toContain(note);
    // GitLab lists every job from the start.
    await rerender({ data: ready([shown], { forge: 'gitlab' }), run: shown });
    expect(text()).not.toContain(note);
  });

  it('opens the log of the job that made the pipeline fail', async () => {
    const { container } = await show(run(1, { state: 'failed' }), [job('1'), job('2', { state: 'failed', allowFailure: true }), job('3', { state: 'failed' })]);
    expect(of('getJobLog')).toEqual([{ requestId: expect.any(String), remote: 'origin', jobId: '3' }]);
    await answerLog(log('hello', '<script>alert(1)</script>'));
    expect(lines(container)).toEqual(['hello', '<script>alert(1)</script>']);
  });

  it('stays with the job it opened on when that ends or another fails', async () => {
    const { container } = await show(run(1, RUNNING), [job('1'), job('2', RUNNING), job('3', RUNNING)]);
    const shown = () => container.querySelector('.job[aria-pressed="true"] .name')?.textContent;
    expect(shown()).toBe('job 2');
    await poll();
    await answerJobs([job('1'), job('2'), job('3', { state: 'failed' })]);
    expect(shown()).toBe('job 2');
  });

  it('goes to the first job that starts while none has', async () => {
    const waiting = { state: 'pending', startedAt: null, finishedAt: null } as const;
    const { container } = await show(run(1, RUNNING), [job('1', waiting), job('2', waiting)]);
    const shown = () => container.querySelector('.job[aria-pressed="true"] .name')?.textContent;
    expect(shown()).toBe('job 1');
    await poll();
    await answerJobs([job('1', waiting), job('2', RUNNING)]);
    expect(shown()).toBe('job 2');
  });

  it('shows an earlier attempt of a run, which nothing can be done with', async () => {
    // The bar that says so would slide away first.
    uiStore.animations = false;
    const again = run(1, { attempt: 2 });
    const { getByRole, queryByRole, findByText, text, container } = await show(again, [job('2')], { mayChange: true });
    expect(queryByRole('button', { name: /Rerun/ })).not.toBeNull();
    await fireEvent.click(getByRole('button', { name: 'Attempt 2' }));
    expect(of('getRunAttempts')).toEqual([{ requestId: expect.any(String), remote: 'origin', runId: '1', latest: 2 }]);
    replyToLatest('getRunAttempts', 'runAttempts', { attempts: [{ attempt: 1, state: 'failed', startedAt: '2026-01-01T00:00:00Z', finishedAt: '2026-01-01T00:01:00Z', url: 'u1' }] });
    await fireEvent.click(await findByText('Attempt 1'));
    expect(of('getPipelineJobs').at(-1)).toMatchObject({ runId: '1', attempt: 1 });
    await answerJobs([job('1', { name: 'old', state: 'failed' })]);
    expect(of('getJobLog').at(-1)!.jobId).toBe('1');
    expect(text()).toContain('This is an earlier attempt.');
    expect(container.querySelector('.state')!.classList.contains('failed')).toBe(true);
    expect(queryByRole('button', { name: /Rerun/ })).toBeNull();
    // It is over: only the latest can change.
    const asked = of('getPipelineJobs').length;
    await poll();
    expect(of('getPipelineJobs')).toHaveLength(asked);
    await fireEvent.click(getByRole('button', { name: 'Show Latest Attempt' }));
    expect(of('getPipelineJobs').at(-1)).not.toHaveProperty('attempt');
    await answerJobs([job('2')]);
    expect(text()).not.toContain('This is an earlier attempt.');
  });

  it('heads the jobs of each stage with its name and how many there are', async () => {
    const { container } = await show(run(1), [job('1', { stage: 'build' }), job('2', { stage: 'build' }), job('3', { stage: 'test' })], { forge: 'gitlab' });
    expect([...container.querySelectorAll('.stage')].map(s => [...s.children].map(c => c.textContent))).toEqual([['build', '2'], ['test', '1']]);
  });

  it('has no attempts to pick from for a run that ran once', async () => {
    const { container } = await show(run(1), [job('1')]);
    expect(container.querySelector('.attempt')).toBeNull();
  });

  it('lists a retried GitLab job as it went before too, right after it', async () => {
    const earlier = [job('5', { name: 'unit', state: 'failed', stage: 'test' }), job('2', { name: 'unit', state: 'failed', stage: 'test' })];
    const { container } = await show(run(1), [job('9', { name: 'unit', stage: 'test', earlier }), job('3', { stage: 'test' })], { forge: 'gitlab' });
    const rows = [...container.querySelectorAll('.job-row')];
    expect(rows.map(r => [r.querySelector('.name')!.textContent, r.querySelector('.codicon-history')?.getAttribute('aria-label')])).toEqual([
      ['unit', undefined], ['unit', 'Attempt 2'], ['unit', 'Attempt 1'], ['job 3', undefined],
    ]);
    expect([...container.querySelectorAll('.stage .count')].map(c => c.textContent)).toEqual(['2']);
    await fireEvent.click(rows[2].querySelector('.job')!);
    expect(of('getJobLog').at(-1)!.jobId).toBe('2');
    expect(rows.map(r => r.classList.contains('selected'))).toEqual([false, false, true, false]);
    await answerLog(log('old'));
    expect(lines(container)).toEqual(['old']);
  });

  it('drops the log of a job the user has left', async () => {
    const { container } = await show(run(1), [job('1'), job('2')]);
    const first = of('getJobLog')[0].requestId;
    await fireEvent.click(container.querySelectorAll('.job')[1]);
    await answerLog(log('second'));
    window.dispatchEvent(new MessageEvent('message', { data: { type: 'jobLog', payload: { requestId: first, log: log('first') } } }));
    await settle();
    expect(lines(container)).toEqual(['second']);
  });

  it('waits for the end of a running GitHub job, which has no log before', async () => {
    const running = run(1, RUNNING);
    const steps = [{ name: 'npm test', state: 'running', startedAt: '2026-01-01T00:00:00Z', finishedAt: null } as const];
    const { container, text } = await show(running, [job('1', { ...RUNNING, steps })]);
    expect(of('getJobLog')).toEqual([]);
    expect(text()).toContain('provides a job\'s log once it ends');
    await fireEvent.click([...container.querySelectorAll('button')].find(b => b.textContent!.includes('live log'))!);
    expect(of('openExternalUrl')).toEqual([{ url: 'https://github.com/o/r/job/1' }]);
    await poll();
    await answerJobs([job('1')]);
    expect(of('getJobLog')).toHaveLength(1);
  });

  it('follows the log of a running GitLab job', async () => {
    const { container } = await show(run(1, RUNNING), [job('1', RUNNING)], { forge: 'gitlab' });
    // The first answer is still on its way.
    await poll();
    expect(of('getJobLog')).toHaveLength(1);
    await answerLog(log('one'));
    await answerJobs([job('1', RUNNING)]);
    await poll();
    expect(of('getJobLog')).toHaveLength(2);
    expect(lines(container)).toEqual(['one']);
    await answerLog(log('one', 'two'));
    expect(lines(container)).toEqual(['one', 'two']);
  });

  it('leaves an ended run alone when the host looks again, until it runs again', async () => {
    const ended = run(1);
    const { rerender } = await show(ended, [job('1')]);
    await poll();
    await rerender({ data: ready([ended]), run: { ...ended } });
    expect(of('getPipelineJobs')).toHaveLength(1);
    await rerender({ data: ready([ended]), run: { ...ended, ...RUNNING } });
    expect(of('getPipelineJobs')).toHaveLength(2);
  });

  it('goes to where a step starts in the log', async () => {
    const step = (name: string, second: number, state: 'passed' | 'canceled' = 'passed') => ({ name, state, startedAt: `2026-01-01T00:00:0${second}Z`, finishedAt: `2026-01-01T00:00:0${state === 'canceled' ? second : second + 1}Z` });
    const { container } = await show(run(1), [job('1', { steps: [step('Set up job', 0), step('Skipped', 1, 'canceled'), step('Test', 1)] })]);
    const steps = () => [...container.querySelectorAll<HTMLElement>('.step')];
    // Nothing to go to before the log is here.
    expect(steps().map(s => s.tagName)).toEqual(['DIV', 'DIV', 'DIV']);
    await answerLog({ ...log(...Array.from({ length: 300 }, (_, i) => `line ${i}`)), marks: [{ line: 100, at: '2026-01-01T00:00:01Z', kind: 'run' }] });
    expect(steps().map(s => s.tagName)).toEqual(['BUTTON', 'DIV', 'BUTTON']);
    const box = container.querySelector<HTMLElement>('.log')!;
    await fireEvent.click(steps()[2]);
    expect(box.scrollTop).toBe(101 * 19);
    expect(steps().map(s => s.getAttribute('aria-pressed'))).toEqual(['false', null, 'true']);
    await tick();
    expect(container.querySelector('.step-head.picked')!.textContent).toContain('Test');
    // Again, after the user folded it and scrolled on.
    await fireEvent.click(container.querySelector('.step-head.picked')!);
    box.scrollTop = 0;
    await fireEvent.click(steps()[2]);
    expect(box.scrollTop).toBe(101 * 19);
    expect(container.querySelector('.step-head.picked')!.getAttribute('aria-expanded')).toBe('true');
  });

  it('folds the steps of any job, and goes to one of a job not shown', async () => {
    uiStore.animations = false;
    const steps = [
      { name: 'Set up job', state: 'passed', startedAt: '2026-01-01T00:00:00Z', finishedAt: '2026-01-01T00:00:01Z' },
      { name: 'Skipped', state: 'canceled', startedAt: '2026-01-01T00:00:01Z', finishedAt: '2026-01-01T00:00:01Z' },
      { name: 'Test', state: 'passed', startedAt: '2026-01-01T00:00:01Z', finishedAt: '2026-01-01T00:00:02Z' },
    ] as const;
    const { container } = await show(run(1), [job('1', { steps: [...steps] }), job('2', { steps: [...steps] })]);
    const folds = () => [...container.querySelectorAll<HTMLElement>('.fold')];
    const open = () => folds().map(f => f.getAttribute('aria-expanded'));
    const shown = () => container.querySelector('.job[aria-pressed="true"]')!.textContent;
    expect(open()).toEqual(['true', 'false']);
    await fireEvent.click(folds()[1]);
    await fireEvent.click(folds()[0]);
    expect([open(), shown(), of('getJobLog')]).toEqual([['false', 'true'], expect.stringContaining('job 1'), [expect.anything()]]);
    expect([...container.querySelectorAll('.step')].map(s => s.tagName)).toEqual(['BUTTON', 'DIV', 'BUTTON']);
    await fireEvent.click(container.querySelectorAll('.step')[2]);
    expect(of('getJobLog').map(p => p.jobId)).toEqual(['1', '2']);
    await answerLog({ ...log(...Array.from({ length: 300 }, (_, i) => `line ${i}`)), marks: [{ line: 100, at: '2026-01-01T00:00:01Z', kind: 'run' }] });
    expect(shown()).toContain('job 2');
    expect(container.querySelector<HTMLElement>('.log')!.scrollTop).toBe(101 * 19);
    // One row is marked: the step, or its job while that is folded.
    const marked = () => [...container.querySelectorAll('.jobs .selected')].map(e => e.textContent!.replace(/\s+/g, ' ').trim());
    expect(marked()).toEqual([expect.stringMatching(/^Test/)]);
    await fireEvent.click(folds()[1]);
    expect(marked()).toEqual([expect.stringMatching(/^job 2/)]);
    await fireEvent.click(folds()[1]);
    await fireEvent.click(container.querySelectorAll('.job')[1]);
    expect(marked()).toEqual([expect.stringMatching(/^job 2/)]);
    // Picking a job shows its steps again.
    await fireEvent.click(container.querySelectorAll('.job')[0]);
    expect(open()).toEqual(['true', 'true']);
  });

  it('says how long a job waited for a runner', async () => {
    vi.useFakeTimers({ now: Date.parse('2026-01-01T00:01:20Z'), shouldAdvanceTime: true });
    try {
      const waiting = { state: 'pending', startedAt: null, finishedAt: null, queuedAt: '2026-01-01T00:00:00Z' } as const;
      const { container } = await show(run(1, RUNNING), [
        job('1', { queuedAt: '2025-12-31T23:59:54Z' }), job('2', waiting), job('3', { ...waiting, onHold: 'approval' }), job('4', { ...waiting, queuedAt: null }),
      ]);
      const times = [...container.querySelectorAll('.job')].map(j => j.querySelector('.time'));
      expect(times.map(time => time?.textContent ?? null)).toEqual(['1:00', 'Waiting 1:20', 'Approval', null]);
      await fireEvent.mouseEnter(times[0]!);
      vi.advanceTimersByTime(1000);
      expect(document.querySelector('.vsg-tooltip')?.textContent).toBe('Waited 0:06 · Ran 1:00');
    } finally {
      vi.useRealTimers();
    }
  });

  it('says no time for a skipped job, nor that it waits', async () => {
    const at = '2026-01-01T00:00:00Z';
    const { container } = await show(run(1), [job('1', { state: 'canceled', queuedAt: at, startedAt: at, finishedAt: at })]);
    expect(container.querySelector('.job .time')).toBeNull();
  });

  it('says that a log has expired, which asking again won\'t change', async () => {
    const { container, text } = await show(run(1), [job('1')]);
    replyToLatest('getJobLog', 'jobLog', { log: null, failed: 'expired' });
    await settle();
    expect(text()).toContain('log has expired or was deleted');
    expect([...container.querySelectorAll('button')].some(b => b.textContent!.includes('Check Again'))).toBe(false);
  });

  it('asks to sign in where a log would be, without a login', async () => {
    const login = { canSignIn: false, canRunInTerminal: false, cli: { name: 'gh', installed: false, install: null, login: 'gh auth login' } } as const;
    const { text } = await show(run(1), [job('1')], { login });
    expect(of('getJobLog')).toEqual([]);
    expect(text()).toContain('Sign in to see logs');
    expect(text()).toContain('gh auth login');
  });

  it('says why the jobs or a log are missing, and can ask again', async () => {
    const { container, text } = await show(run(1), [job('1')]);
    replyToLatest('getJobLog', 'jobLog', { log: null, failed: 'not-found' });
    await settle();
    expect(text()).toContain('no log, or it was deleted');
    replyToLatest('getJobLog', 'jobLog', { log: null, failed: 'offline' });
    await fireEvent.click([...container.querySelectorAll('button')].find(b => b.textContent!.includes('Check Again'))!);
    expect(of('getJobLog')).toHaveLength(2);
    const failed = render(PipelineDetail, { data: ready([]), run: run(2), onBack: null });
    replyToLatest('getPipelineJobs', 'pipelineJobs', { jobs: [], failed: 'offline' });
    await settle();
    expect(failed.container.textContent).toContain('Couldn\'t reach github.com');
  });

  const button = (container: HTMLElement, name: string) => [...container.querySelectorAll('button')].find(b => b.textContent!.trim() === name);

  it('runs a failed pipeline again, once at a time', async () => {
    const modals = render(ModalHost, { flowConfig: null });
    const { container } = await show(run(1, { state: 'failed' }), [job('1', { state: 'failed' }), job('2')]);
    expect(button(container, 'Cancel Pipeline')).toBeUndefined();
    await fireEvent.click(button(container, 'Rerun Pipeline')!);
    await fireEvent.click(modals.container.querySelector('.form-actions .primary')!);
    expect(of('rerunPipeline')).toEqual([{ remote: 'origin', runId: '1', scope: 'failed' }]);
    expect(button(container, 'Rerun Pipeline')!.disabled).toBe(true);
    // Another request's failure says nothing about this one.
    applyStoreMessage({ type: 'error', payload: { message: 'x', source: 'fetch' } });
    await tick();
    expect(button(container, 'Rerun Pipeline')!.disabled).toBe(true);
    expect(applyStoreMessage({ type: 'error', payload: { message: 'x', source: 'rerunPipeline' } })).toBe(false);
    await tick();
    expect(button(container, 'Rerun Pipeline')!.disabled).toBe(false);
  });

  it('cancels a pipeline that has not ended', async () => {
    const modals = render(ModalHost, { flowConfig: null });
    const { container } = await show(run(1, { state: 'pending', finishedAt: null }), []);
    expect(button(container, 'Rerun Pipeline')).toBeUndefined();
    await fireEvent.click(button(container, 'Cancel Pipeline')!);
    await fireEvent.click(modals.container.querySelector('.form-actions .danger-btn')!);
    expect(of('cancelPipeline')).toEqual([{ remote: 'origin', runId: '1' }]);
    applyStoreMessage({ type: 'operationComplete', payload: { operation: 'cancelPipeline' } });
    await tick();
    expect(button(container, 'Cancel Pipeline')!.disabled).toBe(false);
  });

  const jobButtons = (container: HTMLElement) => [...container.querySelectorAll<HTMLButtonElement>('.job-action')];

  it('runs one job again, once at a time', async () => {
    const modals = render(ModalHost, { flowConfig: null });
    const { container } = await show(run(1, { state: 'failed' }), [job('1', { state: 'failed', offers: 'rerun' }), job('2', { state: 'canceled' })]);
    expect(jobButtons(container).map(b => b.getAttribute('aria-label'))).toEqual(['Rerun Job: job 1']);
    await fireEvent.click(jobButtons(container)[0]);
    await fireEvent.click(modals.container.querySelector('.form-actions .primary')!);
    expect(of('changeJob')).toEqual([{ remote: 'origin', runId: '1', jobId: '1', action: 'rerun' }]);
    expect([jobButtons(container)[0].disabled, button(container, 'Rerun')!.disabled]).toEqual([true, true]);
    applyStoreMessage({ type: 'operationComplete', payload: { operation: 'changeJob' } });
    await tick();
    expect(jobButtons(container)[0].disabled).toBe(false);
  });

  it('cancels one job of a GitLab pipeline', async () => {
    const modals = render(ModalHost, { flowConfig: null });
    const { container } = await show(run(1, RUNNING), [job('1', { ...RUNNING, offers: 'cancel' })], { forge: 'gitlab' });
    await fireEvent.click(jobButtons(container)[0]);
    await fireEvent.click(modals.container.querySelector('.form-actions .danger-btn')!);
    expect(of('changeJob')).toEqual([{ remote: 'origin', runId: '1', jobId: '1', action: 'cancel' }]);
  });

  const MANUAL = { state: 'pending', onHold: 'manual', startedAt: null, finishedAt: null, offers: 'start' } as const;

  it('starts a manual job of a GitLab pipeline', async () => {
    const modals = render(ModalHost, { flowConfig: null });
    const { container, text } = await show(run(1), [job('1', MANUAL)], { forge: 'gitlab' });
    expect(text()).toContain('It runs only once someone starts it.');
    expect(text()).not.toContain('Waiting to start');
    expect(container.querySelector('.job .time')!.textContent).toBe('Manual');
    expect(jobButtons(container).map(b => b.getAttribute('aria-label'))).toEqual(['Start Job: job 1']);
    await fireEvent.click(container.querySelector('.wait .primary')!);
    await fireEvent.click(modals.container.querySelector('.form-actions .primary')!);
    expect(of('changeJob')).toEqual([{ remote: 'origin', runId: '1', jobId: '1', action: 'start' }]);
  });

  it('offers no start to someone who may not change pipelines', async () => {
    const { container, text } = await show(run(1), [job('1', MANUAL)], { forge: 'gitlab', mayChange: false });
    expect(text()).toContain('It runs only once someone starts it.');
    expect([container.querySelector('.wait .primary'), ...jobButtons(container)]).toEqual([null]);
  });

  it('says that a GitHub job waits for an approval', async () => {
    const { container, text } = await show(run(1, { state: 'pending', finishedAt: null, onHold: 'approval' }), [job('1', { ...MANUAL, onHold: 'approval', offers: undefined })]);
    expect(container.querySelector('.state')!.textContent).toBe('Approval');
    expect(text()).toContain('Waiting for approval');
    expect(text()).not.toContain('Waiting to start');
  });

  it('stays on the picked job when it runs again under another id', async () => {
    const { container } = await show(run(1, RUNNING), [job('1'), job('2')], { forge: 'gitlab' });
    await fireEvent.click(container.querySelectorAll('.job')[1]);
    await poll();
    await answerJobs([job('1'), job('3', { ...RUNNING, name: 'job 2' })]);
    // Off the default, which is the running one, too.
    await poll();
    await answerJobs([job('1'), job('3', { name: 'job 2' })]);
    expect(container.querySelector('.job[aria-pressed="true"]')!.textContent).toContain('job 2');
  });

  const menuItems = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>('.context-menu .menu-item')];

  it('lets the user pick between the pipeline and the job shown', async () => {
    const modals = render(ModalHost, { flowConfig: null });
    const { container } = await show(run(1, { state: 'failed' }), [job('1', { state: 'failed', offers: 'rerun' }), job('2', { offers: 'rerun' })]);
    await fireEvent.click(container.querySelectorAll('.job')[1]);
    await fireEvent.click(button(container, 'Rerun')!);
    expect(menuItems(container).map(i => i.textContent!.replace(/\s+/g, ' ').trim())).toEqual(['Rerun Pipeline', 'Rerun Job job 2']);
    await fireEvent.click(menuItems(container)[1]);
    expect(menuItems(container)).toEqual([]);
    await fireEvent.click(modals.container.querySelector('.form-actions .primary')!);
    expect(of('changeJob')).toEqual([{ remote: 'origin', runId: '1', jobId: '2', action: 'rerun' }]);
    applyStoreMessage({ type: 'operationComplete', payload: { operation: 'changeJob' } });
    await tick();
    await fireEvent.click(button(container, 'Rerun')!);
    await fireEvent.click(menuItems(container)[0]);
    await fireEvent.click(modals.container.querySelector('.form-actions .primary')!);
    expect(of('rerunPipeline')).toHaveLength(1);
  });

  it('names the job on hover where a button is for that alone', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { container } = await show(run(1, RUNNING), [job('1', { state: 'failed', offers: 'rerun' })], { forge: 'gitlab' });
      const hover = async (name: string) => {
        await fireEvent.mouseEnter(button(container, name)!);
        vi.advanceTimersByTime(1000);
        const text = document.querySelector('.vsg-tooltip')?.textContent ?? null;
        await fireEvent.mouseLeave(button(container, name)!);
        return text;
      };
      expect(await hover('Rerun Job')).toBe('job 1');
      expect(await hover('Cancel Pipeline')).not.toBe('job 1');
    } finally {
      vi.useRealTimers();
    }
  });

  it('closes the menu with a second click on its button', async () => {
    const { container } = await show(run(1, RUNNING), [job('1', { ...RUNNING, offers: 'cancel' })], { forge: 'gitlab' });
    const press = async () => { await fireEvent.mouseDown(button(container, 'Cancel')!); await fireEvent.click(button(container, 'Cancel')!); };
    await press();
    expect(menuItems(container)).toHaveLength(2);
    await press();
    expect(menuItems(container)).toEqual([]);
  });

  it('offers neither to who may not', async () => {
    for (const state of ['failed', 'running'] as const) {
      const { container, unmount } = await show(run(1, { state }), [job('1', { state, offers: 'rerun' })], { mayChange: false });
      expect(jobButtons(container), state).toEqual([]);
      expect(container.querySelectorAll('.detail-header .labelled'), state).toHaveLength(0);
      unmount();
    }
  });

  it('shows the commit in the graph', async () => {
    uiStore.viewMode = 'pipelines';
    const { container } = await show(run(1), []);
    await fireEvent.click(container.querySelector('.commit')!);
    expect(uiStore.viewMode).toBe('graph');
    expect(of('revealCommitInGraph')).toEqual([{ hash: run(1).hash }]);
  });

  it('previews the commit while its hash is hovered', async () => {
    const { container } = await show(run(1), []);
    vi.useFakeTimers();
    try {
      const link = container.querySelector('.commit')!;
      const card = () => document.querySelector('.commit-hover-card');
      await fireEvent.mouseEnter(link);
      await vi.advanceTimersByTimeAsync(500);
      expect(of('getCommitData')).toEqual([{ hash: run(1).hash }]);
      const who = { name: 'Ann', email: 'a@x', date: '2026-01-01T00:00:00Z' };
      postFromHost('commitData', { commit: { hash: run(1).hash, abbreviatedHash: 'abc', subject: 'the subject', body: '', parents: [], refs: [], author: who, committer: who } });
      await tick();
      expect(card()!.textContent).toContain('the subject');
      await fireEvent.mouseLeave(link);
      await vi.advanceTimersByTimeAsync(1000);
      expect(card()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
