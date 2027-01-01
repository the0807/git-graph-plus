import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { WORKFLOW_RUNS, workflowRun } from '../../../../../src/pipelines/__tests__/workflow-runs';
import { buildJobGraph } from '../../../../../src/pipelines/job-graph';
import type { PipelineJob } from '../../../../../src/pipelines/types';
import { uiStore } from '../../../lib/stores/ui.svelte';
import { layoutJobs } from '../../../lib/pipeline-layout';
import PipelineDiagram from '../PipelineDiagram.svelte';

const job = (name: string, change: Partial<PipelineJob> = {}): PipelineJob => ({
  id: name, name, stage: null, state: 'passed', allowFailure: false, queuedAt: null, startedAt: '2026-01-01T00:00:00Z', finishedAt: '2026-01-01T00:01:00Z', url: '', steps: [], ...change,
});
const clean = (el: Element) => el.textContent!.replace(/\s+/g, ' ').trim();

function show(jobs: PipelineJob[], graph: Parameters<typeof layoutJobs>[1] = null, change: { shown?: { id: string; name: string } | null; actionOf?: (job: PipelineJob) => 'rerun' | null } = {}) {
  uiStore.animations = false;
  const onPick = vi.fn(), onAction = vi.fn();
  const props = { diagram: layoutJobs(jobs, graph), shown: null, now: 0, actionOf: () => null, changing: false, onPick, onAction, ...change };
  const view = render(PipelineDiagram, props);
  const card = (title: string) => [...view.container.querySelectorAll<HTMLElement>('.job-card')].find(c => c.getAttribute('aria-label')!.split('. ')[0] === title)!;
  const rows = (of: Element = view.container) => [...of.querySelectorAll('.job-row')].map(clean);
  return { ...view, onPick, onAction, card, rows };
}
/** lint and two tests, then a build, then a deploy that hasn't started. */
const CHAIN = {
  jobs: [job('lint'), job('test (1)'), job('test (2)'), job('build')],
  graph: { nodes: [
    { id: 'lint', title: 'lint', jobIds: ['lint'], needs: [] }, { id: 'test', title: 'test', jobIds: ['test (1)', 'test (2)'], needs: [], matrix: true as const },
    { id: 'build', title: 'build', jobIds: ['build'], needs: ['lint', 'test'] }, { id: 'deploy', title: 'deploy', jobIds: [], unlisted: { name: 'deploy', skipped: false }, needs: ['build'] },
  ] },
};

describe('PipelineDiagram', () => {
  it('draws one job as a row and several as a card that folds', async () => {
    const jobs = [job('lint'), ...['a', 'b', 'c'].map(n => job(`e2e / ${n}`, n === 'b' ? { state: 'running', finishedAt: null } : {}))];
    const { card, rows, rerender } = show(jobs);
    expect(card('lint').querySelector('.card-head')).toBeNull();
    expect(rows(card('lint'))).toEqual(['lint 1:00']);
    const head = card('e2e').querySelector<HTMLElement>('.card-head')!;
    expect([clean(head), head.getAttribute('aria-expanded'), rows(card('e2e')).length]).toEqual(['e2e 2/3', 'true', 3]);
    await fireEvent.click(head);
    expect([head.getAttribute('aria-expanded'), rows(card('e2e'))]).toEqual(['false', []]);
    // As the jobs are read again, too.
    await rerender({ diagram: layoutJobs([...jobs.slice(0, 3), job('e2e / c', { state: 'failed' })], null) });
    expect([clean(head), rows(card('e2e'))]).toEqual(['e2e 1/3', []]);
  });

  it('shows every job of a stage, also where all passed', () => {
    const { card, rows } = show(Array.from({ length: 8 }, (_, i) => job(`job ${i}`, { stage: 'test' })));
    expect(rows(card('test'))).toHaveLength(8);
  });

  it('has a row for parallel jobs, which opens', async () => {
    const jobs = ['rspec 1/2', 'rspec 2/2', 'lint'].map(name => job(name, { stage: 'test' }));
    const { container, card, rows } = show(jobs);
    expect(rows(card('test'))).toEqual(['lint 1:00']);
    await fireEvent.click(container.querySelector('.parallel')!);
    expect(rows(card('test'))).toEqual(['lint 1:00', '1/2 1:00', '2/2 1:00']);
  });

  it('says what a job that did not run waits for or why it did not', () => {
    const over = { startedAt: null, finishedAt: null };
    const { rows, container, onPick } = show([
      job('a', { ...over, state: 'canceled', skipped: true }), job('b', { ...over, state: 'canceled' }), job('c', { ...over, state: 'pending', onHold: 'manual' }),
    ], { nodes: [...['a', 'b', 'c'].map(id => ({ id, title: id, jobIds: [id], needs: [] })), { id: 'd', title: 'd', jobIds: [], unlisted: { name: 'd', skipped: true }, needs: [] }] });
    expect(rows().sort()).toEqual(['a', 'b Canceled', 'c', 'd']);
    expect([...container.querySelectorAll('div.job')].map(clean)).toEqual(['d']);
    expect(onPick).not.toHaveBeenCalled();
  });

  it('picks a job, or does something with it', async () => {
    const { container, onPick, onAction } = show([job('a'), job('b')], null, { actionOf: ({ name }) => (name === 'b' ? 'rerun' : null) });
    await fireEvent.click(container.querySelector('[data-job="a"]')!);
    expect([onPick.mock.calls, onAction.mock.calls.length]).toEqual([[['a']], 0]);
    await fireEvent.click(container.querySelector('.job-action')!);
    expect([onPick.mock.calls.length, onAction.mock.calls]).toEqual([1, [[expect.objectContaining({ id: 'b' }), 'rerun']]]);
  });

  it('tells what each card needs, and draws it for the eye alone', () => {
    const { card, container } = show(CHAIN.jobs, CHAIN.graph);
    expect(card('build').getAttribute('aria-label')).toBe('build. Needs: lint, test');
    expect([...container.querySelectorAll('svg')].map(svg => svg.getAttribute('aria-hidden'))).toEqual(['true', 'true']);
    expect(container.querySelectorAll('.column')).toHaveLength(3);
  });

  it('points out what has to do with the card under the mouse', async () => {
    const { card, container } = show(CHAIN.jobs, CHAIN.graph);
    const far = () => [...container.querySelectorAll('.job-card.far')].map(c => (c as HTMLElement).dataset.card);
    await fireEvent.mouseEnter(card('lint'));
    expect(far().sort()).toEqual(['deploy', 'test']);
    expect(container.querySelector('path.hot')).not.toBeNull();
    await fireEvent.mouseLeave(card('lint'));
    expect([far(), container.querySelector('path.hot')]).toEqual([[], null]);
  });

  it('points out nothing once the card under the mouse is gone', async () => {
    const { container, rerender } = show(CHAIN.jobs);
    await fireEvent.mouseEnter(container.querySelector('.job-card')!);
    await rerender({ diagram: layoutJobs(CHAIN.jobs, CHAIN.graph) });
    expect(container.querySelectorAll('.job-card.far')).toHaveLength(0);
  });

  it('gives the focus to the job whose log is closed, or to its card', async () => {
    const jobs = Array.from({ length: 9 }, (_, i) => job(`job ${i}`, { stage: 'test' }));
    const shown = { id: 'job 7', name: 'job 7' };
    const { component, container, rerender } = show(jobs, null, { shown });
    await tick();
    await rerender({ shown: null });
    component.focusJob(shown);
    expect(clean(document.activeElement!)).toBe('job 7 1:00');
    await fireEvent.click(container.querySelector('.card-head')!);
    component.focusJob(shown);
    expect(document.activeElement).toBe(container.querySelector('.card-head'));
  });

  it('points out the jobs a GitLab job has to do with', async () => {
    const jobs = [job('a', { stage: 'build' }), job('b', { stage: 'build' }), job('c', { stage: 'test', needs: ['a'] }), job('d', { stage: 'test', needs: ['b'] }), job('e', { stage: 'test', needs: [] })];
    const { container } = show(jobs);
    const marked = (of: string) => [...container.querySelectorAll(`.job-row.${of}`)].map(r => clean(r)[0]);
    for (const [over, near, rest] of [['a', ['a', 'c'], ['b', 'd', 'e']], ['d', ['b', 'd'], ['a', 'c', 'e']], ['e', [], []]] as const) {
      await fireEvent.mouseEnter(container.querySelector(`[data-job="${over}"]`)!.parentElement!);
      expect([marked('related'), marked('dimmed')]).toEqual([near, rest]);
    }
  });

  it('keeps pointing out those of the GitLab job shown, and dims none for it', async () => {
    const jobs = [job('a', { stage: 'build' }), job('b', { stage: 'build' }), job('p 1/2', { stage: 'build' }), job('p 2/2', { stage: 'build' }), job('c', { stage: 'test', needs: ['a', 'p 1/2'] }), job('d', { stage: 'test', needs: ['b'] }), job('e', { stage: 'test' })];
    const { container, rerender } = show(jobs, null, { shown: { id: 'c', name: 'c' } });
    const marked = (of: string) => [...container.querySelectorAll(`.${of}`)].map(r => clean(r)[0]);
    await tick();
    expect([marked('related'), marked('dimmed')]).toEqual([['a', 'p', 'c'], []]);
    const row = (id: string) => container.querySelector(`[data-job="${id}"]`)!.parentElement!;
    await fireEvent.mouseEnter(row('d'));
    expect([marked('related'), marked('dimmed')]).toEqual([['b', 'd'], ['a', 'p', 'c', 'e']]);
    await fireEvent.mouseLeave(row('d'));
    // Nothing to do with any: as before.
    await fireEvent.mouseEnter(row('e'));
    expect([marked('related'), marked('dimmed')]).toEqual([['a', 'p', 'c'], []]);
    await rerender({ shown: null });
    expect(marked('related')).toEqual([]);
  });

  it('has no head on a card of several without a name of their own', () => {
    const jobs = [job('first'), ...Array.from({ length: 7 }, (_, i) => job(`j${i}`))];
    const nodes = jobs.map(({ id, name }, i) => ({ id, title: name, jobIds: [id], needs: i === 0 ? [] : ['first'] }));
    const { container, card, rows } = show(jobs.concat(job('last')), { nodes: [...nodes, { id: 'last', title: 'last', jobIds: ['last'], needs: ['j0', 'j1', 'j2', 'j3', 'j4', 'j5', 'j6'] }] });
    const all = 'j0, j1, j2, j3, j4, j5, j6';
    expect(container.querySelector('.card-head')).toBeNull();
    expect(rows(card(all))).toHaveLength(7);
    expect(card('last').getAttribute('aria-label')).toContain(all);
  });

  it('leaves the lines between stages alone, which say nothing of the jobs', async () => {
    const { container, rerender } = show([job('a', { stage: 'build' }), job('b', { stage: 'test' })], null, { shown: { id: 'a', name: 'a' } });
    await tick();
    expect(container.querySelectorAll('.lines path')).toHaveLength(2);
    expect(container.querySelector('.hot')).toBeNull();
    await rerender({ shown: null });
    await fireEvent.mouseEnter(container.querySelector('.job-card')!);
    expect(container.querySelector('.hot')).toBeNull();
  });

  it('is one stop for Tab, and goes on with the arrows', async () => {
    const { container } = show(CHAIN.jobs, CHAIN.graph);
    await tick();
    const stops = () => [...container.querySelectorAll<HTMLElement>('button')].filter(b => b.tabIndex === 0).map(clean);
    const press = async (key: string) => { await fireEvent.keyDown(document.activeElement!, { key }); return clean(document.activeElement!); };
    expect(stops()).toHaveLength(1);
    container.querySelector<HTMLElement>('[data-job="lint"]')!.focus();
    expect(await press('ArrowRight')).toBe('build 1:00');
    // Nothing to go to in the last column.
    expect(await press('ArrowRight')).toBe('build 1:00');
    expect(stops()).toEqual(['build 1:00']);
    await press('ArrowLeft');
    expect(await press('Home')).toBe('lint 1:00');
    expect(await press('End')).toBe('test 2/2');
    expect(await press('ArrowUp')).toBe('lint 1:00');
  });

  it('draws the runs of real workflows', () => {
    for (const name of WORKFLOW_RUNS) {
      const { workflow, jobs } = workflowRun(name);
      const graph = buildJobGraph(workflow, jobs, true);
      const { container, unmount } = show(jobs, graph);
      expect(container.querySelectorAll('.job-card').length, name).toBe(layoutJobs(jobs, graph).columns.flat().length);
      unmount();
    }
  });
});
