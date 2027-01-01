import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { run } from '../../../../../src/pipelines/__tests__/run-fixture';
import type { JobGraph, JobLogText, PipelineJob, PipelineRun, PipelinesData } from '../../../../../src/pipelines/types';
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
const log = (...lines: string[]): JobLogText => ({ lines, truncated: false, errors: [], markedErrors: [], marks: [], colors: [] });

async function show(shown: PipelineRun, jobs: PipelineJob[], change: Partial<Ready> = {}) {
  const view = render(PipelineDetail, { data: ready([shown], change), run: shown, onBack: null });
  await answerJobs(jobs);
  return { ...view, text: () => view.container.textContent!.replace(/\s+/g, ' ') };
}
/** With the log of its first job. */
async function showLog(shown: PipelineRun, jobs: PipelineJob[], change: Partial<Ready> = {}) {
  const view = await show(shown, jobs, change);
  await pickJob(view.container, jobs[0].id);
  return view;
}
async function answerJobs(jobs: PipelineJob[], graph: JobGraph | null = null) {
  replyToLatest('getPipelineJobs', 'pipelineJobs', { jobs, graph });
  await settle();
}
async function answerLog(text: JobLogText) {
  replyToLatest('getJobLog', 'jobLog', { log: text });
  await settle();
}
const poll = async () => { pipelineStore.polls++; await tick(); };
const pickJob = (container: HTMLElement, id: string) => fireEvent.click(container.querySelector(`[data-job="${id}"]`)!);
const shownJob = (container: HTMLElement) => container.querySelector('.job[aria-pressed="true"] .name')?.textContent!.trim() ?? null;
const panelOf = (container: HTMLElement) => container.querySelector<HTMLElement>('.job-panel');
const lines = (container: HTMLElement) => [...container.querySelectorAll('.log-line .text')].map(l => l.textContent);

beforeEach(() => { uiStore.animations = false; });
afterEach(() => { uiStore.animations = true; pipelineStore.pickedAttempt = null; pipelineStore.pickedJob = null; });

describe('PipelineDetail', () => {
  it('says that it loads until the jobs are here', async () => {
    const shown = run(1);
    const { container } = render(PipelineDetail, { data: ready([shown]), run: shown, onBack: null });
    expect(container.querySelectorAll('.spinner')).toHaveLength(1);
    await answerJobs([job('1'), job('2')]);
    expect(container.querySelectorAll('.job')).toHaveLength(2);
    expect(container.querySelector('.spinner')).toBeNull();
  });

  it('makes the log higher, keeps that, and goes back to what the jobs leave', async () => {
    const { container, getByRole } = await showLog(run(1), [job('1')]);
    const flex = () => container.querySelector<HTMLElement>('.panel-area')!.style.flex;
    expect([flex(), container.querySelector('.diagram-area')!.classList.contains('own-height')]).toEqual(['', true]);
    const handle = getByRole('separator', { name: 'Resize the log panel' });
    await fireEvent.keyDown(handle, { key: 'ArrowUp' });
    expect(flex()).toContain('55');
    expect(container.querySelector('.diagram-area')!.classList.contains('own-height')).toBe(false);
    await fireEvent.dblClick(handle);
    expect(flex()).toBe('');
    expect(of('setUiPref')).toEqual([{ pipelineLogRatio: 0.55 }, { pipelineLogRatio: null }]);
  });

  it('opens no log by itself, and that of the job the user picks', async () => {
    const only = await show(run(1), [job('1')]);
    expect(panelOf(only.container)).toBeNull();
    only.unmount();
    const { container } = await show(run(2, { state: 'failed' }), [job('1'), job('2', { state: 'failed' })]);
    expect([panelOf(container), of('getJobLog')]).toEqual([null, []]);
    await pickJob(container, '2');
    expect(panelOf(container)!.getAttribute('aria-label')).toBe('job 2');
    expect(of('getJobLog')).toEqual([{ requestId: expect.any(String), remote: 'origin', jobId: '2' }]);
    await answerLog(log('hello', '<script>alert(1)</script>'));
    expect(lines(container)).toEqual(['hello', '<script>alert(1)</script>']);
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

  it('says that jobs are only in their order where what they wait for is not known', async () => {
    const note = "How these jobs depend on each other isn't known.";
    const { text, unmount } = await show(run(1), [job('1'), job('2')]);
    expect(text()).toContain(note);
    unmount();
    const known = await show(run(2), [job('1')]);
    expect(known.text()).not.toContain(note);
    known.unmount();
    expect((await show(run(3), [job('1', { stage: 'a' }), job('2', { stage: 'a' })], { forge: 'gitlab' })).text()).not.toContain(note);
  });

  it('asks for a login in place of jobs that only one can put in order, and then looks again', async () => {
    const login = { canSignIn: true, canRunInTerminal: false, cli: { name: 'gh', installed: false, install: null, login: 'gh auth login' } } as const;
    const shown = run(1);
    const { container, rerender } = render(PipelineDetail, { data: ready([shown], { login }), run: shown, onBack: null });
    replyToLatest('getPipelineJobs', 'pipelineJobs', { jobs: [job('1'), job('2')], graph: null, needsLogin: true });
    await settle();
    expect(container.textContent).toContain('Sign in to see the jobs of this run');
    expect(container.querySelector('.diagram')).toBeNull();
    await rerender({ data: ready([shown]), run: shown });
    await answerJobs([job('1'), job('2')], { nodes: [{ id: '1', title: 'job 1', jobIds: ['1'], needs: [] }, { id: '2', title: 'job 2', jobIds: ['2'], needs: ['1'] }] });
    expect(of('getPipelineJobs')).toHaveLength(2);
    expect(container.querySelector('.diagram')).not.toBeNull();
  });

  it('stays with the job shown as another one fails', async () => {
    const { container } = await show(run(1, RUNNING), [job('1'), job('2', RUNNING), job('3', RUNNING)], { forge: 'gitlab' });
    await poll();
    await answerJobs([job('1'), job('2', { state: 'failed' }), job('3', RUNNING)]);
    expect(panelOf(container)).toBeNull();
    await pickJob(container, '3');
    await poll();
    await answerJobs([job('1'), job('2', { state: 'failed' }), job('3', { state: 'failed' })]);
    expect(shownJob(container)).toBe('job 3');
  });

  it('closes the log, which stays closed, and goes back to the job', async () => {
    const failed = [job('1'), job('2', { state: 'failed' })];
    const { container, getByRole, unmount } = await show(run(1, RUNNING), failed, { forge: 'gitlab' });
    await pickJob(container, '2');
    expect(shownJob(container)).toBe('job 2');
    await fireEvent.click(getByRole('button', { name: 'Close' }));
    await settle();
    expect(panelOf(container)).toBeNull();
    expect(document.activeElement).toBe(container.querySelector('[data-job="2"]'));
    await poll();
    await answerJobs([job('1', { state: 'failed' }), failed[1]]);
    expect(panelOf(container)).toBeNull();
    unmount();
    const again = await show(run(1), failed);
    expect(panelOf(again.container)).toBeNull();
    await pickJob(again.container, '2');
    expect(panelOf(again.container)).not.toBeNull();
  });

  it('makes the log as high as the view, and Escape goes back a step at a time', async () => {
    const { container, getByRole, queryByRole } = await show(run(1), [job('1'), job('2', { state: 'failed' })]);
    await pickJob(container, '2');
    await answerLog(log('hello'));
    await fireEvent.click(getByRole('button', { name: 'Expand Panel' }));
    expect(container.querySelector('.diagram-area')!.classList.contains('behind')).toBe(true);
    expect(queryByRole('separator')).toBeNull();
    const field = container.querySelector<HTMLInputElement>('.search input')!;
    await fireEvent.input(field, { target: { value: 'hel' } });
    await fireEvent.keyDown(field, { key: 'Escape' });
    expect([field.value, container.querySelector('.diagram-area')!.classList.contains('behind')]).toEqual(['', true]);
    await fireEvent.keyDown(field, { key: 'Escape' });
    expect(container.querySelector('.diagram-area')!.classList.contains('behind')).toBe(false);
    await fireEvent.keyDown(field, { key: 'Escape' });
    await settle();
    expect(panelOf(container)).toBeNull();
  });

  it('searches the log: Ctrl+F in its panel, Enter to the next', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(400);
    const { container } = await showLog(run(1), [job('1')]);
    await answerLog(log('an error', 'fine', 'Error again'));
    await fireEvent.keyDown(container.querySelector('.log')!, { key: 'f', ctrlKey: true });
    const field = container.querySelector<HTMLInputElement>('.search input')!;
    expect(document.activeElement).toBe(field);
    await fireEvent.input(field, { target: { value: 'error' } });
    const count = () => container.querySelector('.search-count')!.textContent;
    expect(count()).toBe('1 / 2');
    await fireEvent.keyDown(field, { key: 'Enter' });
    expect([count(), container.querySelector('.current-match')!.textContent]).toEqual(['2 / 2', 'Error']);
    await fireEvent.keyDown(field, { key: 'Enter' });
    await fireEvent.keyDown(field, { key: 'Enter', shiftKey: true });
    expect(count()).toBe('2 / 2');
    await fireEvent.input(field, { target: { value: 'nothing' } });
    expect(count()).toBe('No results');
    // Elsewhere the key is for the list of pipelines.
    const elsewhere = new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true });
    container.querySelector('.job')!.dispatchEvent(elsewhere);
    expect(elsewhere.defaultPrevented).toBe(false);
  });

  it('goes through the errors, copies the whole log, and wraps its lines', async () => {
    const { container, getByRole, text } = await showLog(run(1), [job('1', { state: 'failed' })]);
    await answerLog({ ...log('a', 'b', 'c'), errors: [0, 2], truncated: true });
    const current = () => container.querySelector('.log-line.current .text')!.textContent;
    expect([current(), container.querySelector('.error-count')!.textContent]).toEqual(['a', '1 / 2']);
    await fireEvent.click(getByRole('button', { name: 'Next Error' }));
    expect(current()).toBe('c');
    await fireEvent.click(getByRole('button', { name: 'Next Error' }));
    expect(current()).toBe('a');
    await fireEvent.click(getByRole('button', { name: 'Copy Log' }));
    expect(of('copyToClipboard')).toEqual([{ text: 'a\nb\nc' }]);
    await fireEvent.click(getByRole('button', { name: 'Wrap Lines' }));
    expect(of('setUiPref')).toEqual([{ wrapLogLines: true }]);
    expect(text()).toContain('only its last 2 MB');
  });

  it('draws what the jobs wait for once that is here, which folds nothing again', async () => {
    const jobs = ['1', '2', '3'].map(id => job(id, { stage: null }));
    const { container, text } = await show(run(1, RUNNING), jobs);
    expect(text()).toContain('Jobs that depend on others');
    await poll();
    await answerJobs(jobs, { nodes: [
      { id: 'a', title: 'job 1', jobIds: ['1'], needs: [] }, { id: 'b', title: 'job 2', jobIds: ['2'], needs: ['a'] },
      { id: 'c', title: 'job 3', jobIds: ['3'], needs: ['b'] }, { id: 'd', title: 'deploy', jobIds: [], unlisted: { name: 'deploy', skipped: false }, needs: ['c'] },
    ] });
    expect([...container.querySelectorAll('.column')].map(c => c.textContent!.replace(/\s+/g, ' ').trim())).toEqual(['job 1 1:00', 'job 2 1:00', 'job 3 1:00', 'deploy']);
    expect([container.querySelectorAll('button.job').length, container.querySelectorAll('div.job').length]).toEqual([3, 1]);
    expect(text()).not.toContain('Jobs that depend on others');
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
    await pickJob(container, '1');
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

  it('has a card for each stage, with its name and how many jobs passed', async () => {
    const { container } = await show(run(1), [job('1', { stage: 'build' }), job('2', { stage: 'build' }), job('3', { stage: 'test', state: 'failed' })], { forge: 'gitlab' });
    expect([...container.querySelectorAll('.card-head')].map(h => [h.querySelector('.name')!.textContent, h.querySelector('.count-pill')!.textContent])).toEqual([['build', '2/2'], ['test', '0/1']]);
  });

  it('has no attempts to pick from for a run that ran once', async () => {
    const { container } = await show(run(1), [job('1')]);
    expect(container.querySelector('.attempt')).toBeNull();
  });

  it('lets the user pick how a retried GitLab job went before', async () => {
    const earlier = [job('5', { name: 'unit', state: 'failed', stage: 'test' }), job('2', { name: 'unit', state: 'failed', stage: 'test' })];
    const { container, getByRole } = await show(run(1), [job('9', { name: 'unit', stage: 'test', earlier }), job('3', { stage: 'test' })], { forge: 'gitlab' });
    await pickJob(container, '9');
    await fireEvent.click(getByRole('button', { name: 'Attempt 3' }));
    expect([...container.querySelectorAll('.context-menu .menu-item')]).toHaveLength(3);
    await fireEvent.click([...container.querySelectorAll<HTMLElement>('.context-menu .menu-item')][2]);
    expect(of('getJobLog').at(-1)!.jobId).toBe('2');
    expect([shownJob(container), getByRole('button', { name: 'Attempt 1' })]).toEqual(['unit', expect.anything()]);
    await answerLog(log('old'));
    expect(lines(container)).toEqual(['old']);
  });

  it('drops the log of a job the user has left', async () => {
    const { container } = await show(run(1), [job('1'), job('2')]);
    await pickJob(container, '1');
    const first = of('getJobLog')[0].requestId;
    await pickJob(container, '2');
    await answerLog(log('second'));
    window.dispatchEvent(new MessageEvent('message', { data: { type: 'jobLog', payload: { requestId: first, log: log('first') } } }));
    await settle();
    expect(lines(container)).toEqual(['second']);
  });

  it('waits for the end of a running GitHub job, which has no log before', async () => {
    const running = run(1, RUNNING);
    const steps = [{ name: 'npm test', state: 'running', startedAt: '2026-01-01T00:00:00Z', finishedAt: null } as const];
    const { container, text } = await showLog(running, [job('1', { ...RUNNING, steps })]);
    expect(of('getJobLog')).toEqual([]);
    expect(text()).toContain('provides a job\'s log once it ends');
    expect(container.querySelector('.job-panel .step-head')!.textContent).toContain('npm test');
    await fireEvent.click([...container.querySelectorAll('button')].find(b => b.textContent!.includes('live log'))!);
    expect(of('openExternalUrl')).toEqual([{ url: 'https://github.com/o/r/job/1' }]);
    await poll();
    await answerJobs([job('1')]);
    expect(of('getJobLog')).toHaveLength(1);
  });

  it('follows the log of a running GitLab job', async () => {
    const { container } = await showLog(run(1, RUNNING), [job('1', RUNNING)], { forge: 'gitlab' });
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

  it('opens the step that failed', async () => {
    const step = (name: string, second: number, state: 'passed' | 'failed' = 'passed') => ({ name, state, startedAt: `2026-01-01T00:00:0${second}Z`, finishedAt: `2026-01-01T00:00:0${second + 1}Z` });
    const { container } = await showLog(run(1, { state: 'failed' }), [job('1', { state: 'failed', steps: [step('Set up job', 0), step('Test', 1, 'failed')] })]);
    await answerLog({ ...log('a', 'b', 'c'), errors: [2], marks: [{ line: 1, at: '2026-01-01T00:00:01Z', kind: 'run' }] });
    expect(lines(container)).toEqual(['b', 'c']);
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

  it('says that a job was skipped or canceled, not how long it took', async () => {
    const at = '2026-01-01T00:00:00Z';
    const ended = { state: 'canceled', queuedAt: at, startedAt: at, finishedAt: at } as const;
    const { container } = await show(run(1), [job('1', { ...ended, skipped: true }), job('2', ended)]);
    expect([...container.querySelectorAll('.job .time')].map(t => t.textContent)).toEqual(['Canceled']);
  });

  it('says why a job that never ran has no log, and asks for none, also without a login', async () => {
    const at = '2026-01-01T00:00:00Z';
    const ended = { state: 'canceled', startedAt: at, finishedAt: at } as const;
    const login = { canSignIn: true, canRunInTerminal: false, cli: { name: 'gh', installed: false, install: null, login: 'gh auth login' } } as const;
    const jobs = [job('1', { ...ended, skipped: true }), job('2', ended), job('3', { ...ended, steps: [{ name: 'a', state: 'passed', startedAt: at, finishedAt: at }] })];
    const { container, text } = await show(run(1), jobs);
    await pickJob(container, '1');
    expect(text()).toContain('This job was skipped.');
    await pickJob(container, '2');
    expect(text()).toContain('This job was canceled before it started.');
    expect(of('getJobLog')).toEqual([]);
    // It had begun.
    await pickJob(container, '3');
    expect(of('getJobLog')).toHaveLength(1);
    const out = await show(run(1), jobs, { login });
    await pickJob(out.container, '1');
    expect(out.text()).toContain('This job was skipped.');
  });

  it('opens the pipeline a job started, which has no log', async () => {
    const pending = { state: 'pending', startedAt: null, finishedAt: null } as const;
    const { container, text } = await show(run(1), [
      job('1', { stage: 'qa', trigger: { url: 'https://gitlab.com/x/-/pipelines/9' } }), job('2', { ...pending, stage: 'qa', onHold: 'manual', trigger: { url: null } }),
    ], { forge: 'gitlab' });
    const open = () => fireEvent.click([...container.querySelectorAll('.job-panel button')].find(b => b.textContent!.includes('Open in Browser'))!);
    await pickJob(container, '1');
    expect(text()).toContain('This job starts another pipeline.');
    await open();
    await pickJob(container, '2');
    expect(text()).toContain('Started by hand.');
    await open();
    expect(of('openExternalUrl').map(p => p.url)).toEqual(['https://gitlab.com/x/-/pipelines/9', run(1).url]);
    expect(of('getJobLog')).toEqual([]);
  });

  it('says what a job waits for', async () => {
    const pending = { state: 'pending', startedAt: null, finishedAt: null } as const;
    const { container, text } = await show(run(1, { state: 'running', finishedAt: null }), [
      job('1', { ...RUNNING, stage: 'build' }), job('2', { ...pending, stage: 'build', queuedAt: '2026-01-01T00:00:00Z' }),
      job('3', { ...pending, stage: 'test' }), job('4', { ...pending, stage: 'build' }), job('5', { stage: 'build' }), job('6', { ...pending, stage: 'test', needs: ['job 5'] }), job('7', { ...pending, stage: 'test', needs: ['job 1', 'job 5'] }),
    ], { forge: 'gitlab' });
    await pickJob(container, '2');
    expect(text()).toContain('Waiting for a runner.');
    await pickJob(container, '3');
    expect(text()).toContain('Waiting for earlier jobs to finish.');
    await pickJob(container, '7');
    expect(text()).toContain('Waiting for earlier jobs to finish.');
    // For a later time, say: nothing before these goes on.
    for (const id of ['4', '6']) {
      await pickJob(container, id);
      expect(text()).toContain('Waiting to start.');
    }
  });

  it('says that a log has expired, which asking again won\'t change', async () => {
    const { container, text } = await showLog(run(1), [job('1')]);
    replyToLatest('getJobLog', 'jobLog', { log: null, failed: 'expired' });
    await settle();
    expect(text()).toContain('log has expired or was deleted');
    expect([...container.querySelectorAll('button')].some(b => b.textContent!.includes('Check Again'))).toBe(false);
  });

  it('asks to sign in where a log would be, without a login', async () => {
    const login = { canSignIn: false, canRunInTerminal: false, cli: { name: 'gh', installed: false, install: null, login: 'gh auth login' } } as const;
    const { text } = await showLog(run(1), [job('1')], { login });
    expect(of('getJobLog')).toEqual([]);
    expect(text()).toContain('Sign in to see logs');
    expect(text()).toContain('gh auth login');
  });

  it('says why the jobs or a log are missing, and can ask again', async () => {
    const { container, text } = await showLog(run(1), [job('1')]);
    replyToLatest('getJobLog', 'jobLog', { log: null, failed: 'not-found' });
    await settle();
    expect(text()).toContain('no log, or it was deleted');
    replyToLatest('getJobLog', 'jobLog', { log: null, failed: 'offline' });
    await fireEvent.click([...container.querySelectorAll('button')].find(b => b.textContent!.includes('Check Again'))!);
    expect(of('getJobLog')).toHaveLength(2);
    const failed = render(PipelineDetail, { data: ready([]), run: run(2), onBack: null });
    replyToLatest('getPipelineJobs', 'pipelineJobs', { jobs: [], graph: null, failed: 'offline' });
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
    const { container } = await showLog(run(1, { state: 'failed' }), [job('1', { state: 'failed', offers: 'rerun' }), job('2', { state: 'canceled' })]);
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
    const { container, text } = await showLog(run(1), [job('1', MANUAL)], { forge: 'gitlab' });
    expect(text()).toContain('It runs only once someone starts it.');
    expect(text()).not.toContain('Waiting to start');
    expect(container.querySelector('.job .time')).toBeNull();
    expect(container.querySelector('.job-row')!.classList.contains('starts')).toBe(true);
    expect(jobButtons(container).map(b => b.getAttribute('aria-label'))).toEqual(['Start Job: job 1']);
    await fireEvent.click(container.querySelector('.wait .primary')!);
    await fireEvent.click(modals.container.querySelector('.form-actions .primary')!);
    expect(of('changeJob')).toEqual([{ remote: 'origin', runId: '1', jobId: '1', action: 'start' }]);
  });

  it('offers no start to someone who may not change pipelines', async () => {
    const { container, text } = await showLog(run(1), [job('1', MANUAL)], { forge: 'gitlab', mayChange: false });
    expect(text()).toContain('It runs only once someone starts it.');
    expect([container.querySelector('.wait .primary'), ...jobButtons(container)]).toEqual([null]);
    expect(container.querySelector('.job .time')).toBeNull();
    expect(container.querySelector('.job [role="img"]')!.getAttribute('aria-label')).toBe('Manual');
  });

  it('says that a GitHub job waits for an approval', async () => {
    const { container, text } = await showLog(run(1, { state: 'pending', finishedAt: null, onHold: 'approval' }), [job('1', { ...MANUAL, onHold: 'approval', offers: undefined })]);
    expect(container.querySelector('.state')!.textContent).toBe('Approval');
    expect(text()).toContain('Waiting for approval');
    expect(text()).not.toContain('Waiting to start');
  });

  it('stays on the picked job when it runs again under another id', async () => {
    const { container } = await show(run(1, RUNNING), [job('1'), job('2')], { forge: 'gitlab' });
    await pickJob(container, '2');
    await poll();
    await answerJobs([job('1'), job('3', { ...RUNNING, name: 'job 2' })]);
    await poll();
    await answerJobs([job('1'), job('3', { name: 'job 2' })]);
    expect(container.querySelector('.job[aria-pressed="true"]')!.textContent).toContain('job 2');
  });

  const menuItems = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>('.context-menu .menu-item')];

  it('lets the user pick between the pipeline and the job shown', async () => {
    const modals = render(ModalHost, { flowConfig: null });
    const { container } = await show(run(1, { state: 'failed' }), [job('1', { state: 'failed', offers: 'rerun' }), job('2', { offers: 'rerun' })]);
    await pickJob(container, '2');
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
      const { container } = await showLog(run(1, RUNNING), [job('1', { state: 'failed', offers: 'rerun' })], { forge: 'gitlab' });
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
    const { container } = await showLog(run(1, RUNNING), [job('1', { ...RUNNING, offers: 'cancel' })], { forge: 'gitlab' });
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
