import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { run } from '../../../../../src/pipelines/__tests__/run-fixture';
import type { JobLogText, PipelineJob, PipelineRun, PipelinesData } from '../../../../../src/pipelines/types';
import { replyToLatest, settle } from '../../../__tests__/host-reply';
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
const log = (...lines: string[]): JobLogText => ({ lines, truncated: false, errors: [], marks: [] });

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

describe('PipelineDetail', () => {
  it('opens on a log when only a manual job is left', async () => {
    await show(run(1), [job('1'), job('2', { state: 'pending', finishedAt: null })]);
    expect(of('getJobLog').map(p => p.jobId)).toEqual(['1']);
  });

  it('looks for jobs again only while something goes on by itself', async () => {
    const asked = () => of('getPipelineJobs').length;
    const manual = job('2', { state: 'pending', onHold: true, finishedAt: null });
    const done = await show(run(1), [job('1'), manual]);
    await poll();
    expect(asked()).toBe(1);
    done.unmount();
    await show(run(1, RUNNING), [job('1'), manual]);
    await poll();
    expect(asked()).toBe(3);
  });

  it('opens the log of the job that made the pipeline fail', async () => {
    const { container } = await show(run(1, { state: 'failed' }), [job('1'), job('2', { state: 'failed', allowFailure: true }), job('3', { state: 'failed' })]);
    expect(of('getJobLog')).toEqual([{ requestId: expect.any(String), remote: 'origin', jobId: '3' }]);
    await answerLog(log('hello', '<script>alert(1)</script>'));
    expect(lines(container)).toEqual(['hello', '<script>alert(1)</script>']);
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
        job('1', { queuedAt: '2025-12-31T23:59:54Z' }), job('2', waiting), job('3', { ...waiting, onHold: true }), job('4', { ...waiting, queuedAt: null }),
      ]);
      const times = [...container.querySelectorAll('.job')].map(j => j.querySelector('.time'));
      expect(times.map(time => time?.textContent ?? null)).toEqual(['1:00', 'Waiting 1:20', null, null]);
      await fireEvent.mouseEnter(times[0]!);
      vi.advanceTimersByTime(1000);
      expect(document.querySelector('.vsg-tooltip')?.textContent).toBe('Waited 0:06 · Ran 1:00');
    } finally {
      vi.useRealTimers();
    }
  });

  it('says that a log has expired, which asking again won\'t change', async () => {
    const { container, text } = await show(run(1), [job('1')]);
    replyToLatest('getJobLog', 'jobLog', { log: null, failed: 'expired' });
    await settle();
    expect(text()).toContain('log has expired or was deleted');
    expect([...container.querySelectorAll('button')].some(b => b.textContent!.includes('Check again'))).toBe(false);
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
    await fireEvent.click([...container.querySelectorAll('button')].find(b => b.textContent!.includes('Check again'))!);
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
    expect(button(container, 'Cancel')).toBeUndefined();
    await fireEvent.click(button(container, 'Rerun')!);
    await fireEvent.click(modals.container.querySelector('.form-actions .primary')!);
    expect(of('rerunPipeline')).toEqual([{ remote: 'origin', runId: '1', scope: 'failed' }]);
    expect(button(container, 'Rerun')!.disabled).toBe(true);
    // Another request's failure says nothing about this one.
    applyStoreMessage({ type: 'error', payload: { message: 'x', source: 'fetch' } });
    await tick();
    expect(button(container, 'Rerun')!.disabled).toBe(true);
    expect(applyStoreMessage({ type: 'error', payload: { message: 'x', source: 'rerunPipeline' } })).toBe(false);
    await tick();
    expect(button(container, 'Rerun')!.disabled).toBe(false);
  });

  it('cancels a pipeline that has not ended', async () => {
    const modals = render(ModalHost, { flowConfig: null });
    const { container } = await show(run(1, { state: 'pending', finishedAt: null }), []);
    expect(button(container, 'Rerun')).toBeUndefined();
    await fireEvent.click(button(container, 'Cancel')!);
    await fireEvent.click(modals.container.querySelector('.form-actions .danger-btn')!);
    expect(of('cancelPipeline')).toEqual([{ remote: 'origin', runId: '1' }]);
    applyStoreMessage({ type: 'operationComplete', payload: { operation: 'cancelPipeline' } });
    await tick();
    expect(button(container, 'Cancel')!.disabled).toBe(false);
  });

  it('offers neither without a login', async () => {
    const login = { canSignIn: true, canRunInTerminal: false, cli: { name: 'gh', installed: false, install: null, login: 'x' } } as const;
    const { container } = await show(run(1, { state: 'failed' }), [job('1', { state: 'failed' })], { login });
    expect(button(container, 'Rerun')).toBeUndefined();
  });

  it('shows the commit in the graph', async () => {
    uiStore.viewMode = 'pipelines';
    const { container } = await show(run(1), []);
    await fireEvent.click(container.querySelector('.commit')!);
    expect(uiStore.viewMode).toBe('graph');
    expect(of('revealCommitInGraph')).toEqual([{ hash: run(1).hash }]);
  });
});
